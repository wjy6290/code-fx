// Acceptance suite for the iris screen-compat harness:
// the ORIGINAL pixelfx:transitions/iris (vendored, unchanged) played through runtime/player.js with
// background "none", composited over a real oblique scene — original UID kept, no new gallery UID.
//
//   node work/oblique/scene/test/iris-compat.test.mjs
//
// The overlay frames are the real original effect composited into a 320x180 ImageData stub (dom-stub.mjs), and
// the compositing itself is the same pure `compositeIrisOverScene` the playable page uses:
//   t=0           hole open wide (outside coverage 0 / tiny, centre transparent)
//   t=0.5         closing (outside painted opaque ink, centre inside the iris not inked -> scene visible)
//   t in [0.99,1.2) full-screen 100% opaque ink (SHUT..POP)
//   t=1.5         reopening (centre transparent again)
// The exported `compatibilityRecord` (printed as one JSON line when the file is run directly) carries the
// upstream UID, vendor path, timings and the measured pixel evidence for the acceptance doc.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as compat from "../iris-compat.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "../../samples/test/dom-stub.mjs";
import { createHarness, nowMs } from "../../samples/test/harness.mjs";

export const title = "iris screen-compat: original transitions/iris over a real oblique scene (no new UID)";

const T0 = 0;
const T_CLOSING = 0.5;
const T_CLOSED = 1.05; // inside SHUT..POP
const T_REOPEN = 1.5;
const DESIGN_W = 320;
const DESIGN_H = 180;
const INK = [11, 10, 16]; // the effect's own options.color #0b0a10

const nearest = (image, x, y) => compat.probeOverlay(image, x, y);
const at = (image, x, y) => {
  const i = (y * DESIGN_W + x) * 4;
  return [image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]];
};

function snapshot(image) {
  return { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) };
}

function isInk(rgb) {
  return rgb[0] === INK[0] && rgb[1] === INK[1] && rgb[2] === INK[2];
}

/** A fake scene frame: an opaque, non-ink gradient pattern. The scene canvas in the page is the same shape. */
function fakeScene() {
  const data = new Uint8ClampedArray(DESIGN_W * DESIGN_H * 4);
  for (let y = 0; y < DESIGN_H; y += 1) {
    for (let x = 0; x < DESIGN_W; x += 1) {
      const i = (y * DESIGN_W + x) * 4;
      data[i] = (x * 5 + 17) & 255;
      data[i + 1] = (y * 7 + 31) & 255;
      data[i + 2] = ((x + y) * 3 + 53) & 255;
      data[i + 3] = 255;
    }
  }
  return { width: DESIGN_W, height: DESIGN_H, data };
}

/** Count pixels of a composited frame that show the scene (hole) / hide it (opaque ink). */
function compositeStats(scene, overlay, composited) {
  const total = composited.data.length / 4;
  let exactScene = 0; // alpha 0 and the output is byte-identical to the scene
  let sceneVisible = 0; // alpha <= 8: the scene still shows through (rim light is <= 3% opacity)
  let opaque = 0; // alpha >= 250: the scene is hidden
  let ink = 0; // opaque and the composited pixel is the effect's ink colour
  for (let i = 0; i < composited.data.length; i += 4) {
    const alpha = overlay.data[i + 3];
    const same =
      composited.data[i] === scene.data[i] &&
      composited.data[i + 1] === scene.data[i + 1] &&
      composited.data[i + 2] === scene.data[i + 2];
    if (alpha === 0 && same) exactScene += 1;
    if (alpha <= 8) sceneVisible += 1;
    if (alpha >= 250) {
      opaque += 1;
      if (isInk([composited.data[i], composited.data[i + 1], composited.data[i + 2]])) ink += 1;
    }
  }
  return { exactScene, sceneVisible, opaque, ink, total };
}

/** The compatibility record exported for the acceptance doc; pixel evidence is filled by run(). */
export const compatibilityRecord = {
  ...compat.IRIS_COMPATIBILITY_RECORD,
  pixelEvidence: null,
};

export async function run(h) {
  const startedAt = nowMs();

  // ---- identity / provenance: original UID kept, no new gallery UID ----------------------------
  h.check(compat.IRIS_UID === "pixelfx:transitions/iris", `upstream UID kept exactly: ${compat.IRIS_UID}`);
  h.check(compat.IRIS_COMPATIBILITY_RECORD.upstreamUid === "pixelfx:transitions/iris", "compatibility record names upstream UID pixelfx:transitions/iris");
  h.check(compat.IRIS_COMPATIBILITY_RECORD.galleryUid === "pixelfx:transitions/iris", "gallery keeps the existing pixelfx:transitions/iris entry");
  h.check(compat.IRIS_COMPATIBILITY_RECORD.newGalleryUid === null, "NO new gallery UID is introduced");
  h.check(
    compat.IRIS_COMPATIBILITY_RECORD.reuseMode === "original screen-space effect composited over the real oblique scene",
    `reuse mode: ${compat.IRIS_COMPATIBILITY_RECORD.reuseMode}`,
  );
  h.check(compat.IRIS_COMPATIBILITY_RECORD.vendorPath === "work/oblique/samples/vendor/pixelfx/src/fx/transitions/iris.js", "compatibility record names the vendored original path");
  h.check(compat.IRIS_COMPATIBILITY_RECORD.background === "none", "overlay is played with background:none (transparent iris hole)");
  const timings = compat.IRIS_TIMINGS;
  h.check(
    timings.duration === 2.2 && timings.close === 0.62 && timings.snap === 0.9 && timings.shut === 0.99 && timings.pop === 1.2 && timings.open === 1.75,
    `upstream timings documented: duration ${timings.duration}, CLOSE ${timings.close}, SNAP ${timings.snap}, SHUT ${timings.shut}, POP ${timings.pop}, OPEN ${timings.open}`,
  );
  h.check(timings.focus[0] === 160 && timings.focus[1] === 100 && timings.rimRadius === 24 && timings.rimWidth === 5 && timings.glow === 16, "focus [160,100], RS 24, RW 5, GLO 16 documented");
  h.check(compat.IRIS_META.name === "Iris" && compat.IRIS_META.duration === 2.2 && compat.IRIS_META.loop === false, `vendored original meta read: ${compat.IRIS_META.name} / ${compat.IRIS_META.duration}s / loop ${compat.IRIS_META.loop}`);
  h.check(compat.IRIS_META.size[0] === 320 && compat.IRIS_META.size[1] === 180 && compat.IRIS_META.bg === "sky", `original design 320x180, bg sky (${compat.IRIS_META.size.join("x")})`);

  // ---- vendored file identity (compare with the upstream checkout of record when present) -------
  const root = new URL("../../../../", import.meta.url);
  let vendoredBytes = null;
  let referenceMatch = null;
  try {
    const vendored = readFileSync(new URL(compat.IRIS_VENDOR_PATH, root));
    vendoredBytes = vendored.length;
    h.check(vendored.length > 1000, `vendored transitions/iris exists (${vendored.length} bytes: ${fileURLToPath(new URL(compat.IRIS_VENDOR_PATH, root))})`);
    try {
      const reference = readFileSync(new URL(compat.IRIS_REFERENCE_PATH, root));
      referenceMatch = Buffer.compare(vendored, reference) === 0;
      h.check(referenceMatch, `vendored iris is byte-identical to the upstream checkout copy (${reference.length} bytes)`);
    } catch {
      referenceMatch = "reference-checkout-absent";
      h.check(true, "upstream reference checkout absent; vendored module meta/behaviour checks stand in (checked below)");
    }
  } catch (error) {
    h.fail(`vendored transitions/iris is missing or unreadable: ${error.message}`);
  }

  // ---- render the ORIGINAL effect frames into a 320x180 ImageData stub -------------------------
  const dom = installDomStub();
  let frames = null;
  try {
    const canvas = createFakeCanvas();
    const player = compat.createOverlayPlayer({ canvas, seed: 1 });
    h.check(!!player && canvas.width === DESIGN_W && canvas.height === DESIGN_H, `overlay player renders at 320x180 through runtime/player.js (canvas ${canvas.width}x${canvas.height})`);
    const render = (t) => {
      compat.renderOverlayFrame(player, t);
      const image = lastCompositedImage(canvas);
      if (!image || image.width !== DESIGN_W || image.height !== DESIGN_H) throw new Error(`overlay frame at t=${t} is not 320x180`);
      return snapshot(image);
    };
    frames = {
      t0: render(T0),
      closing: render(T_CLOSING),
      closed: render(T_CLOSED),
      reopening: render(T_REOPEN),
      t06: render(0.62),
      t09: render(0.9),
      t119: render(1.19),
      t20: render(1.9),
    };
    // determinism: seeking the original effect to the same t twice gives the same pixels
    const again = render(T_CLOSING);
    h.check(hashBuffer(again.data) === hashBuffer(frames.closing.data), "original overlay frames are deterministic across seeks (t=0.5s hash stable)");

    // ---- per-phase frame assertions (the original effect's own pixels) ------------------------
    const a0 = compat.analyzeOverlay(frames.t0);
    h.check(a0.opaque === 0, `t=0s hole open: outside coverage 0 opaque px (${a0.translucent} translucent rim-light px only)`);
    h.check(a0.translucent / a0.total < 0.01, `t=0s hole open: painted coverage is tiny (${(a0.translucentRatio * 100).toFixed(3)}%)`);
    h.check(nearest(frames.t0, timings.focus[0], timings.focus[1]).alpha === 0, "t=0s centre of the iris is fully transparent");
    h.check(
      ["outsideTopLeft", "outsideTopRight", "outsideBottomLeft", "outsideBottomRight"].every((probe) => a0.probes[probe].alpha <= 8),
      "t=0s all four outside probes are transparent (the whole scene shows through)",
    );

    const a05 = compat.analyzeOverlay(frames.closing);
    const outside05 = nearest(frames.closing, 8, 8);
    h.check(outside05.alpha === 255 && isInk([outside05.r, outside05.g, outside05.b]), `t=0.5s closing: outside painted opaque ink rgb(${outside05.r},${outside05.g},${outside05.b})`);
    h.check(a05.opaqueRatio > 0.9, `t=0.5s closing: ${(a05.opaqueRatio * 100).toFixed(1)}% of the screen is opaque ink`);
    const center05 = nearest(frames.closing, timings.focus[0], timings.focus[1]);
    h.check(center05.alpha > 0 && center05.alpha < 200, `t=0.5s closing: centre inside the iris is NOT inked (alpha ${center05.alpha}/255 = spotlight light only)`);
    h.check(!isInk([center05.r, center05.g, center05.b]), `t=0.5s closing: centre is the warm spotlight (${center05.r},${center05.g},${center05.b}), not ink`);
    h.check(compat.sceneWeightAt(center05.alpha) > 0.2, `t=0.5s closing: the scene still shows through the iris hole at ${(compat.sceneWeightAt(center05.alpha) * 100).toFixed(0)}% weight`);

    const aClosed = compat.analyzeOverlay(frames.closed);
    h.check(aClosed.opaque === aClosed.total, `t=${T_CLOSED}s (SHUT..POP): full-screen coverage 100% opaque (${aClosed.opaque}/${aClosed.total} px)`);
    h.check(
      ["center", "outsideTopLeft", "outsideTopRight", "outsideBottomLeft", "outsideBottomRight"].every((probe) => aClosed.probes[probe].alpha === 255),
      "t in [SHUT,POP): centre and corners are all alpha 255 (nothing of the scene is visible)",
    );
    const closedCorner = nearest(frames.closed, 8, 8);
    h.check(isInk([closedCorner.r, closedCorner.g, closedCorner.b]), "t in [SHUT,POP): the screen is the effect's ink colour");
    h.check(compat.analyzeOverlay(frames.t119).opaque === aClosed.total, "t=1.19s (just before POP) is still 100% opaque (hold ends exactly at POP)");

    const a15 = compat.analyzeOverlay(frames.reopening);
    const center15 = nearest(frames.reopening, timings.focus[0], timings.focus[1]);
    h.check(center15.alpha <= 32, `t=1.5s reopening: centre transparent again (alpha ${center15.alpha}/255)`);
    h.check(a15.opaqueRatio < 0.1, `t=1.5s reopening: only ${(a15.opaqueRatio * 100).toFixed(2)}% opaque left (the hole has raced out)`);
    h.check(compat.sceneWeightAt(center15.alpha) > 0.85, `t=1.5s reopening: scene shows through at ${(compat.sceneWeightAt(center15.alpha) * 100).toFixed(0)}% weight`);
    const a20 = compat.analyzeOverlay(frames.t20);
    h.check(a20.opaque === 0 && a20.probes.center.alpha <= 8, "t=1.9s: effect finished, overlay fully transparent again");

    // ---- radius / phase timeline evidence ----------------------------------------------------
    const cornerMax = Math.max(...[[0, 0], [DESIGN_W, 0], [0, DESIGN_H], [DESIGN_W, DESIGN_H]].map(([x, y]) => Math.hypot(x - timings.focus[0], y - timings.focus[1])));
    const r0 = cornerMax + timings.rimWidth + 2;
    h.check(Math.abs(compat.irisRadiusAt(0) - r0) < 1e-9, `hole starts at R0 = ${r0.toFixed(2)} px (covers the whole screen)`);
    h.check(Math.abs(compat.irisRadiusAt(timings.close) - timings.rimRadius) < 1e-6, `hole reaches the held radius RS=24 px at CLOSE=${timings.close}s`);
    h.check(compat.irisRadiusAt(timings.shut) === 0 && compat.irisRadiusAt(1.1) === 0, "hole radius is 0 throughout SHUT..POP (full-screen close)");
    h.check(Math.abs(compat.irisRadiusAt(timings.open) - r0) < 1e-9 && Math.abs(compat.irisRadiusAt(1.9) - r0) < 1e-9, `hole is fully open at OPEN=${timings.open}s and stays open`);
    const radiusSamples = [0, 0.1, 0.25, 0.4, 0.55, 0.62].map((t) => compat.irisRadiusAt(t));
    h.check(radiusSamples.every((r, i) => i === 0 || r <= radiusSamples[i - 1] + 1e-9), "hole radius is monotonically closing until CLOSE");
    h.check(compat.irisPhaseAt(0) === "open" && compat.irisPhaseAt(0.5) === "open", "phase open at t=0 and t=0.5 (closing, hole still open)");
    h.check(compat.irisPhaseAt(0.62) === "holding" && compat.irisPhaseAt(0.9) === "holding", "phase holding from CLOSE to SHUT");
    h.check(compat.irisPhaseAt(0.99) === "closed" && compat.irisPhaseAt(1.19) === "closed", "phase closed from SHUT to POP");
    h.check(compat.irisPhaseAt(1.2) === "reopening" && compat.irisPhaseAt(1.5) === "reopening", "phase reopening from POP to OPEN");
    h.check(compat.irisPhaseAt(1.75) === "open" && compat.irisPhaseAt(1.9) === "open", "phase open again from OPEN on");
    h.check(compat.irisBeatAt(0.3) === "closing" && compat.irisBeatAt(0.5) === "closing", "beat closing at t~0.5s");
    h.check(compat.irisBeatAt(1.05) === "closed", "beat closed during SHUT..POP");

    // ---- compat compositing: hide the scene outside the hole, show it inside -----------------
    const scene = fakeScene();
    const compositeAt = (overlay) => {
      const out = compat.compositeIrisOverScene(scene, overlay);
      return { out, stats: compositeStats(scene, overlay, out) };
    };
    const c0 = compositeAt(frames.t0);
    const center0 = at(c0.out, timings.focus[0], timings.focus[1]).slice(0, 3);
    h.check(center0.every((v, i) => v === at(scene, timings.focus[0], timings.focus[1])[i]), "composite t=0s: the open hole shows the scene exactly (centre pixel = scene pixel)");
    h.check(c0.stats.exactScene / c0.stats.total > 0.98, `composite t=0s: ${((c0.stats.exactScene / c0.stats.total) * 100).toFixed(1)}% of the scene is byte-identically visible`);

    const c05 = compositeAt(frames.closing);
    const outside05Out = at(c05.out, 8, 8);
    h.check(isInk(outside05Out), "composite t=0.5s: outside the hole the scene is hidden by opaque ink");
    h.check(c05.stats.opaque > c05.stats.total * 0.9, `composite t=0.5s: ${((c05.stats.opaque / c05.stats.total) * 100).toFixed(1)}% of the scene is hidden outside the hole`);
    h.check(c05.stats.total - c05.stats.opaque > 1500, `composite t=0.5s: the held iris hole stays un-inked (${c05.stats.total - c05.stats.opaque} translucent/transparent px, the scene shows through)`);
    const center05Out = at(c05.out, timings.focus[0], timings.focus[1]);
    const centerScene = at(scene, timings.focus[0], timings.focus[1]);
    const weight05 = compat.sceneWeightAt(center05.alpha);
    const expected05 = centerScene.map((channel, i) => Math.round(at(frames.closing, timings.focus[0], timings.focus[1])[i] * (1 - weight05) + channel * weight05));
    h.check(center05Out.slice(0, 3).every((v, i) => Math.abs(v - expected05[i]) <= 1), `composite t=0.5s: inside the hole the pixel is scene*w + light*(1-w), w=${weight05.toFixed(3)} (scene visible, not hidden)`);
    h.check(!isInk(center05Out), "composite t=0.5s: the hole centre is not ink (scene visible through the iris)");

    const cClosed = compositeAt(frames.closed);
    h.check(cClosed.stats.opaque === cClosed.stats.total, `composite t=${T_CLOSED}s: the scene is 100% hidden during SHUT..POP (${cClosed.stats.opaque}/${cClosed.stats.total} px opaque)`);
    h.check(cClosed.stats.ink > cClosed.stats.total * 0.85, `composite t=${T_CLOSED}s: the closed screen is dominated by the effect ink (${((cClosed.stats.ink / cClosed.stats.total) * 100).toFixed(1)}% ink px)`);

    const c15 = compositeAt(frames.reopening);
    const center15Out = at(c15.out, timings.focus[0], timings.focus[1]);
    const center15Scene = at(scene, timings.focus[0], timings.focus[1]);
    const weight15 = compat.sceneWeightAt(center15.alpha);
    const expected15 = center15Scene.map((channel, i) => Math.round(at(frames.reopening, timings.focus[0], timings.focus[1])[i] * (1 - weight15) + channel * weight15));
    h.check(center15Out.slice(0, 3).every((v, i) => Math.abs(v - expected15[i]) <= 1), `composite t=1.5s: the reopened hole shows the scene again at ${(weight15 * 100).toFixed(0)}% weight (blend matches)`);
    h.check(c15.stats.sceneVisible / c15.stats.total > 0.9, `composite t=1.5s: ${((c15.stats.sceneVisible / c15.stats.total) * 100).toFixed(1)}% of the scene is visible again`);

    // ---- record the pixel evidence for the acceptance doc ------------------------------------
    compatibilityRecord.pixelEvidence = {
      overlaySize: [DESIGN_W, DESIGN_H],
      phases: {
        t0: { phase: compat.irisPhaseAt(0), radiusPx: compat.irisRadiusAt(0), opaqueRatio: a0.opaqueRatio, centerAlpha: a0.probes.center.alpha, translucentRatio: a0.translucentRatio },
        t05: { phase: compat.irisPhaseAt(0.5), beat: compat.irisBeatAt(0.5), radiusPx: compat.irisRadiusAt(0.5), outsideAlpha: outside05.alpha, outsideIsInk: isInk([outside05.r, outside05.g, outside05.b]), centerAlpha: center05.alpha, opaqueRatio: a05.opaqueRatio, sceneWeight: compat.sceneWeightAt(center05.alpha) },
        t105: { phase: compat.irisPhaseAt(1.05), radiusPx: compat.irisRadiusAt(1.05), opaqueRatio: aClosed.opaqueRatio, opaquePixels: aClosed.opaque, totalPixels: aClosed.total },
        t15: { phase: compat.irisPhaseAt(1.5), radiusPx: compat.irisRadiusAt(1.5), centerAlpha: center15.alpha, opaqueRatio: a15.opaqueRatio, sceneWeight: compat.sceneWeightAt(center15.alpha) },
      },
      compositing: {
        t0SceneVisibleRatio: c0.stats.exactScene / c0.stats.total,
        t05SceneHiddenRatio: c05.stats.opaque / c05.stats.total,
        t05HoleSceneWeight: weight05,
        t05HoleUninkedRatio: (c05.stats.total - c05.stats.opaque) / c05.stats.total,
        tClosedSceneHiddenRatio: cClosed.stats.opaque / cClosed.stats.total,
        tClosedInkRatio: cClosed.stats.ink / cClosed.stats.total,
        t15SceneVisibleRatio: c15.stats.sceneVisible / c15.stats.total,
      },
      vendoredBytes,
      vendoredIdenticalToReference: referenceMatch,
      determinismHash: hashBuffer(frames.closing.data),
      elapsedMs: null,
    };
    h.check(true, "compatibility record carries the upstream UID, vendor path, timings and measured pixel evidence");
  } finally {
    dom.restore();
  }

  compatibilityRecord.pixelEvidence.elapsedMs = Number(((nowMs() - startedAt)).toFixed(2));
  h.check(compatibilityRecord.pixelEvidence !== null, `compatibility record complete for the acceptance doc (${compatibilityRecord.pixelEvidence.elapsedMs} ms)`);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/scene/test/iris-compat.test.mjs`
// ------------------------------------------------------------------------------------------------
import { pathToFileURL } from "node:url";

async function main() {
  const h = createHarness();
  const startedAt = nowMs();
  try {
    await run(h);
  } catch (error) {
    h.fail(`suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  if (compatibilityRecord.pixelEvidence) {
    console.log(`compatibility-record ${JSON.stringify(compatibilityRecord)}`);
  }
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}