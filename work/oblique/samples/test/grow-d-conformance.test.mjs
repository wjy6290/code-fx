// Grow line D — delivery conformance gate for all 33 G6/G8 oblique samples.
//
//   node "work/oblique/samples/test/grow-d-conformance.test.mjs"
//
// This is the line-level floor that every delivered sample must clear before hand-off (the per-group suites add
// the case-specific assertions). It is data-driven from the line manifest below, so a group that is still missing
// is reported explicitly instead of silently skipped, and the final `ok 33/33` line is the delivery proof.
//
// Per sample: id/name/referenceEffectId/duration/loop/keyframes(4-7)/description/defaultSeed/debug, the upstream
// meta cross-check (duration + loop must equal pixelfx's), deterministic frames, forward/reverse jump-to-time,
// seed sensitivity, 8-direction renderability, integer design pixels, one-shot tail cleanup / loop seam across two
// periods (effect-only trace, so the host's absolute-time breathing does not pollute the seam), scene-host plan
// validity (screen rules, attached/replaceActor rules), the legacy-host fallback path (no characterPixels) and the
// side-view original reference player through runtime/player.js under the DOM stub.

import { createHarness, nowMs } from "./harness.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { DESIGN, EIGHT_DIRECTIONS, createSceneHost, nonIntegerFills } from "./scene-support.mjs";

export const title = "grow line D: 33-sample delivery conformance";

// id => { referenceEffectId, duration, loop, category } — upstream pixelfx meta at 5294518c (MIT).
export const MANIFEST = Object.freeze({
  freeze: { referenceEffectId: "pixelfx:ice/freeze", duration: 4, loop: false, category: "ice" },
  "dissolve-burn": { referenceEffectId: "pixelfx:spawn/dissolve-burn", duration: 3.6, loop: false, category: "spawn" },
  // R
  frozen: { referenceEffectId: "pixelfx:status/frozen", duration: 2, loop: true, category: "status" },
  petrified: { referenceEffectId: "pixelfx:status/petrified", duration: 3.8, loop: false, category: "status" },
  "hit-flash": { referenceEffectId: "pixelfx:impacts/hit-flash", duration: 0.5, loop: false, category: "impacts" },
  glitch: { referenceEffectId: "pixelfx:scifi/glitch", duration: 2.4, loop: true, category: "scifi" },
  // S
  "shatter-death": { referenceEffectId: "pixelfx:spawn/shatter-death", duration: 3.3, loop: false, category: "spawn" },
  poof: { referenceEffectId: "pixelfx:spawn/poof", duration: 1.6, loop: false, category: "spawn" },
  "soul-rise": { referenceEffectId: "pixelfx:spawn/soul-rise", duration: 3.2, loop: false, category: "spawn" },
  resurrection: { referenceEffectId: "pixelfx:holy/resurrection", duration: 4.8, loop: false, category: "holy" },
  // T
  "warp-in": { referenceEffectId: "pixelfx:scifi/warp-in", duration: 3, loop: false, category: "scifi" },
  "warp-out": { referenceEffectId: "pixelfx:scifi/warp-out", duration: 2.6, loop: false, category: "scifi" },
  "respawn-beam": { referenceEffectId: "pixelfx:spawn/respawn-beam", duration: 2.5, loop: false, category: "spawn" },
  "blink-in": { referenceEffectId: "pixelfx:arcane/blink-in", duration: 1.4, loop: false, category: "arcane" },
  "blink-out": { referenceEffectId: "pixelfx:arcane/blink-out", duration: 1.6, loop: false, category: "arcane" },
  // U
  bleeding: { referenceEffectId: "pixelfx:status/bleeding", duration: 2.4, loop: true, category: "status" },
  burning: { referenceEffectId: "pixelfx:status/burning", duration: 1.2, loop: true, category: "status" },
  charmed: { referenceEffectId: "pixelfx:status/charmed", duration: 2.4, loop: true, category: "status" },
  confused: { referenceEffectId: "pixelfx:status/confused", duration: 2.4, loop: true, category: "status" },
  cursed: { referenceEffectId: "pixelfx:status/cursed", duration: 2.4, loop: true, category: "status" },
  haste: { referenceEffectId: "pixelfx:status/haste", duration: 1.2, loop: true, category: "status" },
  // V
  poisoned: { referenceEffectId: "pixelfx:status/poisoned", duration: 1.6, loop: true, category: "status" },
  rage: { referenceEffectId: "pixelfx:status/rage", duration: 1.2, loop: true, category: "status" },
  sleep: { referenceEffectId: "pixelfx:status/sleep", duration: 2.4, loop: true, category: "status" },
  slowed: { referenceEffectId: "pixelfx:status/slowed", duration: 2.4, loop: true, category: "status" },
  "leaf-storm": { referenceEffectId: "pixelfx:nature/leaf-storm", duration: 2.4, loop: true, category: "nature" },
  // W
  exclamation: { referenceEffectId: "pixelfx:ui/exclamation", duration: 1.4, loop: false, category: "ui" },
  "crit-number": { referenceEffectId: "pixelfx:ui/crit-number", duration: 1.5, loop: false, category: "ui" },
  "level-up": { referenceEffectId: "pixelfx:ui/level-up", duration: 3.2, loop: false, category: "ui" },
  "coin-drop": { referenceEffectId: "pixelfx:spawn/coin-drop", duration: 3, loop: false, category: "spawn" },
  // X
  "charge-up": { referenceEffectId: "pixelfx:lightning/charge-up", duration: 2.7, loop: false, category: "lightning" },
  electrified: { referenceEffectId: "pixelfx:lightning/electrified", duration: 2, loop: true, category: "lightning" },
  curse: { referenceEffectId: "pixelfx:shadow/curse", duration: 3.4, loop: false, category: "shadow" },
});

const EXPECTED_IDS = Object.freeze(Object.keys(MANIFEST));
const NON_INTEGER_TIMES = Object.freeze([0.5, 0.75, 1.25, 2.5, 3.75]);
const FALLBACK_ANCHOR = (actorId, hook, time = 0) => {
  const base = actorId === "caster" ? { x: -30, y: 10 } : { x: 30, y: -10 };
  const z = hook === "feet" ? 0 : hook === "hand" ? 16 : 13;
  return { x: base.x, y: base.y, z };
};

const host = createSceneHost();

function effectHash(sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

/** Effect-only trace with an ink signature (for the loop boundary-continuity checks batch1-generic runs). */
function effectTrace(sample, t) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1 });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    pixels += w * h;
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { fills: fills.length, pixels, signature, hash: hashCalls(ctx.calls) };
}

function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/**
 * Same acceptance the shared batch1-generic loop section applies to registered loop samples (effect-only, because
 * the host actors breathe on the absolute clock): two full periods of ~30 driven frames, no empty frame, exact
 * same-phase hashes, motion across both boundaries, and a boundary step no larger than the ordinary motion.
 */
function loopDrivingChecks(h, sample, label) {
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30));
  const dt = duration / steps;
  const frames = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) frames.push(effectTrace(sample, i * dt));
  const empty = frames.filter((frame) => frame.fills === 0 || frame.pixels === 0).length;
  h.check(empty === 0, `${label} driven ${frames.length} frames over 2 periods: every frame has content (${empty} empty)`);
  const misses = [];
  for (let i = 0; i <= steps; i += 1) if (frames[i].hash !== effectHash(sample, i * dt + duration)) misses.push((i * dt).toFixed(3));
  h.check(misses.length === 0, `${label} same-phase effect hash equal at t vs t+duration (${steps + 1} phases${misses.length ? `; mismatches ${misses.slice(0, 4).join(", ")}` : ""})`);
  const boundary = [steps, 2 * steps];
  const frozen = boundary.filter((index) => frames[index - 1].hash === frames[index].hash);
  h.check(frozen.length === 0, `${label} motion continues across both period boundaries (${boundary.length - frozen.length}/2)`);
  const adjacent = [];
  for (let i = 1; i < frames.length; i += 1) adjacent.push(inkDistance(frames[i - 1].signature, frames[i].signature));
  const sorted = [...adjacent].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const distances = boundary.map((index) => inkDistance(frames[index - 1].signature, frames[index].signature));
  const limit = Math.min(0.99, Math.max(0.35, median * 2.5));
  h.check(distances.every((value) => value <= limit), `${label} boundary step comparable to ordinary motion (${distances.map((value) => `${(value * 100).toFixed(1)}%`).join("/")} vs median ${(median * 100).toFixed(1)}%, limit ${(limit * 100).toFixed(1)}%)`);
  const wrapped = boundary.filter((index) => inkDistance(frames[index].signature, frames[index - steps].signature) !== 0);
  h.check(wrapped.length === 0, `${label} boundary frames equal the same phase one period earlier (${boundary.length - wrapped.length}/${boundary.length})`);
}

function planOk(plan) {
  const issues = [];
  for (const item of plan.items.all) {
    if (!item || typeof item.draw !== "function") issues.push("item without draw");
    if (item && item.layer === "screen") {
      if (item.groundPoint !== undefined) issues.push("screen item with groundPoint");
      if (item.actor !== undefined || item.relativeOrder !== undefined) issues.push("screen item with actor/relativeOrder");
      if (item.replaceActor !== undefined) issues.push("screen item with replaceActor");
    }
    if (item && item.layer !== "ground" && item.layer !== "world" && item.layer !== "screen") issues.push(`bad layer ${item && item.layer}`);
  }
  return issues;
}

function validateFallbackItems(items, label, h) {
  if (!Array.isArray(items)) {
    h.fail(`${label} fallback frameAt did not return an array`);
    return;
  }
  const ids = new Set();
  for (const item of items) {
    if (!item || typeof item.draw !== "function") h.fail(`${label} fallback item without draw`);
    if (item && item.id !== undefined) {
      if (ids.has(item.id)) h.fail(`${label} fallback duplicate item id ${item.id}`);
      ids.add(item.id);
    }
  }
}

export async function run(h) {
  const missing = [];
  const present = [];
  for (const id of EXPECTED_IDS) {
    const url = new URL(`../fx/${id}.mjs`, import.meta.url);
    try {
      const sample = await import(url.href);
      present.push({ id, sample });
    } catch {
      missing.push(id);
    }
  }
  h.check(missing.length === 0, `all 33 grow-D samples exist under fx/ (${present.length}/${EXPECTED_IDS.length}${missing.length ? `; missing: ${missing.join(", ")}` : ""})`);

  for (const { id, sample } of present) {
    const meta = MANIFEST[id];
    const label = `[${id}]`;
    h.check(sample.id === id, `${label} exported id matches the file name`);
    h.check(meta.referenceEffectId === sample.referenceEffectId, `${label} referenceEffectId == upstream ${meta.referenceEffectId}`);
    h.check(sample.duration === meta.duration, `${label} duration == upstream ${meta.duration}s (got ${sample.duration})`);
    h.check(sample.loop === meta.loop, `${label} loop == upstream ${meta.loop} (got ${sample.loop})`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `${label} Chinese name present (${sample.name})`);
    h.check(typeof sample.description === "string" && sample.description.trim().length > 0, `${label} description present`);
    h.check(Number.isFinite(sample.defaultSeed), `${label} defaultSeed (${sample.defaultSeed})`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `${label} 4-7 keyframes (${Array.isArray(sample.keyframes) ? sample.keyframes.length : "none"})`);
    const keyTimes = (sample.keyframes || []).map((key) => key.t);
    h.check(keyTimes.every((t, index) => t >= 0 && t <= sample.duration && (index === 0 || t > keyTimes[index - 1])), `${label} keyframes ascending inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `${label} debug telemetry hook`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `${label} frameAt/createReferencePlayer`);

    // determinism / jump-to-time / seed sensitivity (effect-only traces for stability)
    const times = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const hashes = new Map(times.map((t) => [t, effectHash(sample, t)]));
    h.check(times.every((t) => effectHash(sample, t) === hashes.get(t)), `${label} same (t, seed, facing) reproduces the same effect trace`);
    h.check([...times].reverse().every((t) => effectHash(sample, t) === hashes.get(t)), `${label} reverse jump-to-time == forward play`);
    h.check(times.some((t) => effectHash(sample, t, { seed: (sample.defaultSeed ?? 1) + 13 }) !== hashes.get(t)), `${label} a different seed changes randomised detail`);

    // 8 directions: renderable and non-empty at every facing
    let allRender = true;
    const directionHashes = new Set();
    for (const direction of EIGHT_DIRECTIONS) {
      try {
        const frame = host.render(sample, Math.max(0.05, sample.duration * 0.4), { seed: sample.defaultSeed, facing: direction.facing });
        if (!frame.fills.length) allRender = false;
        directionHashes.add(frame.hash);
      } catch (error) {
        allRender = false;
        h.fail(`${label} facing ${direction.id} threw: ${error.message}`);
      }
    }
    h.check(allRender, `${label} renders non-empty at all 8 facings`);
    h.check(directionHashes.size >= 1, `${label} 8-facing hashes comparable (${directionHashes.size} distinct)`);

    // integer pixels
    const mid = host.render(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed });
    h.check(nonIntegerFills(mid).length === 0, `${label} all fillRects are integer design pixels (${nonIntegerFills(mid).length} bad)`);

    // lifecycle
    if (sample.loop) {
      const base = sample.duration * 0.31;
      h.check(effectHash(sample, base) === effectHash(sample, base + sample.duration), `${label} loop seam: effect trace identical one period later`);
      h.check(effectHash(sample, base) === effectHash(sample, base + 2 * sample.duration), `${label} loop seam: effect trace identical two periods later`);
      h.check(effectHash(sample, 1e-4) === effectHash(sample, sample.duration + 1e-4), `${label} loop wraps at t=0 exactly`);
      let emptyFrames = 0;
      for (let i = 0; i < 60; i += 1) {
        const frame = host.render(sample, (i / 60) * sample.duration, { seed: sample.defaultSeed });
        if (!frame.fills.length) emptyFrames += 1;
      }
      h.check(emptyFrames === 0, `${label} no empty frame over one period (${emptyFrames} empty)`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null }).length > 0, `${label} loop returns content at duration`);
      loopDrivingChecks(h, sample, label);
    } else {
      const last = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
      h.check(last.counts.effectGround + last.counts.effectWorld + last.counts.effectScreen > 0, `${label} one-shot has content one millisecond before duration`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null }).length === 0, `${label} frameAt(duration) returns []`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null }).length === 0, `${label} frameAt(duration + 1.5) returns []`);
    }

    // real scene-host plan validity
    try {
      const plan = host.plan(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed });
      const issues = planOk(plan);
      h.check(issues.length === 0, `${label} scene-host plan is valid (${issues.length} issues${issues.length ? `: ${issues.slice(0, 3).join("; ")}` : ""})`);
      h.check(plan.counts.ordered > 0, `${label} scene host orders the frame`);
    } catch (error) {
      h.fail(`${label} scene-host buildPlan threw: ${error.message}`);
    }

    // legacy host (no characterPixels capability) must degrade, not throw
    try {
      const fallback = sample.frameAt(sample.duration * 0.4, {
        seed: sample.defaultSeed,
        facing: { x: 1, y: 0 },
        resolveAnchor: FALLBACK_ANCHOR,
        characterPixels: null,
      });
      validateFallbackItems(fallback, label, h);
      const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
      for (const item of fallback) item.draw(ctx, host.api.project);
      h.check(ctx.calls.some((call) => call.op === "fillRect"), `${label} legacy host (characterPixels:null) still draws a frame`);
    } catch (error) {
      h.fail(`${label} legacy host fallback threw: ${error.message}`);
    }

    // performance budget
    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `${label} single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }

  // reference players (all delivered samples, one smoke each)
  h.section("side-view original reference players");
  const dom = installDomStub();
  try {
    for (const { id, sample } of present) {
      const canvas = createFakeCanvas();
      try {
        const reference = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
        await reference.ready;
        h.check(Boolean(reference.player), `[${id}] reference player ready`);
        h.check(reference.meta && reference.meta.duration === sample.duration, `[${id}] original duration == sample duration (${reference.meta && reference.meta.duration}s)`);
        reference.render(sample.duration * 0.5);
        const image = lastCompositedImage(canvas);
        h.check(Boolean(image) && image.width > 0 && image.height > 0, `[${id}] original composites a frame`);
        const hash = image ? hashBuffer(image.data) : 0;
        reference.render(sample.duration * 0.5);
        h.check(hash === hashBuffer(lastCompositedImage(canvas).data), `[${id}] original seek deterministic`);
        reference.dispose();
        h.check(reference.player === null, `[${id}] original dispose releases the player`);
      } catch (error) {
        h.fail(`[${id}] reference player failed: ${error.message}`);
      }
    }
  } finally {
    dom.restore();
  }

  h.section("delivery count");
  h.check(present.length === EXPECTED_IDS.length, `grow line D delivers ${present.length}/${EXPECTED_IDS.length} samples`);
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