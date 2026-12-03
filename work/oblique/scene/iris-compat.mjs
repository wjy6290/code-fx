// iris-compat.mjs — screen-compatible reuse of the ORIGINAL pixelfx transitions/iris over the real oblique scene.
//
// What this is (and is not):
//   * the upstream effect is `pixelfx:transitions/iris` — a screen-space transition that inks everything outside a
//     shrinking iris hole and uncovers it again while popping open. It is NOT re-authored as an oblique sample;
//     there is no new gallery UID and the gallery keeps its existing `pixelfx:transitions/iris` entry;
//   * instead, the ORIGINAL vendored module (byte-identical to the pinned upstream commit) is played through
//     runtime/player.js with `background: "none"`, so the iris hole is transparent, and that transparent frame is
//     composited source-over on top of a real oblique sample rendered by work/oblique/scene
//     (createObliqueScene/createScenePlayer). Ink hides the scene, the hole (and its warm spotlight light) shows it;
//   * this module is shared by the playable page (iris-compat.html) and the Node acceptance test: the pure helpers
//     (phase/timing, overlay analysis, compositing) are exactly the ones the browser uses.
//
// Upstream meta (read from the vendored module itself; the local constants mirror upstream's own source line
// `const D = meta.duration, CLOSE = 0.62, SNAP = 0.9, SHUT = 0.99, POP = 1.2, OPEN = 1.75, RS = 24, RW = 5, GLO = 16`):
//   size 320x180 · origin [0,0] · duration 2.2 s · loop false · fps 30 · bg "sky" · default focus [160,100]
//   phases:  0      .. 0.62  close   (hole shrinks from R0 to the small held radius RS)
//            0.62   .. 0.9   hold    (hole held at RS, breathing on the spotlight, rim twinkles)
//            0.9    .. 0.99  snap    (hole snaps shut)
//            0.99   .. 1.2   shut    (fully opaque ink screen, a glint lingers at the heart)
//            1.2    .. 1.75  open    (flash + rim races outward, uncovering the scene)
//            1.75   .. 2.2   clear   (nothing left; the effect is over)
//
// Compositing note: runtime/player.js composites the effect's opaque colour buffer and its additive light buffer
// into one RGBA ImageData. Over transparency, light-only pixels keep a partial alpha (a warm spotlight tint), so
// the hole shows the scene underneath at `1 - alpha` weight; opaque ink pixels hide it completely. That is exactly
// what `compositeIrisOverScene` below reproduces (source-over), in the browser and in the Node test.

import { createPlayer } from "../../../runtime/player.js";
import * as irisModule from "../samples/vendor/pixelfx/src/fx/transitions/iris.js";

// ---- identity / provenance ----------------------------------------------------------------------

/** Upstream registry UID — kept as-is; this compat harness adds NO gallery UID. */
export const IRIS_UID = "pixelfx:transitions/iris";
/** Vendored, byte-identical original effect module used by the overlay player. */
export const IRIS_VENDOR_PATH = "work/oblique/samples/vendor/pixelfx/src/fx/transitions/iris.js";
/** Local checkout of record of the same upstream commit (gitignored, recreated by `node tools/setup.mjs`). */
export const IRIS_REFERENCE_PATH = "references/pixelfx/src/fx/transitions/iris.js";
export const OBLIQUE_SAMPLES_INDEX = "work/oblique/samples/index.mjs";
export const OBLIQUE_SCENE_ENTRY = "work/oblique/scene/index.mjs";
export const RUNTIME_PLAYER = "runtime/player.js";

export const IRIS_META = irisModule.meta;

export const DESIGN = Object.freeze({ width: 320, height: 180 });

// ---- timing (mirrors the upstream constants; the fixture meta is the source of duration/size/focus) ----

export const IRIS_TIMINGS = Object.freeze({
  duration: irisModule.meta.duration, // 2.2 s
  close: 0.62, // hole reaches the small held radius
  snap: 0.9, // hole starts snapping shut
  shut: 0.99, // fully opaque from here ...
  pop: 1.2, // ... to here, then the flash pops it open
  open: 1.75, // hole fully open again
  rimRadius: 24, // RS: the held hole radius
  rimWidth: 5, // RW: the rim band width
  glow: 16, // GLO: inner light falloff
  focus: Object.freeze([...irisModule.meta.options.focus]), // [160, 100]
  background: "none", // runtime/player.js backdrop: transparent hole
  fps: irisModule.meta.fps,
});

const CLOSE = IRIS_TIMINGS.close;
const SNAP = IRIS_TIMINGS.snap;
const SHUT = IRIS_TIMINGS.shut;
const POP = IRIS_TIMINGS.pop;
const OPEN = IRIS_TIMINGS.open;
const RS = IRIS_TIMINGS.rimRadius;
const RW = IRIS_TIMINGS.rimWidth;
const [FOCUS_X, FOCUS_Y] = IRIS_TIMINGS.focus;

const EASE = {
  inCubic: (t) => t * t * t,
  outQuart: (t) => 1 - Math.pow(1 - t, 4),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

/** The hole radius over time — same formula as the upstream source (used for phase evidence/probes). */
export function irisRadiusAt(t) {
  const time = clamp(Number.isFinite(t) ? t : 0, 0, IRIS_TIMINGS.duration);
  if (time < CLOSE) return RS + (R0 - RS) * (1 - EASE.inOutCubic(time / CLOSE));
  if (time < SNAP) return RS + Math.sin((time - CLOSE) * 22) * 0.8 * (1 - (time - CLOSE) / (SNAP - CLOSE));
  if (time < SHUT) return RS * (1 - EASE.inCubic((time - SNAP) / (SHUT - SNAP)));
  if (time < POP) return 0;
  return R0 * EASE.outQuart(clamp((time - POP) / (OPEN - POP)));
}

/** Radius at which the iris starts (covers the whole screen + rim), for reference in the record/probes. */
const R0 = Math.max(...[[0, 0], [DESIGN.width, 0], [0, DESIGN.height], [DESIGN.width, DESIGN.height]].map(([x, y]) => Math.hypot(x - FOCUS_X, y - FOCUS_Y))) + RW + 2;

/**
 * Coarse overlay phase used by the page state and the acceptance test:
 *   "open" (hole open, closing), "holding" (small hole held / snapping), "closed" (fully opaque ink),
 *   "reopening" (popped open, uncovering), then "open" again once the effect has finished.
 */
export function irisPhaseAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time < CLOSE) return "open";
  if (time < SHUT) return "holding";
  if (time < POP) return "closed";
  if (time < OPEN) return "reopening";
  return "open";
}

/** Finer beat name for the page's timeline label. */
export function irisBeatAt(t) {
  const time = Number.isFinite(t) ? t : 0;
  if (time <= 0.001) return "start";
  if (time < CLOSE) return "closing";
  if (time < SNAP) return "holding";
  if (time < SHUT) return "snapping";
  if (time < POP) return "closed";
  if (time < OPEN) return "reopening";
  return "finished";
}

/** Colour helpers (the overlay ink is the effect's own `options.color`). */
function parseHex(hex) {
  let h = String(hex).replace("#", "").trim();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = Number.parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const INK = Object.freeze(parseHex(IRIS_META.options.color)); // "#0b0a10"

// ---- overlay analysis / compositing (pure, shared by the browser page and the Node test) ----------

/** Probe a pixel of an RGBA image-like {data,width,height}. */
export function probeOverlay(image, x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  const i = (py * image.width + px) * 4;
  return {
    x: px,
    y: py,
    r: image.data[i],
    g: image.data[i + 1],
    b: image.data[i + 2],
    alpha: image.data[i + 3],
    opaque: image.data[i + 3] >= 250,
    transparent: image.data[i + 3] <= 8,
  };
}

/**
 * Coverage of one composited iris overlay frame (RGBA ImageData at 320x180):
 * opaque (alpha >= 250, "ink"), translucent (light/motion only), transparent (nothing drawn).
 * `probes` are fixed points used by the page state and the acceptance test: the focus centre (the hole's heart)
 * and four outside points (edges/corners that must be inked while the iris holds).
 */
export function analyzeOverlay(image) {
  const { width, height, data } = image;
  const total = width * height;
  let opaque = 0;
  let translucent = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a >= 250) opaque += 1;
    else if (a > 8) translucent += 1;
  }
  const transparent = total - opaque - translucent;
  const probes = {
    center: probeOverlay(image, FOCUS_X, FOCUS_Y),
    outsideTopLeft: probeOverlay(image, 8, 8),
    outsideTopRight: probeOverlay(image, width - 9, 8),
    outsideBottomLeft: probeOverlay(image, 8, height - 9),
    outsideBottomRight: probeOverlay(image, width - 9, height - 9),
    edgeTop: probeOverlay(image, width >> 1, 5),
  };
  return {
    width,
    height,
    total,
    opaque,
    translucent,
    transparent,
    opaqueRatio: opaque / total,
    translucentRatio: translucent / total,
    transparentRatio: transparent / total,
    probes,
  };
}

/**
 * Composite the transparent iris overlay over an opaque scene frame (source-over), exactly as the page's canvas
 * draw does:  out = overlay.rgb * a + scene.rgb * (1 - a), out.a = 255.
 * Both inputs are RGBA image-likes at the same 320x180 design size; `out` may be reused.
 */
export function compositeIrisOverScene(scene, overlay, out = null) {
  const width = overlay.width;
  const height = overlay.height;
  const target = out ?? { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const s = scene.data;
  const o = overlay.data;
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

/** True if an RGBA pixel is the effect's opaque ink colour (the closed-screen colour). */
export function isInkPixel(pixel) {
  return pixel.opaque && pixel.r === INK[0] && pixel.g === INK[1] && pixel.b === INK[2];
}

/** How much of the scene a composited pixel still shows: `1 - overlayAlpha/255`, clamped to [0,1]. */
export const sceneWeightAt = (overlayAlpha) => 1 - Math.min(255, Math.max(0, overlayAlpha)) / 255;

// ---- overlay player (the original effect through runtime/player.js) ------------------------------

/**
 * Create the original iris overlay player on a 320x180 canvas with `background: "none"` (transparent hole).
 * Shared by the browser compat entry and the Node acceptance test.
 */
export function createOverlayPlayer({ canvas, seed = 1, scale = 1 } = {}) {
  const player = createPlayer({ canvas, scale, fps: IRIS_TIMINGS.fps, background: IRIS_TIMINGS.background });
  player.register(IRIS_UID, irisModule);
  player.play(IRIS_UID, { seed });
  return player;
}

/** Deterministic seek + render of the original overlay at `t` seconds. */
export function renderOverlayFrame(player, t) {
  player.seek(t);
  player.render();
  return player;
}

// ---- scene sample selection ---------------------------------------------------------------------

/**
 * Pick the real oblique sample to show under the iris: the requested id when the samples index has it, else the
 * first registered sample. Returns { sample, requestedId, fallback }.
 */
export function pickSceneSample(requestedId, registry) {
  const samples = Array.isArray(registry) ? registry : registry?.samples ?? [];
  if (!samples.length) throw new Error("iris-compat: oblique samples index exposed no samples");
  if (!requestedId) return { sample: samples[0], requestedId: null, fallback: false };
  const found = samples.find((sample) => sample.id === requestedId);
  return { sample: found ?? samples[0], requestedId, fallback: !found };
}

// ---- playback timeline --------------------------------------------------------------------------

/**
 * Master loop length: a whole number of iris cycles that is at least the scene sample's duration, so the iris
 * overlay loops seamlessly at the shared-timeline wrap. Scene time wraps at its own duration.
 */
export function masterDurationFor(sceneDuration) {
  const iris = IRIS_TIMINGS.duration;
  return iris * Math.max(1, Math.ceil(Math.max(0.001, sceneDuration) / iris));
}

// ---- compatibility record (for the acceptance doc) ----------------------------------------------

export const IRIS_COMPATIBILITY_RECORD = Object.freeze({
  upstreamUid: IRIS_UID,
  galleryUid: IRIS_UID,
  newGalleryUid: null,
  keepExistingGalleryEntry: true,
  reuseMode: "original screen-space effect composited over the real oblique scene",
  reuseModeDetail:
    "The vendored original transitions/iris is played unchanged through runtime/player.js with background \"none\"; its transparent iris hole is composited source-over on top of a live work/oblique/scene sample. No oblique sample, no new gallery UID, no re-authoring of the effect.",
  overlayModule: "original pixelfx transitions/iris (vendored, byte-identical to upstream 5294518c)",
  vendorPath: IRIS_VENDOR_PATH,
  referencePath: IRIS_REFERENCE_PATH,
  sceneEntry: `${OBLIQUE_SCENE_ENTRY} createObliqueScene/createScenePlayer`,
  samplesIndex: OBLIQUE_SAMPLES_INDEX,
  runtimePlayer: RUNTIME_PLAYER,
  background: IRIS_TIMINGS.background,
  overlaySize: [DESIGN.width, DESIGN.height],
  timings: IRIS_TIMINGS,
  meta: {
    name: IRIS_META.name,
    size: IRIS_META.size,
    origin: IRIS_META.origin,
    duration: IRIS_META.duration,
    loop: IRIS_META.loop,
    fps: IRIS_META.fps,
    bg: IRIS_META.bg,
    focus: [...IRIS_META.options.focus],
  },
  compositing:
    "source-over: opaque ink hides the scene, the transparent iris hole shows it (spotlight light keeps a partial alpha, so the scene shows through at 1-alpha weight)",
});

// ---- browser entry ------------------------------------------------------------------------------

function wrapTime(t, duration) {
  const value = Number.isFinite(t) ? t : 0;
  return ((value % duration) + duration) % duration;
}

/**
 * Boot the playable compat harness in a browser:
 *   - real oblique sample from ../samples/index.mjs rendered by createObliqueScene/createScenePlayer onto an
 *     offscreen 320x180 scene canvas;
 *   - original iris overlay rendered by runtime/player.js (background "none") onto an offscreen 320x180 canvas;
 *   - both composited source-over onto the visible 320x180 design canvas (CSS-upscaled with nearest neighbour);
 *   - every frame, state (scene sample, t, overlay phase, overlay coverage, pixel probes) is published as a
 *     JSON-serialisable object on window.__IRIS_COMPAT__.
 *
 * @param {{canvas:HTMLCanvasElement, sampleId?:string, seed?:number, irisSeed?:number, facing?:{x:number,y:number}, t?:number, scale?:number}} options
 */
export async function createIrisCompat(options = {}) {
  const canvas = options.canvas;
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("createIrisCompat: options.canvas must be a <canvas>");
  const visibleCtx = canvas.getContext("2d");
  if (!visibleCtx) throw new Error("createIrisCompat: could not get a 2d context");
  if (typeof document === "undefined") throw new Error("createIrisCompat: browser document is required (use the pure helpers in Node)");

  canvas.width = DESIGN.width;
  canvas.height = DESIGN.height;
  const scale = Math.max(1, Math.min(4, Math.floor(options.scale ?? 2)));
  if (canvas.style) {
    canvas.style.width = `${DESIGN.width * scale}px`;
    canvas.style.height = `${DESIGN.height * scale}px`;
    canvas.style.imageRendering = "pixelated";
  }

  const sceneModule = await import(new URL("./index.mjs", import.meta.url).href);
  const registry = await import(new URL("../samples/index.mjs", import.meta.url).href);
  const picked = pickSceneSample(options.sampleId, registry.samples);

  // 1) the real oblique scene, rendered by the gallery scene host onto its own 320x180 canvas
  const sceneCanvas = document.createElement("canvas");
  const sceneApi = sceneModule.createObliqueScene({ samples: registry.samples });
  const scenePlayer = sceneModule.createScenePlayer({
    canvas: sceneCanvas,
    scene: sceneApi.scene,
    samples: registry.samples,
    sampleId: picked.sample.id,
    seed: Number.isFinite(options.seed) ? options.seed : 1,
    facing: options.facing,
    scale: 1,
  });

  // 2) the original iris overlay, transparent hole, on its own 320x180 canvas
  const overlayCanvas = document.createElement("canvas");
  const overlayPlayer = createOverlayPlayer({ canvas: overlayCanvas, seed: Number.isFinite(options.irisSeed) ? options.irisSeed : 1 });

  const sceneCtx = sceneCanvas.getContext("2d");
  const overlayCtx = overlayCanvas.getContext("2d");
  const composite = { width: DESIGN.width, height: DESIGN.height, data: new Uint8ClampedArray(DESIGN.width * DESIGN.height * 4) };
  const timeline = Object.freeze({
    duration: masterDurationFor(picked.sample.duration),
    sceneDuration: picked.sample.duration,
    overlayDuration: IRIS_TIMINGS.duration,
  });

  const sceneSample = Object.freeze({
    id: picked.sample.id,
    name: picked.sample.name,
    referenceEffectId: picked.sample.referenceEffectId,
    duration: picked.sample.duration,
    loop: picked.sample.loop === true,
  });

  let masterT = wrapTime(options.t ?? 0, timeline.duration);
  let frames = 0;
  let lastState = null;

  function frame(t = masterT) {
    masterT = wrapTime(t, timeline.duration);
    const sceneT = wrapTime(masterT, timeline.sceneDuration);
    const overlayT = wrapTime(masterT, IRIS_TIMINGS.duration);

    scenePlayer.render(sceneT);
    renderOverlayFrame(overlayPlayer, overlayT);

    const sceneImage = sceneCtx.getImageData(0, 0, DESIGN.width, DESIGN.height);
    const overlayImage = overlayCtx.getImageData(0, 0, DESIGN.width, DESIGN.height);
    const overlay = analyzeOverlay(overlayImage);
    compositeIrisOverScene(sceneImage, overlayImage, composite);
    visibleCtx.putImageData(new ImageData(new Uint8ClampedArray(composite.data), DESIGN.width, DESIGN.height), 0, 0);

    const center = overlay.probes.center;
    const outside = overlay.probes.outsideTopLeft;
    const state = {
      schemaVersion: 1,
      kind: "iris-compat",
      ready: true,
      frames: ++frames,
      design: { ...DESIGN },
      scale,
      timeline: { ...timeline },
      t: masterT,
      sceneT,
      overlayT,
      sceneSample: { ...sceneSample },
      chosenSample: { requestedId: picked.requestedId, fallback: picked.fallback },
      overlay: {
        uid: IRIS_UID,
        vendorPath: IRIS_VENDOR_PATH,
        background: IRIS_TIMINGS.background,
        phase: irisPhaseAt(overlayT),
        beat: irisBeatAt(overlayT),
        radiusPx: irisRadiusAt(overlayT),
        timings: { ...IRIS_TIMINGS },
        coverage: {
          opaque: overlay.opaque,
          translucent: overlay.translucent,
          transparent: overlay.transparent,
          total: overlay.total,
          opaqueRatio: overlay.opaqueRatio,
          transparentRatio: overlay.transparentRatio,
        },
        probes: {
          center,
          outsideTopLeft: outside,
          outsideBottomRight: overlay.probes.outsideBottomRight,
        },
      },
      composite: {
        centerSceneWeight: sceneWeightAt(center.alpha),
        centerShowsScene: center.alpha < 250,
        outsideHidden: outside.alpha >= 250,
        outsideSceneWeight: sceneWeightAt(outside.alpha),
      },
      compatibility: {
        upstreamUid: IRIS_UID,
        newGalleryUid: null,
        reuseMode: IRIS_COMPATIBILITY_RECORD.reuseMode,
        galleryUid: IRIS_UID,
      },
    };
    lastState = state;
    if (typeof window !== "undefined") window.__IRIS_COMPAT__ = state;
    return state;
  }

  const api = {
    canvas,
    sceneCanvas,
    overlayCanvas,
    scenePlayer,
    overlayPlayer,
    sceneSample,
    timeline,
    design: DESIGN,
    compatibilityRecord: IRIS_COMPATIBILITY_RECORD,
    get t() {
      return masterT;
    },
    get state() {
      return lastState ?? frame(masterT);
    },
    render: (t) => frame(t),
    advance(dt) {
      return frame(masterT + (Number.isFinite(dt) ? dt : 0));
    },
    dispose() {
      try {
        overlayPlayer.stop();
      } catch {
        /* already stopped */
      }
    },
  };

  frame(masterT);
  return api;
}

export default createIrisCompat;