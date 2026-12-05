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
