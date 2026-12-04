// Acceptance suite for the oblique WEATHER-A batch (pixelfx weather/blizzard, weather/cherry-blossoms,
// weather/falling-leaves — 320x180, bg sky, all 8 s / 10 s loops).
//
//   node work/oblique/samples/test/grow-weather-a.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub, so the checks run
// exactly what the gallery plays: projection, world/depth sorting, screen-layer ordering and actor occlusion.
//
// Generic contract per sample (COMMON.md §4 / BATCH1-CONTRACT.md §10): interface fields, real-host integration at
// >= 10 times, deterministic + stateless jump-to-time, seed sensitivity, eight facings (weather is
// direction-independent), integer design pixels, exact loop period across two boundaries, never-empty probes,
// the vendored side-view original through runtime/player.js under the DOM stub, and < 40 ms per frame.
//
// Case-specific assertions from SLICES.md S6 (marked [case]):
//   1. the near-camera layer really is a `layer:"screen"` entry drawn after every world entry / actor fill
//      (render-call marker evidence) and it really paints over the caster's own pixels;
//   2. every far `layer:"world"` entry sorts behind all actors and the pillar (sortY + draw order);
//   3. near vs far streams are measurably graded in size / speed / brightness (quantified ratios);
//   4. ground contact (drift, spindrift, landed petals/leaves, litter) is anchored at real world ground points:
//      the item's sort anchor is `project(world)`, the crest/litter/landing ink sits at `project(world)`;
//   5. the noise fields / drift advance a whole number of tiles per loop: same-phase pixel sets are bit-identical
//      at t / t+D / t+2D, and the D-epsilon -> D+epsilon boundary change is on the same order as an ordinary
//      adjacent frame (colour-aware pixel-set Jaccard distance, the batch1-rain mist metric);
//   6. each of several seeds gives a distinct layout;
//   7. per-effect beats: blizzard's 2 gust rolls/loop + 3 depth layers, cherry's spiral-to-landing convergence,
//      flash-on-flip, spinning whole blossoms and static scatter, leaves' pendulum speed-up, pale flipped back,
//      highlight when lit, and the gust carrying whole cycles.

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { SCENE_COLORS, recordCharacterPixels } from "../../scene/index.mjs";
import { luma } from "../lib/math.mjs";
import * as blizzard from "../fx/blizzard.mjs";
import * as cherryBlossoms from "../fx/cherry-blossoms.mjs";
import * as fallingLeaves from "../fx/falling-leaves.mjs";

let h = null; // set by run(); every helper below reports through it`n`nexport const title = "weather-a: blizzard / cherry-blossoms / falling-leaves (screen-near + world-far + ground contact)";

// ---- cases --------------------------------------------------------------------------------------

const CASES = [
  {
    mod: blizzard,
    sampleId: "blizzard",
    referenceEffectId: "pixelfx:weather/blizzard",
    upstream: { name: "Blizzard", size: [320, 180], duration: 8, loop: true, bg: "sky" },
    seed: 9,
    counts: { ground: 3, world: 3, screen: 2 },
    screenOrder: ["blizzard-near-sheet", "blizzard-near-streak"],
    worldLabels: ["blizzard-far-haze", "blizzard-far-0", "blizzard-far-1"],
    // the item whose pixel sets are used for the exact-seam + boundary-continuity metrics (slow field wisps)
    continuityLabel: "blizzard-far-haze",
    seedProbe: (seed) => blizzard.debug.streaksAt(3.2, { seed }).far.slice(0, 8).map((drop) => [drop.world, drop.crossingsPerLoop, Math.round(drop.sizePx * 100)]),
  },
  {
    mod: cherryBlossoms,
    sampleId: "cherry-blossoms",
    referenceEffectId: "pixelfx:weather/cherry-blossoms",
    upstream: { name: "Cherry blossoms", size: [320, 180], duration: 10, loop: true, bg: "sky" },
    seed: 12,
    counts: { ground: 3, world: 2, screen: 1 },
    screenOrder: ["cherry-petals-near"],
    worldLabels: ["cherry-petals-far", "cherry-blossoms"],
    continuityLabel: "cherry-petals-far",
    seedProbe: (seed) => cherryBlossoms.debug.petalsAt(3.2, { seed }).far.slice(0, 8).map((petal) => [petal.worldLanding, petal.fallsPerLoop, Math.round(petal.sizePx * 100)]),
  },
  {
    mod: fallingLeaves,
    sampleId: "falling-leaves",
    referenceEffectId: "pixelfx:weather/falling-leaves",
    upstream: { name: "Falling leaves", size: [320, 180], duration: 10, loop: true, bg: "sky" },
    seed: 8,
    counts: { ground: 2, world: 2, screen: 1 },
    screenOrder: ["leaves-near"],
    worldLabels: ["leaves-far", "leaves-mid"],
    continuityLabel: "leaves-far",
    seedProbe: (seed) => fallingLeaves.debug.leavesAt(3.2, { seed }).far.slice(0, 8).map((leaf) => [leaf.worldLanding, leaf.fallsPerLoop, Math.round(leaf.sizePx * 100)]),
  },
];

// ---- shared helpers -----------------------------------------------------------------------------

const host = createSceneHost();
const P = () => host.api.project;

/** Draw only the sample's own items through the scene host's projection (no actors/pillar) -> effect-only frame. */
function effectFrame(mod, t, options = {}) {
  const plan = host.plan(mod, t, options);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = P();
  for (const entry of plan.ground) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, project);
  for (const entry of plan.screen) entry.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** Find one plan entry by label, ground/world/screen layers included. */
function entryByLabel(plan, label) {
  return (
    plan.ground.find((entry) => entry.label === label) ??
    plan.entries.find((entry) => entry.label === label) ??
    plan.screen.find((entry) => entry.label === label) ??
    null
  );
}

/** Draw one labelled item alone into a fresh stub context -> its fillRect list. */
function itemFills(plan, label, project = P()) {
  const entry = entryByLabel(plan, label);
  if (!entry) throw new Error(`missing plan entry ${label}`);
  const ctx = createFakeCtx({ width: 320, height: 180 });
  entry.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

const pixKey = (fills, alphaBuckets = 1000) => fills.map((fill) => `${fill.x},${fill.y}|${fill.color}|${Math.round(fill.alpha * alphaBuckets)}`);
const layoutKey = (fills) => fills.map((fill) => `${fill.x},${fill.y}|${fill.color}`);

function jaccardDistance(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  let intersection = 0;
  for (const key of A) if (B.has(key)) intersection += 1;
  const union = A.size + B.size - intersection;
  return union ? 1 - intersection / union : 0;
}

const medianOf = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const meanOf = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Exact-seam + boundary-continuity evidence for one item: same-phase pixel sets must be bit-identical at
 * t / t+D / t+2D, and the change across the loop boundary must be on the same order as an ordinary adjacent
 * frame (the batch1-rain mist metric: median/max of 16 ordinary 4 ms steps vs the 4 ms step across the seam).
 */
function continuityReport(mod, caseDef, seeds, alphaBuckets = 1000) {
  const baseTimes = [0.5, 0.9, 1.35, 1.8, 2.25, 2.7, 3.15, 3.6, 4.05, 4.5, 4.95, 5.4, 5.85, 6.3, 6.75, 7.2].map(
    (fraction) => fraction * mod.duration * 0.9,
  );
  const sets = (t, seed, buckets = alphaBuckets) => pixKey(itemFills(host.plan(mod, t, { seed }), caseDef.continuityLabel), buckets);
  const rows = [];
  let seamIdentical = true;
  for (const seed of seeds) {
    const ordinary = baseTimes.map((t) => jaccardDistance(sets(t, seed), sets(t + 0.004, seed))).sort((a, b) => a - b);
    const median = medianOf(ordinary);
    const max = ordinary[ordinary.length - 1];
    const limit = Math.max(median * 1.5, max * 1.2);
    const boundary = [jaccardDistance(sets(mod.duration - 0.002, seed), sets(mod.duration + 0.002, seed)), jaccardDistance(sets(2 * mod.duration - 0.002, seed), sets(2 * mod.duration + 0.002, seed))];
    rows.push({ seed, median, max, limit, boundary });
    // exact same-phase pixel sets (t, t+D, t+2D) in the SAME alpha bucket keying
    for (const t of [0.35, 1.7, 3.1415]) {
      const a = sets(t, seed);
      const b = sets(t + mod.duration, seed);
      const c = sets(t + 2 * mod.duration, seed);
      if (JSON.stringify(a) !== JSON.stringify(b) || JSON.stringify(a) !== JSON.stringify(c)) seamIdentical = false;
    }
  }
  const boundaryOk = rows.every((row) => row.boundary.every((value) => value <= row.limit));
  return {
    seamIdentical,
    boundaryOk,
    rows,
    worstBoundary: Math.max(...rows.flatMap((row) => row.boundary)),
    minLimit: Math.min(...rows.map((row) => row.limit)),
    medianOrdinary: medianOf(rows.map((row) => row.median)),
  };
}

/** Render-call marker evidence: the screen items are drawn last, after every world entry and the actor sprite. */
function screenMarkerEvidence(caseDef, t) {
  const plan = host.plan(caseDef.mod, t, { seed: caseDef.seed });
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const entry of plan.screen) {
    const original = entry.draw;
    entry.draw = (innerCtx, project) => {
      innerCtx.calls.push({ op: "screen-marker", label: entry.label });
      original(innerCtx, project);
    };
  }
  host.api.renderPlan(ctx, plan);
  const calls = ctx.calls;
  const markers = calls
    .map((call, index) => (call.op === "screen-marker" ? { index, label: call.label } : null))
    .filter(Boolean);
  const firstMarker = markers.length ? markers[0].index : -1;
  const fillsAfter = calls.slice(firstMarker + 1).filter((call) => call.op === "fillRect");
  const clothFillIndex = calls.findIndex((call) => call.op === "fillRect" && call.color === "#3d7fb8"); // caster cloth
  return { plan, markers, firstMarker, fillsAfter, clothFillIndex };
}

/** Find a screen-layer fill (opaque enough to be crisp ink) that lands on the caster's own visible pixels. */
function findScreenOverActor(caseDef, times) {
  for (const t of times) {
    const frame = host.render(caseDef.mod, t, { seed: caseDef.seed, facing: { x: 1, y: 0 } });
    const snapshot = recordCharacterPixels({ actorId: "caster", facing: { x: 1, y: 0 }, time: t });
    const actorPixels = new Map(snapshot.pixels.map((pixel) => [`${pixel.x},${pixel.y}`, pixel]));
    for (const entry of frame.plan.screen) {
      const fills = itemFills(frame.plan, entry.label);
      for (const fill of fills) {
        const actor = actorPixels.get(`${fill.x},${fill.y}`);
        if (!actor) continue;
        if (fill.alpha < 0.7) continue;
        const seen = pixelAt(frame, fill.x, fill.y);
        if (!seen || seen.color !== fill.color) continue;
        if (seen.color === actor.color) continue;
        return { t, x: fill.x, y: fill.y, color: seen.color, actorColor: actor.color, label: entry.label };
      }
    }
  }
  return null;
}

/** Assert every far world entry sorts behind every actor/pillar, both by sortY and by draw order. */
function worldBehindSceneChecks(caseDef) {
  const plan = host.plan(caseDef.mod, caseDef.mod.duration * 0.42, { seed: caseDef.seed });
  const sceneEntries = plan.entries.filter((entry) => entry.kind === "actor" || entry.kind === "pillar");
  const worldEntries = plan.entries.filter((entry) => entry.kind === "world");
  const minSceneSortY = Math.min(...sceneEntries.map((entry) => entry.sortY));
  const minSceneOrder = Math.min(...sceneEntries.map((entry) => plan.order.indexOf(entry.label)));
  return {
    plan,
    worldEntries,
    sceneEntries,
    minSceneSortY,
    minSceneOrder,
    allBehind: worldEntries.every((entry) => entry.sortY < minSceneSortY - 8),
    drawnFirst: worldEntries.every((entry) => plan.order.indexOf(entry.label) < minSceneOrder),
  };
}

// ---- generic contract (per sample) --------------------------------------------------------------

function runGeneric(caseDef) {
  const { mod, upstream } = caseDef;
  const label = `[${mod.id}]`;
  h.section(`${label} generic contract`);
  const times = Array.from({ length: 12 }, (_, index) => (mod.duration * (index + 0.5)) / 12);

  h.check(typeof mod.id === "string" && mod.id.length > 0, `${label} id is a non-empty string (${mod.id})`);
  h.check(mod.id === caseDef.sampleId, `${label} module file name equals the exported id (${mod.id}.mjs)`);
  h.check(typeof mod.name === "string" && mod.name.trim().length > 0, `${label} has a display name (${mod.name})`);
  h.check(mod.referenceEffectId === caseDef.referenceEffectId, `${label} referenceEffectId = ${caseDef.referenceEffectId}`);
  h.check(Number.isFinite(mod.duration) && mod.duration > 0 && mod.duration === upstream.duration, `${label} duration keeps the upstream ${upstream.duration}s (${mod.duration}s)`);
  h.check(mod.loop === true && upstream.loop === true, `${label} loop = true (upstream weather loop)`);
  h.check(typeof mod.frameAt === "function", `${label} frameAt is a function`);
  h.check(typeof mod.createReferencePlayer === "function", `${label} createReferencePlayer is a function`);
  h.check(typeof mod.debug === "object" && mod.debug !== null, `${label} exposes debug telemetry`);
  const keyframes = mod.keyframes ?? [];
  h.check(Array.isArray(keyframes) && keyframes.length >= 4 && keyframes.length <= 7, `${label} documents ${keyframes.length} keyframes (4-7)`);
  h.check(
    keyframes.every((key) => Number.isFinite(key.t) && key.t >= 0 && key.t < mod.duration && typeof key.label === "string" && key.label.length > 0),
    `${label} every keyframe is a labelled time inside [0, duration)`,
  );
  h.check(typeof mod.description === "string" && mod.description.length > 24, `${label} has a full one-line description`);
  h.check(
    mod.debug.timeline && mod.debug.timeline.loop === true && mod.debug.timeline.msPerLoop === mod.duration * 1000,
    `${label} loop phase is quantised to whole milliseconds (${mod.duration}s = ${mod.duration * 1000} ms)`,
  );

  // real scene host integration
  let contractOk = true;
  let countsOk = true;
  let screenOk = true;
  for (const t of [0, ...times, mod.duration - 1e-6]) {
    try {
      const plan = host.plan(mod, t, { seed: caseDef.seed });
      const counts = plan.counts;
      if (counts.effectGround !== caseDef.counts.ground || counts.effectWorld !== caseDef.counts.world || counts.effectScreen !== caseDef.counts.screen) countsOk = false;
      if (JSON.stringify(plan.screenOrder) !== JSON.stringify(caseDef.screenOrder)) screenOk = false;
      if (plan.items.screen.some((item) => item.groundPoint !== undefined || item.actor !== undefined)) screenOk = false;
      if (!plan.entries.every((entry) => Number.isFinite(entry.sortY))) contractOk = false;
      if (plan.ground.some((entry) => !entry.hasDepth)) contractOk = false;
    } catch (error) {
      contractOk = false;
      h.fail(`${label} scene host rejected frameAt(${t}): ${error.message}`);
      break;
    }
  }
  h.check(contractOk, `${label} frameAt passes the real scene host's item validation at ${times.length + 2} times (finite sortY on every ground/world item)`);
  h.check(countsOk, `${label} every frame carries exactly ${caseDef.counts.ground} ground / ${caseDef.counts.world} world / ${caseDef.counts.screen} screen items`);
  h.check(screenOk, `${label} screen order = [${caseDef.screenOrder.join(", ")}], and no screen item carries groundPoint/actor`);

  // determinism + stateless jump-to-time + seed sensitivity
  const probe = 3.2;
  const a1 = effectFrame(mod, probe, { seed: caseDef.seed });
  const a2 = effectFrame(mod, probe, { seed: caseDef.seed });
  h.check(a1.hash === a2.hash && a1.pixels === a2.pixels, `${label} same (t, seed) reproduces the identical effect frame (hash ${a1.hash.toString(16)}, ${a1.pixels} px)`);
  h.check(effectFrame(mod, probe, { seed: caseDef.seed + 1 }).hash !== a1.hash, `${label} a different seed produces a different frame`);
  const jumps = [0.37, 6.4, mod.duration * 0.11, mod.duration * 0.72, 3.33];
  const forward = jumps.map((t) => effectFrame(mod, t, { seed: caseDef.seed }).hash);
  const backward = [...jumps].reverse().map((t) => effectFrame(mod, t, { seed: caseDef.seed }).hash).reverse();
  h.check(forward.every((hash, index) => hash === backward[index]), `${label} frames evaluated backwards match a forward pass (${jumps.length} jumps)`);

  // eight facings: weather is direction-independent
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(mod, mod.duration * 0.42, { seed: caseDef.seed, facing: { ...direction.facing } });
    if (!frame || frame.fills.length === 0) facingOk = false;
    facingHashes.add(effectFrame(mod, mod.duration * 0.42, { seed: caseDef.seed, facing: { ...direction.facing } }).hash);
  }
  h.check(facingOk, `${label} all eight facings render a non-empty frame`);
  h.check(facingHashes.size === 1, `${label} weather is direction-independent: the eight facings share one effect layout (${facingHashes.size} distinct hash)`);

  // crisp integer pixels (full scene art included)
  let integerOk = true;
  for (const t of times.slice(0, 10)) {
    if (nonIntegerFills(host.render(mod, t, { seed: caseDef.seed })).length) {
      integerOk = false;
      break;
    }
  }
  h.check(integerOk, `${label} every fillRect lands on whole design pixels (10 frames incl. scene art)`);

  // exact loop seam across two period boundaries + never empty
  const seamPhases = [0.35, 1.7, 3.1415, mod.duration * 0.55, mod.duration * 0.93, mod.duration - 0.002, mod.duration + 0.002];
  let seamOk = true;
  let boundaryPairs = 0;
  for (const t of seamPhases) {
    const base = effectFrame(mod, t, { seed: caseDef.seed }).hash;
    if (effectFrame(mod, t + mod.duration, { seed: caseDef.seed }).hash !== base) seamOk = false;
    else boundaryPairs += 1;
    if (effectFrame(mod, t + 2 * mod.duration, { seed: caseDef.seed }).hash !== base) seamOk = false;
    else boundaryPairs += 1;
  }
  h.check(seamOk, `[case] loop seam is exactly periodic: hash(t) == hash(t+${mod.duration}) == hash(t+${mod.duration * 2}) for ${seamPhases.length} phases (${boundaryPairs}/${seamPhases.length * 2} boundary pairs)`);
  const nonEmptyTimes = [-0.5, 0, 1e-9, mod.duration - 1e-6, mod.duration, mod.duration + 1.5, mod.duration * 7.25];
  let neverEmpty = true;
  for (const t of nonEmptyTimes) {
    const items = mod.frameAt(t, { seed: caseDef.seed, facing: { x: 1, y: 0 } });
    const frame = effectFrame(mod, t, { seed: caseDef.seed });
    if (!Array.isArray(items) || items.length === 0 || frame.pixels < 400) neverEmpty = false;
  }
  h.check(neverEmpty, `[case] frameAt is never empty at any time (${nonEmptyTimes.length} probes incl. 0, duration-epsilon, duration and negative times)`);

  // performance (warm up first; the <40 ms budget is per rendered frame, not per first bake)
  for (let i = 0; i < 5; i += 1) host.render(mod, 2.0, { seed: caseDef.seed });
  const started = nowMs();
  let perfFrames = 0;
  for (const t of times) {
    host.render(mod, t, { seed: caseDef.seed });
    perfFrames += 1;
  }
  const perFrame = (nowMs() - started) / perfFrames;
  h.check(perFrame < 40, `${label} frameAt + full scene host render averages ${perFrame.toFixed(2)} ms < 40 ms (${perfFrames} frames at 320x180)`);
}

// ---- shared [case] blocks -----------------------------------------------------------------------

/** [case] screen layer: drawn last + really paints over the caster. */
function runScreenLayerCase(caseDef, times) {
  const { mod } = caseDef;
  const evidence = screenMarkerEvidence(caseDef, mod.duration * 0.36);
  h.check(evidence.markers.length === caseDef.counts.screen, `[case] [${mod.id}] all ${caseDef.counts.screen} near item(s) are screen-layer entries (markers at call index ${evidence.markers.map((marker) => marker.index).join("/")})`);
  h.check(JSON.stringify(evidence.markers.map((marker) => marker.label)) === JSON.stringify(caseDef.screenOrder), `[case] [${mod.id}] screen draw order = [${caseDef.screenOrder.join(", ")}]`);
  h.check(evidence.firstMarker > 0, `[case] [${mod.id}] the screen layer starts after ${evidence.firstMarker} ground/world/actor draw calls`);
  h.check(evidence.clothFillIndex >= 0 && evidence.clothFillIndex < evidence.firstMarker, `[case] [${mod.id}] the caster sprite is painted before the near screen layer (cloth fill at call ${evidence.clothFillIndex}, first screen marker at ${evidence.firstMarker})`);
  h.check(evidence.fillsAfter.length > 250, `[case] [${mod.id}] the near screen layer paints after every world entry (${evidence.fillsAfter.length} fills after the first screen marker)`);
  const overlap = findScreenOverActor(caseDef, times);
  if (!overlap) {
    h.fail(`[case] [${mod.id}] no near-layer fill found over a caster pixel to prove the near layer is in front`);
  } else {
    h.check(
      overlap.color !== overlap.actorColor,
      `[case] [${mod.id}] a near-layer fill (${overlap.label}) paints over the caster at (${overlap.x},${overlap.y}) t=${overlap.t.toFixed(2)}s: frame pixel ${overlap.color} (actor pixel was ${overlap.actorColor})`,
    );
  }
}

/** [case] far world layer sorts behind every actor/pillar. */
function runSortCase(caseDef) {
  const { mod } = caseDef;
  const result = worldBehindSceneChecks(caseDef);
  h.check(result.worldEntries.length === caseDef.counts.world, `[case] [${mod.id}] ${caseDef.counts.world} far world entries participate in depth sorting (${result.worldEntries.map((entry) => entry.label).join(", ")})`);
  h.check(
    JSON.stringify(result.worldEntries.map((entry) => entry.label).sort()) === JSON.stringify([...caseDef.worldLabels].sort()),
    `[case] [${mod.id}] the world entries are exactly the far band sheets (${caseDef.worldLabels.join(", ")})`,
  );
  h.check(
    result.allBehind,
    `[case] [${mod.id}] every far world entry sorts behind all actors/pillar: max far sortY ${Math.max(...result.worldEntries.map((entry) => entry.sortY)).toFixed(1)} < min scene sortY ${result.minSceneSortY.toFixed(1)} - 8 px`,
  );
  h.check(result.drawnFirst, `[case] [${mod.id}] every far world entry is drawn before the first actor/pillar (plan.order)`);
  // the actors are all still in the plan (the scene is not replaced)
  h.check(result.sceneEntries.length === 3, `[case] [${mod.id}] the plan keeps the scene's 2 actors + pillar (${result.sceneEntries.map((entry) => entry.label).join(", ")})`);
}

/** [case] the near/far streams are graded; per-sample metric accessor. */
function runGradingCase(caseDef) {
  const { mod } = caseDef;
  const metric = STREAM_METRICS[mod.id]({ seed: caseDef.seed, project: P() });
  h.check(metric.farSize > 0 && metric.nearSize > 0, `[case] [${mod.id}] both streams carry measurable per-particle sizes (far ${metric.farSize.toFixed(2)} px, near ${metric.nearSize.toFixed(2)} px)`);
  h.check(metric.sizeRatio >= metric.minSizeRatio, `[case] [${mod.id}] near-camera particles are >= ${metric.minSizeRatio}x the far ones (${metric.sizeRatio.toFixed(2)}x: ${metric.nearSize.toFixed(2)} / ${metric.farSize.toFixed(2)})`);
  h.check(metric.speedRatio >= metric.minSpeedRatio, `[case] [${mod.id}] near-camera particles move measurably faster (${metric.speedRatio.toFixed(2)}x >= ${metric.minSpeedRatio}x: ${metric.nearSpeed.toFixed(2)} vs ${metric.farSpeed.toFixed(2)} cycles/loop)`);
  h.check(metric.brightnessRatio >= metric.minBrightnessRatio, `[case] [${mod.id}] near-camera particles are lighter / brighter (${metric.brightnessRatio.toFixed(2)}x >= ${metric.minBrightnessRatio}x: ${metric.nearBrightness.toFixed(3)} vs ${metric.farBrightness.toFixed(3)})`);
  h.check(metric.noOverlap, `[case] [${mod.id}] the size distributions do not overlap (${metric.nearMinSize.toFixed(2)} px near minimum > ${metric.farMaxSize.toFixed(2)} px far maximum)`);
}

/** [case] exact same-phase pixel sets + boundary continuity of the drifting field. */
function runContinuityCase(caseDef, alphaBuckets = 1000) {
  const { mod } = caseDef;
  const seeds = [1, 2, 3, 4, 5].map((offset) => caseDef.seed + offset);
  const report = continuityReport(mod, caseDef, seeds, alphaBuckets);
  h.check(report.seamIdentical, `[case] [${mod.id}] same-phase pixel sets are bit-identical at t / t+${mod.duration} / t+${mod.duration * 2} (${seeds.length} seeds x 3 phases, item "${caseDef.continuityLabel}")`);
  h.check(
    report.boundaryOk,
    `[case] [${mod.id}] the loop-boundary frame change is on the same order as an ordinary adjacent frame (${seeds.length} seeds; worst boundary distance ${report.worstBoundary.toFixed(3)} <= min limit ${report.minLimit.toFixed(3)}, ordinary 4 ms median ${report.medianOrdinary.toFixed(3)})`,
  );
}

/** [case] different seeds give a distinct layout (rendered frame AND per-particle world telemetry). */
function runSeedLayoutCase(caseDef) {
  const { mod } = caseDef;
  const seeds = [caseDef.seed, caseDef.seed + 1, caseDef.seed + 2];
  const layout = (seed) => layoutKey(effectFrame(mod, mod.duration * 0.42, { seed }).fills);
  const frameKeys = new Set(seeds.map((seed) => JSON.stringify(layout(seed))));
  h.check(frameKeys.size === 3, `[case] [${mod.id}] each of the 3 seeds gives a distinct rendered layout (near + far + ground particles)`);
  const telemetryKeys = new Set(seeds.map((seed) => JSON.stringify(caseDef.seedProbe(seed))));
  h.check(telemetryKeys.size === 3, `[case] [${mod.id}] each of the 3 seeds gives a distinct per-particle world layout (debug telemetry)`);
}

// ---- blizzard -----------------------------------------------------------------------------------

function blizzardStreamMetrics(options) {
  const project = options.project;
  const seed = options.seed;
  const times = [1.2, 2.6, 4.0, 5.6, 7.1];
  const far = [];
  const near = [];
  for (const t of times) {
    const stats = blizzard.debug.streaksAt(t, { seed, project });
    far.push(...stats.far);
    near.push(...stats.near);
  }
  const farSize = meanOf(far.map((drop) => drop.sizePx));
  const nearSize = meanOf(near.map((drop) => drop.sizePx));
  const farSpeed = meanOf(far.map((drop) => drop.crossingsPerLoop));
  const nearSpeed = meanOf(near.map((drop) => drop.crossingsPerLoop));
  const farBrightness = meanOf(far.map((drop) => drop.brightness));
  const nearBrightness = meanOf(near.map((drop) => drop.brightness));
  return {
    farSize,
    nearSize,
    farSpeed,
    nearSpeed,
    farBrightness,
    nearBrightness,
    sizeRatio: nearSize / farSize,
    speedRatio: nearSpeed / farSpeed,
    brightnessRatio: nearBrightness / Math.max(1e-9, farBrightness),
    farMaxSize: Math.max(...far.map((drop) => drop.sizePx)),
    nearMinSize: Math.min(...near.map((drop) => drop.sizePx)),
    noOverlap: Math.max(...far.map((drop) => drop.sizePx)) < Math.min(...near.map((drop) => drop.sizePx)),
    minSizeRatio: 3,
    minSpeedRatio: 1.5,
    minBrightnessRatio: 1.3,
  };
}

function runBlizzardSpecific(caseDef) {
  const mod = blizzard;
  const seed = caseDef.seed;
  h.section("[blizzard] three depth layers / gust rolls / drift + spindrift on real ground");
  h.check(mod.debug.layers.far.length === 2 && !!mod.debug.layers.near, "[blizzard] three depth layers are declared (far-0, far-1 world + near screen)");
  h.check(mod.debug.gustRolls() === 2, `[blizzard] the gust wave rolls a whole 2 times a loop (${mod.debug.gustRolls()} rolls sampled)`);
  // [case] the gust wave really stretches the far streaks (len = base length x (0.7 + 0.6 * gust)) and rolls
  // across the frame, so at any instant some streaks are visibly longer than others
  const gustStats = [];
  for (const t of [1.2, 3.2, 5.1, 7.1]) gustStats.push(...mod.debug.streaksAt(t, { seed, project: P() }).far);
  h.check(
    gustStats.every((drop) => Math.abs(drop.lenPx - drop.baseLenPx * drop.gustStretch) < 1e-9),
    `[case] [blizzard] every far streak's length is its own base length x the local gust stretch (0.7 + 0.6 * gust) (${gustStats.length} streaks)`,
  );
  const stretches = gustStats.map((drop) => drop.gustStretch);
  const stretchRatio = Math.max(...stretches) / Math.min(...stretches);
  h.check(stretchRatio > 1.3, `[case] [blizzard] the gust wave visibly stretches streaks across the frame (longest/shortest gust stretch ${stretchRatio.toFixed(2)}x > 1.3x, range ${Math.min(...stretches).toFixed(2)}..${Math.max(...stretches).toFixed(2)})`);
  const gustSpread = Math.max(...gustStats.map((drop) => drop.gust)) - Math.min(...gustStats.map((drop) => drop.gust));
  h.check(gustSpread > 0.5, `[case] [blizzard] the gust rolls across the frame within a single frame (gust range ${gustSpread.toFixed(2)} > 0.5)`);

  // [case] the tiling fields scroll a WHOLE number of tiles per loop
  const shift0 = mod.debug.sheetShift(0);
  const shift1 = mod.debug.sheetShift(1);
  h.check(Number.isInteger(mod.debug.sheets.far.tilesPerLoop) && Number.isInteger(mod.debug.sheets.near.tilesPerLoop), "[case] [blizzard] both blown-snow sheets declare a whole number of field tiles per loop");
  h.check(shift1.far - shift0.far === mod.debug.fieldWidth * mod.debug.sheets.far.tilesPerLoop, `[case] [blizzard] the far sheet field advances ${mod.debug.sheets.far.tilesPerLoop} whole tiles a loop (${shift1.far - shift0.far} cells)`);
  h.check(shift1.near - shift0.near === mod.debug.fieldWidth * mod.debug.sheets.near.tilesPerLoop, `[case] [blizzard] the near sheet field advances ${mod.debug.sheets.near.tilesPerLoop} whole tiles a loop (${shift1.near - shift0.near} cells)`);
  h.check(shift1.spindrift - shift0.spindrift === mod.debug.fieldWidth * 4, `[case] [blizzard] the spindrift field advances 4 whole tiles a loop (${shift1.spindrift - shift0.spindrift} cells)`);

  // [case] exact same-phase identity for both sheets
  const sheetKeys = (t) => pixKey(itemFills(host.plan(mod, t, { seed }), "blizzard-near-sheet"));
  const hazeKeys = (t) => pixKey(itemFills(host.plan(mod, t, { seed }), "blizzard-far-haze"));
  const seamOk = [0.5, 2.35, 4.8].every((t) => {
    const a = JSON.stringify(sheetKeys(t));
    const b = JSON.stringify(hazeKeys(t));
    return a === JSON.stringify(sheetKeys(t + mod.duration)) && a === JSON.stringify(sheetKeys(t + 2 * mod.duration)) && b === JSON.stringify(hazeKeys(t + mod.duration)) && b === JSON.stringify(hazeKeys(t + 2 * mod.duration));
  });
  h.check(seamOk, "[case] [blizzard] near + far blown-snow sheet pixel sets are bit-identical at t / t+8 / t+16 (integer-tile scroll, no seam residue)");

  // [case] ground drift / spindrift anchored at real world points
  const anchors = mod.debug.groundAnchors;
  const plan = host.plan(mod, 3.2, { seed });
  const driftEntry = entryByLabel(plan, "blizzard-drift");
  const spindriftEntry = entryByLabel(plan, "blizzard-spindrift");
  const dustEntry = entryByLabel(plan, "blizzard-dust");
  h.check(
    driftEntry && driftEntry.groundPoint.x === anchors.drift.x && driftEntry.groundPoint.y === anchors.drift.y,
    `[case] [blizzard] the drift's ground sort anchor is the real world crest point (${anchors.drift.x}, ${(+anchors.drift.y).toFixed(2)})`,
  );
  h.check(
    spindriftEntry && spindriftEntry.groundPoint.y === anchors.spindrift.y,
    "[case] [blizzard] spindrift is anchored at the drift crest's world ground point",
  );
  h.check(dustEntry && Number.isFinite(dustEntry.groundPoint.y), "[blizzard] the snow-dusting sheet has a real world ground anchor");
  const driftAt = mod.debug.driftAt(3.2, { project: P() });
  const driftAnchorScreen = P()({ x: anchors.drift.x, y: anchors.drift.y, z: 0 });
  h.check(driftAt.anchor.screen.x === driftAnchorScreen.x && driftAt.anchor.screen.y === driftAnchorScreen.y, "[case] [blizzard] project(drift world anchor) matches the projected ground point used for drawing");
  const driftFills = itemFills(plan, "blizzard-drift");
  let crestOk = true;
  for (const probe of driftAt.crest) {
    const hit = driftFills.some(
      (fill) => fill.color === probe.color && Math.abs(fill.x - Math.round(probe.screen.x)) <= 2 && Math.abs(fill.y - Math.round(probe.screen.y)) <= 2,
    );
    if (!hit) crestOk = false;
  }
  h.check(crestOk, `[case] [blizzard] the white drift crest is painted at project(world crest) for all ${driftAt.crest.length} world-x probes`);
  // every drift fill sits at/below its own column's crest line in world space
  let driftWorldOk = true;
  for (const fill of driftFills) {
    if (fill.w < 2) continue; // texture/streak specks
    const worldX = fill.x - 160;
    const crestScreenY = P()({ x: worldX, y: mod.debug.crestAt(worldX), z: 0 }).y;
    if (fill.y < crestScreenY - 2) driftWorldOk = false;
  }
  h.check(driftWorldOk, "[case] [blizzard] every drift body fill is anchored below the drift crest world line (no screen-fixed snow band)");
  // spindrift ink hugs the crest world line
  const spindriftFills = itemFills(plan, "blizzard-spindrift");
  let spindriftOk = spindriftFills.length > 40;
  for (const fill of spindriftFills) {
    const worldX = fill.x - 160;
    const crestScreenY = P()({ x: worldX, y: mod.debug.crestAt(worldX), z: 0 }).y;
    if (Math.abs(fill.y - crestScreenY) > 12) spindriftOk = false;
  }
  h.check(spindriftOk, `[case] [blizzard] all ${spindriftFills.length} spindrift fills stay within 12 px of the drift crest's world line`);

  // near sheet vs far haze: both carried by the screen / world layer respectively
  const farHazeEntry = entryByLabel(host.plan(mod, 3.2, { seed }), "blizzard-far-haze");
  h.check(farHazeEntry.kind === "world" && entryByLabel(host.plan(mod, 3.2, { seed }), "blizzard-near-sheet").kind === "screen", "[blizzard] the near whiteout is a screen item while the far whiteout is a world item (layer split)");
}

function runCherrySpecific(caseDef) {
  const mod = cherryBlossoms;
  const seed = caseDef.seed;
  h.section("[cherry-blossoms] spiral fall onto real ground / flash on flip / spinning blossoms / scatter");

  // landing points are real 2D world ground points and the ground layer draws the petals there
  const times = [0.9, 2.2, 3.4, 4.8, 6.1, 7.4, 8.6, 9.5];
  let landed = null;
  let landedSnapshot = null;
  for (const t of times) {
    const snapshot = mod.debug.petalsAt(t, { seed, project: P() });
    if (snapshot.landed.length >= 3) {
      landed = t;
      landedSnapshot = snapshot;
      break;
    }
  }
  if (!landedSnapshot) {
    h.fail("[case] [cherry-blossoms] no frame with landed petals found");
  } else {
    const farLanded = landedSnapshot.landed.filter((petal) => petal.stream === "far");
    const nearLanded = landedSnapshot.landed.filter((petal) => petal.stream === "near");
    h.check(farLanded.length > 0 && nearLanded.length > 0, `[case] [cherry-blossoms] both streams have petals lying on the floor at t=${landed}s (far ${farLanded.length}, near ${nearLanded.length})`);
    let anchorOk = true;
    for (const petal of landedSnapshot.landed) {
      const expected = P()(petal.worldLanding);
      if (dist2(petal.landingScreen, expected) > 1e-9) anchorOk = false;
      if (!(petal.fade > 0 && petal.fade <= 1)) anchorOk = false;
    }
    h.check(anchorOk, `[case] [cherry-blossoms] every landed petal's anchor is project(its own real world ground point) (${landedSnapshot.landed.length} petals)`);
    const farPlan = host.plan(mod, landed, { seed });
    const farInk = itemFills(farPlan, "cherry-ground-far");
    const nearInk = itemFills(farPlan, "cherry-ground-near");
    const inkAt = (fills, point, radius) => fills.some((fill) => Math.hypot(fill.x - point.x, fill.y - point.y) <= radius);
    h.check(farLanded.every((petal) => inkAt(farInk, petal.landingScreen, petal.sizePx + 3)), "[case] [cherry-blossoms] the far ground item paints every landed far petal at its projected world point");
    h.check(nearLanded.every((petal) => inkAt(nearInk, petal.landingScreen, petal.sizePx + 3)), "[case] [cherry-blossoms] the near ground item paints every landed near petal at its projected world point");
  }

  // a falling near petal converges onto its own landing point (spiral damps out exactly at touchdown)
  let convergence = null;
  for (const t of times) {
    const snapshot = mod.debug.petalsAt(t, { seed, project: P() });
    const candidate = snapshot.near.find((petal) => petal.air && petal.progress > 0.94);
    if (candidate) {
      convergence = { t, petal: candidate };
      break;
    }
  }
  if (!convergence) {
    h.fail("[case] [cherry-blossoms] no near petal close to touchdown found");
  } else {
    const { petal } = convergence;
    const distance = dist2(petal.screen, petal.landingScreen);
    h.check(distance < 12, `[case] [cherry-blossoms] a near petal at ${(petal.progress * 100).toFixed(1)}% of its fall is within ${distance.toFixed(2)} px of its landing point (the spiral damps out exactly at touchdown)`);
  }

  // flash on flip: a petal turned full-face to the light paints a white pixel at its own projected position
  let flash = null;
  for (const t of times) {
    const snapshot = mod.debug.petalsAt(t, { seed, project: P() });
    const candidate = snapshot.far.find((petal) => petal.flash) ?? snapshot.near.find((petal) => petal.flash);
    if (candidate) {
      flash = { t, petal: candidate };
      break;
    }
  }
  if (!flash) {
    h.fail("[case] [cherry-blossoms] no flashing petal found");
  } else {
    const label = flash.petal.layer === "far" ? "cherry-petals-far" : "cherry-petals-near";
    const fills = itemFills(host.plan(mod, flash.t, { seed }), label);
    const hit = fills.find(
      (fill) => fill.color === "#ffffff" && Math.abs(fill.x - Math.round(flash.petal.screen.x)) <= 1 && Math.abs(fill.y - (Math.round(flash.petal.screen.y) - 1)) <= 1,
    );
    h.check(!!hit, `[case] [cherry-blossoms] a full-face petal at t=${flash.t}s flashes a white pixel at its own projected point (${Math.round(flash.petal.screen.x)},${Math.round(flash.petal.screen.y) - 1})`);
    h.check(flash.petal.flip > 0.9, `[cherry-blossoms] the flash triggers exactly when the flip crosses the lit face (flip ${flash.petal.flip.toFixed(3)} > 0.9)`);
  }

  // whole blossoms: five petals round a gold heart, spinning as they sink
  const blossomSnapshot = mod.debug.petalsAt(6.4, { seed, project: P() });
  const blossom = blossomSnapshot.blossoms.find((entry) => entry.alpha > 0.5);
  h.check(blossomSnapshot.blossoms.length >= 3, `[case] [cherry-blossoms] whole blossoms are mixed in among the petals (${blossomSnapshot.blossoms.length} visible at t=6.4s)`);
  if (!blossom) {
    h.fail("[case] [cherry-blossoms] no fully opaque blossom to inspect");
  } else {
    const blossomFills = itemFills(host.plan(mod, 6.4, { seed }), "cherry-blossoms");
    const heart = blossomFills.find((fill) => fill.color === "#ffe08a" && Math.hypot(fill.x - blossom.screen.x, fill.y - blossom.screen.y) <= 2);
    h.check(!!heart, `[case] [cherry-blossoms] the blossom's gold heart is painted at its projected world point (${blossom.screen.x.toFixed(1)}, ${blossom.screen.y.toFixed(1)})`);
    h.check(blossomFills.length > 60, `[cherry-blossoms] the blossom item paints five-petal flowers (${blossomFills.length} fills while ${blossomSnapshot.blossoms.length} blossoms are visible)`);
    const later = mod.debug.petalsAt(6.9, { seed, project: P() }).blossoms.find((entry) => entry.slot === blossom.slot);
    h.check(!!later && later.rot !== blossom.rot, `[case] [cherry-blossoms] the whole blossom spins as it sinks (rot ${blossom.rot.toFixed(3)} -> ${later ? later.rot.toFixed(3) : "gone"})`);
    const sunk = mod.debug.petalsAt(7.4, { seed, project: P() }).blossoms.find((entry) => entry.slot === blossom.slot);
    h.check(!sunk || sunk.screen.y > blossom.screen.y, "[cherry-blossoms] blossoms sink downwards as they spin");
  }

  // the static scatter is laid out on real world ground points
  const scatter = mod.debug.scatterAt({ seed, project: P() });
  const scatterPlan = host.plan(mod, 0.7, { seed });
  const scatterInk = itemFills(scatterPlan, "cherry-scatter");
  const sampledScatter = [0, 7, 15, 23, 31, 39, 45].map((slot) => scatter[slot]);
  h.check(
    sampledScatter.every((petal) => Math.hypot(petal.screen.x - P()(petal.world).x, petal.screen.y - P()(petal.world).y) < 1e-9),
    "[case] [cherry-blossoms] the scatter's screen positions are project(world) of real ground points",
  );
  h.check(
    sampledScatter.every((petal) => scatterInk.some((fill) => Math.hypot(fill.x - petal.screen.x, fill.y - petal.screen.y) <= 4)),
    "[case] [cherry-blossoms] the ground item paints scattered petals at their projected world points",
  );
  const spreadX = Math.max(...scatter.map((petal) => petal.world.x)) - Math.min(...scatter.map((petal) => petal.world.x));
  const spreadY = Math.max(...scatter.map((petal) => petal.world.y)) - Math.min(...scatter.map((petal) => petal.world.y));
  h.check(spreadX > 250 && spreadY > 180, `[cherry-blossoms] the scatter spreads over the whole floor in both axes (${spreadX.toFixed(0)} x ${spreadY.toFixed(0)} world units)`);

  // every fall is a whole number of loops -> the stream is periodic
  const falls = [];
  for (const t of [0.4, 1.3, 2.7]) {
    const snapshot = mod.debug.petalsAt(t, { seed });
    for (const petal of [...snapshot.far, ...snapshot.near]) falls.push(petal.fallsPerLoop);
  }
  h.check(falls.every((m) => Number.isInteger(m)), `[cherry-blossoms] every petal falls a whole number of times per loop (${[...new Set(falls)].sort().join("/")} falls/loop)`);
}

function runLeavesSpecific(caseDef) {
  const mod = fallingLeaves;
  const seed = caseDef.seed;
  h.section("[falling-leaves] pendulum drop / pale flipped back / lit highlight / litter on real ground");

  // [case] the pendulum speeds through the bottom of each arc (and slows at the turnarounds)
  const profile = mod.debug.swingProfile();
  h.check(profile.ratio > 1.8, `[case] [falling-leaves] the pendulum fall speed varies along a swing (max/min ${profile.ratio.toFixed(2)}x > 1.8, min ${profile.min.toFixed(2)} max ${profile.max.toFixed(2)})`);
  h.check(profile.max > profile.min * 1.5, "[falling-leaves] the drop really speeds through the bottom of the arc");

  // [case] the flipped back shows paler colours than the deep front face
  let backLeaf = null;
  let backSnapshot = null;
  for (const t of [0.7, 1.6, 2.5, 3.4, 4.3, 5.2, 6.1, 7.0, 7.9, 8.8, 9.7]) {
    const snapshot = mod.debug.leavesAt(t, { seed, project: P() });
    const candidate = snapshot.far.find((leaf) => leaf.back) ?? snapshot.near.find((leaf) => leaf.back);
    if (candidate) {
      backLeaf = candidate;
      backSnapshot = { t, snapshot };
      break;
    }
  }
  if (!backLeaf) {
    h.fail("[case] [falling-leaves] no leaf showing its pale back found");
  } else {
    const front = mod.debug.faceOf(backLeaf.rampIndex, false);
    const back = mod.debug.faceOf(backLeaf.rampIndex, true);
    const lumas = (colors) => meanOf(colors.map((color) => luma(color)));
    const channelSpread = (color) => {
      const value = Number.parseInt(color.slice(1), 16);
      const r = (value >> 16) & 255;
      const g = (value >> 8) & 255;
      const b = value & 255;
      return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    };
    h.check(
      lumas(back) > lumas(front) + 0.02,
      `[case] [falling-leaves] a flipped leaf shows a palette-paler back (back avg luma ${lumas(back).toFixed(3)} > front ${lumas(front).toFixed(3)} + 0.02; ramp ${backLeaf.rampIndex})`,
    );
    h.check(
      channelSpread(back[1]) < channelSpread(front[1]) - 0.15,
      `[case] [falling-leaves] the back is duller / desaturated (mid-shade channel spread ${channelSpread(back[1]).toFixed(3)} < front ${channelSpread(front[1]).toFixed(3)} - 0.15)`,
    );
    const label = backLeaf.stream === "leaves-near" ? "leaves-near" : backLeaf.stream;
    const fills = itemFills(host.plan(mod, backSnapshot.t, { seed }), label);
    const inked = back.filter((color) => fills.some((fill) => fill.color === color));
    h.check(inked.length >= 2, `[case] [falling-leaves] the rotated leaf really paints the pale back colours (${inked.length}/${back.length} back-face colours present in the item's fills)`);
    h.check(backLeaf.flip < -0.25, `[falling-leaves] the pale back only shows past edge-on (flip ${backLeaf.flip.toFixed(3)} < -0.25)`);
  }

  // [case] a leaf turned full-face to the light catches a highlight at its own projected position
  let litLeaf = null;
  for (const t of [0.7, 1.6, 2.5, 3.4, 4.3, 5.2, 6.1, 7.0, 7.9, 8.8, 9.7]) {
    const snapshot = mod.debug.leavesAt(t, { seed, project: P() });
    const candidate = snapshot.far.find((leaf) => leaf.lit) ?? snapshot.near.find((leaf) => leaf.lit);
    if (candidate) {
      litLeaf = { t, leaf: candidate };
      break;
    }
  }
  if (!litLeaf) {
    h.fail("[case] [falling-leaves] no lit leaf found");
  } else {
    const label = litLeaf.leaf.stream === "leaves-near" ? "leaves-near" : litLeaf.leaf.stream;
    const fills = itemFills(host.plan(mod, litLeaf.t, { seed }), label);
    const ramp = mod.debug.palette[litLeaf.leaf.rampIndex];
    const hx = litLeaf.leaf.screen.x - Math.cos(litLeaf.leaf.tilt) * litLeaf.leaf.sizePx * 0.3;
    const hy = litLeaf.leaf.screen.y - Math.sin(litLeaf.leaf.tilt) * litLeaf.leaf.sizePx * 0.3 - 1;
    h.check(
      fills.some((fill) => fill.color === ramp[5] && Math.hypot(fill.x - hx, fill.y - hy) <= 1.5),
      `[case] [falling-leaves] a leaf at t=${litLeaf.t}s that turns to the light paints its bright highlight at its own projected edge (${hx.toFixed(1)},${hy.toFixed(1)})`,
    );
    h.check(litLeaf.leaf.flip > 0.86, `[falling-leaves] the highlight triggers exactly when the flip crosses the lit face (flip ${litLeaf.leaf.flip.toFixed(3)} > 0.86)`);
  }

  // [case] the litter and every just-landed leaf are real world ground points
  const litter = mod.debug.litterAt({ seed, project: P() });
  const litterPlan = host.plan(mod, 0.6, { seed });
  const litterInk = itemFills(litterPlan, "leaves-litter");
  const sampled = [0, 5, 11, 18, 25, 32, 39].map((slot) => litter[slot]);
  h.check(
    sampled.every((leaf) => Math.hypot(leaf.screen.x - P()(leaf.world).x, leaf.screen.y - P()(leaf.world).y) < 1e-9),
    "[case] [falling-leaves] the litter's screen positions are project(world) of real ground points",
  );
  h.check(
    sampled.every((leaf) => litterInk.some((fill) => Math.hypot(fill.x - leaf.screen.x, fill.y - leaf.screen.y) <= 5)),
    "[case] [falling-leaves] the litter item paints leaves at their projected world points",
  );
  const litterAnchor = entryByLabel(litterPlan, "leaves-litter");
  h.check(litterAnchor.kind === "ground" && litterAnchor.groundPoint.y === mod.debug.layers.litter.y[0], "[falling-leaves] the litter is a ground-layer item anchored on the litter band's world line");

  // landed leaves: real world landing points, drawn lying flat at project(world)
  let landed = null;
  for (const t of [0.8, 1.9, 3.0, 4.1, 5.2, 6.3, 7.4, 8.5, 9.6]) {
    const snapshot = mod.debug.leavesAt(t, { seed, project: P() });
    if (snapshot.landed.length >= 4) {
      landed = { t, snapshot };
      break;
    }
  }
  if (!landed) {
    h.fail("[case] [falling-leaves] no frame with enough landed leaves found");
  } else {
    const plan = host.plan(mod, landed.t, { seed });
    const ink = itemFills(plan, "leaves-landed");
    let anchorOk = true;
    for (const leaf of landed.snapshot.landed) {
      const expected = P()(leaf.worldLanding);
      if (dist2(leaf.landingScreen, expected) > 1e-9) anchorOk = false;
      if (!ink.some((fill) => Math.hypot(fill.x - expected.x, fill.y - expected.y) <= leaf.sizePx + 3)) anchorOk = false;
    }
    h.check(anchorOk, `[case] [falling-leaves] every just-landed leaf (${landed.snapshot.landed.length} at t=${landed.t}s) lies at project(its real world landing point) in the ground layer`);
    // a landing leaf's own world point is a 2-D point (x and y are independent hashes, not the band diagonal)
    const xs = landed.snapshot.landed.map((leaf) => leaf.worldLanding.x);
    const ys = landed.snapshot.landed.map((leaf) => leaf.worldLanding.y);
    h.check(Math.max(...xs) - Math.min(...xs) > 20 && Math.max(...ys) - Math.min(...ys) > 4, "[falling-leaves] landing points are genuinely 2-D (independent x and y)");
  }

  // [case] the gust carries a whole number of cycles and really displaces the leaves
  const gust0 = mod.debug.gustAt(0);
  const gust1 = mod.debug.gustAt(1);
  h.check(Math.abs(gust0 - gust1) < 1e-9, `[case] [falling-leaves] the gust wave is exactly periodic over one loop (${gust0.toFixed(6)} == ${gust1.toFixed(6)})`);
  h.check(Math.abs(gust0) > 1, "[falling-leaves] the gust is non-trivial (the leaves are really blown sideways)");
  let maxGustOffset = 0;
  for (const t of [1.1, 2.7, 4.4, 6.2, 8.3]) {
    const snapshot = mod.debug.leavesAt(t, { seed });
    for (const leaf of snapshot.far) maxGustOffset = Math.max(maxGustOffset, Math.abs(leaf.gustOffset));
  }
  h.check(maxGustOffset > 2, `[case] [falling-leaves] the gust measurably offsets the falling leaves in world x (max |offset| ${maxGustOffset.toFixed(2)} world units)`);
  const gustCycles = mod.debug.gustCycles;
  h.check(JSON.stringify([...gustCycles]) === JSON.stringify([1, 3]), "[falling-leaves] the gust keeps the upstream one 1-cycle + one 3-cycle sine (whole cycles per loop)");

  // every fall is a whole number of loops
  const falls = [];
  for (const t of [0.4, 1.3, 2.7]) {
    const snapshot = mod.debug.leavesAt(t, { seed });
    for (const leaf of [...snapshot.far, ...snapshot.near]) falls.push(leaf.fallsPerLoop);
  }
  h.check(falls.every((m) => Number.isInteger(m)), `[falling-leaves] every leaf falls a whole number of times per loop (${[...new Set(falls)].sort().join("/")} falls/loop)`);
}

// ---- grading metric wiring --------------------------------------------------------------------

const STREAM_METRICS = { blizzard: blizzardStreamMetrics };
STREAM_METRICS["cherry-blossoms"] = (options) => {
  const project = options.project;
  const seed = options.seed;
  const far = [];
  const near = [];
  for (const t of [1.1, 2.3, 3.5, 4.7, 6.0, 7.2, 8.4, 9.6]) {
    const snapshot = cherryBlossoms.debug.petalsAt(t, { seed, project });
    far.push(...snapshot.far);
    near.push(...snapshot.near);
  }
  const farSize = meanOf(far.map((petal) => petal.sizePx));
  const nearSize = meanOf(near.map((petal) => petal.sizePx));
  const farSpeed = meanOf(far.map((petal) => petal.fallsPerLoop));
  const nearSpeed = meanOf(near.map((petal) => petal.fallsPerLoop));
  const farBrightness = meanOf(far.map((petal) => petal.brightness));
  const nearBrightness = meanOf(near.map((petal) => petal.brightness));
  return {
    farSize,
    nearSize,
    farSpeed,
    nearSpeed,
    farBrightness,
    nearBrightness,
    sizeRatio: nearSize / farSize,
    speedRatio: nearSpeed / farSpeed,
    brightnessRatio: nearBrightness / farBrightness,
    farMaxSize: Math.max(...far.map((petal) => petal.sizePx)),
    nearMinSize: Math.min(...near.map((petal) => petal.sizePx)),
    noOverlap: Math.max(...far.map((petal) => petal.sizePx)) < Math.min(...near.map((petal) => petal.sizePx)),
    minSizeRatio: 1.6,
    minSpeedRatio: 1.8,
    minBrightnessRatio: 1.1,
  };
};
STREAM_METRICS["falling-leaves"] = (options) => {
  const project = options.project;
  const seed = options.seed;
  const far = [];
  const near = [];
  for (const t of [1.1, 2.3, 3.5, 4.7, 6.0, 7.2, 8.4, 9.6]) {
    const snapshot = fallingLeaves.debug.leavesAt(t, { seed, project });
    far.push(...snapshot.far);
    near.push(...snapshot.near);
  }
  const farSize = meanOf(far.map((leaf) => leaf.sizePx));
  const nearSize = meanOf(near.map((leaf) => leaf.sizePx));
  const farSpeed = meanOf(far.map((leaf) => leaf.fallsPerLoop));
  const nearSpeed = meanOf(near.map((leaf) => leaf.fallsPerLoop));
  const farBrightness = fallingLeaves.debug.brightness.far;
  const nearBrightness = fallingLeaves.debug.brightness.near;
  return {
    farSize,
    nearSize,
    farSpeed,
    nearSpeed,
    farBrightness,
    nearBrightness,
    sizeRatio: nearSize / farSize,
    speedRatio: nearSpeed / farSpeed,
    brightnessRatio: nearBrightness / farBrightness,
    farMaxSize: Math.max(...far.map((leaf) => leaf.sizePx)),
    nearMinSize: Math.min(...near.map((leaf) => leaf.sizePx)),
    noOverlap: Math.max(...far.map((leaf) => leaf.sizePx)) < Math.min(...near.map((leaf) => leaf.sizePx)),
    minSizeRatio: 1.8,
    minSpeedRatio: 1.3,
    minBrightnessRatio: 1.3,
  };
};

// ---- reference players -------------------------------------------------------------------------

async function runReferencePlayers() {
  h.section("side-view original reference players (runtime/player.js under the DOM stub)");
  const dom = installDomStub();
  try {
    for (const caseDef of CASES) {
      const { mod, upstream } = caseDef;
      const label = `[${mod.id}]`;
      const canvas = createFakeCanvas();
      let ref;
      try {
        ref = mod.createReferencePlayer({ canvas, seed: caseDef.seed, scale: 1 });
        await ref.ready;
      } catch (error) {
        h.fail(`${label} createReferencePlayer threw: ${error.message}`);
        continue;
      }
      h.check(!!ref.player && !!ref.meta, `${label} reference player is ready (${ref.meta?.name})`);
      h.check(
        ref.meta && ref.meta.name === upstream.name && ref.meta.duration === upstream.duration && ref.meta.loop === upstream.loop && ref.meta.bg === upstream.bg,
        `${label} original meta = ${JSON.stringify({ name: ref.meta?.name, duration: ref.meta?.duration, loop: ref.meta?.loop, bg: ref.meta?.bg })}`,
      );
      h.check(ref.meta.size?.[0] === upstream.size[0] && ref.meta.size?.[1] === upstream.size[1], `${label} original canvas size = ${upstream.size.join("x")}`);
      const t = Math.min(ref.meta.duration * 0.55, mod.duration * 0.55);
      ref.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === upstream.size[0] && image.height === upstream.size[1], `${label} original renders a full-size frame at ${t.toFixed(2)}s`);
      const counts = new Map();
      for (let i = 0; i < image.data.length; i += 4) {
        const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      let mode = 0;
      for (const count of counts.values()) mode = Math.max(mode, count);
      const effectPixels = image.width * image.height - mode;
      h.check(effectPixels > 100, `${label} original frame has visible weather pixels (${effectPixels} px differ from the backdrop)`);
      let hash = 2166136261 >>> 0;
      for (let i = 0; i < image.data.length; i += 1) hash = Math.imul(hash ^ image.data[i], 16777619) >>> 0;
      ref.render(t);
      const again = lastCompositedImage(canvas);
      let hash2 = 2166136261 >>> 0;
      for (let i = 0; i < again.data.length; i += 1) hash2 = Math.imul(hash2 ^ again.data[i], 16777619) >>> 0;
      h.check(hash === hash2, `${label} original seek is deterministic for the same t/seed`);
      ref.dispose();
      h.check(ref.player === null, `${label} original player disposes cleanly`);
    }
  } finally {
    dom.restore();
  }
}

// ---- run ----------------------------------------------------------------------------------------

export async function run(harness) {
  h = harness;
  for (const caseDef of CASES) runGeneric(caseDef);
  for (const caseDef of CASES) {
    runScreenLayerCase(caseDef, caseDef.mod === blizzard ? [0.6, 1.4, 2.2, 3.0, 3.8, 4.6, 5.4, 6.2, 7.0, 7.8] : [0.8, 1.7, 2.6, 3.5, 4.4, 5.3, 6.2, 7.1, 8.0, 8.9, 9.8]);
  }
  for (const caseDef of CASES) runSortCase(caseDef);
  for (const caseDef of CASES) runGradingCase(caseDef);
  for (const caseDef of CASES) runSeedLayoutCase(caseDef);
  runContinuityCase(CASES[0], 20);
  runContinuityCase(CASES[1]);
  runContinuityCase(CASES[2]);
  runBlizzardSpecific(CASES[0]);
  runCherrySpecific(CASES[1]);
  runLeavesSpecific(CASES[2]);
  await runReferencePlayers();
}

// standalone runner -------------------------------------------------------------------------------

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
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    console.log(h.failures.map((line) => `  - ${line}`).join("\n"));
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}