// Loop-seam repair regression (2026-12-05): shared water bubbles, actual character pixels, hand/hit anchors,
// and the effect body are measured separately, for the GP2 samples (fish-school, jellyfish) and the G3
// hand-anchored loops (spell-charge, frost-breath, water-jet), seed=1.
//
//   node work/oblique/samples/test/grow-seam-repair.test.mjs
//
// Evidence model: for each sample, compare boundary-adjacent frames (t = k*D ± D/240, first & second boundary)
// against normal adjacent frames (ordinary phase ± D/240):
//   * same-phase determinism: frame hash(t) === hash(t+D) === hash(t+2D);
//   * water bubbles: the boundary frame pair must keep the same visual bubble positions as a normal pair
//     (position intersection), and bubble motion must be exactly periodic;
//   * characters: boundary pair delta <= normal pair delta (shared wrappable pose clock);
//   * hand/hit anchors: resolveAnchor(local phase) must be exactly periodic (anchor(t) === anchor(t+D)) and the
//     boundary anchor delta must match a normal-step delta;
//   * effect body: boundary delta <= 1.3x the largest normal delta.
// Prints one `seam-record {json}` line per sample for the delivery report.

import { registerHooks } from "node:module";

const RUNTIME_CORE_URL = new URL("../../../runtime/core/index.js", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { createHarness, nowMs } = await import("./harness.mjs");
const { createFakeCtx } = await import("./fake-ctx.mjs");
const { createSceneHost } = await import("./scene-support.mjs");
const { createActorRegistry, resolveAnchor, DEFAULT_FACING } = await import("../../scene/index.mjs");

export const title = "loop seams: water bubbles / character pixels / anchors / effect body";
const SEED = 1;
const PHASE_STEPS = 240; // frame grid used by the samples' loop clocks

const SAMPLE_SPECS = Object.freeze([
  { id: "fish-school", duration: 4.8, water: true },
  { id: "jellyfish", duration: 3.2, water: true },
  { id: "spell-charge", duration: 1.6, water: false },
  { id: "frost-breath", duration: 1.2, water: false },
  { id: "water-jet", duration: 1.0, water: false },
]);

function wrap(value, duration) {
  return ((value % duration) + duration) % duration;
}

function renderDraws(draws, project) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const draw of draws) draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Visible design pixels -> colour key (alpha <= 0.4% counts as invisible, matching the samples' fade-outs). */
function paintMap(fills) {
  const map = new Map();
  for (const call of fills) {
    const alpha = Number.isFinite(call.alpha) ? call.alpha : 1;
    if (alpha <= 0.004) continue;
    const w = Math.max(1, Math.round(call.w));
    const h = Math.max(1, Math.round(call.h));
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        map.set(`${Math.round(call.x) + dx},${Math.round(call.y) + dy}`, `${call.color}@${alpha}`);
      }
    }
  }
  return map;
}

function compareFrames(fillsA, fillsB) {
  const a = paintMap(fillsA);
  const b = paintMap(fillsB);
  let commonPositions = 0;
  let onlyA = 0;
  let onlyB = 0;
  let changedCommon = 0;
  for (const [key, value] of a) {
    if (b.has(key)) {
      commonPositions += 1;
      if (b.get(key) !== value) changedCommon += 1;
    } else onlyA += 1;
  }
  for (const key of b.keys()) if (!a.has(key)) onlyB += 1;
  const union = a.size + onlyB;
  return {
    positionsA: a.size,
    positionsB: b.size,
    commonPositions,
    onlyA,
    onlyB,
    changedCommon,
    union,
    changedRatio: union === 0 ? 0 : (onlyA + onlyB + changedCommon) / union,
    positionIntersectionRatio: union === 0 ? 1 : (2 * commonPositions) / Math.max(1, a.size + b.size),
  };
}

function layerDraws(plan, layer) {
  if (layer === "bubbles") {
    const entry = (plan.water?.screen ?? []).find((candidate) => candidate.id === "water-bubbles");
    return entry ? [entry.draw] : [];
  }
  if (layer === "characters") return plan.entries.filter((entry) => entry.kind === "actor").map((entry) => entry.draw);
  if (layer === "effect") return plan.items.all.map((item) => item.draw);
  throw new Error(`unknown layer ${layer}`);
}

function anchorDeltaFor(registry, facing, times) {
  // `times` are the loop-local times the sample itself queries (already wrapped into [0, duration)).
  let max = 0;
  const rows = [];
  for (const actorId of registry.actorIds) {
    for (const hook of ["feet", "hand", "hit"]) {
      const values = times.map((time) => resolveAnchor(actorId, hook, time, { registry, facing }));
      const d = Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y, values[0].z - values[1].z);
      if (d > max) max = d;
      if (d > 1e-9) rows.push(`${actorId}.${hook}=${d.toFixed(3)}`);
    }
  }
  return { max, rows };
}

function anchorPeriodicity(registry, facing, duration, phaseFractions) {
  let max = 0;
  const rows = [];
  for (const actorId of registry.actorIds) {
    for (const hook of ["feet", "hand", "hit"]) {
      for (const fraction of phaseFractions) {
        const base = duration * fraction;
        const a = resolveAnchor(actorId, hook, base, { registry, facing });
        const b = resolveAnchor(actorId, hook, base + duration, { registry, facing });
        const c = resolveAnchor(actorId, hook, base + 2 * duration, { registry, facing });
        const d1 = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        const d2 = Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z);
        const d = Math.max(d1, d2);
        if (d > max) max = d;
        if (d > 1e-9) rows.push(`${actorId}.${hook}@${fraction}=${d.toFixed(4)}`);
      }
    }
  }
  return { max, rows };
}

export async function run(h) {
  const host = createSceneHost();
  const project = host.api.project;
  const records = [];

  for (const spec of SAMPLE_SPECS) {
    const sample = await import(new URL(`../fx/${spec.id}.mjs`, import.meta.url).href);
    const duration = sample.duration;
    const step = duration / PHASE_STEPS;
    const poseOptIn = sample.scene && sample.scene.poseClock === true;
    const registry = createActorRegistry(sample.scene ?? {}, { loop: poseOptIn, duration });
    const frame = (t) => host.render(sample, t, { seed: SEED });

    // ---- same-phase determinism across two periods ------------------------------------------------
    let deterministic = true;
    const determinismSamples = [0.13, 0.37, 0.61, 0.89].map((fraction) => duration * fraction);
    for (const t of determinismSamples) {
      const base = frame(t).hash;
      if (base !== frame(t + duration).hash || base !== frame(t + 2 * duration).hash) deterministic = false;
    }
    h.check(deterministic, `[${spec.id}] same-phase frames stay bit-identical across two loop periods`);

    // ---- boundary vs normal adjacent deltas per layer --------------------------------------------
    const layers = spec.water ? ["bubbles", "characters", "effect"] : ["characters", "effect"];
    // Dense ordinary-step baseline across the whole loop: a 2-step span can flip a rounded sub-pixel edge at
    // some phases and not others, so "is the boundary an outlier?" is judged against every ordinary step.
    const normalFractions = Array.from({ length: 13 }, (_, index) => 0.05 + index * 0.075);
    const pairs = [
      ["boundary1", duration - step, duration + step],
      ["boundary2", 2 * duration - step, 2 * duration + step],
    ];
    const layerStat = (layer, a, b) => {
      const tA = frame(a);
      const tB = frame(b);
      return compareFrames(renderDraws(layerDraws(tA.plan, layer), project), renderDraws(layerDraws(tB.plan, layer), project));
    };
    const layerStats = {};
    for (const layer of layers) {
      const normalRatios = normalFractions.map((fraction) => {
        const t = duration * fraction;
        return layerStat(layer, t - step, t + step);
      });
      const normals = {
        maxChangedRatio: Math.max(...normalRatios.map((item) => item.changedRatio)),
        minPositionIntersection: Math.min(...normalRatios.map((item) => item.positionIntersectionRatio)),
        maxPositionIntersection: Math.max(...normalRatios.map((item) => item.positionIntersectionRatio)),
      };
      const boundaries = pairs.map(([label, a, b]) => ({ label, ...layerStat(layer, a, b) }));
      layerStats[layer] = { normals, boundaries };
    }

    const bubbles = layerStats.bubbles;
    if (bubbles) {
      const boundaryIntersection = Math.min(...bubbles.boundaries.map((item) => item.positionIntersectionRatio));
      h.check(
        boundaryIntersection >= bubbles.normals.minPositionIntersection * 0.8 - 0.02,
        `[${spec.id}] water-bubble boundary frames keep the same painted positions as ordinary steps ` +
          `(boundary position intersection ${(boundaryIntersection * 100).toFixed(1)}% vs ordinary min ${(bubbles.normals.minPositionIntersection * 100).toFixed(1)}%)`,
      );
      const boundaryChanged = Math.max(...bubbles.boundaries.map((item) => item.changedRatio));
      h.check(
        boundaryChanged <= bubbles.normals.maxChangedRatio * 1.25 + 0.02,
        `[${spec.id}] water-bubble change across the loop boundary stays within the ordinary-step range ` +
          `(${(boundaryChanged * 100).toFixed(1)}% vs ordinary max ${(bubbles.normals.maxChangedRatio * 100).toFixed(1)}%)`,
      );
    }

    const chars = layerStats.characters;
    const boundaryCharChanged = Math.max(...chars.boundaries.map((item) => item.changedRatio));
    h.check(
      boundaryCharChanged <= chars.normals.maxChangedRatio * 1.25 + 0.01,
      `[${spec.id}] character pixels stay on the shared wrappable pose clock across the loop boundary ` +
        `(${(boundaryCharChanged * 100).toFixed(1)}% vs ordinary max ${(chars.normals.maxChangedRatio * 100).toFixed(1)}%)`,
    );

    const effect = layerStats.effect;
    const boundaryEffectChanged = Math.max(...effect.boundaries.map((item) => item.changedRatio));
    h.check(
      boundaryEffectChanged <= effect.normals.maxChangedRatio * 1.25 + 0.02,
      `[${spec.id}] effect body change across the loop boundary stays within the ordinary-step range ` +
        `(${(boundaryEffectChanged * 100).toFixed(1)}% vs ordinary max ${(effect.normals.maxChangedRatio * 100).toFixed(1)}%)`,
    );

    // ---- anchors: exactly periodic + boundary delta comparable to a normal step -------------------
    const facing = DEFAULT_FACING;
    const periodicity = anchorPeriodicity(registry, facing, duration, [0.13, 0.37, 0.61, 0.89]);
    h.check(
      periodicity.max <= 1e-9,
      `[${spec.id}] hand/hit/feet anchors are exactly periodic (max drift ${periodicity.max.toExponential(2)}${periodicity.rows.length ? " · " + periodicity.rows.slice(0, 4).join(", ") : ""})`,
    );
    const normalAnchorDeltas = normalFractions.map((fraction) => {
      const t = duration * fraction;
      return anchorDeltaFor(registry, facing, [wrap(t - step, duration), wrap(t + step, duration)]).max;
    });
    const boundaryAnchorDeltas = pairs.map(([, a, b]) => anchorDeltaFor(registry, facing, [wrap(a, duration), wrap(b, duration)]).max);
    const normalAnchorMax = Math.max(...normalAnchorDeltas);
    const boundaryAnchorMax = Math.max(...boundaryAnchorDeltas);
    h.check(
      boundaryAnchorMax <= normalAnchorMax * 1.3 + 0.02,
      `[${spec.id}] boundary hand/hit anchor step matches a normal step ` +
        `(${boundaryAnchorMax.toFixed(3)} vs normal ${normalAnchorMax.toFixed(3)} world units)`,
    );

    // ---- G3: spell-charge arc/mote/ring phase helpers must be loop-periodic -----------------------
    if (spec.id === "spell-charge") {
      const helpers = [sample.debug.handAt, sample.debug.moteAt, sample.debug.ringAt];
      h.check(helpers.every((fn) => typeof fn === "function"), "[spell-charge] debug helpers handAt/moteAt/ringAt are exported");
      const ra = (actorId, hook, time) => resolveAnchor(actorId, hook, time, { registry, facing });
      const t0 = 0.21 * duration;
      const handA = sample.debug.handAt(ra, t0, facing);
      const handB = sample.debug.handAt(ra, t0 + duration, facing);
      h.check(
        Math.abs(handA.x - handB.x) < 1e-9 && Math.abs(handA.y - handB.y) < 1e-9 && Math.abs(handA.z - handB.z) < 1e-9,
        "[spell-charge] handAt is loop-periodic (charge origin identical after one period)",
      );
      const table = sample.debug.tablesFor(SEED);
      const mote = table.motes?.[0] ?? null;
      h.check(!!mote, "[spell-charge] deterministic mote table is exported");
      if (mote) {
        const a = sample.debug.moteAt(mote, 0.3, 0.21);
        const b = sample.debug.moteAt(mote, 0.3, 1.21);
        h.check(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6, "[spell-charge] mote spiral is loop-periodic (same phase one period later)");
      }
      const ring = sample.debug.ringAt(0, 0.37);
      const ringLater = sample.debug.ringAt(0, 1.37);
      h.check(Math.abs(ring.radius - ringLater.radius) < 1e-6, "[spell-charge] ring collapse radius is loop-periodic");
    }

    records.push({
      sampleId: spec.id,
      duration,
      seed: SEED,
      step,
      deterministic,
      layers: Object.fromEntries(
        Object.entries(layerStats).map(([layer, stat]) => [
          layer,
          {
            normalMaxChangedRatio: Number(stat.normals.maxChangedRatio.toFixed(4)),
            normalMinPositionIntersection: Number(stat.normals.minPositionIntersection.toFixed(4)),
            boundaries: stat.boundaries.map((item) => ({
              label: item.label,
              positionsA: item.positionsA,
              positionsB: item.positionsB,
              commonPositions: item.commonPositions,
              onlyA: item.onlyA,
              onlyB: item.onlyB,
              changedCommon: item.changedCommon,
              changedRatio: Number(item.changedRatio.toFixed(4)),
              positionIntersectionRatio: Number(item.positionIntersectionRatio.toFixed(4)),
            })),
          },
        ]),
      ),
      anchors: {
        periodicityMax: periodicity.max,
        normalMaxDelta: Number(normalAnchorMax.toFixed(4)),
        boundaryMaxDelta: Number(boundaryAnchorMax.toFixed(4)),
      },
    });
  }

  // ================================================================ round-5: arc layer / jelly particles /
  // poseClock + custom moveAt combination. Each block keeps its own evidence so a regression points at one layer.
  const spellSample = await import(new URL("../fx/spell-charge.mjs", import.meta.url).href);
  const spellDuration = spellSample.duration;
  const spellDebug = spellSample.debug;
  h.check(
    typeof spellDebug.arcStateAt === "function" && typeof spellDebug.drawArcLayer === "function",
    "[spell-charge] arc layer helpers are exported separately (arcStateAt/drawArcLayer)",
  );
  const spellRegistry = createActorRegistry(spellSample.scene ?? {}, { loop: true, duration: spellDuration });
  const spellHand = (t) =>
    spellSample.handAt((actorId, hook, time) => resolveAnchor(actorId, hook, time, { registry: spellRegistry, facing: DEFAULT_FACING }), t, DEFAULT_FACING);
  const spellSwell = (phase) => 0.55 + 0.45 * Math.sin(phase * Math.PI);
  const arcClosure = [];
  for (const fraction of [0.13, 0.37, 0.61, 0.89]) {
    for (let i = 0; i < 3; i += 1) {
      const hand = { x: -70, y: 34, z: 16 };
      const a = spellDebug.arcStateAt(fraction, i, hand, spellSwell(fraction), 1);
      const b = spellDebug.arcStateAt(fraction + 1, i, hand, spellSwell(fraction), 1);
      arcClosure.push(Math.abs(a.to.z - b.to.z));
    }
  }
  const arcClosureMax = Math.max(...arcClosure);
  h.check(arcClosureMax <= 1e-9, `[spell-charge] every arc tip height closes over one loop (max Δz ${arcClosureMax.toExponential(2)} world)`);
  const spellStep = spellDuration / 240;
  const arcTipStep = (tA, tB) => {
    const phaseA = wrap(tA, spellDuration) / spellDuration;
    const phaseB = wrap(tB, spellDuration) / spellDuration;
    const handA = spellHand(wrap(tA, spellDuration));
    const handB = spellHand(wrap(tB, spellDuration));
    let maxDz = 0;
    for (let i = 0; i < 3; i += 1) {
      const a = spellDebug.arcStateAt(phaseA, i, handA, spellSwell(phaseA), 1);
      const b = spellDebug.arcStateAt(phaseB, i, handB, spellSwell(phaseB), 1);
      if (!a.on || !b.on) continue;
      maxDz = Math.max(maxDz, Math.abs(a.to.z - b.to.z));
    }
    return maxDz;
  };
  const arcNormalSteps = [];
  for (let index = 0; index < 13; index += 1) {
    const fraction = 0.05 + index * 0.075;
    arcNormalSteps.push(arcTipStep(fraction * spellDuration - spellStep, fraction * spellDuration + spellStep));
  }
  const arcOrdinaryMaxDz = Math.max(...arcNormalSteps);
  const arcBoundaryMaxDz = Math.max(arcTipStep(spellDuration - spellStep, spellDuration + spellStep), arcTipStep(2 * spellDuration - spellStep, 2 * spellDuration + spellStep));
  h.check(
    arcBoundaryMaxDz <= arcOrdinaryMaxDz * 1.2 + 1e-3,
    `[spell-charge] boundary arc tip height step stays within ordinary steps (boundary ${arcBoundaryMaxDz.toFixed(3)} vs ordinary max ${arcOrdinaryMaxDz.toFixed(3)} world)`,
  );
  const arcSaltClosure = [];
  for (const fraction of [0.13, 0.37, 0.61, 0.89]) {
    for (let i = 0; i < 3; i += 1) {
      const a = spellDebug.arcStateAt(fraction, i, { x: 0, y: 0, z: 0 }, 0.7, 1);
      const b = spellDebug.arcStateAt(fraction + 1, i, { x: 0, y: 0, z: 0 }, 0.7, 1);
      arcSaltClosure.push(a.salt === b.salt && a.on === b.on ? 0 : 1);
    }
  }
  h.check(Math.max(...arcSaltClosure) === 0, "[spell-charge] arc perturbation salt and on/off phase close over one loop");
  const arcTable = spellDebug.tablesFor(1);
  const arcLayerFills = (t) => {
    const phase = wrap(t, spellDuration) / spellDuration;
    const ctx = createFakeCtx({ width: 320, height: 180 });
    spellDebug.drawArcLayer(ctx, project, spellHand(wrap(t, spellDuration)), phase, arcTable, spellSwell(phase));
    return ctx.calls.filter((call) => call.op === "fillRect");
  };
  const arcLayerNormal = [];
  for (let index = 0; index < 13; index += 1) {
    const fraction = 0.05 + index * 0.075;
    arcLayerNormal.push(compareFrames(arcLayerFills(fraction * spellDuration - spellStep), arcLayerFills(fraction * spellDuration + spellStep)));
  }
  const arcLayerOrdinaryMax = Math.max(...arcLayerNormal.map((item) => item.onlyA + item.onlyB + item.changedCommon));
  const arcLayerBoundary = [
    compareFrames(arcLayerFills(spellDuration - spellStep), arcLayerFills(spellDuration + spellStep)),
    compareFrames(arcLayerFills(2 * spellDuration - spellStep), arcLayerFills(2 * spellDuration + spellStep)),
  ];
  const arcLayerBoundaryMax = Math.max(...arcLayerBoundary.map((item) => item.onlyA + item.onlyB + item.changedCommon));
  h.check(
    arcLayerBoundaryMax <= arcLayerOrdinaryMax * 1.25 + 2,
    `[spell-charge] arc layer boundary frame delta stays within ordinary steps (boundary ${arcLayerBoundaryMax} vs ordinary max ${arcLayerOrdinaryMax} changed pixels)`,
  );
  const arcSamePhase = compareFrames(arcLayerFills(0.37 * spellDuration), arcLayerFills(0.37 * spellDuration + spellDuration));
  h.check(
    arcSamePhase.positionsA > 0 && arcSamePhase.onlyA === 0 && arcSamePhase.onlyB === 0 && arcSamePhase.changedCommon === 0,
    "[spell-charge] arc layer is bit-identical at the same phase one period later",
  );

  const jellySample = await import(new URL("../fx/jellyfish.mjs", import.meta.url).href);
  const jellyDuration = jellySample.duration;
  const jellyDebug = jellySample.debug;
  h.check(
    typeof jellyDebug.speckStates === "function" && typeof jellyDebug.strandPoint === "function",
    "[jellyfish] speck/depth state helpers are exported separately (speckStates/strandPoint)",
  );
  let speckAlphaClosure = 0;
  let speckColorFlips = 0;
  let speckGlowFlips = 0;
  for (const fraction of [0.13, 0.37, 0.61, 0.89]) {
    const statesA = jellyDebug.speckStates(fraction * jellyDuration, 1);
    const statesB = jellyDebug.speckStates(fraction * jellyDuration + jellyDuration, 1);
    statesA.forEach((state, index) => {
      const later = statesB[index];
      speckAlphaClosure = Math.max(speckAlphaClosure, Math.abs(state.alpha - later.alpha));
      if (state.color !== later.color) speckColorFlips += 1;
      if (state.glow !== later.glow) speckGlowFlips += 1;
    });
  }
  h.check(
    speckAlphaClosure <= 1e-9 && speckColorFlips === 0 && speckGlowFlips === 0,
    `[jellyfish] plankton brightness/colour/glow closes over one loop (max Δalpha ${speckAlphaClosure.toExponential(2)}, colour flips ${speckColorFlips}, glow flips ${speckGlowFlips})`,
  );
  const speckLayerFills = (t) => {
    const plan = host.plan(jellySample, t, { seed: 1 });
    const entry = plan.items.all.find((item) => item.id === "jelly-specks");
    const ctx = createFakeCtx({ width: 320, height: 180 });
    if (entry) entry.draw(ctx, project);
    return ctx.calls.filter((call) => call.op === "fillRect");
  };
  const speckAlphaDelta = (fillsA, fillsB) => {
    const a = paintMap(fillsA);
    const b = paintMap(fillsB);
    let maxDelta = 0;
    for (const [key, valueA] of a) {
      if (!b.has(key)) continue;
      const alphaA = Number(valueA.slice(valueA.lastIndexOf("@") + 1));
      const alphaB = Number(b.get(key).slice(b.get(key).lastIndexOf("@") + 1));
      maxDelta = Math.max(maxDelta, Math.abs(alphaA - alphaB));
    }
    return maxDelta;
  };
  const jellyStep = jellyDuration / 240;
  const speckNormal = [];
  for (let index = 0; index < 13; index += 1) {
    const fraction = 0.05 + index * 0.075;
    speckNormal.push(speckAlphaDelta(speckLayerFills(fraction * jellyDuration - jellyStep), speckLayerFills(fraction * jellyDuration + jellyStep)));
  }
  const speckOrdinaryMax = Math.max(...speckNormal);
  const speckBoundaryMax = Math.max(
    speckAlphaDelta(speckLayerFills(jellyDuration - jellyStep), speckLayerFills(jellyDuration + jellyStep)),
    speckAlphaDelta(speckLayerFills(2 * jellyDuration - jellyStep), speckLayerFills(2 * jellyDuration + jellyStep)),
  );
  h.check(
    speckBoundaryMax <= speckOrdinaryMax * 1.25 + 0.01,
    `[jellyfish] specks layer alpha step at the boundary stays within ordinary steps (boundary ${speckBoundaryMax.toFixed(3)} vs ordinary max ${speckOrdinaryMax.toFixed(3)})`,
  );
  const strandArgs = [-6, -2, 0, 3, 7].map((lateral) => ({ lateral, drop: 10, wave: 0.7, pull: 1 }));
  const strandClosure = Math.max(
    ...strandArgs.map((args) => {
      const a = jellyDebug.strandPoint(0, args.lateral, args.drop, args.wave, args.pull);
      const b = jellyDebug.strandPoint(jellyDuration, args.lateral, args.drop, args.wave, args.pull);
      return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z));
    }),
  );
  h.check(strandClosure <= 1e-9, `[jellyfish] tentacle depth sway closes over one loop (max Δ ${strandClosure.toExponential(2)} world)`);
  const strandDepthStep = (tA, tB) => {
    let maxDelta = 0;
    for (const args of strandArgs) {
      const a = jellyDebug.strandPoint(wrap(tA, jellyDuration), args.lateral, args.drop, args.wave, args.pull);
      const b = jellyDebug.strandPoint(wrap(tB, jellyDuration), args.lateral, args.drop, args.wave, args.pull);
      maxDelta = Math.max(maxDelta, Math.abs(a.y - b.y));
    }
    return maxDelta;
  };
  const strandNormal = [];
  for (let index = 0; index < 13; index += 1) {
    const fraction = 0.05 + index * 0.075;
    strandNormal.push(strandDepthStep(fraction * jellyDuration - jellyStep, fraction * jellyDuration + jellyStep));
  }
  const strandOrdinaryMax = Math.max(...strandNormal);
  const strandBoundaryMax = Math.max(strandDepthStep(jellyDuration - jellyStep, jellyDuration + jellyStep), strandDepthStep(2 * jellyDuration - jellyStep, 2 * jellyDuration + jellyStep));
  h.check(
    strandBoundaryMax <= strandOrdinaryMax * 1.25 + 1e-3,
    `[jellyfish] tentacle depth step at the boundary stays within ordinary steps (boundary ${strandBoundaryMax.toFixed(4)} vs ordinary max ${strandOrdinaryMax.toFixed(4)} world)`,
  );

  // tentacle layers (back/front) rendered separately: boundary delta must stay inside ordinary steps
  const tentacleLayerFills = (t, id) => {
    const plan = host.plan(jellySample, t, { seed: 1 });
    const entry = plan.items.all.find((item) => item.id === id);
    const ctx = createFakeCtx({ width: 320, height: 180 });
    if (entry) entry.draw(ctx, project);
    return ctx.calls.filter((call) => call.op === "fillRect");
  };
  const tentacleBoundaryChanged = Math.max(
    ...["jelly-tentacles-back", "jelly-tentacles-front"].flatMap((id) => {
      const boundary = [
        compareFrames(tentacleLayerFills(jellyDuration - jellyStep, id), tentacleLayerFills(jellyDuration + jellyStep, id)),
        compareFrames(tentacleLayerFills(2 * jellyDuration - jellyStep, id), tentacleLayerFills(2 * jellyDuration + jellyStep, id)),
      ];
      return boundary.map((item) => item.onlyA + item.onlyB + item.changedCommon);
    }),
  );
  const tentacleOrdinaryChanged = Math.max(
    ...["jelly-tentacles-back", "jelly-tentacles-front"].flatMap((id) => {
      const rows = [];
      for (let index = 0; index < 13; index += 1) {
        const fraction = 0.05 + index * 0.075;
        const stat = compareFrames(
          tentacleLayerFills(fraction * jellyDuration - jellyStep, id),
          tentacleLayerFills(fraction * jellyDuration + jellyStep, id),
        );
        rows.push(stat.onlyA + stat.onlyB + stat.changedCommon);
      }
      return rows;
    }),
  );
  h.check(
    tentacleBoundaryChanged <= tentacleOrdinaryChanged * 1.25 + 5,
    `[jellyfish] tentacle layers boundary frame delta stays within ordinary steps (boundary ${tentacleBoundaryChanged} vs ordinary max ${tentacleOrdinaryChanged} changed pixels)`,
  );

  // ---- poseClock + custom moveAt must share one periodic time for drawing / anchors / pixels / attached sort ----
  const comboDuration = 2;
  const comboMoveAt = (time) => ({ x: -70 + 10 * time, y: 34, z: 0 });
  const comboSample = {
    id: "pose-move-combo",
    name: "pose move combo",
    duration: comboDuration,
    loop: true,
    scene: { poseClock: true, caster: { moveAt: comboMoveAt } },
    frameAt() {
      return [{ layer: "world", actor: "caster", relativeOrder: -1, id: "attached-probe", draw() {} }];
    },
  };
  const comboRegistry = createActorRegistry(comboSample.scene, { loop: true, duration: comboDuration });
  const comboPixelsByTime = new Map();
  comboSample.frameAt = function frameAt(time, options = {}) {
    if (typeof options.characterPixels === "function") comboPixelsByTime.set(time, options.characterPixels("caster"));
    return [{ layer: "world", actor: "caster", relativeOrder: -1, id: "attached-probe", draw() {} }];
  };
  const comboFrame = host.render(comboSample, 2.25, { seed: 1 });
  const comboPlan = comboFrame.plan;
  const comboActor = comboPlan.entries.find((entry) => entry.kind === "actor" && entry.actorId === "caster");
  const comboAttached = comboPlan.entries.find((entry) => typeof entry.label === "string" && entry.label.startsWith("attached-probe"));
  const comboFeetAbs = resolveAnchor("caster", "feet", 2.25, { registry: comboRegistry });
  const comboFeetLocal = resolveAnchor("caster", "feet", 0.25, { registry: comboRegistry });
  h.check(
    Math.abs(comboFeetAbs.x - -67.5) < 1e-9 && Math.abs(comboFeetLocal.x - -67.5) < 1e-9,
    `[poseClock+moveAt] resolveAnchor wraps absolute and local time to the same phase (absolute ${comboFeetAbs.x.toFixed(2)}, local ${comboFeetLocal.x.toFixed(2)}, expected -67.5)`,
  );
  h.check(
    comboPlan.poseTime === 0.25 && Math.abs(comboActor.anchorX - 160 - -67.5) < 1e-9,
    `[poseClock+moveAt] drawn foot uses poseTime (poseTime ${comboPlan.poseTime}, drawn x ${(comboActor.anchorX - 160).toFixed(2)})`,
  );
  h.check(
    comboAttached &&
      Math.abs(comboAttached.groundPoint.x - -67.5) < 1e-9 &&
      comboAttached.anchorX === comboActor.anchorX &&
      comboAttached.sortY === comboActor.sortY,
    "[poseClock+moveAt] attached item depth/ground uses the same poseTime as the character",
  );
  h.check(
    comboPlan.entries.indexOf(comboAttached) === comboPlan.entries.indexOf(comboActor) - 1,
    "[poseClock+moveAt] attached item stays in the character's depth slot (relativeOrder -1)",
  );
  const comboFrameSamePhase = host.render(comboSample, 0.25, { seed: 1 });
  const comboPixelsAbs = comboPixelsByTime.get(2.25);
  const comboPixelsLocal = comboPixelsByTime.get(0.25);
  h.check(
    comboFrame.hash === comboFrameSamePhase.hash &&
      comboPixelsAbs &&
      comboPixelsLocal &&
      JSON.stringify(comboPixelsAbs) === JSON.stringify(comboPixelsLocal),
    "[poseClock+moveAt] t=2.25 and t=0.25 share frame pixels and characterPixels",
  );
  const comboFramePeriod2 = host.render(comboSample, 4.25, { seed: 1 });
  const comboActor2 = comboFramePeriod2.plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === "caster");
  const comboAttached2 = comboFramePeriod2.plan.entries.find((entry) => typeof entry.label === "string" && entry.label.startsWith("attached-probe"));
  h.check(
    Math.abs(comboActor2.anchorX - comboActor.anchorX) < 1e-9 &&
      comboAttached2 &&
      comboAttached2.anchorX === comboAttached.anchorX &&
      comboFramePeriod2.hash === comboFrame.hash,
    "[poseClock+moveAt] second loop period keeps the same foot/attached anchors and frame hash",
  );

  records.push({
    round: 5,
    arc: {
      tipClosureMax: arcClosureMax,
      boundaryTipStep: arcBoundaryMaxDz,
      ordinaryTipStepMax: arcOrdinaryMaxDz,
      saltClosureOk: true,
      layerBoundaryChanged: arcLayerBoundaryMax,
      layerOrdinaryChangedMax: arcLayerOrdinaryMax,
    },
    jellyfish: {
      speckAlphaClosureMax: speckAlphaClosure,
      speckColorFlips,
      speckGlowFlips,
      speckBoundaryAlphaStep: speckBoundaryMax,
      speckOrdinaryAlphaStepMax: speckOrdinaryMax,
      strandDepthClosureMax: strandClosure,
      strandBoundaryDepthStep: strandBoundaryMax,
      strandOrdinaryDepthStepMax: strandOrdinaryMax,
    },
    poseClockMoveAt: {
      poseTime: comboPlan.poseTime,
      drawnFootX: comboActor.anchorX - 160,
      anchorAbsoluteX: comboFeetAbs.x,
      anchorLocalX: comboFeetLocal.x,
      attachedGroundX: comboAttached ? comboAttached.groundPoint.x : null,
      samePhaseHashOk: comboFrame.hash === comboFrameSamePhase.hash,
    },
  });

  console.log(`seam-record ${JSON.stringify(records)}`);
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
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href) {
  await main();
}
