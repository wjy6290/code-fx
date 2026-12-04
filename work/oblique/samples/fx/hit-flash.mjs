// Sample — pixelfx impacts/hit-flash, rebuilt for the fixed-camera oblique pixel prototype.
//
// Side-view original: pixelfx `src/fx/impacts/hit-flash.js` at 5294518c (vendored byte-identically under
// ../vendor/pixelfx, MIT — see PROVENANCE.md). Beats kept from the original (`act.onBody`, actor 2, 0.5 s
// one-shot, hit-stop + blow pose implied): a white frame, then the character's own colours flushed red and
// blinking white, the blow's hot burst on the side it came from, comic hit lines jabbing in at the top/sides,
// then the red cooling back into the original colours — after 0.36 s the effect is gone and the sprite is normal
// again. 0.5 s one-shot.
//
// Oblique rebuild:
//   * the victim is the built-in `target`. The original never hides the pawn (no `actorAlpha`), it draws the
//     flash *over* the sprite. The oblique rebuild expresses that with `replaceActor: "target"` ONLY on the flash
//     frames (0 .. 0.36 s): the takeover item first repaints the committed sprite pixels with their own colours
//     (the "rim" beat only adds a white outline, exactly like upstream), then the white/red/cool body and the
//     dedicated outline. After 0.36 s no take-over item is emitted at all, so the host draws the untouched
//     original sprite again — this is the sample's signature phase swap and the acceptance suite detects it;
//   * the blow comes from the caster's side: the side (world x sign of caster-vs-target feet anchors) slides the
//     hot burst onto the target's front chest and fans the seven comic hit lines in around it. The chest point is
//     the sprite's own design-space chest, the lines are real wedges in design space (no world geometry needed for
//     a hit-stop flash), and the outer end of every wedge is anchored on the chest, not on the screen centre;
//   * a faint cooling ember glow / red sparks sit at the chest for the last 0.17 s so the one-shot still has
//     effect content one millisecond before the duration and cleanly returns [] at 0.5 s;
//   * fallback host (no `characterPixels`): no takeover — the comic hit lines, white/red burst and the ember glow
//     are drawn around the projected target hit anchor instead, so a legacy host still gets readable impact
//     flashes and the same clean tail.
//
// The original also snaps the actor into a blown-back pose; the fixed-camera prototype keeps the actor's pixel
// art (the pose is host-owned art, not an effect item) and carries the hit through the flash + lines + burst.

import { TAU, clamp, luma, mixHex, randRange, sanitizeSeed } from "../lib/math.mjs";
import { beamPx, ellipseFill, glowPx, linePx, pixel, px, sparkle, style } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/impacts/hit-flash.js";

export const id = "hit-flash";
export const name = "受击闪白";
export const referenceEffectId = "pixelfx:impacts/hit-flash";
export const duration = 0.5;
export const loop = false;
export const defaultSeed = 17; // upstream options.seed = 17
export const description =
  "受击短闪：白帧 → 自色泛红/闪白 → 冲击爆点与漫画式受击线从施法者一侧扎入 → 红色冷却回原色；0.36s 前由 replaceActor 接管角色像素（仅闪帧），之后立即恢复宿主原精灵。0.5s 一次性。";

export const keyframes = Object.freeze([
  { t: 0.01, label: "白帧" },
  { t: 0.05, label: "冲击爆点" },
  { t: 0.09, label: "红闪" },
  { t: 0.15, label: "白描边" },
  { t: 0.2, label: "红色冷却" },
  { t: 0.42, label: "恢复原精灵" },
]);

// ---- timeline (seconds; mirrors the upstream BEATS frame table at 30 fps) -----------------------
const BEATS = Object.freeze([
  [0.025, "white"],
  [0.058, "white2"],
  [0.125, "red"],
  [0.158, "rim"],
  [0.36, "cool"],
]);
const FLASH_END = 0.36; // the original stops drawing the body at the end of the "cool" beat
const BLOW_END = 0.07;
const CLEAR = duration;
/** The hit pose is committed at the blow (the sprite must not breathe while it is being flashed). */
const SNAPSHOT_T = 0;
const HIT_LINES = 7;

// ---- palette (upstream pixelfx impacts/hit-flash default ramp, MIT) ------------------------------
const RAMP = Object.freeze(["#14040a", "#3a0a14", "#6a101c", "#a01824", "#d42a30", "#ff5a50", "#ff9a8a"]);
const WHITE = "#ffffff";
const SHADOW = "#0a0708";

const TARGET_FEET_FALLBACK = Object.freeze({ x: 82, y: -30, z: 0 });
const TARGET_HIT_FALLBACK = Object.freeze({ x: 82, y: -30, z: 13.2 });
const CASTER_FEET_FALLBACK = Object.freeze({ x: -70, y: 34, z: 0 });

// ---- the host's character-pixel snapshot -------------------------------------------------------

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
    pixels.push({ x, y, color: typeof point.color === "string" && point.color ? point.color : RAMP[4] });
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

/** The committed hit-pose body frame; a host without the capability returns a fallback marker. */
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

// ---- beats / body colouring --------------------------------------------------------------------

/** Which upstream flash beat is active at t, or null when the flash is over. */
export function beatAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  for (const [end, beat] of BEATS) if (time < end) return beat;
  return null;
}

/** The body model: committed pixel colours plus the upstream red ramp / red tint tables. */
export function buildBody(options = {}) {
  const snapshot = snapshotOf(options);
  if (!snapshot.pixels.length) return null;
  const { minX, minY, maxX, maxY, width, height } = snapshot.bounds;
  const cell = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
  const pixels = snapshot.pixels.map((point, index) => {
    const l = luma(point.color);
    const red = RAMP[clamp(Math.round(2 + l * 5), 2, 6)];
    const tint = mixHex(point.color, RAMP[4], 0.55);
    return { index, x: point.x, y: point.y, color: point.color, red, tint };
  });
  const outline = [];
  const seen = new Set();
  for (const point of pixels) {
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const x = point.x + dx;
      const y = point.y + dy;
      const key = `${x},${y}`;
      if (cell.has(key) || seen.has(key)) continue;
      seen.add(key);
      outline.push({ x, y });
    }
  }
  return {
    source: snapshot.source,
    snapshotTime: SNAPSHOT_T,
    seed: sanitizeSeed(options.seed, defaultSeed),
    bounds: { ...snapshot.bounds },
    cell,
    pixels,
    outline,
    chest: { x: minX + Math.round(width * 0.5), y: minY + Math.round(height * 0.36) },
  };
}

/** Body colour the takeover paints for one pixel on the given beat (null = the original sprite shows). */
export function bodyColorAt(pixelModel, beat, t) {
  if (beat === "white" || beat === "white2") return WHITE;
  if (beat === "red") return pixelModel.red;
  if (beat === "cool") {
    const k = 1 - (t - 0.158) / (0.36 - 0.158);
    return mixHex(pixelModel.color, pixelModel.tint, k);
  }
  return null;
}

/** 1-px outline colour on the given beat (upstream `p.outline`), or null when there is none. */
export function outlineColorAt(beat, t) {
  if (beat === "white") return RAMP[6];
  if (beat === "white2") return RAMP[5];
  if (beat === "red") return RAMP[5];
  if (beat === "rim") return WHITE;
  if (beat === "cool") {
    const k = 1 - (t - 0.158) / (0.36 - 0.158);
    if (k > 0.5) return RAMP[4];
  }
  return null;
}

// ---- blow geometry (side the hit came from + comic hit lines) ----------------------------------

/** Which side of the target the caster stands on, in design-space x (+1 = right, -1 = left). */
export function hitSide(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  const target = anchorOf(resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK);
  const caster = anchorOf(resolveAnchor, "caster", "feet", SNAPSHOT_T, CASTER_FEET_FALLBACK);
  if (Math.abs(caster.x - target.x) < 1e-6) return 1;
  return caster.x < target.x ? -1 : 1;
}

/**
 * The blow geometry: the hot burst point on the target's front chest plus the seven comic hit lines that jab in
 * toward the body (angles span the caster's side, line bodies taper away from the chest).
 */
export function blowAt(t, options = {}) {
  const body = buildBody(options);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  if (!body) return null;
  const side = hitSide(options);
  const cx = body.chest.x;
  const cy = body.chest.y;
  const blow = { x: cx + side * 12, y: cy - 5 };
  const lines = [];
  for (let i = 0; i < HIT_LINES; i += 1) {
    const a = -Math.PI - 0.3 + ((i + randRange(seed, i, 11, 0.25, 0.75)) / HIT_LINES) * (Math.PI + 0.6);
    lines.push({
      i,
      angle: side < 0 ? a : -a, // mirrored onto the side the blow came from
      distance: randRange(seed, i, 13, 15, 19),
      length: randRange(seed, i, 17, 6, 9),
      t0: randRange(seed, i, 19, 0, 0.04),
      color: RAMP[3],
      core: RAMP[6],
    });
  }
  return { side, chest: { x: cx, y: cy }, blow, lines, body };
}

/** The seven hit lines at time t with their inner/outer design-space endpoints (pure geometry). */
export function hitLinesAt(t, options = {}) {
  const time = Number.isFinite(t) ? t : 0;
  const blow = blowAt(t, options);
  if (!blow) return [];
  const out = [];
  for (const line of blow.lines) {
    const u = (time - line.t0) / 0.16;
    if (u < 0 || u >= 1) continue;
    // upstream: the wedge point stays on the chest while its fat end slides in and thins out
    const d0 = line.distance - 6 * (1 - Math.pow(1 - u, 3));
    const length = line.length * (1 - u);
    if (length < 1) continue;
    const ca = Math.cos(line.angle);
    const sa = Math.sin(line.angle) * 1.15;
    out.push({
      i: line.i,
      u,
      width: (2.8 - 1.6 * u) / 2,
      inner: { x: blow.chest.x + ca * d0, y: blow.chest.y + sa * d0 },
      outer: { x: blow.chest.x + ca * (d0 + length), y: blow.chest.y + sa * (d0 + length) },
      color: line.color,
      core: line.core,
    });
  }
  return out;
}

// ---- drawing ------------------------------------------------------------------------------------

/** Comic hit-line wedges are screen-facing design-space content (upstream draws them in local sprite space). */
function drawHitLines(ctx, t, options) {
  for (const line of hitLinesAt(t, options)) {
    const inner = line.inner;
    const outer = line.outer;
    // red under-wedge first, then the bright core on top: reads as a tapered comic jab
    beamPx(ctx, inner.x, inner.y, outer.x, outer.y, 2, line.color, 0.95);
    beamPx(ctx, inner.x, inner.y, outer.x, outer.y, 1, line.core, 0.95);
    if (line.u < 0.45) {
      const mid = { x: (inner.x + outer.x) / 2, y: (inner.y + outer.y) / 2 };
      glowPx(ctx, mid.x, mid.y, 2, line.core, 0.25 * (1 - line.u / 0.45));
    }
  }
}

/** The blow's hot burst: eight radial lines + a white cross at the impact, drawn around the chest. */
function drawBlowBurst(ctx, t, blow) {
  if (t >= BLOW_END) return;
  const big = t < 0.035 ? 1 : 1.3;
  const k = t < 0.035 ? 0 : 1;
  const hx = blow.blow.x;
  const hy = blow.blow.y;
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * TAU + 0.2;
    const L = (i % 2 ? 4 : 9) * big;
    linePx(ctx, hx + Math.cos(a) * L * 0.45 * k, hy + Math.sin(a) * L * 0.45 * k, hx + Math.cos(a) * L, hy + Math.sin(a) * L, i < 2 && !k ? WHITE : i % 2 ? RAMP[6] : RAMP[4], 1);
  }
  if (!k) {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) px(ctx, hx + dx, hy + dy, WHITE, 1);
  }
  glowPx(ctx, hx, hy, 14, RAMP[6], 0.5 * (1 - t / BLOW_END));
}

/** The chest light of the flash (upstream Lights: a cold white pop + a red wash that decays). */
function drawChestLight(ctx, t, chest, beat) {
  const white = beat === "white" || beat === "white2";
  const k = Math.exp(-t / 0.08);
  if (k > 0.02) glowPx(ctx, chest.x, chest.y, 26, white ? WHITE : RAMP[5], 0.35 * k);
  const red = Math.exp(-t / 0.35);
  if (red > 0.02) glowPx(ctx, chest.x, chest.y, 20, RAMP[4], 0.22 * red);
}

function drawBodyFlash(ctx, t, body, beat) {
  // the host no longer draws the target sprite: paint the committed sprite first (upstream draws the flash over
  // the still-visible pawn, and the "rim" beat is outline-only over the original colours)
  for (const point of body.pixels) {
    style(ctx, point.color, 1);
    pixel(ctx, point.x, point.y);
  }
  const bodyColor = (point) => bodyColorAt(point, beat, t);
  for (const point of body.pixels) {
    const color = bodyColor(point);
    if (!color) continue;
    style(ctx, color, 1);
    pixel(ctx, point.x, point.y);
  }
  const outlineColor = outlineColorAt(beat, t);
  if (outlineColor) {
    const alpha = beat === "cool" ? clamp((1 - (t - 0.158) / (0.36 - 0.158) - 0.5) * 2, 0, 1) : 1;
    for (const point of body.outline) {
      px(ctx, point.x, point.y, outlineColor, alpha);
    }
  }
  // the tumbling sparkle of the two flash lights
  if (beat === "white" || beat === "white2") {
    sparkle(ctx, body.bounds.minX + body.bounds.width / 2, body.bounds.minY + 4, 2, WHITE, RAMP[6], 0.5);
  }
}

function drawTakeover(ctx, project, t, options) {
  const body = buildBody(options);
  if (!body) return;
  const beat = beatAt(t);
  const blow = blowAt(t, options);
  const feet = anchorOf(options.resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK);
  const ground = project({ x: feet.x, y: feet.y, z: 0 });
  ellipseFill(ctx, ground.x, ground.y, 8, 3.5, SHADOW, 0.45);
  ellipseFill(ctx, ground.x, ground.y, 5, 2, SHADOW, 0.24);
  drawBodyFlash(ctx, t, body, beat);
  if (blow) {
    drawBlowBurst(ctx, t, blow);
    drawHitLines(ctx, t, options);
  }
  drawChestLight(ctx, t, body.chest, beat);
}

/** The last 0.17 s: a faint ember glow + a few falling sparks at the chest, so the tail never pops empty. */
function drawResidual(ctx, project, t, options) {
  if (t < 0.33) return;
  const body = buildBody(options);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const chest = body ? body.chest : null;
  const fallback = anchorOf(options.resolveAnchor, "target", "hit", t, TARGET_HIT_FALLBACK);
  const p = chest ?? project(fallback);
  const fade = clamp((CLEAR - t) / (CLEAR - 0.33));
  glowPx(ctx, p.x, p.y, 8, RAMP[4], 0.28 * fade);
  glowPx(ctx, p.x, p.y, 4, RAMP[5], 0.2 * fade);
  for (let i = 0; i < 4; i += 1) {
    const age = Math.max(0, t - 0.34 - i * 0.02);
    px(ctx, p.x + randRange(seed, i, 31, -5, 5) + randRange(seed, i, 33, -6, 6) * age, p.y + randRange(seed, i, 35, -4, 3) + 18 * age, i % 2 ? RAMP[5] : RAMP[4], 0.35 * fade);
  }
}

/** Legacy host: no body takeover — the comic lines / burst / glow around the projected target hit anchor. */
function drawFallback(ctx, project, t, options) {
  const body = buildBody(options);
  const blow = blowAt(t, options);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const hit = project(anchorOf(options.resolveAnchor, "target", "hit", SNAPSHOT_T, TARGET_HIT_FALLBACK));
  const chest = blow ? blow.chest : { x: hit.x, y: hit.y };
  const side = blow ? blow.side : 1;
  const blowPoint = blow ? blow.blow : { x: chest.x + side * 12, y: chest.y - 5 };
  const beat = beatAt(t);
  const white = beat === "white" || beat === "white2";
  const k = Math.exp(-t / 0.09);
  if (k > 0.02) glowPx(ctx, chest.x, chest.y, 24, white ? WHITE : RAMP[5], 0.42 * k);
  drawBlowBurst(ctx, t, { blow: blowPoint });
  // comic lines without a body model: same fan around the chest
  for (let i = 0; i < HIT_LINES; i += 1) {
    const a = -Math.PI - 0.3 + ((i + randRange(seed, i, 11, 0.25, 0.75)) / HIT_LINES) * (Math.PI + 0.6);
    const u = (t - randRange(seed, i, 19, 0, 0.04)) / 0.16;
    if (u < 0 || u >= 1) continue;
    const d0 = randRange(seed, i, 13, 15, 19) - 6 * (1 - Math.pow(1 - u, 3));
    const length = randRange(seed, i, 17, 6, 9) * (1 - u);
    if (length < 1) continue;
    const ca = Math.cos(side < 0 ? a : -a);
    const sa = Math.sin(side < 0 ? a : -a) * 1.15;
    beamPx(ctx, chest.x + ca * d0, chest.y + sa * d0, chest.x + ca * (d0 + length), chest.y + sa * (d0 + length), 2, RAMP[3], 0.9);
    beamPx(ctx, chest.x + ca * d0, chest.y + sa * d0, chest.x + ca * (d0 + length), chest.y + sa * (d0 + length), 1, RAMP[6], 0.9);
  }
  drawResidual(ctx, project, t, options);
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
  const body = time < FLASH_END ? buildBody(options) : null;
  const items = [];

  if (time < FLASH_END && body) {
    // flash frames: the takeover owns the target slot (upstream draws the flash over the visible pawn)
    items.push({
      id: "hit-flash-body",
      layer: "world",
      replaceActor: "target",
      draw(ctx, project) {
        drawTakeover(ctx, project, time, options);
      },
    });
    if (time >= 0.33) {
      items.push({
        id: "hit-flash-tail",
        layer: "world",
        groundPoint: anchorOf(options.resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK),
        draw(ctx, project) {
          drawResidual(ctx, project, time, options);
        },
      });
    }
    return items;
  }

  if (time < FLASH_END && !body) {
    // legacy host during the flash: no takeover, the impact reads around the target's hit anchor
    items.push({
      id: "hit-flash-fallback",
      layer: "world",
      groundPoint: anchorOf(options.resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK),
      draw(ctx, project) {
        drawFallback(ctx, project, time, options);
      },
    });
    return items;
  }

  // after 0.36 s: the sprite is the host's again, only the cooling ember glows on
  items.push({
    id: "hit-flash-tail",
    layer: "world",
    groundPoint: anchorOf(options.resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK),
    draw(ctx, project) {
      drawResidual(ctx, project, time, options);
    },
  });
  return items;
}

/** Side-view original player (vendored pixelfx impacts/hit-flash, MIT) for the horizontal reference canvas. */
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

// ---- test/telemetry hooks (not part of the sample interface) ------------------------------------

function bodyPaintAt(t, options = {}) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, CLEAR);
  const beat = beatAt(time);
  const body = buildBody(options);
  if (!body || !beat || time >= FLASH_END) return { beat, takeover: false, pixels: [], outline: [], chest: null };
  return {
    beat,
    takeover: true,
    source: body.source,
    chest: body.chest,
    pixels: body.pixels.map((point) => ({ x: point.x, y: point.y, original: point.color, color: bodyColorAt(point, beat, time) })),
    outline: body.outline.map((point) => ({ x: point.x, y: point.y, color: outlineColorAt(beat, time) })),
  };
}

function resolveWorlds(options = {}) {
  const resolveAnchor = options.resolveAnchor;
  return {
    feet: anchorOf(resolveAnchor, "target", "feet", SNAPSHOT_T, TARGET_FEET_FALLBACK),
    core: anchorOf(resolveAnchor, "target", "hit", SNAPSHOT_T, TARGET_HIT_FALLBACK),
    caster: anchorOf(resolveAnchor, "caster", "feet", SNAPSHOT_T, CASTER_FEET_FALLBACK),
  };
}

export const debug = Object.freeze({
  timeline: Object.freeze({
    duration,
    beats: BEATS,
    flashEnd: FLASH_END,
    blowEnd: BLOW_END,
    snapshotTime: SNAPSHOT_T,
    hitLines: HIT_LINES,
    palette: RAMP,
  }),
  snapshotOf,
  buildBody,
  beatAt,
  bodyColorAt,
  outlineColorAt,
  hitSide,
  blowAt,
  hitLinesAt,
  bodyPaintAt,
  resolveWorlds,
  /** Does the sample take over the target sprite at time t? (only the flash frames do) */
  takesOverAt(t) {
    const time = Number.isFinite(t) ? t : 0;
    return time >= 0 && time < FLASH_END;
  },
  lumaOf(hex) {
    return luma(hex);
  },
});