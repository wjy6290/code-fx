// Acceptance suite for the Line-E S8 "storm" slice: grow-storm (pixelfx:lightning/storm-cloud + pixelfx:weather/storm).
//
//   node work/oblique/samples/test/grow-storm.test.mjs
//
// Drives the REAL gallery scene host (work/oblique/scene) through test/scene-support.mjs, so every frame checked
// here is exactly what the gallery plays: fixed oblique projection, world-depth sorting against the actors and the
// pillar, the screen layer drawn last, and Canvas state isolation.
//
// Generic checks (COMMON.md §4) run for BOTH samples: interface/registry fields, the real host accepting 14+
// frames per sample, determinism and out-of-order seek, eight facings (direction-independent content), integer
// design pixels, the exact loop seam across two period boundaries with Jaccard continuity at the boundary,
// never-empty frames, the horizontal side-view original through runtime/player.js (DOM stub) and the <40 ms budget.
//
// Case-specific checks, each able to catch a S8-specific adaptation bug ([case] prefix):
//   storm-cloud (representative sample of the group):
//     [case] cloud billboard is world-anchored: translating the host projection translates every cloud pixel 1:1
//     [case] cloud pixels follow the projected world billows (anchor fixed; billows only wobble a few px)
//     [case] cloud base is clipped flat and the cloud stays high above the floor (top half of the screen)
//     [case] exactly one ground strike per loop (contiguous ground-contact episode, pixel evidence)
//     [case] strike landing point is one fixed world point; scorch / hot ink / sparks sit at project(landing)
//     [case] every rain drop lands on a real world point and each splash is anchored on its own landing point
//     [case] internal discharges (fixed upstream frames) light the cloud from the inside, and light the rain
//     [case] far world rain sorts behind every actor/pillar, near screen rain is drawn after the actors
//     [case] the two rain layers are measurably graded (size / speed / brightness)
//     [case] the upstream 90-frame / 30 fps quantisation is exact, incl. the fixed discharge and bolt frames
//     [case] same-phase cloud ink is bit-identical and continuous across the 3 s boundary
//   storm:
//     [case] cloud deck is world-anchored (projection translation) and spans the whole top band
//     [case] the 10 s loop has exactly ONE ground strike (double flash on the same channel, single episode)
//     [case] the double flash: two bright peaks 0.3 s apart with a dark gap; leader -> stroke -> restrike
//     [case] the strike channel is real 3D world geometry ending bit-exactly on the fixed landing point
//     [case] scorch / floor glow / sparks are all at project(landing); the static scorch is seam-identical
//     [case] every rain drop lands on a real world point and each splash is anchored on its own landing point
//     [case] far world rain sheets sort behind every actor/pillar, near screen rain is drawn after the actors
//     [case] the two rain layers are measurably graded (size / speed / brightness)
//     [case] the strike lights the cloud from inside, the rain and the wet floor; the full-screen flash stays <=0.2
//     [case] sheet lightning and the far flicker light the cloud later in the loop (fixed upstream times)
//     [case] same-phase cloud ink is bit-identical and continuous across the 10 s boundary

import * as stormCloud from "../fx/storm-cloud.mjs";
import * as storm from "../fx/storm.mjs";
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { PILLAR, SCENE_COLORS, pillarScreen, recordCharacterPixels } from "../../scene/index.mjs";

export const title = "grow storm: world-anchored storm clouds, two-depth rain on real landings, one ground strike/loop";

const host = createSceneHost();
const projectFn = (point) => host.api.project(point);
const P = projectFn;

const STORM_CLOUD_SPEC = Object.freeze({
  module: stormCloud,
  id: "storm-cloud",
  uid: "pixelfx:lightning/storm-cloud",
  duration: 3,
  seed: 8,
  counts: Object.freeze({ ground: 3, world: 4, screen: 2 }),
  screenOrder: Object.freeze(["storm-cloud-near-rain", "storm-cloud-flash"]),
  deckId: "storm-cloud-deck",
  groundStrikeId: "storm-cloud-strike-ground",
  sparkId: "storm-cloud-sparks",
  boltId: "storm-cloud-bolt",
  splashId: "storm-cloud-rain-splash",
  farRainIds: Object.freeze(["storm-cloud-far-rain"]),
  nearRainId: "storm-cloud-near-rain",
  strikeTime: 52 / 30,
  farLanding: (sample, sheetIndex, slot, fall, seed) => sample.debug.rain.farLandingAt(slot, fall, seed),
  refMeta: Object.freeze({ name: "Storm cloud", duration: 3, loop: true, bg: "ground", size: Object.freeze([168, 176]) }),
  refRenderT: 1.0,
});
const STORM_SPEC = Object.freeze({
  module: storm,
  id: "storm",
  uid: "pixelfx:weather/storm",
  duration: 10,
  seed: 5,
  counts: Object.freeze({ ground: 5, world: 5, screen: 2 }),
  screenOrder: Object.freeze(["storm-near-rain", "storm-flash"]),
  deckId: "storm-cloud-deck",
  groundStrikeId: "storm-strike-ground",
  sparkId: "storm-strike-spark",
  boltId: "storm-bolt",
  splashId: null,
  farRainIds: Object.freeze(["storm-far-rain-0", "storm-far-rain-1"]),
  nearRainId: "storm-near-rain",
  strikeTime: 3.0,
  farLanding: (sample, sheetIndex, slot, fall, seed) => sample.debug.rain.farLandingAt(sheetIndex, slot, fall, seed),
  refMeta: Object.freeze({ name: "Storm", duration: 10, loop: true, bg: "sky", size: Object.freeze([320, 180]) }),
  refRenderT: 1.2,
});

// ------------------------------------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------------------------------------

/** Fills produced by one plan entry alone (through the host projection). */
function drawEntry(entry, project = projectFn) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  entry.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Draw only the sample's own items (no scene actors/background) through the host's projection. */
function effectFrame(sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const entry of plan.ground) entry.draw(ctx, projectFn);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, projectFn);
  for (const entry of plan.screen) entry.draw(ctx, projectFn);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return {
    plan,
    ctx,
    fills,
    hash: hashCalls(ctx.calls),
    pixels: fills.reduce((n, call) => n + Math.max(1, call.w) * Math.max(1, call.h), 0),
  };
}

function itemOf(plan, id) {
  return (
    plan.ground.find((entry) => entry.id === id) ??
    plan.entries.find((entry) => entry.id === id) ??
    plan.screen.find((entry) => entry.id === id) ??
    null
  );
}

/** Fills of one named item of a frame (throws if the item is not present -> catches contract regressions). */
function itemFills(sample, t, id, options = {}) {
  const plan = host.plan(sample, t, options);
  const entry = itemOf(plan, id);
  if (!entry) throw new Error(`${sample.id}: no item "${id}" at t=${t}`);
  return { plan, entry, fills: drawEntry(entry) };
}

const centerX = (fill) => fill.x + (Math.max(1, fill.w) - 1) / 2;
const centerY = (fill) => fill.y + (Math.max(1, fill.h) - 1) / 2;

function inkSignature(fills) {
  const signature = new Set();
  for (const fill of fills) signature.add(`${fill.x},${fill.y},${fill.color},${Math.round(fill.alpha * 1000)}`);
  return signature;
}
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}
const medianOf = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Bresenham rasterisation identical to lib/pixel.linePx (for locating ink a streak really paints). */
function rasterLine(x0, y0, x1, y1) {
  let X0 = Math.round(x0);
  let Y0 = Math.round(y0);
  const X1 = Math.round(x1);
  const Y1 = Math.round(y1);
  const dx = Math.abs(X1 - X0);
  const dy = -Math.abs(Y1 - Y0);
  const sx = X0 < X1 ? 1 : -1;
  const sy = Y0 < Y1 ? 1 : -1;
  let err = dx + dy;
  const out = [];
  for (;;) {
    out.push([X0, Y0]);
    if (X0 === X1 && Y0 === Y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      X0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      Y0 += sy;
    }
  }
  return out;
}

/** Pixel set of a projected far streak (tail -> mid -> head, plus the bright head pixel). */
function farStreakPixels(drop) {
  const head = P(drop.head);
  const tail = P(drop.tail);
  const mid = P(drop.mid);
  return [...rasterLine(tail.x, tail.y, mid.x, mid.y), ...rasterLine(mid.x, mid.y, head.x, head.y), [Math.round(head.x), Math.round(head.y)]];
}
/** Pixel set of the near screen-layer streak (it hangs above its projected landing point). */
function nearStreakPixels(drop) {
  const G = P({ x: drop.landing.x, y: drop.landing.y, z: 0 });
  const len = drop.lenPx;
  const tail = { x: G.x - storm.debug.rain.slant * len, y: G.y - len };
  const mid = { x: G.x - storm.debug.rain.slant * len * 0.45, y: G.y - len * 0.45 };
  return [...rasterLine(tail.x, tail.y, mid.x, mid.y), ...rasterLine(mid.x, mid.y, G.x, G.y), [Math.round(G.x), Math.round(G.y)]];
}

const STONE_COLORS = new Set([SCENE_COLORS.stone, SCENE_COLORS.stoneLight, SCENE_COLORS.stoneDark, SCENE_COLORS.stoneLine, "#a9bcc4"]);

/** Find a far-streak pixel that falls inside the pillar silhouette and check the pillar really hides it. */
function findPillarOcclusion(sample, times, seed, sheetIndex) {
  const sil = pillarScreen(PILLAR);
  const left = sil.baseX - sil.halfWidth + 2;
  const right = sil.baseX + sil.halfWidth - 2;
  const top = sil.topY + 6;
  const bottom = sil.baseY - 8;
  for (const t of times) {
    const frame = host.render(sample, t, { seed });
    const states = sample.debug.rain.farDropsAt(t, { seed });
    const drops = Array.isArray(states[0]) ? states[sheetIndex] : states;
    for (const drop of drops) {
      for (const [x, y] of farStreakPixels(drop)) {
        if (x < left || x > right || y < top || y > bottom) continue;
        const pixel = pixelAt(frame, x, y);
        if (!pixel) continue;
        return { t, x, y, pixel, plan: frame.plan };
      }
    }
  }
  return null;
}

/** Find a near-streak pixel that falls on a caster sprite pixel and check the screen layer paints over it. */
function findNearActorOverlap(sample, times, seed) {
  const casterPixels = new Map();
  for (const t of times) {
    const snapshot = recordCharacterPixels({ actorId: "caster", facing: { x: 1, y: 0 }, time: t });
    casterPixels.set(t, new Map(snapshot.pixels.map((pixel) => [`${pixel.x},${pixel.y}`, pixel])));
  }
  for (const t of times) {
    const frame = host.render(sample, t, { seed });
    const states = sample.debug.rain.nearDropsAt(t, { seed });
    const drops = Array.isArray(states[0]) ? states.flat() : states;
    const actors = casterPixels.get(t);
    for (const drop of drops) {
      for (const [x, y] of nearStreakPixels(drop)) {
        const actorPixel = actors.get(`${x},${y}`);
        if (!actorPixel) continue;
        const pixel = pixelAt(frame, x, y);
        if (!pixel) continue;
        return { t, x, y, pixel, actorPixel };
      }
    }
  }
  return null;
}

/** Render call sequence with markers interleaved into the screen layer: proves the layer is drawn last. */
function screenMarkerEvidence(sample, t, seed) {
  const plan = host.plan(sample, t, { seed });
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const entry of plan.screen) {
    const original = entry.draw;
    entry.draw = (innerCtx, projectArg) => {
      innerCtx.calls.push({ op: "screen-marker", label: entry.label });
      original(innerCtx, projectArg);
    };
  }
  host.api.renderPlan(ctx, plan);
  const calls = ctx.calls;
  const markers = calls.map((call, index) => (call.op === "screen-marker" ? { index, label: call.label } : null)).filter(Boolean);
  const firstMarker = markers.length ? markers[0].index : -1;
  const clothFillIndex = calls.findIndex((call) => call.op === "fillRect" && call.color === "#3d7fb8"); // caster cloth
  const fillsAfter = calls.slice(firstMarker + 1).filter((call) => call.op === "fillRect");
  return { plan, markers, firstMarker, clothFillIndex, fillsAfter: fillsAfter.length };
}

/** Contiguous ground-strike episodes from the sample's own activity model over one full loop. */
function strikeEpisodes(sample, samples = 601) {
  let episodes = 0;
  let prev = false;
  let first = -1;
  let last = -1;
  for (let i = 0; i <= samples; i += 1) {
    const t = (i / samples) * sample.duration;
    const on = sample.debug.strike.activityAt(t) > 0.02;
    if (on && !prev) episodes += 1;
    if (on && first < 0) first = t;
    if (on) last = t;
    prev = on;
  }
  return { episodes, first, last };
}

/** Contiguous runs of "fresh strike ink" in the ground-strike item over one full loop (pixel evidence). */
function hotStrikeRuns(sample, spec, seed, samples) {
  const hot = new Set(sample.debug.strike.hotColors);
  let runs = 0;
  let prev = false;
  let first = -1;
  let last = -1;
  let hotFrames = 0;
  for (let i = 0; i <= samples; i += 1) {
    const t = (i / samples) * sample.duration;
    const fills = itemFills(sample, t, spec.groundStrikeId, { seed }).fills;
    const on = fills.some((fill) => hot.has(fill.color));
    if (on && !prev) runs += 1;
    if (on && first < 0) first = t;
    if (on) last = t;
    if (on) hotFrames += 1;
    prev = on;
  }
  return { runs, first, last, hotFrames };
}

/** Bright (lit-from-inside) cloud pixels: ramp index >= the documented bright threshold. */
function cloudStats(sample, t, seed) {
  const fills = itemFills(sample, t, "storm-cloud-deck", { seed }).fills;
  const ramp = sample.debug.cloud.ramp;
  const brightFrom = sample.debug.strike.cloudBrightFrom;
  let bright = 0;
  let sum = 0;
  let counted = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const fill of fills) {
    const index = ramp.indexOf(fill.color);
    if (index >= 0) {
      sum += index;
      counted += 1;
      if (index >= brightFrom) bright += 1;
    }
    minX = Math.min(minX, fill.x);
    maxX = Math.max(maxX, fill.x);
    minY = Math.min(minY, fill.y);
    maxY = Math.max(maxY, fill.y);
  }
  return { fills: fills.length, bright, meanIndex: counted ? sum / counted : 0, bbox: { minX, maxX, minY, maxY } };
}

/** (slot, fall) landing table per far sheet, normalised to an array of sheets. */
function farSheetsOf(sample) {
  const far = sample.debug.rain.far;
  return Array.isArray(far) ? far : [far];
}
function farStatesOf(sample, t, seed) {
  const states = sample.debug.rain.farDropsAt(t, { seed });
  return Array.isArray(states[0]) ? states : [states];
}

// ------------------------------------------------------------------------------------------------
// generic checks (COMMON.md §4) — run for both samples
// ------------------------------------------------------------------------------------------------

function interfaceChecks(h, spec) {
  const sample = spec.module;
  h.check(sample.id === spec.id, `[${spec.id}] sample id is "${spec.id}" (got ${sample.id})`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `[${spec.id}] Chinese display name present (${sample.name})`);
  h.check(sample.referenceEffectId === spec.uid, `[${spec.id}] referenceEffectId keeps the upstream UID (${sample.referenceEffectId})`);
  h.check(sample.duration === spec.duration, `[${spec.id}] upstream loop period kept (${sample.duration}s)`);
  h.check(sample.loop === true, `[${spec.id}] loop === true`);
  h.check(sample.defaultSeed === spec.seed, `[${spec.id}] defaultSeed = ${spec.seed} (got ${sample.defaultSeed})`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${spec.id}] frameAt + createReferencePlayer are functions`);
  h.check(typeof sample.description === "string" && sample.description.length > 20, `[${spec.id}] description documents the oblique rebuild`);
  const keys = sample.keyframes ?? [];
  h.check(Array.isArray(keys) && keys.length >= 4 && keys.length <= 7, `[${spec.id}] 4-7 documented keyframes (${keys.length})`);
  h.check(
    keys.every(
      (key, i) =>
        Number.isFinite(key.t) &&
        key.t >= 0 &&
        key.t < sample.duration &&
        typeof key.label === "string" &&
        key.label.length > 0 &&
        (i === 0 || key.t > keys[i - 1].t),
    ),
    `[${spec.id}] keyframes are ordered, labelled and inside one cycle`,
  );
  h.check(!!sample.debug && !!sample.debug.timeline && sample.debug.timeline.loop === true, `[${spec.id}] debug.timeline telemetry present`);
}

function hostIntegrationChecks(h, spec) {
  const sample = spec.module;
  const times = [0, 0.37, 1.13, 2.4, spec.duration * 0.31, spec.duration * 0.52, spec.duration * 0.73, spec.duration * 0.94, -0.4, spec.duration - 1e-6];
  let builds = 0;
  let countsOk = true;
  let screenOk = true;
  let throws = null;
  for (const t of times) {
    try {
      const plan = host.plan(sample, t, { seed: spec.seed });
      builds += 1;
      if (
        plan.counts.effectGround !== spec.counts.ground ||
        plan.counts.effectWorld !== spec.counts.world ||
        plan.counts.effectScreen !== spec.counts.screen
      ) {
        countsOk = false;
      }
      if (plan.screenOrder.length !== spec.screenOrder.length || plan.screenOrder.some((label, i) => label !== spec.screenOrder[i])) screenOk = false;
      for (const entry of plan.entries) if (entry.kind === "world" && (!entry.groundPoint || !Number.isFinite(entry.groundPoint.x))) screenOk = false;
    } catch (error) {
      throws = error;
      break;
    }
  }
  h.check(!throws, `[${spec.id}] the real scene host accepts frameAt at ${times.length} times (no contract violations)${throws ? `: ${throws.message}` : ""}`);
  h.check(builds === times.length && countsOk, `[${spec.id}] every frame carries ${spec.counts.ground} ground / ${spec.counts.world} world / ${spec.counts.screen} screen items`);
  h.check(builds === times.length && screenOk, `[${spec.id}] screen order is stable (${spec.screenOrder.join(", ")}) and every world item has a finite ground point`);
}

function determinismChecks(h, spec) {
  const sample = spec.module;
  const t = spec.duration * 0.317;
  const a = effectFrame(sample, t, { seed: spec.seed });
  const b = effectFrame(sample, t, { seed: spec.seed });
  h.check(a.hash === b.hash && a.pixels === b.pixels, `[${spec.id}] same (t, seed) reproduces the identical effect frame (hash ${a.hash.toString(16)}, ${a.pixels} px)`);
  const otherSeed = effectFrame(sample, t, { seed: spec.seed + 7 });
  h.check(otherSeed.hash !== a.hash, `[${spec.id}] a different seed changes the rain / bolt / cloud layout`);
  const jumpTimes = [0.21, spec.duration * 0.63, 0.37, spec.duration * 0.81, spec.duration - 0.04];
  const forward = jumpTimes.map((time) => effectFrame(sample, time, { seed: spec.seed }).hash);
  const backward = [...jumpTimes].reverse().map((time) => effectFrame(sample, time, { seed: spec.seed }).hash).reverse();
  h.check(forward.every((hash, i) => hash === backward[i]), `[${spec.id}] out-of-order seek matches a forward pass (${jumpTimes.length} jumps)`);
}

function facingChecks(h, spec) {
  const sample = spec.module;
  const t = spec.duration * 0.4;
  let rendered = 0;
  const hashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, t, { seed: spec.seed, facing: direction.facing });
    if (frame && frame.pixels > 200 && frame.fills.length > 0) rendered += 1;
    hashes.add(effectFrame(sample, t, { seed: spec.seed, facing: direction.facing }).hash);
  }
  h.check(rendered === 8, `[${spec.id}] all eight facings render a non-empty frame (${rendered}/8)`);
  h.check(hashes.size === 1, `[${spec.id}] ambient weather is direction-independent: all eight facings share one effect layout (${hashes.size} distinct)`);
  host.setFacing({ x: 1, y: 0 });
}

function pixelChecks(h, spec) {
  const sample = spec.module;
  let bad = 0;
  let total = 0;
  let frames = 0;
  for (const t of [0.1, 0.9, 1.7, 2.5, spec.duration * 0.3, spec.duration * 0.45, spec.duration * 0.6, spec.duration * 0.75, spec.duration * 0.9, spec.duration - 0.01]) {
    const frame = host.render(sample, t, { seed: spec.seed });
    bad += nonIntegerFills(frame).length;
    total += frame.fills.length;
    frames += 1;
  }
  h.check(bad === 0, `[${spec.id}] every fill lands on whole design pixels (${bad} fractional of ${total} fills, ${frames} frames incl. scene art)`);
}

function loopChecks(h, spec) {
  const sample = spec.module;
  const d = spec.duration;
  const phases = [0.05, 0.19, 0.37, 0.55, 0.73, 0.91, 0.9995]; // the last one is t = duration - ε
  let seams = 0;
  const mismatches = [];
  for (const phase of phases) {
    const t = phase * d;
    const h0 = effectFrame(sample, t, { seed: spec.seed }).hash;
    const h1 = effectFrame(sample, t + d, { seed: spec.seed }).hash;
    const h2 = effectFrame(sample, t + 2 * d, { seed: spec.seed }).hash;
    if (h0 === h1 && h1 === h2) seams += 1;
    else mismatches.push(phase.toFixed(2));
  }
  h.check(seams === phases.length, `[${spec.id}] [case] loop seam is bit-identical: hash(t) == hash(t+${d}) == hash(t+2*${d}) at ${phases.length} phases${mismatches.length ? ` (mismatch ${mismatches.join(",")})` : ""}`);
  const probes = [0, 1e-9, d - 1e-6, d, d + 1.5, -0.5, -d - 0.5, d * 7.25];
  let neverEmpty = true;
  let minPixels = Infinity;
  for (const t of probes) {
    const raw = sample.frameAt(t, { seed: spec.seed, resolveAnchor: host.api.resolveAnchor });
    const frame = effectFrame(sample, t, { seed: spec.seed });
    minPixels = Math.min(minPixels, frame.pixels);
    if (!Array.isArray(raw) || raw.length === 0 || frame.plan.counts.effectWorld === 0 || frame.pixels < 400) neverEmpty = false;
  }
  h.check(neverEmpty, `[${spec.id}] frameAt never returns an empty frame, including 0, duration-ε, duration and negative / rolled-over time (${probes.length} probes)`);
  // boundary continuity: the change across the seam must be the same order as an ordinary adjacent frame
  const boundaryOk = [];
  const detail = [];
  for (const seed of [1, 3, 7]) {
    const baselines = [0.13, 0.31, 0.47, 0.62, 0.79].map((p) => p * d);
    const ordinary = baselines.map((t) => inkDistance(inkSignature(effectFrame(sample, t - 0.004, { seed }).fills), inkSignature(effectFrame(sample, t + 0.004, { seed }).fills)));
    const ordinaryMedian = medianOf(ordinary);
    const ordinaryMax = Math.max(...ordinary);
    const limit = Math.max(ordinaryMedian * 1.5, ordinaryMax * 1.2);
    const boundary = inkDistance(inkSignature(effectFrame(sample, d - 0.002, { seed }).fills), inkSignature(effectFrame(sample, d + 0.002, { seed }).fills));
    const boundary16 = inkDistance(inkSignature(effectFrame(sample, 2 * d - 0.002, { seed }).fills), inkSignature(effectFrame(sample, 2 * d + 0.002, { seed }).fills));
    if (boundary <= limit && boundary16 <= limit) boundaryOk.push(seed);
    else detail.push(`seed ${seed}: ${boundary.toFixed(3)}/${boundary16.toFixed(3)} > ${limit.toFixed(3)}`);
  }
  h.check(boundaryOk.length === 3, `[${spec.id}] [case] the loop boundary is continuous: ${d}s / ${2 * d}s Jaccard change is the same order as ordinary 4 ms frames (${boundaryOk.length}/3 seeds${detail.length ? `; ${detail.join("; ")}` : ""})`);
}

async function referencePlayerChecks(h, spec) {
  const sample = spec.module;
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: spec.seed, scale: 1 });
    await ref.ready;
    h.check(!!ref.player, `[${spec.id}] createReferencePlayer built the runtime player for the vendored original`);
    h.check(
      ref.meta && ref.meta.name === spec.refMeta.name && ref.meta.duration === spec.refMeta.duration && ref.meta.loop === true && ref.meta.bg === spec.refMeta.bg,
      `[${spec.id}] original meta loaded (${ref.meta?.name}, ${ref.meta?.duration}s, loop ${ref.meta?.loop}, bg ${ref.meta?.bg})`,
    );
    h.check(canvas.width === spec.refMeta.size[0] && canvas.height === spec.refMeta.size[1], `[${spec.id}] original renders at its own size ${spec.refMeta.size.join("x")} (canvas ${canvas.width}x${canvas.height})`);
    ref.render(spec.refRenderT);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width === spec.refMeta.size[0] && image.height === spec.refMeta.size[1], `[${spec.id}] original composited a full ${spec.refMeta.size.join("x")} frame`);
    let mode = 0;
    const counts = new Map();
    if (image) {
      for (let i = 0; i < image.data.length; i += 4) {
        const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const n of counts.values()) mode = Math.max(mode, n);
    }
    const lit = image ? image.width * image.height - mode : 0;
    h.check(lit > 300, `[${spec.id}] original frame has visible effect pixels (${lit} px differ from the backdrop)`);
    const hash = image ? hashBuffer(image.data) : 0;
    ref.render(spec.refRenderT);
    h.check(hashBuffer(lastCompositedImage(canvas).data) === hash, `[${spec.id}] original seek is deterministic (hash ${hash.toString(16)})`);
    ref.dispose();
    h.check(ref.player === null, `[${spec.id}] original player disposes cleanly`);
  } finally {
    dom.restore();
  }
}

function performanceCheck(h, spec) {
  const sample = spec.module;
  for (let i = 0; i < 6; i += 1) host.render(sample, (i / 6) * spec.duration, { seed: spec.seed });
  const measured = [];
  for (let i = 0; i < 7; i += 1) {
    const startedAt = nowMs();
    host.render(sample, ((i + 0.5) / 7) * spec.duration, { seed: spec.seed });
    measured.push(nowMs() - startedAt);
  }
  const worst = Math.max(...measured);
  h.check(worst < 40, `[${spec.id}] frameAt + full scene host render stays under the 40 ms budget (max ${worst.toFixed(2)} ms, median ${medianOf(measured).toFixed(2)} ms over 7 frames)`);
}

// ------------------------------------------------------------------------------------------------
// storm-cloud case checks
// ------------------------------------------------------------------------------------------------

function cloudWorldAnchorChecks(h, spec, sample, seed) {
  const t = sample.duration * 0.4;
  const plan = host.plan(sample, t, { seed });
  const entry = plan.entries.find((candidate) => candidate.id === spec.deckId);
  if (!entry) {
    h.fail(`[case] ${spec.id}: the cloud deck world item "${spec.deckId}" is missing`);
    return;
  }
  const anchorFills = drawEntry(entry, projectFn);
  const shift = { x: 37, y: -11 };
  const shiftedProject = (point) => {
    const q = projectFn(point);
    return { x: q.x + shift.x, y: q.y + shift.y };
  };
  const shiftedFills = drawEntry(entry, shiftedProject);
  const key = (fill) => `${fill.x},${fill.y},${fill.color},${Math.round(fill.alpha * 1000)}`;
  const anchorSet = new Set(anchorFills.map(key));
  let mismatched = 0;
  for (const fill of shiftedFills) if (!anchorSet.has(`${fill.x - shift.x},${fill.y - shift.y},${fill.color},${Math.round(fill.alpha * 1000)}`)) mismatched += 1;
  h.check(anchorFills.length > 500, `[case] ${spec.id}: the cloud deck paints real ink (${anchorFills.length} px in one frame)`);
  h.check(
    shiftedFills.length === anchorFills.length && mismatched === 0,
    `[case] ${spec.id}: translating the host projection by (+37,-11) translates EVERY cloud pixel 1:1 (${anchorFills.length} fills, ${mismatched} mismatched) -> the cloud is world-anchored, not a screen-fixed pattern`,
  );
  // the same must hold for the far rain sheet: its streaks are generated from world landing points
  const farId = spec.farRainIds[0];
  const farEntry = plan.entries.find((candidate) => candidate.id === farId);
  if (farEntry) {
    const a = drawEntry(farEntry, projectFn);
    const b = drawEntry(farEntry, shiftedProject);
    const farSet = new Set(a.map(key));
    let farMismatch = 0;
    for (const fill of b) if (!farSet.has(`${fill.x - shift.x},${fill.y - shift.y},${fill.color},${Math.round(fill.alpha * 1000)}`)) farMismatch += 1;
    h.check(b.length === a.length && farMismatch === 0 && a.length > 20, `[case] ${spec.id}: far rain streaks are world geometry too (${a.length} fills shift 1:1, ${farMismatch} mismatched)`);
  }
}

function cloudBillowChecks(h, spec, sample, seed) {
  const times = [0, 0.13, 0.37, 0.71, 1.23, 1.8, 2.47];
  const base = sample.debug.cloud.billowsAt(0, seed).filter((billow) => !billow.transient);
  const baseScreen = base.map((billow) => P({ x: billow.x, y: billow.y, z: billow.z }));
  let maxDrift = 0;
  let billowsOk = true;
  for (const t of times) {
    const billows = sample.debug.cloud.billowsAt(t, seed).filter((billow) => !billow.transient);
    if (billows.length !== base.length) billowsOk = false;
    for (let i = 0; i < billows.length; i += 1) {
      const screen = P({ x: billows[i].x, y: billows[i].y, z: billows[i].z });
      maxDrift = Math.max(maxDrift, Math.hypot(screen.x - baseScreen[i].x, screen.y - baseScreen[i].y));
      // every billow keeps its fixed ground anchor: only its gentle wobble changes (a few world units)
      if (Math.abs(billows[i].x - base[i].x) > 6 || Math.abs(billows[i].y - base[i].y) > 6) billowsOk = false;
    }
  }
  h.check(billowsOk, `[${spec.id}] [case] every persistent billow keeps its fixed world (x,y) anchor across the loop (${base.length} billows x ${times.length} times)`);
  h.check(maxDrift <= 6, `[${spec.id}] [case] billow screen positions only wobble by ${maxDrift.toFixed(2)} px over a full loop (threshold 6 px), i.e. no screen-locked drift`);
  // cloud pixels really follow the projected billows
  let hitBudget = 0;
  let checked = 0;
  for (const t of [0.13, 0.71, 1.8]) {
    const billows = sample.debug.cloud.billowsAt(t, seed).filter((billow) => !billow.transient);
    const fills = itemFills(sample, t, spec.deckId, { seed }).fills;
    for (const billow of billows) {
      if (billow.r < 7) continue;
      const screen = P({ x: billow.x, y: billow.y, z: billow.z });
      if (screen.x < 4 || screen.x > 316 || screen.y < 2) continue;
      const rx = billow.r * 1.1 + 4;
      const ry = billow.r * Math.max(0.4, billow.sq) * 0.95 + 4;
      checked += 1;
      if (fills.some((fill) => Math.abs(centerX(fill) - screen.x) <= rx && Math.abs(centerY(fill) - screen.y) <= ry)) hitBudget += 1;
    }
  }
  h.check(checked > 10 && hitBudget / checked >= 0.9, `[${spec.id}] [case] cloud ink is generated from the projected world billows (${hitBudget}/${checked} billow centres covered by cloud pixels)`);
}

function cloudShapeChecks(h, spec, sample, seed) {
  const t = sample.duration * 0.31;
  const stats = cloudStats(sample, t, seed);
  const anchor = sample.debug.cloud.anchor;
  h.check(anchor.baseZ >= 62 && anchor.baseZ <= 78, `[${spec.id}] cloud base sits at world z ~66 (anchor.baseZ = ${anchor.baseZ})`);
  h.check(anchor.topZ >= 100 && anchor.topZ <= 122, `[${spec.id}] cloud top sits at world z ~105-115 (anchor.topZ = ${anchor.topZ})`);
  const billows = sample.debug.cloud.billowsAt(t, seed).filter((billow) => !billow.transient);
  const minZ = Math.min(...billows.map((billow) => billow.z));
  const maxTop = Math.max(...billows.map((billow) => billow.z + billow.r * billow.sq));
  h.check(minZ >= 60 && minZ <= 80, `[${spec.id}] billow base z is inside the requested 65-75 band (min centre z ${minZ.toFixed(1)})`);
  h.check(maxTop >= 100 && maxTop <= 122, `[${spec.id}] billow tops reach the requested 105-115 band (max world top z ${maxTop.toFixed(1)})`);
  // projected high above the floor, in the top band of the design canvas
  h.check(stats.bbox.maxY <= 68 && stats.bbox.minY <= 12, `[${spec.id}] the cloud projects high above the floor (ink rows ${stats.bbox.minY}..${stats.bbox.maxY}, floor row 112)`);
  h.check(stats.bbox.maxY - stats.bbox.minY >= 20, `[${spec.id}] the cloud has real vertical extent (${stats.bbox.maxY - stats.bbox.minY} design px tall)`);
  h.check(stats.bbox.minX < 120 && stats.bbox.maxX > 200, `[${spec.id}] the cloud spans the top of the frame (ink x ${stats.bbox.minX}..${stats.bbox.maxX})`);
  // the flat base cut: no cloud pixel may sit far below the projected base line
  const baseScreen = P({ x: anchor.x, y: anchor.y, z: anchor.baseZ }).y;
  const fills = itemFills(sample, t, spec.deckId, { seed }).fills;
  let belowBase = 0;
  for (const fill of fills) if (fill.y > baseScreen + 12) belowBase += 1;
  h.check(belowBase <= Math.max(3, fills.length * 0.01), `[${spec.id}] the cloud bottom is clipped flat at the projected base line (${belowBase}/${fills.length} pixels more than 12 px below it; the scud wisps are the only loose bits)`);
  // the base line is ragged, not a straight ruled edge: the lowest cloud pixel per column varies
  const lowest = new Map();
  for (const fill of fills) {
    const x = Math.round(fill.x);
    if (!lowest.has(x) || fill.y > lowest.get(x)) lowest.set(x, fill.y);
  }
  const lows = [...lowest.values()];
  const spread = Math.max(...lows) - Math.min(...lows);
  h.check(lows.length > 80 && spread >= 2, `[${spec.id}] the cloud base edge is ragged (${lows.length} columns, lowest-row spread ${spread} px)`);
}

function strikeChecks(h, spec, sample, seed) {
  const d = sample.duration;
  const episodes = strikeEpisodes(sample, Math.round(d * 200));
  h.check(episodes.episodes === 1, `[case] ${spec.id}: exactly ONE ground-strike episode per loop (activity model: ${episodes.episodes} episode(s), active ${episodes.first?.toFixed(2)}s..${episodes.last?.toFixed(2)}s)`);
  const hot = hotStrikeRuns(sample, spec, seed, Math.round(d * 60));
  h.check(hot.runs === 1 && hot.hotFrames > 10, `[case] ${spec.id}: pixel evidence agrees - fresh strike ink appears in exactly one contiguous episode (${hot.hotFrames} hot frames, ${hot.first?.toFixed(2)}s..${hot.last?.toFixed(2)}s)`);
  // the fixed landing point
  const landing = sample.debug.strike.landingOf(seed);
  const landingBolt = sample.debug.bolt.landingOf(seed);
  h.check(
    Number.isFinite(landing.x) && Number.isFinite(landing.y) && landing.z === 0 && landing.x === landingBolt.x && landing.y === landingBolt.y,
    `[case] ${spec.id}: the strike landing is one fixed world ground point (${landing.x.toFixed(2)}, ${landing.y.toFixed(2)}, z=0) shared by the bolt and the impact`,
  );
  const boltFrames = [0, Math.round(sample.duration * 30 * 0.2), Math.round(spec.strikeTime * 30)];
  let anchorsOk = true;
  for (const frame of boltFrames) {
    const t = frame / 30;
    const plan = host.plan(sample, t, { seed });
    const boltEntry = plan.entries.find((entry) => entry.id === spec.boltId);
    const strikeEntry = plan.ground.find((entry) => entry.id === spec.groundStrikeId);
    if (!boltEntry || boltEntry.groundPoint.x !== landing.x || boltEntry.groundPoint.y !== landing.y) anchorsOk = false;
    if (!strikeEntry || strikeEntry.groundPoint.x !== landing.x || strikeEntry.groundPoint.y !== landing.y) anchorsOk = false;
  }
  h.check(anchorsOk, `[case] ${spec.id}: the bolt and the scorch item are depth-anchored on the fixed landing point at every sampled frame`);
  const G = P(landing);
  const hotColors = new Set(sample.debug.strike.hotColors);
  const hitFills = itemFills(sample, spec.strikeTime, spec.groundStrikeId, { seed }).fills;
  const hotFills = hitFills.filter((fill) => hotColors.has(fill.color));
  const maxHotDistance = hotFills.length ? Math.max(...hotFills.map((fill) => Math.hypot(centerX(fill) - G.x, centerY(fill) - G.y))) : Infinity;
  h.check(hotFills.length > 30 && maxHotDistance <= 26, `[case] ${spec.id}: the fresh impact ink sits at project(landing) = (${G.x.toFixed(1)}, ${G.y.toFixed(1)}) (${hotFills.length} hot px, max ${maxHotDistance.toFixed(1)} px from the landing point)`);
  const sparkFills = itemFills(sample, spec.strikeTime + 0.07, spec.sparkId, { seed }).fills;
  const sparkDistances = sparkFills.map((fill) => Math.hypot(centerX(fill) - G.x, centerY(fill) - G.y));
  h.check(sparkFills.length > 20 && Math.max(...sparkDistances) <= 64, `[case] ${spec.id}: sparks / skitter arcs are anchored on the same landing point (${sparkFills.length} px, max ${Math.max(...sparkDistances).toFixed(1)} px away)`);
  // a quiet frame has no fresh impact ink at all (only the permanent charred patch may remain)
  const quiet = itemFills(sample, d * 0.2, spec.groundStrikeId, { seed }).fills;
  h.check(quiet.filter((fill) => hotColors.has(fill.color)).length === 0, `[case] ${spec.id}: a quiet frame paints no fresh strike ink at the landing (only the cold charred patch)`);
}

function internalDischargeChecks(h, spec, sample, seed) {
  const discharges = sample.debug.cloud.discharges ?? sample.debug.cloud.flashes;
  if (discharges) {
    h.check(
      JSON.stringify(discharges) === JSON.stringify([[7, 2, 0.8], [8, 9, 0.55], [29, 1, 0.75], [31, 10, 1], [33, 3, 0.5], [70, 0, 0.8], [71, 4, 0.55], [72, 5, 0.35]]),
      `[${spec.id}] [case] the upstream fixed-frame internal discharge table is preserved verbatim`,
    );
    h.check(typeof sample.debug.bolt.frame === "number" && sample.debug.bolt.frame === 52 && sample.debug.bolt.flicker.length === 7, `[${spec.id}] the bolt fires on upstream frame 52 with its 7-frame flicker sequence`);
    const quietBright = cloudStats(sample, 0, seed).bright;
    const litBright = cloudStats(sample, 31 / 30, seed).bright;
    const laterBright = cloudStats(sample, 70 / 30, seed).bright;
    h.check(quietBright === 0, `[${spec.id}] [case] on a quiet frame no cloud pixel reaches the lit palette (${quietBright} bright px)`);
    h.check(litBright > 150, `[${spec.id}] [case] the fixed internal discharge at frame 31 lights the cloud from the inside (${litBright} bright cloud px vs ${quietBright})`);
    h.check(laterBright > 150, `[${spec.id}] [case] the second discharge burst at frame 70 also lights the cloud inside (${laterBright} bright px)`);
    const boltBright = cloudStats(sample, sample.debug.bolt.frame / 30, seed).bright;
    h.check(boltBright > 80, `[${spec.id}] [case] the bolt's departure from the cloud also lights the billow it leaves (${boltBright} bright px)`);
    // the same flash lights the rain
    const brightRain = new Set([sample.debug.cloud.ramp[7], sample.debug.cloud.ramp[8], sample.debug.cloud.ramp[9], "#ffffff", "#58a6ff", "#9ed8ff"]);
    const rainAtQuiet = itemFills(sample, 0, spec.farRainIds[0], { seed }).fills;
    const rainAtFlash = itemFills(sample, 31 / 30, spec.farRainIds[0], { seed }).fills;
    const quietLit = rainAtQuiet.filter((fill) => brightRain.has(fill.color)).length;
    const flashLit = rainAtFlash.filter((fill) => brightRain.has(fill.color)).length;
    h.check(quietLit === 0 && flashLit > 10, `[${spec.id}] [case] the flash also lights the rain (${flashLit} bright rain px during the discharge vs ${quietLit} quiet)`);
  }
}

function rainLandingChecks(h, spec, sample, seed, t) {
  const sheets = farSheetsOf(sample);
  const farStates = farStatesOf(sample, t, seed);
  let headAnchorsOk = true;
  let bandOk = true;
  let farChecked = 0;
  farStates.forEach((drops, sheetIndex) => {
    const sheet = sheets[sheetIndex];
    for (const drop of drops) {
      farChecked += 1;
      if (drop.head.y !== drop.landing.y || drop.head.z !== drop.zHead) headAnchorsOk = false;
      if (drop.zHead < 0 || drop.zHead > 66) bandOk = false;
      if (drop.landing.x < sheet.x[0] - 1e-6 || drop.landing.x > sheet.x[1] + 1e-6) bandOk = false;
      if (drop.landing.y < sheet.y[0] - 1e-6 || drop.landing.y > sheet.y[1] + 1e-6) bandOk = false;
    }
  });
  h.check(headAnchorsOk && farChecked > 50, `[${spec.id}] [case] far rain streaks fall on their own world landing points (${farChecked} drops: head.y == landing.y, head.z == fall height)`);
  h.check(bandOk, `[${spec.id}] [case] far rain lands inside its declared world band, below the cloud base (z in [0,66])`);
  const nearDrops = (() => {
    const states = sample.debug.rain.nearDropsAt(t, { seed });
    return Array.isArray(states[0]) ? states.flat() : states;
  })();
  let nearHeadOk = true;
  let nearChecked = 0;
  for (const drop of nearDrops) {
    nearChecked += 1;
    if (!Number.isFinite(drop.landing.x) || !Number.isFinite(drop.landing.y)) nearHeadOk = false;
  }
  h.check(nearHeadOk && nearChecked > 20, `[${spec.id}] [case] near rain drops carry real world landing points (${nearChecked} drops)`);
  // the near screen-layer streak head is painted exactly at project(landing)
  const nearFills = itemFills(sample, t, spec.nearRainId, { seed }).fills;
  let headPainted = 0;
  for (const drop of nearDrops.slice(0, 24)) {
    const G = P({ x: drop.landing.x, y: drop.landing.y, z: 0 });
    if (nearFills.some((fill) => Math.abs(fill.x - Math.round(G.x)) <= 1 && Math.abs(fill.y - Math.round(G.y)) <= 1)) headPainted += 1;
  }
  h.check(headPainted >= 22, `[${spec.id}] [case] near rain streak heads are painted at project(world landing) (${headPainted}/24 sampled drops)`);
  // splashes: every splash world point is the landing table entry of its own (slot, fall), and it paints there
  const farSplashes = sample.debug.rain.farSplashesAt(t, { seed });
  const nearSplashes = sample.debug.rain.nearSplashesAt(t, { seed });
  let splashAnchorsOk = true;
  for (const splash of farSplashes) {
    const expected = spec.farLanding(sample, splash.sheetIndex ?? 0, splash.slot, splash.fallIndex, seed);
    if (Math.hypot(splash.world.x - expected.x, splash.world.y - expected.y) > 1e-9) splashAnchorsOk = false;
  }
  for (const splash of nearSplashes) {
    const expected = sample.debug.rain.nearLandingAt(splash.slot, splash.fallIndex, seed);
    if (Math.hypot(splash.world.x - expected.x, splash.world.y - expected.y) > 1e-9) splashAnchorsOk = false;
  }
  h.check(farSplashes.length + nearSplashes.length > 20 && splashAnchorsOk, `[${spec.id}] [case] every splash is anchored on the 2-D world landing point of the fall that created it (${farSplashes.length} far + ${nearSplashes.length} near)`);
  const splashFills = spec.splashId ? itemFills(sample, t, spec.splashId, { seed }).fills : [...itemFills(sample, t, "storm-far-splash", { seed }).fills, ...itemFills(sample, t, "storm-near-splash", { seed }).fills];
  let painted = 0;
  let sampled = 0;
  for (const splash of [...farSplashes, ...nearSplashes].slice(0, 40)) {
    const G = P({ x: splash.world.x, y: splash.world.y, z: 0 });
    sampled += 1;
    if (splashFills.some((fill) => Math.hypot(centerX(fill) - G.x, centerY(fill) - G.y) <= 4 + 6 * splash.size)) painted += 1;
  }
  h.check(painted >= Math.ceil(sampled * 0.9), `[${spec.id}] [case] every sampled splash paints its crown at project(landing) (${painted}/${sampled})`);
}

function layeringChecks(h, spec, seed) {
  const sample = spec.module;
  const t = spec.duration * 0.3;
  const plan = host.plan(sample, t, { seed });
  const sceneSortY = plan.entries.filter((entry) => entry.kind === "actor" || entry.kind === "pillar").map((entry) => entry.sortY);
  const minSceneSortY = Math.min(...sceneSortY);
  const farEntries = plan.entries.filter((entry) => entry.kind === "world" && spec.farRainIds.includes(entry.label));
  h.check(farEntries.length === spec.farRainIds.length, `[${spec.id}] every far rain sheet is a world-layer depth batch (${farEntries.map((entry) => entry.label).join(", ")})`);
  h.check(
    farEntries.every((entry) => entry.sortY < minSceneSortY - 8),
    `[${spec.id}] [case] far world rain sorts behind every actor and the pillar (max far sortY ${Math.max(...farEntries.map((entry) => entry.sortY)).toFixed(1)} < min scene sortY ${minSceneSortY.toFixed(1)} - 8)`,
  );
  h.check(
    spec.farRainIds.every((id) => plan.order.indexOf(id) < plan.order.indexOf("pillar")),
    `[${spec.id}] [case] both far sheets are drawn before the pillar sprite (it occludes them)`,
  );
  const occlusion = findPillarOcclusion(sample, [spec.duration * 0.17, spec.duration * 0.3, spec.duration * 0.44, spec.duration * 0.58, spec.duration * 0.71], seed, 0);
  if (!occlusion) {
    h.fail(`[case] ${spec.id}: no far-rain / pillar overlap found to verify occlusion`);
  } else {
    h.check(STONE_COLORS.has(occlusion.pixel.color), `[case] ${spec.id}: a far rain streak crossing the pillar is hidden by it (pixel ${occlusion.x},${occlusion.y} at t=${occlusion.t.toFixed(2)}s is stone ${occlusion.pixel.color})`);
  }
  const nearIds = spec.screenOrder.filter((id) => id.includes("near-rain"));
  h.check(plan.screenOrder.includes(nearIds[0]), `[${spec.id}] the near rain sheet is a screen-layer entry (${plan.screenOrder.join(", ")})`);
  // marker evidence: the near rain (screen layer) is drawn after every world entry, actor sprite included
  const evidence = screenMarkerEvidence(sample, t, seed);
  h.check(evidence.markers.length === spec.counts.screen && evidence.firstMarker > 0, `[${spec.id}] [case] both screen items are drawn last (marker call indices ${evidence.markers.map((m) => m.index).join("/")})`);
  h.check(evidence.clothFillIndex >= 0 && evidence.clothFillIndex < evidence.firstMarker, `[${spec.id}] [case] the actor sprite is painted before the near rain screen layer`);
  h.check(evidence.fillsAfter > 150, `[${spec.id}] [case] the near rain sheet paints after every world entry (${evidence.fillsAfter} fills after the first screen marker)`);
  const overlap = findNearActorOverlap(sample, [spec.duration * 0.13, spec.duration * 0.27, spec.duration * 0.41, spec.duration * 0.55, spec.duration * 0.69, spec.duration * 0.83], seed);
  if (!overlap) {
    h.fail(`[case] ${spec.id}: no near-rain / caster overlap found to verify the near layer is in front`);
  } else {
    h.check(overlap.pixel.color !== overlap.actorPixel.color, `[case] ${spec.id}: a near streak crossing the caster paints over the actor (pixel ${overlap.x},${overlap.y} at t=${overlap.t.toFixed(2)}s: ${overlap.pixel.color} vs actor ${overlap.actorPixel.color})`);
  }
}

function gradingChecks(h, spec, seed) {
  const sample = spec.module;
  const t = spec.duration * 0.32;
  const farStates = farStatesOf(sample, t, seed).flat();
  const nearStates = (() => {
    const states = sample.debug.rain.nearDropsAt(t, { seed });
    return Array.isArray(states[0]) ? states.flat() : states;
  })();
  const avg = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0) / list.length;
  const farSize = avg(farStates, (drop) => drop.sizePx);
  const nearSize = avg(nearStates, (drop) => drop.sizePx);
  const farSpeed = avg(farStates, (drop) => drop.fallsPerLoop);
  const nearSpeed = avg(nearStates, (drop) => drop.fallsPerLoop);
  const farBright = avg(farStates, (drop) => drop.brightness);
  const nearBright = avg(nearStates, (drop) => drop.brightness);
  h.check(nearSize >= farSize * 2.5, `[${spec.id}] [case] the near rain sheet is measurably longer than the far one (${nearSize.toFixed(1)} px vs ${farSize.toFixed(1)} px = ${(nearSize / farSize).toFixed(1)}x >= 2.5x)`);
  h.check(nearSpeed >= farSpeed * 1.5, `[${spec.id}] [case] the near drops fall measurably faster (${nearSpeed.toFixed(1)} vs ${farSpeed.toFixed(1)} falls/loop = ${(nearSpeed / farSpeed).toFixed(2)}x >= 1.5x)`);
  h.check(nearBright >= farBright + 2, `[${spec.id}] [case] the near drops are measurably brighter (palette index ${nearBright.toFixed(2)} vs ${farBright.toFixed(2)})`);
}

function quantChecks(h, spec, sample, seed) {
  // 90-frame / 30 fps quantisation for storm-cloud; 1/30000 s snap for storm
  if (sample.debug.timeline.frames === 90) {
    let frameOk = true;
    for (const t of [0, 0.01, 0.999, 1.7234, 2.9876, -0.02, -1.4, 3.6]) {
      const expected = ((Math.round(t * 30) % 90) + 90) % 90;
      if (sample.debug.frameOf(t) !== expected) frameOk = false;
    }
    h.check(frameOk, `[${spec.id}] [case] frameOf(t) = round(t*30) mod 90 for arbitrary (including negative) times`);
    let sameFrameOk = true;
    for (const frame of [0, 7, 29, 51, 52, 70, 88]) {
      const t0 = (frame + 0.02) / 30;
      const t1 = (frame + 0.48) / 30;
      if (effectFrame(sample, t0, { seed }).hash !== effectFrame(sample, t1, { seed }).hash) sameFrameOk = false;
    }
    h.check(sameFrameOk, `[${spec.id}] [case] every t that rounds to the same frame renders the identical frame (7 frame cells)`);
    h.check(sample.debug.timeline.fps === 30 && sample.debug.timeline.frames === 90 && sample.debug.timeline.duration === 3, `[${spec.id}] upstream 3 s / 30 fps / 90 frame cycle preserved`);
  } else {
    const steps = sample.debug.timeline.steps;
    const perLoop = sample.debug.timeline.stepsPerLoop;
    h.check(steps === 30000 && perLoop === 300000, `[${spec.id}] [case] time is snapped to upstream's 1/30000 s grid (10000 ms x 3, whole number of steps per loop)`);
    let sameStepOk = true;
    for (const t of [0.1234, 2.3456, 5.4321, 9.1234]) {
      const q = Math.round(t * steps);
      const a = effectFrame(sample, (q + 0.4) / steps, { seed }).hash;
      const b = effectFrame(sample, (q - 0.4) / steps, { seed }).hash;
      if (a !== b) sameStepOk = false;
    }
    h.check(sameStepOk, `[${spec.id}] [case] every t snapped to the same 1/30000 s step renders the identical frame`);
  }
  // same-phase ink is bit-identical + the seam is continuous for the cloud item specifically
  const cloudSeam = [];
  for (const phase of [0.07, 0.29, 0.51, 0.73]) {
    const t = phase * sample.duration;
    const a = inkSignature(itemFills(sample, t, spec.deckId, { seed }).fills);
    const b = inkSignature(itemFills(sample, t + sample.duration, spec.deckId, { seed }).fills);
    const c = inkSignature(itemFills(sample, t + 2 * sample.duration, spec.deckId, { seed }).fills);
    if (JSON.stringify([...a]) === JSON.stringify([...b]) && JSON.stringify([...b]) === JSON.stringify([...c])) cloudSeam.push(phase);
  }
  h.check(cloudSeam.length === 4, `[${spec.id}] [case] the cloud item's ink is bit-identical at t, t+${sample.duration}, t+2*${sample.duration} (${cloudSeam.length}/4 phases)`);
  const ordinary = [0.16, 0.34, 0.48, 0.66].map((p) => {
    const t = p * sample.duration;
    return inkDistance(inkSignature(itemFills(sample, t - 0.004, spec.deckId, { seed }).fills), inkSignature(itemFills(sample, t + 0.004, spec.deckId, { seed }).fills));
  });
  const limit = Math.max(medianOf(ordinary) * 1.5, Math.max(...ordinary) * 1.2);
  const boundary = inkDistance(inkSignature(itemFills(sample, sample.duration - 0.002, spec.deckId, { seed }).fills), inkSignature(itemFills(sample, sample.duration + 0.002, spec.deckId, { seed }).fills));
  h.check(boundary <= limit, `[${spec.id}] [case] the cloud ink is continuous across the loop boundary (Jaccard ${boundary.toFixed(3)} <= ordinary limit ${limit.toFixed(3)})`);
}

// ------------------------------------------------------------------------------------------------
// storm case checks (extra)
// ------------------------------------------------------------------------------------------------

function stormDoubleFlashChecks(h, sample, seed) {
  const flash = (t) => sample.debug.bolt.flashAt(t);
  h.check(flash(2.5) === 0 && flash(2.9) === 0, "[storm] the sky is dark before the leader reaches the floor");
  h.check(flash(3.0) > 0.9, `[case] storm: first stroke peak at t=3.0 (flash ${flash(3.0).toFixed(2)})`);
  h.check(flash(3.3) > 0.8, `[case] storm: restrike peak at t=3.3 (flash ${flash(3.3).toFixed(2)})`);
  h.check(flash(3.25) === 0, "[case] storm: the double flash has a dark gap between the two strokes (flash(3.25) = 0), i.e. two peaks, not one long fade");
  h.check(flash(3.0) > flash(3.15) && flash(3.3) > flash(3.45), "[storm] both strokes are single-frame peaks that decay over the next frames");
  const leader = sample.debug.bolt.leaderAt(2.9);
  h.check(leader > 0.05, `[storm] a stepped leader flickers on the way down before the first stroke (leader(2.9) = ${leader.toFixed(2)})`);
  h.check(sample.debug.bolt.stateAt(2.9)?.kind === "leader", "[storm] the bolt item draws the leader before t=3.0");
  h.check(sample.debug.bolt.stateAt(3.0)?.kind === "stroke" && sample.debug.bolt.stateAt(3.0).hero === true, "[storm] the first stroke is the hero frame (white-hot core)");
  h.check(sample.debug.bolt.stateAt(3.3)?.kind === "stroke" && sample.debug.bolt.stateAt(3.3).variant === 2, "[storm] the restrike re-uses the channel with the thinner fork variant");
  const activity = strikeEpisodes(sample, 3001);
  h.check(activity.episodes === 1, `[case] storm: the double flash is one ground-contact episode per loop (${activity.episodes} episode)`);
  h.check(activity.first >= 2.99 && activity.last <= 5.1, `[storm] the ground-contact episode is bridged between the strokes and cools before the seam (${activity.first.toFixed(2)}s..${activity.last.toFixed(2)}s)`);
}

function stormChannelChecks(h, sample, seed) {
  const landing = sample.debug.bolt.landingOf(seed);
  const paths = sample.debug.bolt.channelOf(seed, 1);
  const flat = paths.flatMap((path) => path.pts);
  h.check(paths.length >= 2 && flat.length > 20, `[case] storm: the strike channel is a forked 3D world polyline (${paths.length} paths, ${flat.length} points)`);
  const last = paths[0].pts[paths[0].pts.length - 1];
  h.check(last.x === landing.x && last.y === landing.y && last.z === landing.z, "[case] storm: the channel's last point is bit-exactly the fixed world landing point");
  const zs = flat.map((point) => point.z);
  h.check(Math.max(...zs) > 55 && Math.min(...zs) < 35, `[storm] the channel really spans from the cloud base (max z ${Math.max(...zs).toFixed(1)}) down toward the floor (min z ${Math.min(...zs).toFixed(1)})`);
  const xs = flat.map((point) => point.x);
  const ys = flat.map((point) => point.y);
  h.check(Math.max(...xs) - Math.min(...xs) > 10 && Math.max(...ys) - Math.min(...ys) > 6, "[storm] the channel leans through the world (jagged in world x and y, not a screen overlay)");
  const variant2 = sample.debug.bolt.channelOf(seed, 2);
  h.check(variant2.length >= 2 && variant2[0].pts.length > 10, "[storm] the restrike has its own (shorter-fork) channel geometry");
  // the leader reaches a little further each 30 Hz frame
  const zLimits = [2.7, 2.8, 2.9, 2.96].map((t) => sample.debug.bolt.stateAt(t)?.zLimit).filter((z) => typeof z === "number");
  let descending = true;
  for (let i = 1; i < zLimits.length; i += 1) if (!(zLimits[i] < zLimits[i - 1] + 1e-9)) descending = false;
  h.check(descending, `[storm] the stepped leader's reach descends frame by frame (${zLimits.map((z) => z.toFixed(1)).join(" -> ")})`);
}

function stormLightingChecks(h, spec, sample, seed) {
  const t = 3.0;
  const quiet = cloudStats(sample, 0, seed);
  const struck = cloudStats(sample, t, seed);
  h.check(quiet.bright === 0, `[storm] [case] quiet cloud has no lit-palette pixels (${quiet.bright})`);
  h.check(struck.bright > 500, `[storm] [case] the strike lights the cloud deck from the inside (${struck.bright} bright px, mean ramp index ${quiet.meanIndex.toFixed(2)} -> ${struck.meanIndex.toFixed(2)})`);
  h.check(struck.meanIndex > quiet.meanIndex + 0.8, "[storm] [case] the whole cloud's mean palette index rises measurably while the strike burns");
  const sources = sample.debug.cloud.sourcesAt(t);
  h.check(sources.length === 1 && sources[0].k === 1 && sources[0].z > 55, `[storm] the bolt root is the light source at t=3.0 (${JSON.stringify(sources[0])})`);
  // rain is lit by the flash near the strike
  const brightRain = new Set(["#c6ebff", "#78b8ff", "#ffffff", "#6a6cff", "#e4f6ff"]);
  const quietRain = itemFills(sample, 0.7, "storm-near-rain", { seed }).fills;
  const flashRain = itemFills(sample, t, "storm-near-rain", { seed }).fills;
  const quietBrightCount = quietRain.filter((fill) => brightRain.has(fill.color)).length;
  const flashBrightCount = flashRain.filter((fill) => brightRain.has(fill.color)).length;
  h.check(flashBrightCount > quietBrightCount + 20, `[storm] [case] the flash lights the near rain sheet (${flashBrightCount} bright px vs ${quietBrightCount} on a quiet frame)`);
  // the wet floor lights up as well
  const quietFloor = new Set(itemFills(sample, 0.7, "storm-floor", { seed }).fills.map((fill) => fill.color));
  const flashFloor = new Set(itemFills(sample, t, "storm-floor", { seed }).fills.map((fill) => fill.color));
  h.check(!quietFloor.has("#78b8ff") && flashFloor.has("#78b8ff"), "[storm] [case] the wet floor catches the lightning (lightning-tinted pool pixels only on flash frames)");
  // controlled full-screen flash: bright but never opaque
  const quietFlash = itemFills(sample, 0.7, "storm-flash", { seed }).fills;
  const flashItem = itemFills(sample, t, "storm-flash", { seed }).fills;
  const peakAlpha = flashItem.length ? Math.max(...flashItem.map((fill) => fill.alpha)) : 0;
  h.check(quietFlash.length === 0, "[storm] no full-screen flash on a quiet frame");
  h.check(flashItem.length >= 2 && peakAlpha > 0.08 && peakAlpha <= 0.2, `[storm] [case] the full-screen flash is a controlled alpha wash (${flashItem.length} rects, peak alpha ${peakAlpha.toFixed(3)} <= 0.2, scene stays readable)`);
  h.check(flashItem.some((fill) => fill.w * fill.h >= 320 * 180), "[storm] the peak flash really covers the full frame (not just a corner)");
  // sheet lightning + far flicker later in the loop
  const sheet = sample.debug.bolt.sheetAt(6.48);
  const sheetBright = cloudStats(sample, 6.5, seed).bright;
  const farBright = cloudStats(sample, 8.62, seed).bright;
  h.check(sheet > 0.5 && sheetBright > 200, `[storm] [case] sheet lightning swells inside the clouds at t~6.4-6.5 (sheet ${sheet.toFixed(2)}, ${sheetBright} bright cloud px)`);
  h.check(farBright > 40, `[storm] [case] the far cloud-corner flicker at t~8.6 also lights the deck (${farBright} bright px)`);
  h.check(cloudStats(sample, 6.4, seed).bright < sheetBright, "[storm] the sheet glow builds up over a few frames instead of popping on one frame");
}

function stormStrikeItemChecks(h, sample, seed) {
  const landing = sample.debug.strike.landingOf(seed);
  const staticA = inkSignature(itemFills(sample, 0, "storm-strike-ground", { seed }).fills);
  const staticB = inkSignature(itemFills(sample, sample.duration - 0.001, "storm-strike-ground", { seed }).fills);
  h.check(JSON.stringify([...staticA]) === JSON.stringify([...staticB]), "[case] storm: the permanent scorch ink is identical at the loop start and end (seam-identical ground state)");
  const hot = new Set(sample.debug.strike.hotColors);
  const hotRuns = hotStrikeRuns(sample, STORM_SPEC, seed, 301);
  h.check(hotRuns.runs === 1 && hotRuns.hotFrames > 20, `[case] storm: the fresh impact ink (scorch glow / embers / floor flash) appears in exactly one contiguous episode (${hotRuns.hotFrames} hot frames, ${hotRuns.first?.toFixed(2)}s..${hotRuns.last?.toFixed(2)}s)`);
  const G = P(landing);
  const atPeak = itemFills(sample, 3.0, "storm-strike-ground", { seed }).fills;
  const hotFills = atPeak.filter((fill) => hot.has(fill.color));
  const maxDistance = hotFills.length ? Math.max(...hotFills.map((fill) => Math.hypot(centerX(fill) - G.x, centerY(fill) - G.y))) : Infinity;
  h.check(hotFills.length > 100 && maxDistance <= 26, `[storm] the impact glow is centred on project(landing) (${hotFills.length} hot px, max ${maxDistance.toFixed(1)} px away)`);
  const sparks = itemFills(sample, 3.12, "storm-strike-spark", { seed }).fills;
  h.check(sparks.length > 40 && Math.max(...sparks.map((fill) => Math.hypot(centerX(fill) - G.x, centerY(fill) - G.y))) <= 64, `[storm] sparks and floor arcs are anchored on the same landing point (${sparks.length} px)`);
}

// ------------------------------------------------------------------------------------------------
// suite
// ------------------------------------------------------------------------------------------------

export async function run(h) {
  const startedAt = nowMs();

  // ---- storm-cloud (the representative sample of the slice) --------------------------------------
  h.section("storm-cloud: world-anchored cloud, fixed-frame discharges, one ground strike per 3 s loop");
  interfaceChecks(h, STORM_CLOUD_SPEC);
  hostIntegrationChecks(h, STORM_CLOUD_SPEC);
  determinismChecks(h, STORM_CLOUD_SPEC);
  facingChecks(h, STORM_CLOUD_SPEC);
  pixelChecks(h, STORM_CLOUD_SPEC);
  loopChecks(h, STORM_CLOUD_SPEC);
  cloudWorldAnchorChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed);
  cloudBillowChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed);
  cloudShapeChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed);
  strikeChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed);
  internalDischargeChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed);
  rainLandingChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed, 0.5);
  layeringChecks(h, STORM_CLOUD_SPEC, STORM_CLOUD_SPEC.seed);
  gradingChecks(h, STORM_CLOUD_SPEC, STORM_CLOUD_SPEC.seed);
  quantChecks(h, STORM_CLOUD_SPEC, stormCloud, STORM_CLOUD_SPEC.seed);
  await referencePlayerChecks(h, STORM_CLOUD_SPEC);
  performanceCheck(h, STORM_CLOUD_SPEC);

  // ---- storm -----------------------------------------------------------------------------------
  h.section("storm: churning world cloud deck, two-depth rain, one double-flash strike per 10 s loop");
  interfaceChecks(h, STORM_SPEC);
  hostIntegrationChecks(h, STORM_SPEC);
  determinismChecks(h, STORM_SPEC);
  facingChecks(h, STORM_SPEC);
  pixelChecks(h, STORM_SPEC);
  loopChecks(h, STORM_SPEC);
  cloudWorldAnchorChecks(h, STORM_SPEC, storm, STORM_SPEC.seed);
  cloudBillowChecks(h, STORM_SPEC, storm, STORM_SPEC.seed);
  cloudShapeChecks(h, STORM_SPEC, storm, STORM_SPEC.seed);
  strikeChecks(h, STORM_SPEC, storm, STORM_SPEC.seed);
  stormDoubleFlashChecks(h, storm, STORM_SPEC.seed);
  stormChannelChecks(h, storm, STORM_SPEC.seed);
  stormLightingChecks(h, STORM_SPEC, storm, STORM_SPEC.seed);
  stormStrikeItemChecks(h, storm, STORM_SPEC.seed);
  rainLandingChecks(h, STORM_SPEC, storm, STORM_SPEC.seed, 3.2);
  layeringChecks(h, STORM_SPEC, STORM_SPEC.seed);
  gradingChecks(h, STORM_SPEC, STORM_SPEC.seed);
  quantChecks(h, STORM_SPEC, storm, STORM_SPEC.seed);
  await referencePlayerChecks(h, STORM_SPEC);
  performanceCheck(h, STORM_SPEC);

  h.check(true, `grow storm suite completed in ${((nowMs() - startedAt) / 1000).toFixed(2)}s`);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-storm.test.mjs`
// ------------------------------------------------------------------------------------------------
import { pathToFileURL } from "node:url";

async function main() {
  const harness = createHarness();
  const startedAt = nowMs();
  try {
    await run(harness);
  } catch (error) {
    harness.fail(`suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(harness.lines.join("\n"));
  const okCount = harness.lines.filter((line) => line.startsWith("ok ")).length;
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  if (harness.failures.length) {
    console.log(`\nFAILED ${harness.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}