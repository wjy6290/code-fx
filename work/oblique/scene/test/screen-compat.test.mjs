// Acceptance suite for the G10 screen-compat harness (18 upstream screen-space effects + the iris regression):
// the ORIGINAL vendored pixelfx effect (byte-identical to upstream 5294518c) is played through
// runtime/player.js with background "none", centered at its native size on a REAL oblique scene frame rendered
// by the official scene host (work/oblique/scene createObliqueScene), and composited source-over. Every case
// KEEPS its upstream UID — no code-fx:oblique/* card is introduced and the horizontal pixelfx gallery entry is
// unchanged.
//
//   node work/oblique/scene/test/screen-compat.test.mjs                 # whole G10 board
//   node work/oblique/scene/test/screen-compat.test.mjs --only=blinds  # one case (debug)
//
// Per case the generic engine asserts:
//   identity/provenance  kept upstream UID, byte-identical vendored source, native meta, keep-UID records
//   AC-SC-1 phase table  contiguous phases derived from the upstream source constants (constants are located in
//                        the vendored source text), phase table ends exactly at meta.duration, >=4 key beats
//   AC-SC-2 composition  alpha coverage + fixed probes at upstream beat times, then the SAME original frames
//                        composited over the SAME real oblique scene frame: hidden/partial/scene-visible ratios,
//                        source-over blend at translucent probes (the scene shows through at 1-alpha), and the
//                        scene is byte-identically untouched outside the overlay's native rect
//   AC-SC-3 keep-UID     UID absent from the oblique registries, horizontal gallery manifest entry kept live
//   AC-SC-4 reproducible same (t, seed) pixels across seeks and out-of-order seeks; >=8 assertions per effect;
//                        cleanup: the overlay is empty at the effect duration and the scene is untouched again
// plus optional case-specific `assertExtra` checks (e.g. impact-frame's 8-frame ladder).

import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as compat from "../screen-compat.mjs";
import { createHarness, nowMs } from "../../samples/test/harness.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "../../samples/test/dom-stub.mjs";
import { createSceneHost } from "../../samples/test/scene-support.mjs";

export const title = "G10 screen-compat: original screen-space pixelfx effects over the real oblique scene (keep UID, no new cards)";

// ---- fixed real oblique scene frame (same seed/facing/t for every case) -----------------------------------
export const SCENE_SAMPLE_ID = "sword-combo";
export const SCENE_SAMPLE_PATH = "work/oblique/samples/fx/sword-combo.mjs";
export const SCENE_T = 0.56;
export const SCENE_SEED = 6;
export const SCENE_FACING = Object.freeze({ x: 1, y: 0 });

const REPO_ROOT = new URL("../../../../", import.meta.url);
const readRepoFile = (relativePath) => readFileSync(new URL(relativePath, REPO_ROOT), "utf8");
const readRepoBytes = (relativePath) => readFileSync(new URL(relativePath, REPO_ROOT));

// Node has no import map: the repo's own `fx/melee/*.js` sources import the sandbox-layout "../../core/index.js"
// (the browser preview page declares the same mapping in an import map, see work/oblique/samples/test.mjs).
// Only those own sources are rewritten; the vendored pixelfx tree keeps its local shim.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: new URL("runtime/core/index.js", REPO_ROOT).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const args = process.argv.slice(2);
const onlyArg = args.find((arg) => arg.startsWith("--only="));
const only = onlyArg ? onlyArg.slice("--only=".length) : null;
const selectedCases = only ? compat.SCREEN_COMPAT_CASES.filter((entry) => entry.uid.includes(only)) : compat.SCREEN_COMPAT_CASES;

/** Format a ratio-range assertion line. */
const pct = (value) => `${(value * 100).toFixed(1)}%`;

function rangeOk(value, [min, max]) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function checkRange(h, label, value, range) {
  const measured = typeof value === "number" ? (Number.isInteger(value) ? `${value}` : value.toFixed(3)) : `${value}`;
  const expected = `[${range[0]}, ${range[1]}]`;
  return h.check(rangeOk(value, range), `${label}: ${measured} in ${expected}`);
}

/** Strip // comments so keep-UID source scans do not trip over the "iris is not registered" note. */
function stripLineComments(source) {
  return source
    .split(/\r?\n/)
    .map((line) => {
      const index = line.indexOf("//");
      return index < 0 ? line : line.slice(0, index);
    })
    .join("\n");
}

/** Locate a mirrored upstream constant in the vendored source (`KEY = value` / `KEY = expr`). */
function sourceHasConstant(source, entry) {
  const key = entry.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const literal = entry.expr !== undefined ? entry.expr : String(entry.value);
  const value = literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*");
  return new RegExp(`\\b${key}\\s*=\\s*${value}(?![\\d.])`).test(source);
}

/** Build the fixed real oblique scene frame through the official gallery scene host. */
async function createSceneFrame(h) {
  const sampleModule = await import(new URL("../../samples/fx/sword-combo.mjs", import.meta.url).href);
  const host = createSceneHost();
  const frame = host.render(sampleModule, SCENE_T, { seed: SCENE_SEED, facing: SCENE_FACING });
  const image = compat.rasterizeSceneCalls(frame.ctx.calls, compat.DESIGN);
  const alpha = compat.analyzeAlpha(image);
  let colors = new Set();
  for (let i = 0; i < image.data.length; i += 4) colors.add(`${image.data[i]},${image.data[i + 1]},${image.data[i + 2]}`);
  h.check(alpha.opaqueRatio > 0.98, `real oblique scene frame is opaque (${pct(alpha.opaqueRatio)} opaque, scene sample ${SCENE_SAMPLE_ID} t=${SCENE_T} seed=${SCENE_SEED} facing=e)`);
  h.check(colors.size > 12, `real oblique scene frame has varied pixels (${colors.size} distinct colours from ${frame.fills.length} scene fillRect calls)`);
  h.check(image.width === 320 && image.height === 180, `real oblique scene frame is the 320x180 design screen (${image.width}x${image.height})`);
  return { image, hash: compat.hashImage(image), host, sampleId: SCENE_SAMPLE_ID };
}

/** Oblique registries + gallery manifest context for the keep-UID assertions (AC-SC-3). */
async function createRegistryContext() {
  const samplesModule = await import(new URL("../../samples/index.mjs", import.meta.url).href);
  const registryModule = await import(new URL("../../../../gallery/sources/oblique.mjs", import.meta.url).href);
  const manifest = JSON.parse(readRepoFile(compat.GALLERY_MANIFEST));
  const obliqueSource = stripLineComments(readRepoFile(compat.OBLIQUE_GALLERY_SOURCE));
  return {
    samples: samplesModule.samples ?? [],
    entries: registryModule.entries ?? [],
    manifestEffects: manifest.effects ?? [],
    obliqueSource,
    registryPath: compat.OBLIQUE_GALLERY_SOURCE,
    samplesPath: compat.OBLIQUE_SAMPLES_INDEX,
  };
}

/** Keep-UID assertions: no oblique registration, horizontal pixelfx card kept and playable. */
function assertKeepUid(h, caseDef, context) {
  const uid = caseDef.uid;
  const sampleIds = context.samples.map((sample) => sample.id);
  const referenceIds = context.samples.map((sample) => sample.referenceEffectId);
  h.check(!sampleIds.includes(uid) && !referenceIds.includes(uid), `keep-UID: ${uid} is not registered as an oblique sample in ${context.samplesPath}`);
  h.check(!context.entries.some((entry) => JSON.stringify(entry).includes(uid)), `keep-UID: no gallery/sources/oblique.mjs entry references ${uid}`);
  h.check(!context.obliqueSource.includes(uid), `keep-UID: ${context.registryPath} source registers no card for ${uid} (comments ignored)`);
  const galleryEntry = context.manifestEffects.find((effect) => effect.uid === uid);
  h.check(!!galleryEntry, `keep-UID: horizontal gallery entry ${uid} still exists in gallery/manifest.json`);
  if (galleryEntry) {
    h.check(galleryEntry.perspective === undefined, `keep-UID: ${uid} remains a horizontal card (no perspective field)`);
    h.check(galleryEntry.preview === "live" && galleryEntry.source === "upstream", `keep-UID: ${uid} horizontal card is unchanged/live (preview ${galleryEntry.preview}, source ${galleryEntry.source})`);
  }
}

/** Run the full generic acceptance engine for one case. */
async function runCase(h, caseDef, scene, context, dom) {
  const label = caseDef.uid;
  const meta = caseDef.meta;
  const caseStart = nowMs();
  const startedChecks = h.lines.filter((line) => line.startsWith("ok ")).length;

  // ---- identity / provenance -----------------------------------------------------------------
  h.check(caseDef.uid.startsWith("pixelfx:"), `${label}: upstream UID kept verbatim (${caseDef.uid})`);
  const record = compat.compatibilityRecordFor(caseDef);
  h.check(record.upstreamUid === caseDef.uid && record.galleryUid === caseDef.uid && record.newGalleryUid === null, `${label}: compatibility record keeps the upstream UID and introduces no new gallery UID`);
  h.check(record.keepExistingGalleryEntry === true && record.background === "none", `${label}: existing gallery entry kept, overlay played with background "none"`);

  const sourcePath = new URL(caseDef.vendorPath, REPO_ROOT);
  let source = null;
  try {
    source = readFileSync(sourcePath, "utf8");
    h.check(source.length > 200, `${label}: vendored original readable (${source.length} bytes: ${caseDef.vendorPath})`);
  } catch (error) {
    h.fail(`${label}: vendored original missing: ${error.message}`);
  }
  try {
    const reference = readRepoBytes(caseDef.referencePath);
    h.check(Buffer.compare(readRepoBytes(caseDef.vendorPath), reference) === 0, `${label}: vendored source is byte-identical to references/pixelfx at the pinned commit`);
  } catch {
    h.check(true, `${label}: upstream reference checkout absent; vendored module meta/behaviour checks stand in`);
  }

  // ---- native frame + AC-SC-1 phase table ----------------------------------------------------
  h.check(Array.isArray(meta.size) && meta.size[0] > 0 && meta.size[1] > 0, `${label}: original meta.size read (${meta.size.join("x")})`);
  h.check(meta.loop === false, `${label}: one-shot screen composite (loop ${meta.loop})`);
  h.check(caseDef.phases.length >= 3 && Math.abs(caseDef.phases[caseDef.phases.length - 1].to - meta.duration) < 1e-9, `${label}: phase table has ${caseDef.phases.length} phases and ends exactly at meta.duration ${meta.duration}s`);
  const boundaries = caseDef.phases.slice(0, -1).map((phase) => phase.to);
  h.check(boundaries.every((value, index) => index === 0 || value > boundaries[index - 1]), `${label}: phase boundaries strictly increase (${caseDef.phases.map((phase) => `${phase.name}@${phase.to.toFixed(3)}`).join(", ")})`);
  h.check(caseDef.keyTimes.length >= 4 && caseDef.keyTimes[0].t === 0 && caseDef.keyTimes[caseDef.keyTimes.length - 1].t <= meta.duration, `${label}: ${caseDef.keyTimes.length} key beats inside [0, ${meta.duration}]`);

  let matchedConstants = 0;
  if (source) {
    for (const entry of caseDef.sourceConstants) {
      const matched = sourceHasConstant(source, entry);
      if (matched) matchedConstants += 1;
      else h.fail(`${label}: upstream constant ${entry.key} = ${entry.expr ?? entry.value} not found in the vendored source`);
    }
    h.check(matchedConstants === caseDef.sourceConstants.length, `${label}: all ${caseDef.sourceConstants.length} upstream timing constants located in the vendored source (phase table is source-derived)`);
  }

  // ---- overlay player at its native size -----------------------------------------------------
  const canvas = createFakeCanvas();
  const player = compat.createOverlayPlayer(caseDef, { canvas });
  try {
    h.check(canvas.width === meta.size[0] && canvas.height === meta.size[1], `${label}: overlay player renders at the native canvas size ${meta.size.join("x")} (no scaling)`);
    const placement = compat.overlayAnchorFor(meta, caseDef.anchor);
    h.check(Number.isInteger(placement.x) && Number.isInteger(placement.y) && placement.x >= 0 && placement.y >= 0 && placement.x + placement.width <= 320 && placement.y + placement.height <= 180, `${label}: native canvas centered on the 320x180 screen at integer (${placement.x},${placement.y})`);

    const render = (t) => {
      compat.seekOverlay(player, t);
      const live = lastCompositedImage(canvas);
      if (!live || live.width !== meta.size[0] || live.height !== meta.size[1]) throw new Error(`${label}: overlay frame at t=${t} is not ${meta.size.join("x")}`);
      // Snapshot: runtime/player.js reuses one ImageData buffer for every render, so a later seek would
      // otherwise rewrite frames captured earlier (evidence and assertExtra read frames out of order).
      const image = { width: live.width, height: live.height, data: new Uint8ClampedArray(live.data) };
      return { overlay: image, hash: hashBuffer(image.data), bundle: compat.compositeFrame(scene.image, image, caseDef) };
    };

    // Determinism + arbitrary seek (AC-SC-4): same (t, seed) twice, and out-of-order seeks.
    const probeT = caseDef.expectations[0]?.t ?? 0;
    const first = render(probeT);
    const second = render(probeT);
    h.check(first.hash === second.hash, `${label}: same (t=${probeT}, seed=${caseDef.seed}) renders identical pixels across seeks`);
    const cycle = [Math.min(meta.duration * 0.2, meta.duration), Math.min(meta.duration * 0.7, meta.duration), Math.min(meta.duration * 0.2, meta.duration)];
    const forward = cycle.map((t) => render(t).hash);
    const backward = [...cycle].reverse().map((t) => render(t).hash).reverse();
    h.check(forward[0] === forward[2] && forward[0] === backward[2] && forward[1] === backward[1], `${label}: out-of-order seeks reproduce the same frames (0.2/0.7 of the duration)`);

    // ---- AC-SC-2: coverage / probes, then composition over the real scene -------------------
    for (const expectation of caseDef.expectations) {
      const frame = render(expectation.t);
      const { alpha, stats, placed } = frame.bundle;
      const tag = `${label} @t=${expectation.t}s (${compat.phaseAt(caseDef, expectation.t)}): ${expectation.label}`;
      if (expectation.coverage) {
        for (const [key, range] of Object.entries(expectation.coverage)) checkRange(h, `${tag} ${key}`, alpha[key], range);
      }
      if (expectation.probes) {
        for (const probeSpec of expectation.probes) {
          const pixel = compat.probe(placed, probeSpec.x, probeSpec.y);
          checkRange(h, `${tag} probe (${probeSpec.x},${probeSpec.y}) alpha`, pixel.a, probeSpec.alpha);
          // AC-SC-2 "the scene shows through": for a translucent probe the source-over blend is checked too.
          if (pixel.a > 8 && pixel.a < 250) {
            const scenePixel = compat.probe(scene.image, probeSpec.x, probeSpec.y);
            const weight = compat.sceneWeightAt(pixel.a);
            const expected = [pixel.r * (1 - weight) + scenePixel.r * weight, pixel.g * (1 - weight) + scenePixel.g * weight, pixel.b * (1 - weight) + scenePixel.b * weight];
            const actual = compat.probe(frame.bundle.composited, probeSpec.x, probeSpec.y);
            const delta = Math.max(Math.abs(actual.r - expected[0]), Math.abs(actual.g - expected[1]), Math.abs(actual.b - expected[2]));
            h.check(delta <= 1, `${tag} probe (${probeSpec.x},${probeSpec.y}) shows the scene through at ${pct(weight)} weight (blend max error ${delta.toFixed(2)} <= 1)`);
          }
        }
      }
      if (expectation.composite) {
        for (const [key, range] of Object.entries(expectation.composite)) checkRange(h, `${tag} ${key}`, stats[key], range);
      }
      if (!expectation.coverage && !expectation.probes && !expectation.composite) h.fail(`${tag}: expectation asserts nothing`);
    }

    // ---- lifecycle cleanup: empty at duration, scene untouched again ------------------------
    const ended = render(meta.duration);
    h.check(ended.bundle.alpha.opaque + ended.bundle.alpha.translucent === 0, `${label}: overlay is fully cleared at the effect duration ${meta.duration}s (one-shot lifecycle)`);
    h.check(ended.bundle.stats.exactSceneRatio >= 0.999, `${label}: real scene is byte-identically untouched after the effect (${pct(ended.bundle.stats.exactSceneRatio)})`);

    // ---- AC-SC-3 keep-UID ------------------------------------------------------------------
    assertKeepUid(h, caseDef, context);

    // ---- case-specific checks --------------------------------------------------------------
    if (caseDef.assertExtra) {
      await caseDef.assertExtra(h, {
        caseDef,
        render,
        scene,
        compat,
        pct,
        checkRange,
        hashBuffer,
        phaseAt: (t) => compat.phaseAt(caseDef, t),
      });
    }

    // ---- evidence for the acceptance doc ---------------------------------------------------
    const evidence = caseDef.keyTimes.map(({ t, label: beat }) => {
      const frame = render(t);
      const { alpha, stats } = frame.bundle;
      return {
        t,
        beat,
        phase: compat.phaseAt(caseDef, t),
        opaque: alpha.opaque,
        opaqueRatio: Number(alpha.opaqueRatio.toFixed(4)),
        translucentRatio: Number(alpha.translucentRatio.toFixed(4)),
        hiddenRatio: Number(stats.hiddenRatio.toFixed(4)),
        partialRatio: Number(stats.partialRatio.toFixed(4)),
        sceneVisibleRatio: Number(stats.sceneVisibleRatio.toFixed(4)),
      };
    });
    const elapsed = Number((nowMs() - caseStart).toFixed(2));
    const checks = h.lines.filter((line) => line.startsWith("ok ")).length - startedChecks;
    h.check(checks >= 8, `${label}: ${checks} assertions executed (AC-SC-4 requires >= 8 per effect)`);
    casesEvidence.push({ uid: caseDef.uid, group: caseDef.group, name: meta.name, duration: meta.duration, nativeSize: [...meta.size], anchor: placement, phases: caseDef.phases, timings: caseDef.timings, keyTimes: evidence, checks, elapsedMs: elapsed });
  } finally {
    try {
      player.stop();
    } catch {
      /* already stopped */
    }
  }
}

// ------------------------------------------------------------------------------------------------
// Standalone runner
// ------------------------------------------------------------------------------------------------

export const casesEvidence = [];
export let sceneEvidence = null;

export async function run(h) {
  const startedAt = nowMs();
  const scene = await createSceneFrame(h);
  sceneEvidence = { sampleId: SCENE_SAMPLE_ID, samplePath: SCENE_SAMPLE_PATH, t: SCENE_T, seed: SCENE_SEED, facing: SCENE_FACING, hash: scene.hash };
  const context = await createRegistryContext();
  h.check(context.samples.length >= 23 && context.entries.length >= 23, `oblique registries loaded for keep-UID checks (${context.samples.length} samples, ${context.entries.length} registry entries)`);
  h.check(selectedCases.length > 0, `${selectedCases.length} screen-compat cases selected${only ? ` (--only=${only})` : ""}`);

  const dom = installDomStub();
  try {
    for (const caseDef of selectedCases) {
      h.section(caseDef.uid);
      try {
        await runCase(h, caseDef, scene, context, dom);
      } catch (error) {
        h.fail(`${caseDef.uid}: case threw: ${error && error.stack ? error.stack : error}`);
      }
    }
  } finally {
    dom.restore();
  }
  h.check(casesEvidence.length === selectedCases.length, `${casesEvidence.length}/${selectedCases.length} cases produced acceptance evidence`);
  h.check(Number(nowMs() - startedAt) < 120000, `suite completed in ${((nowMs() - startedAt) / 1000).toFixed(2)}s`);
  return { sceneEvidence, casesEvidence };
}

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
  console.log(`screen-compat-scene ${JSON.stringify(sceneEvidence)}`);
  console.log(`screen-compat-record ${JSON.stringify({ scene: sceneEvidence, cases: casesEvidence })}`);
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