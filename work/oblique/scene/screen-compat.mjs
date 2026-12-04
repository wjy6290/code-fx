// screen-compat.mjs — generalized screen-compatible reuse of the ORIGINAL pixelfx screen-space effects over the
// real fixed-camera oblique scene (G10: 9 transitions + 8 HUD ui/* + impacts/impact-frame; iris kept as the
// regression case). This generalizes the batch-1 `iris-compat.mjs` precedent.
//
// What this is (and is not):
//   * every covered upstream effect is a screen-space composite: `size`/`origin` are a screen frame, not a world
//     placement, and the fix-camera oblique scene has no spatial surface to re-author them onto. They are NOT
//     rebuilt as oblique samples and they get NO new gallery UID (`code-fx:oblique/*`);
//   * instead the ORIGINAL vendored module (byte-identical to upstream 5294518c) is played unchanged through
//     runtime/player.js with `background: "none"`, so un-painted pixels stay transparent; that transparent frame
//     is composited source-over on top of a real 320x180 frame rendered by the official oblique scene host;
//   * the overlay keeps its native canvas size and is centered on the 320x180 design screen (no scaling): a
//     320x180 transition lands at (0,0) and a 220x72 HUD toast lands at (50,54), exactly where its own
//     `meta.origin` puts it inside its native frame;
//   * the pure helpers below (placement, compositing, coverage/probe analysis, scene rasterisation, hashing,
//     records) are shared by the Node acceptance test and the probe tool; they are DOM-free.
//
// Keep-UID contract (AC-SC-3): `gallery/sources/oblique.mjs` and `work/oblique/samples/index.mjs` must not
// register these UIDs as oblique samples; the horizontal pixelfx card of the same UID stays the gallery entry.
//
// This module imports the original effect modules through the case registry, so it must only be imported after
// the DOM stub / a real canvas exists for the player factory (the pure helpers do not need it).

import { createPlayer } from "../../../runtime/player.js";
import { SCREEN_COMPAT_CASES } from "./screen-compat/cases/index.mjs";

export { SCREEN_COMPAT_CASES };

export const DESIGN = Object.freeze({ width: 320, height: 180 });
export const DESIGN_PIXELS = DESIGN.width * DESIGN.height;
export const OVERLAY_BACKGROUND = "none";
export const OBLIQUE_SAMPLES_INDEX = "work/oblique/samples/index.mjs";
export const OBLIQUE_GALLERY_SOURCE = "gallery/sources/oblique.mjs";
export const GALLERY_MANIFEST = "gallery/manifest.json";
export const RUNTIME_PLAYER = "runtime/player.js";
export const REUSE_MODE = "original screen-space effect composited over the real oblique scene";

/** All cases, or the cases of one group. */
export function casesForGroup(group) {
  return SCREEN_COMPAT_CASES.filter((entry) => entry.group === group);
}

/** One case by its kept upstream UID (throws when unknown, so a typo cannot silently skip coverage). */
export function caseByUid(uid) {
  const found = SCREEN_COMPAT_CASES.find((entry) => entry.uid === uid);
  if (!found) throw new Error(`screen-compat: unknown case "${uid}" (known: ${SCREEN_COMPAT_CASES.map((c) => c.uid).join(", ")})`);
  return found;
}

// ---------------------------------------------------------------------------------------------
// Placement: native canvas size, centered on the 320x180 design screen (no scaling, integer offset)
// ---------------------------------------------------------------------------------------------

/**
 * Where the effect's native canvas lands on the 320x180 design screen.
 * "native-center" (default): canvas centered on the design screen; a 320x180 effect lands at (0,0), a
 * 220x72 HUD toast at (50,54). This keeps the HUD at its native size and on the same screen anchor its own
 * `meta.origin` uses inside its native frame; explicit {x,y} anchors are allowed for future cases.
 */
export function overlayAnchorFor(meta, anchor = "native-center") {
  const [width, height] = meta.size;
  if (width > DESIGN.width || height > DESIGN.height) throw new Error(`screen-compat: overlay ${width}x${height} exceeds the ${DESIGN.width}x${DESIGN.height} design screen`);
  if (anchor === "native-center") {
    return { x: Math.floor((DESIGN.width - width) / 2), y: Math.floor((DESIGN.height - height) / 2), rule: anchor, width, height };
  }
  if (anchor && Number.isInteger(anchor.x) && Number.isInteger(anchor.y)) {
    return { x: anchor.x, y: anchor.y, rule: "explicit", width, height };
  }
  throw new Error(`screen-compat: unknown anchor rule ${JSON.stringify(anchor)}`);
}

// ---------------------------------------------------------------------------------------------
// Colour / image helpers (DOM-free; used by the Node suite and the probe tool)
// ---------------------------------------------------------------------------------------------

const NAMED_COLORS = Object.freeze({ white: [255, 255, 255], black: [0, 0, 0], transparent: [0, 0, 0, 0] });

/** Parse the CSS colour strings the scene/effect painters use (#rgb, #rrggbb, #rrggbbaa, rgb()/rgba(), names). */
export function parseCssColor(value) {
  const text = String(value).trim().toLowerCase();
  if (text.startsWith("#")) {
    let hex = text.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((ch) => ch + ch).join("");
    if (hex.length === 6 || hex.length === 8) {
      const n = Number.parseInt(hex.slice(0, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255;
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
    }
    throw new Error(`parseCssColor: unsupported hex colour "${value}"`);
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(text);
  if (fn) {
    const parts = fn[1].split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) return [parts[0], parts[1], parts[2], Number.isFinite(parts[3]) ? Math.round(parts[3] * 255) : 255];
  }
  if (NAMED_COLORS[text]) return [...NAMED_COLORS[text]];
  throw new Error(`parseCssColor: unsupported colour "${value}"`);
}

/** Allocate an RGBA image buffer ({width, height, data}). */
export function createImage(width = DESIGN.width, height = DESIGN.height) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** Deep copy an image-like ({width, height, data}). */
export function copyImage(image) {
  return { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
}

/** FNV-1a hash of an image's RGBA bytes (determinism fingerprint). */
export function hashImage(image) {
  let h = 2166136261 >>> 0;
  const data = image.data;
  for (let i = 0; i < data.length; i += 1) {
    h ^= data[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** RGBA pixel probe of an image-like; out-of-bounds probes throw (a silently wrong probe hides bugs). */
export function probe(image, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= image.width || y >= image.height) {
    throw new Error(`probe: (${x},${y}) is outside ${image.width}x${image.height}`);
  }
  const i = (y * image.width + x) * 4;
  return { x, y, r: image.data[i], g: image.data[i + 1], b: image.data[i + 2], a: image.data[i + 3] };
}

/** How much of the scene still shows through an overlay pixel with alpha a: 1 - a/255. */
export const sceneWeightAt = (alpha) => 1 - Math.min(255, Math.max(0, alpha)) / 255;

/**
 * Rasterise the recorded fillRect stream of the official oblique scene host (samples/test/fake-ctx.mjs) into an
 * opaque 320x180 RGBA frame. This is the exact draw list the gallery scene player feeds a Canvas2D context,
 * replayed with straight-alpha source-over; the scene only uses fillRect/clearRect, so it is faithful.
 */
export function rasterizeSceneCalls(calls, options = {}) {
  const width = options.width ?? DESIGN.width;
  const height = options.height ?? DESIGN.height;
  const target = createImage(width, height);
  const data = target.data;
  for (const call of calls) {
    if (call.op === "clearRect") {
      const x0 = Math.max(0, Math.round(call.x));
      const y0 = Math.max(0, Math.round(call.y));
      const x1 = Math.min(width, x0 + Math.round(call.w));
      const y1 = Math.min(height, y0 + Math.round(call.h));
      for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 4);
      continue;
    }
    if (call.op !== "fillRect") continue;
    const [r, g, b, baseAlpha] = parseCssColor(call.color);
    const alpha = (baseAlpha / 255) * (Number.isFinite(call.alpha) ? call.alpha : 1);
    if (alpha <= 0) continue;
    const x0 = Math.max(0, Math.round(call.x));
    const y0 = Math.max(0, Math.round(call.y));
    const x1 = Math.min(width, x0 + Math.max(1, Math.round(call.w)));
    const y1 = Math.min(height, y0 + Math.max(1, Math.round(call.h)));
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * width + x) * 4;
        const dstA = data[i + 3] / 255;
        const outA = alpha + dstA * (1 - alpha);
        if (outA <= 0) continue;
        data[i] = (r * alpha + data[i] * dstA * (1 - alpha)) / outA;
        data[i + 1] = (g * alpha + data[i + 1] * dstA * (1 - alpha)) / outA;
        data[i + 2] = (b * alpha + data[i + 2] * dstA * (1 - alpha)) / outA;
        data[i + 3] = outA * 255;
      }
    }
  }
  return target;
}

// ---------------------------------------------------------------------------------------------
// Overlay player (the original module through runtime/player.js, background "none")
// ---------------------------------------------------------------------------------------------

/** Create the original overlay player on a native-size canvas with a transparent backdrop. */
export function createOverlayPlayer(caseDef, options = {}) {
  const canvas = options.canvas;
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("screen-compat: options.canvas must be a <canvas> (real or the Node test stub)");
  const player = createPlayer({ canvas, scale: 1, fps: caseDef.meta.fps ?? 30, background: OVERLAY_BACKGROUND });
  player.register(caseDef.uid, caseDef.module);
  player.play(caseDef.uid, { seed: Number.isFinite(options.seed) ? options.seed : caseDef.seed });
  return player;
}

/** Deterministic seek + render of the original overlay at `t` seconds. */
export function seekOverlay(player, t) {
  player.seek(t);
  player.render();
  return player;
}

/** The phase name of a case at time t (phase table comes from the upstream source constants). */
export function phaseAt(caseDef, t) {
  const time = Number.isFinite(t) ? t : 0;
  for (const phase of caseDef.phases) if (time >= phase.from && time < phase.to) return phase.name;
  return caseDef.phases[caseDef.phases.length - 1].name;
}

// ---------------------------------------------------------------------------------------------
// Alpha / composite analysis
// ---------------------------------------------------------------------------------------------

/** opaque (a >= 250) / translucent (8 < a < 250) / transparent (a <= 8) pixel counts + ratios. */
export function analyzeAlpha(image) {
  const total = image.width * image.height;
  let opaque = 0;
  let translucent = 0;
  const data = image.data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] >= 250) opaque += 1;
    else if (data[i] > 8) translucent += 1;
  }
  const transparent = total - opaque - translucent;
  return { width: image.width, height: image.height, total, opaque, translucent, transparent, opaqueRatio: opaque / total, translucentRatio: translucent / total, transparentRatio: transparent / total };
}

/**
 * Place the native overlay frame onto the 320x180 design screen (native size, integer anchor). Pixels outside
 * the overlay rect stay alpha 0 so the scene shows through exactly there.
 */
export function placeOverlay(overlay, meta, anchor = "native-center") {
  const placement = overlayAnchorFor(meta, anchor);
  const placed = createImage(DESIGN.width, DESIGN.height);
  for (let y = 0; y < placement.height; y += 1) {
    const dy = placement.y + y;
    if (dy < 0 || dy >= DESIGN.height) continue;
    for (let x = 0; x < placement.width; x += 1) {
      const dx = placement.x + x;
      if (dx < 0 || dx >= DESIGN.width) continue;
      const src = (y * overlay.width + x) * 4;
      const dst = (dy * DESIGN.width + dx) * 4;
      placed.data[dst] = overlay.data[src];
      placed.data[dst + 1] = overlay.data[src + 1];
      placed.data[dst + 2] = overlay.data[src + 2];
      placed.data[dst + 3] = overlay.data[src + 3];
    }
  }
  return { image: placed, placement };
}

/** Composite the placed transparent overlay over the opaque scene frame (straight-alpha source-over). */
export function compositeOverScene(scene, placed, out = null) {
  const target = out ?? createImage(DESIGN.width, DESIGN.height);
  const s = scene.data;
  const o = placed.data;
  const d = target.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = o[i + 3] / 255;
    const ia = 1 - a;
    d[i] = o[i] * a + s[i] * ia;
    d[i + 1] = o[i + 1] * a + s[i + 1] * ia;
    d[i + 2] = o[i + 2] * a + s[i + 2] * ia;
    d[i + 3] = 255;
  }
  return target;
}

/**
 * Composite statistics over the whole 320x180 frame:
 *   hidden        placed alpha >= 250 (the scene is fully hidden by the effect)
 *   partial       8 < alpha < 250 (scene shows through at 1-alpha, e.g. light/gap pixels)
 *   sceneVisible  alpha <= 8 and the composited pixel is byte-identical to the scene (empty area)
 *   exactScene    alpha == 0 and byte-identical (untouched)
 */
export function analyzeComposite(scene, placed, composited) {
  const total = DESIGN.width * DESIGN.height;
  let hidden = 0;
  let partial = 0;
  let sceneVisible = 0;
  let exactScene = 0;
  const s = scene.data;
  const o = placed.data;
  const c = composited.data;
  for (let i = 0; i < c.length; i += 4) {
    const alpha = o[i + 3];
    const same = c[i] === s[i] && c[i + 1] === s[i + 1] && c[i + 2] === s[i + 2];
    if (alpha >= 250) hidden += 1;
    else if (alpha > 8) partial += 1;
    else {
      // alpha <= 8: the scene effectively shows through (a <= 8 residual light is not visible).
      sceneVisible += 1;
      if (alpha === 0 && same) exactScene += 1;
    }
  }
  return {
    total,
    hidden,
    partial,
    sceneVisible,
    exactScene,
    hiddenRatio: hidden / total,
    partialRatio: partial / total,
    sceneVisibleRatio: sceneVisible / total,
    exactSceneRatio: exactScene / total,
  };
}

/**
 * Full per-time evidence bundle for one case: original overlay frame + native placement + composited frame +
 * coverage stats. Pure helper shared by the acceptance test and the probe tool (the caller owns the player).
 */
export function compositeFrame(scene, overlay, caseDef, options = {}) {
  const placed = placeOverlay(overlay, caseDef.meta, caseDef.anchor);
  const composited = compositeOverScene(scene, placed.image, options.out);
  return {
    overlay,
    placed: placed.image,
    placement: placed.placement,
    composited,
    alpha: analyzeAlpha(overlay),
    stats: analyzeComposite(scene, placed.image, composited),
    hash: hashImage(overlay),
  };
}

// ---------------------------------------------------------------------------------------------
// Compatibility record (for the acceptance doc)
// ---------------------------------------------------------------------------------------------

/** Keep-UID compatibility record for one case (upstream UID kept, no new gallery UID, provenance + timings). */
export function compatibilityRecordFor(caseDef) {
  const meta = caseDef.meta;
  return {
    upstreamUid: caseDef.uid,
    galleryUid: caseDef.uid,
    newGalleryUid: null,
    keepExistingGalleryEntry: true,
    reuseMode: REUSE_MODE,
    reuseModeDetail:
      "The vendored original screen-space effect is played unchanged through runtime/player.js with background \"none\"; its transparent frame is centered on the fixed-camera 320x180 oblique scene (official scene host frame) and composited source-over. No oblique sample, no new gallery UID, no re-authoring.",
    group: caseDef.group,
    vendorPath: caseDef.vendorPath,
    referencePath: caseDef.referencePath,
    background: OVERLAY_BACKGROUND,
    overlaySize: [...meta.size],
    overlayOrigin: [...meta.origin],
    anchor: overlayAnchorFor(meta, caseDef.anchor),
    duration: meta.duration,
    loop: meta.loop === true,
    fps: meta.fps,
    bg: meta.bg,
    timings: caseDef.timings,
    phases: caseDef.phases.map((phase) => ({ ...phase })),
    keyTimes: caseDef.keyTimes.map((entry) => ({ ...entry })),
    sourceConstants: caseDef.sourceConstants.map((entry) => ({ ...entry })),
    ...caseDef.record,
  };
}

export default SCREEN_COMPAT_CASES;