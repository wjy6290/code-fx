// Grow line D — V group acceptance suite: poisoned, rage, sleep, slowed, leaf-storm.
//
//   node "work/oblique/samples/test/grow-d-v.test.mjs"        (from the worktree root)
//
// All five samples are target-attached C4 status loops (1.2–2.4 s, upstream `loop: true`); poisoned and rage also
// drive the C6 body-pixel takeover on their own phase windows (upstream `actorAlpha = 0` for the whole loop /
// only while the body judders). Everything is driven through the *real* gallery scene host: projection, depth
// sorting, actor-relative ±1 slots, replaceActor, the characterPixels capability and the 320x180 design frame. The
// side-view originals are played through runtime/player.js under ./dom-stub.mjs and their `meta.duration/loop` is
// cross-checked against the samples.
//
// Generic checks per sample (BATCH1-CONTRACT §10.2): interface fields, upstream meta cross-check, deterministic
// frames, forward/reverse jump-to-time, seed sensitivity, 8-direction renderability, integer design pixels, loop
// seam across two period boundaries (effect-only trace: the host also draws breathing actors at absolute time), no
// empty frame over a continuously driven two-period loop, single-frame cost, the legacy-host fallback and the
// reference-player smoke test.
//
// Case-specific checks (each able to detect a bug specific to its sample):
//   poisoned
//     * exactly one replaceActor("target") item (upstream actorAlpha = 0); the takeover paint matches the host frame
//       and the committed body frame comes from the host characterPixels capability;
//     * the body is really sick-green (>= 35 % green-dominant pixels, ~100 % recoloured) and sways ±1 px;
//     * the 0.8 s tick produces two bit-identical pulses per loop (and resets in between);
//     * toxic bubbles split into far/near layers, never empty, and only gain world height as they age.
//   rage
//     * the pawn is taken over only inside the two judder windows, with the 60 Hz ±1 px judder and red-flushed skin;
//     * the anger mark throbs (big on the lub, small between beats) and stays on the temple above the hit anchor;
//     * steam jets only rise; floor heat/cracks peak on the beat and cool between; legacy shake frames still render.
//   sleep
//     * the head anchor is exactly hit + 7 world units at loop-local time; the Zs climb and grow as they age, and pop
//       into motes at the end of their life;
//     * far Zs really sit behind the head (world y < head) and near ones in front (world y > head), in the ±1 slots;
//     * dream motes populate both depth layers across a whole loop.
//   slowed
//     * four quarter-turn ticks per loop (hand angle exactly π/2 apart, flash peaks on the tick, decays after);
//     * the cold film covers every character pixel with a colour closer to the cyan ramp, and the host frame really
//       shows the film colour (the +1 item is drawn after the actor);
//     * the slow drops only sink in design y and their floor rings spread at the target's feet.
//   leaf-storm
//     * leaves climb a real world spiral (z and radius grow, angle advances by turns*TAU*dk);
//     * the near/far layers are the actual depth split (world y vs the feet), and both layers paint every frame;
//     * the wind bands rotate around the target (exact period), and the leaf tumble turns edge-on (width -> ~0).

import { createHarness, nowMs } from "./harness.mjs";
import {
  DESIGN,
  EIGHT_DIRECTIONS,
  createFakeCtx,
  createSceneHost,
  hashCalls,
  nonIntegerFills,
  pixelAt,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as poisoned from "../fx/poisoned.mjs";
import * as rage from "../fx/rage.mjs";
import * as sleep from "../fx/sleep.mjs";
import * as slowed from "../fx/slowed.mjs";
import * as leafStorm from "../fx/leaf-storm.mjs";
import * as originalPoisoned from "../vendor/pixelfx/src/fx/status/poisoned.js";
import * as originalRage from "../vendor/pixelfx/src/fx/status/rage.js";
import * as originalSleep from "../vendor/pixelfx/src/fx/status/sleep.js";
import * as originalSlowed from "../vendor/pixelfx/src/fx/status/slowed.js";
import * as originalLeafStorm from "../vendor/pixelfx/src/fx/nature/leaf-storm.js";

export const title = "grow line D V group — poisoned / rage / sleep / slowed / leaf-storm (C4 status loops)";

const TAU = Math.PI * 2;

const SAMPLES = Object.freeze([poisoned, rage, sleep, slowed, leafStorm]);
const ORIGINALS = new Map([
  [poisoned.id, originalPoisoned],
  [rage.id, originalRage],
  [sleep.id, originalSleep],
  [slowed.id, originalSlowed],
  [leafStorm.id, originalLeafStorm],
]);
const host = createSceneHost();
const FALLBACK_ANCHOR = (actorId, hook, time = 0) => {
  const base = actorId === "caster" ? { x: -30, y: 10 } : { x: 30, y: -10 };
  const z = hook === "feet" ? 0 : hook === "hand" ? 16 : 13;
  return { x: base.x, y: base.y, z };
};

// ---- helpers ------------------------------------------------------------------------------------

/** Wrap a sample so the test can capture the exact ctx the real host injects (characterPixels included). */
function probing(sample) {
  const state = { ctx: null };
  const probe = {
    ...sample,
    frameAt(t, ctx) {
      state.ctx = ctx;
      return sample.frameAt(t, ctx);
    },
  };
  return { probe, ctx: () => state.ctx };
}

/** Effect-only trace: the real scene plan, but only the sample's own items are drawn (no breathing actor). */
function effectTrace(sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, ...options });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const calls = ctx.calls;
  const fills = calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    pixels += w * h;
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { plan, hash: hashCalls(calls), fills, pixels, signature };
}

const effectHash = (sample, t, options = {}) => effectTrace(sample, t, options).hash;

/** Fills produced by one item of one frame (standalone through the production projection). */
function itemFills(item) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

const colorAt = (frame, x, y) => pixelAt(frame, x, y)?.color ?? null;
const rgbOf = (hex) => {
  const n = Number.parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const channel = (hex, index) => rgbOf(hex)[index];
/** Distance between two [r, g, b] triples (the film telemetry returns parsed channels). */
const channelTripleDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function actorEntry(plan, actorId) {
  return plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === actorId) ?? null;
}
function entryIndex(plan, predicate) {
  return plan.entries.findIndex(predicate);
}
function entryById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}

/** 0 = identical ink, 1 = nothing in common (Jaccard distance of colour-aware fill signatures). */
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/**
 * Continuous loop driving across two full periods (~30 fps): every frame paints content, same-phase effect hashes are
 * identical, the two period boundaries are not frozen and look like ordinary adjacent frames, and boundary frames
 * equal their one-period-earlier neighbours.
 */
function loopDrivingChecks(h, sample) {
  const id = sample.id;
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30));
  const dt = duration / steps;
  const frames = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) frames.push(effectTrace(sample, i * dt));

  const empty = frames.filter((frame) => frame.fills.length === 0 || frame.pixels === 0).length;
  h.check(empty === 0, `[${id}] driven ${frames.length} frames over two full periods (~1/30 s) — every frame paints content (${empty} empty)`);

  const misses = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i * dt;
    if (frames[i].hash !== effectHash(sample, t + duration)) misses.push(t.toFixed(3));
  }
  h.check(misses.length === 0, `[${id}] same-phase effect trace is bit-identical one period later (${steps + 1} phases${misses.length ? `; misses ${misses.slice(0, 4).join(", ")}` : ""})`);

  const boundaries = [steps, 2 * steps];
  const frozen = boundaries.filter((index) => frames[index - 1].hash === frames[index].hash);
  h.check(frozen.length === 0, `[${id}] both loop boundaries keep moving (${boundaries.length - frozen.length}/2 boundaries animate)`);

  const adjacent = [];
  for (let i = 1; i < frames.length; i += 1) adjacent.push(inkDistance(frames[i - 1].signature, frames[i].signature));
  const median = [...adjacent].sort((a, b) => a - b)[Math.floor(adjacent.length / 2)];
  const boundaryDistances = boundaries.map((index) => inkDistance(frames[index - 1].signature, frames[index].signature));
  const limit = Math.min(0.99, Math.max(0.35, median * 2.5));
  h.check(
    boundaryDistances.every((value) => value <= limit),
    `[${id}] the loop seam is a normal motion step (boundary ${boundaryDistances.map((value) => `${(value * 100).toFixed(1)}%`).join("/")} vs median ${(median * 100).toFixed(1)}%, limit ${(limit * 100).toFixed(1)}%)`,
  );

  const wrapped = boundaries.filter((index) => inkDistance(frames[index].signature, frames[index - steps].signature) !== 0);
  h.check(wrapped.length === 0, `[${id}] boundary frames equal their one-period-earlier phase (${boundaries.length - wrapped.length}/${boundaries.length})`);
}

/** +1 / -1 attached layer content: both items exist, both paint, and they sandwich the target slot. */
function attachedLayerChecks(h, sample, idPrefix) {
  const plan = host.plan(sample, sample.duration * 0.45, { seed: sample.defaultSeed });
  const attached = plan.items.all.filter((item) => item.actor === "target");
  const back = attached.find((item) => item.relativeOrder === -1);
  const front = attached.find((item) => item.relativeOrder === 1);
  const actorIndex = entryIndex(plan, (entry) => entry.kind === "actor" && entry.actorId === "target");
  const backIndex = back ? entryIndex(plan, (entry) => entry.item === back) : -1;
  const frontIndex = front ? entryIndex(plan, (entry) => entry.item === front) : -1;
  const backFills = back ? itemFills(back).length : 0;
  const frontFills = front ? itemFills(front).length : 0;
  h.check(Boolean(back) && Boolean(front), `[${idPrefix}] both actor-relative layers exist (-1 and +1)`);
  h.check(backFills > 0 && frontFills > 0, `[${idPrefix}] both layers paint real content (back ${backFills} fills, front ${frontFills} fills)`);
  h.check(backIndex >= 0 && backIndex < actorIndex && actorIndex < frontIndex, `[${idPrefix}] depth sandwich: back ${backIndex} < target ${actorIndex} < front ${frontIndex}`);
}

// ---- generic contract ---------------------------------------------------------------------------

function genericChecks(h, sample) {
  const id = sample.id;
  const original = ORIGINALS.get(id);
  h.section(`${id}: interface / upstream meta / determinism / 8 facings / loop seam / legacy fallback`);

  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] Chinese name present (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Boolean(original) && sample.referenceEffectId === `pixelfx:${id === "leaf-storm" ? "nature/leaf-storm" : `status/${id}`}`, `[${id}] referenceEffectId is the upstream UID`);
  h.check(Boolean(original) && sample.duration === original.meta.duration, `[${id}] duration == upstream ${original?.meta.duration}s (${sample.duration})`);
  h.check(sample.loop === true && Boolean(original) && original.meta.loop === true, `[${id}] loop === true == upstream`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer exported`);
  h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed (${sample.defaultSeed})`);
  h.check(typeof sample.description === "string" && sample.description.trim().length > 10, `[${id}] description documents the rebuild`);
  const keys = Array.isArray(sample.keyframes) ? sample.keyframes : [];
  h.check(keys.length >= 4 && keys.length <= 7, `[${id}] 4-7 keyframes (${keys.length})`);
  const times = keys.map((key) => key.t);
  h.check(times.every((t, index) => t >= 0 && t < sample.duration && (index === 0 || t > times[index - 1])) && keys.every((key) => typeof key.label === "string" && key.label.length > 0), `[${id}] keyframes are labelled, ascending and inside one cycle`);
  h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug telemetry hook`);

  // determinism / jump-to-time / seed sensitivity on the effect-only trace
  const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
  const hashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
  h.check(probeTimes.every((t) => effectHash(sample, t) === hashes.get(t)), `[${id}] same (t, seed, facing) renders the same effect trace`);
  h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === hashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
  h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== hashes.get(t)), `[${id}] a different seed changes randomised detail`);

  // 8 facings: every facing renders non-empty crisp content. These five are target-attached auras: the scene-facing
  // must NOT leak into them (the target sprite is oriented towards the caster independently of the scene facing).
  const facingHashes = new Set();
  let allNonEmpty = true;
  let crispy = true;
  for (const { facing } of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, Math.max(0.05, sample.duration * 0.4), { seed: sample.defaultSeed, facing });
    if (!frame.fills.length || frame.pixels === 0) allNonEmpty = false;
    if (nonIntegerFills(frame).length) crispy = false;
    facingHashes.add(effectHash(sample, Math.max(0.05, sample.duration * 0.4), { facing }));
  }
  h.check(allNonEmpty, `[${id}] renders non-empty at all 8 facings`);
  h.check(crispy, `[${id}] every fillRect is on integer design pixels for all 8 facings`);
  h.check(facingHashes.size === 1, `[${id}] target-attached content is independent of the scene facing (${facingHashes.size} distinct effect hashes across 8 facings)`);
  host.setFacing({ x: 1, y: 0 });

  // crisp integer pixels across the cycle
  let bad = 0;
  for (let i = 0; i < 7; i += 1) {
    const frame = host.render(sample, ((i + 0.5) / 7) * sample.duration, { seed: sample.defaultSeed });
    bad += nonIntegerFills(frame).length;
  }
  h.check(bad === 0, `[${id}] every fillRect is on integer design pixels over the whole cycle (${bad} bad)`);

  // loop lifecycle: content at/around the wrap, negative times and rolled-over times all map onto a live phase
  const wrapProbes = [0, sample.duration - 1e-6, sample.duration, sample.duration + 1e-6, -1e-6, -0.37, -sample.duration - 0.5, 3.7 * sample.duration];
  let neverEmpty = true;
  for (const t of wrapProbes) {
    const items = sample.frameAt(t, { seed: sample.defaultSeed, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });
    if (!Array.isArray(items) || items.length === 0) neverEmpty = false;
  }
  h.check(neverEmpty, `[${id}] frameAt never returns [] at/around the loop wrap or for negative/rolled-over time`);
  h.check(effectHash(sample, sample.duration - 1e-3) === effectHash(sample, 0), `[${id}] duration-1e-3 snaps onto phase 0 (no gap at the seam)`);

  // continuous two-period loop driving
  loopDrivingChecks(h, sample);

  // single-frame cost through the real scene host
  host.render(sample, 0.5, { seed: sample.defaultSeed }); // warm-up
  const started = nowMs();
  for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / 5;
  h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);

  // legacy host without the characterPixels capability: still a valid drawable frame
  const legacyItems = sample.frameAt(sample.duration * 0.4, {
    seed: sample.defaultSeed,
    facing: { x: 1, y: 0 },
    resolveAnchor: FALLBACK_ANCHOR,
    characterPixels: null,
  });
  const ids = new Set();
  let valid = Array.isArray(legacyItems) && legacyItems.length > 0;
  for (const item of legacyItems) {
    if (!item || typeof item.draw !== "function") valid = false;
    if (item && item.id !== undefined) {
      if (ids.has(item.id)) valid = false;
      ids.add(item.id);
    }
  }
  const legacyCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of legacyItems) item.draw(legacyCtx, host.api.project);
  const legacyFills = legacyCtx.calls.filter((call) => call.op === "fillRect").length;
  h.check(valid && legacyFills > 0, `[${id}] legacy host (characterPixels: null) still draws a valid frame (${legacyFills} fills)`);
  h.check(legacyItems.every((item) => item.replaceActor === undefined), `[${id}] legacy host: no actor takeover without the capability`);
}

// ---- case-specific: poisoned --------------------------------------------------------------------

function poisonedChecks(h) {
  const id = poisoned.id;
  h.section("poisoned — replaceActor green skin + bubbles split behind/in front (pixelfx:status/poisoned)");
  const probe = probing(poisoned);
  host.render(probe.probe, 0.6, { seed: poisoned.defaultSeed });
  const ctx = probe.ctx();
  h.check(Boolean(ctx) && typeof ctx.characterPixels === "function", "[poisoned] host injected the characterPixels capability");

  const seed = poisoned.defaultSeed;
  const snapshot = poisoned.debug.snapshotAt(0.6, { characterPixels: ctx.characterPixels, seed });
  const hostSnapshot = ctx.characterPixels("target", poisoned.debug.phaseTime(0.6));
  h.check(snapshot.source === "characterPixels" && snapshot.pixels.length === hostSnapshot.pixels.length, `[poisoned] sick body model comes from the host capability (${snapshot.pixels.length} px)`);

  const plan = host.plan(poisoned, 0.6, { seed });
  const replacements = plan.items.all.filter((item) => item.replaceActor === "target");
  h.check(replacements.length === 1 && actorEntry(plan, "target")?.replaced === true, "[poisoned] exactly one replaceActor(\"target\") item, host marks the target replaced (upstream actorAlpha = 0)");

  // the takeover paint is exactly what the host frame shows at the replaced slot
  const paints = poisoned.debug.paintAt(0.6, { characterPixels: ctx.characterPixels, seed }, host.api.project);
  const lastPaint = new Map();
  for (const fill of paints) lastPaint.set(`${Math.round(fill.x)},${Math.round(fill.y)}`, fill.color);
  const frame = host.render(poisoned, 0.6, { seed });
  let matches = 0;
  for (const [key, color] of lastPaint) {
    const [x, y] = key.split(",").map(Number);
    if (colorAt(frame, x, y) === color) matches += 1;
  }
  h.check(matches / lastPaint.size > 0.85, `[poisoned] ${matches}/${lastPaint.size} takeover fills are the top paint of the host frame (${((matches / lastPaint.size) * 100).toFixed(1)}%)`);

  // the body really turns sick green, and sways ±1 px like the upstream offsets()
  const body = poisoned.debug.bodyPaintAt(0.6, { characterPixels: ctx.characterPixels, seed });
  const pristine = snapshot.pixels;
  const recoloured = body.filter((point, index) => point.color !== pristine[index].color).length;
  const greenDominant = body.filter((point) => {
    const [r, g, b] = rgbOf(point.color);
    return g > r + 8 && g > b + 8;
  }).length;
  h.check(recoloured / body.length > 0.95 && greenDominant / body.length > 0.35, `[poisoned] body is sick-green: ${recoloured}/${body.length} recoloured, ${greenDominant}/${body.length} green-dominant (g > r, g > b)`);
  const swayStats = (t) => {
    const snap = poisoned.debug.snapshotAt(t, { characterPixels: ctx.characterPixels, seed });
    const painted = poisoned.debug.bodyPaintAt(t, { characterPixels: ctx.characterPixels, seed });
    const dxs = painted.map((point, index) => point.x - snap.pixels[index].x);
    return { min: Math.min(...dxs), max: Math.max(...dxs), moved: dxs.filter((dx) => dx !== 0).length };
  };
  const still = swayStats(0);
  const leaned = swayStats(0.4);
  const leanedBack = swayStats(1.2);
  h.check(still.moved === 0 && leaned.max === 1 && leaned.moved > 40 && leanedBack.min === -1 && leanedBack.moved > 40, `[poisoned] body sways with the loop lean (t=0 dx 0; t=0.4 dx max ${leaned.max}, ${leaned.moved} rows; t=1.2 dx min ${leanedBack.min}, ${leanedBack.moved} rows)`);

  // two bit-identical 0.8 s pulses per loop
  const pulseA = poisoned.debug.ringAt(0.05);
  const pulseB = poisoned.debug.ringAt(0.85);
  const pulseC = poisoned.debug.ringAt(0.3);
  const pulseD = poisoned.debug.ringAt(0.6);
  h.check(pulseA.radius === pulseB.radius && pulseA.tickFrame === pulseB.tickFrame, `[poisoned] the two 0.8 s ticks are bit-identical phases (radius ${pulseA.radius.toFixed(3)} at tick frame ${pulseA.tickFrame})`);
  h.check(pulseC.active && pulseC.radius > pulseA.radius, `[poisoned] the tick ring expands (r ${pulseA.radius.toFixed(2)} -> ${pulseC.radius.toFixed(2)})`);
  h.check(pulseD.active === false, "[poisoned] the ring fades out before the next tick");

  // bubbles: real ±1 layers and they only rise
  attachedLayerChecks(h, poisoned, "poisoned");
  let bothLayers = true;
  for (let i = 0; i < 12; i += 1) {
    const bubbles = poisoned.debug.bubblesAt((i / 12) * poisoned.duration, { seed, resolveAnchor: host.api.resolveAnchor });
    if (!bubbles.some((bubble) => bubble.near) || !bubbles.some((bubble) => !bubble.near)) bothLayers = false;
  }
  h.check(bothLayers, "[poisoned] toxic bubbles populate the far and near depth layers at every sampled phase");
  const early = poisoned.debug.bubblesAt(0.2, { seed, resolveAnchor: host.api.resolveAnchor }).find((bubble) => bubble.i === 0);
  const late = poisoned.debug.bubblesAt(0.5, { seed, resolveAnchor: host.api.resolveAnchor }).find((bubble) => bubble.i === 0);
  h.check(Boolean(early) && Boolean(late) && late.world.z > early.world.z + 2, `[poisoned] bubbles only gain world height as they age (z ${early?.world.z.toFixed(2)} -> ${late?.world.z.toFixed(2)})`);

  // degradation: no capability -> no takeover, bubbles/floor still render
  const legacy = poisoned.frameAt(0.6, { seed, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });
  h.check(legacy.every((item) => item.replaceActor === undefined) && legacy.some((item) => item.id === "poisoned-sick-glow"), "[poisoned] legacy host: the takeover degrades to the sick-glow world item");
}

// ---- case-specific: rage ------------------------------------------------------------------------

function rageChecks(h) {
  h.section("rage — judder takeover on the two heartbeat windows + anger mark/steam/floor heat (pixelfx:status/rage)");
  const seed = rage.defaultSeed;
  const shakeTimes = [0.05, 0.1, 0.15, 0.28, 0.33];
  const calmTimes = [0.0, 0.2, 0.4, 0.6, 0.9];
  h.check(shakeTimes.every((t) => rage.debug.shakingAt(rage.debug.phaseTime(t))) && calmTimes.every((t) => !rage.debug.shakingAt(rage.debug.phaseTime(t))), "[rage] two judder windows (0.03-0.16 s and 0.27-0.39 s) and calm beats in between");

  const shakePlan = host.plan(rage, 0.1, { seed });
  const calmPlan = host.plan(rage, 0.6, { seed });
  h.check(
    shakePlan.items.all.filter((item) => item.replaceActor === "target").length === 1 && actorEntry(shakePlan, "target")?.replaced === true,
    "[rage] judder frame: exactly one replaceActor(\"target\") item (upstream actorAlpha = 0 while shaking)",
  );
  h.check(
    calmPlan.items.all.every((item) => item.replaceActor === undefined) && actorEntry(calmPlan, "target")?.replaced === false,
    "[rage] calm frame: the normal sprite stays (upstream actorAlpha = 1 outside the judder)",
  );

  const probe = probing(rage);
  host.render(probe.probe, 0.05, { seed });
  const ctx = probe.ctx();
  const snapshot = rage.debug.snapshotAt(0.05, { characterPixels: ctx.characterPixels, seed });
  const body = rage.debug.bodyPaintAt(0.05, { characterPixels: ctx.characterPixels, seed });
  const offset = rage.debug.shakeOffsetAt(rage.debug.phaseTime(0.05));
  const aligned = body.every((point, index) => point.x === snapshot.pixels[index].x + offset.dx && point.y === snapshot.pixels[index].y + offset.dy);
  const flushed = body.filter((point, index) => point.color !== snapshot.pixels[index].color && channel(point.color, 0) > channel(point.color, 2)).length;
  h.check(aligned && Math.abs(offset.dx) === 1 && offset.dy === -1, `[rage] the takeover redraws every character pixel with the 60 Hz judder (dx ${offset.dx}, dy ${offset.dy})`);
  h.check(flushed > 20, `[rage] ${flushed} pale pixels are flushed red on the beat`);

  const head = rage.debug.resolveWorlds({ resolveAnchor: host.api.resolveAnchor }, 0.07).head;
  const headP = host.api.project(head);
  const bigMark = rage.debug.markAt(0.07, headP);
  const smallMark = rage.debug.markAt(0.6, headP);
  h.check(bigMark.big === true && bigMark.size === 9 && smallMark.big === false && smallMark.size === 7, `[rage] the anger mark throbs at the temple (big ${bigMark.size}px on the lub, small ${smallMark.size}px between beats)`);
  h.check(Math.abs(bigMark.x - (headP.x + 5)) <= 3 && Math.abs(bigMark.y - (headP.y - 5)) <= 3, `[rage] the anger mark stays anchored above the target's head (mark ${bigMark.x.toFixed(1)},${bigMark.y.toFixed(1)} vs head ${headP.x.toFixed(1)},${headP.y.toFixed(1)})`);

  const steamEarly = rage.debug.steamAt(0.12);
  const steamLater = rage.debug.steamAt(0.15);
  const key = (particle) => `${particle.beat}:${particle.side}:${particle.i}`;
  const pairs = steamEarly.map((particle) => ({ a: particle, b: steamLater.find((other) => key(other) === key(particle)) })).filter((pair) => pair.b);
  h.check(pairs.length >= 3 && pairs.every((pair) => pair.b.age > pair.a.age && pair.b.y < pair.a.y && pair.b.radius > pair.a.radius), `[rage] ${pairs.length} steam puffs only rise and expand with age`);
  h.check(rage.debug.steamAt(0.9).length === 0, "[rage] the steam jets are gone long after the beats");

  const stampHeat = rage.debug.stampAt(rage.debug.phaseTime(0.05));
  const calmHeat = rage.debug.stampAt(rage.debug.phaseTime(0.6));
  h.check(stampHeat > 0.9 && stampHeat > calmHeat, `[rage] floor heat stamp peaks on the beat and cools between (${stampHeat.toFixed(2)} vs ${calmHeat.toFixed(2)})`);
  const feet = rage.debug.resolveWorlds({ resolveAnchor: host.api.resolveAnchor }, 0.3).feet;
  const cracks = rage.debug.crackRuns(seed, feet);
  h.check(cracks.length === 4 && cracks.every((run) => run.length >= 6), `[rage] four jagged crack runs leave the feet (${cracks.map((run) => run.length).join("/")} points)`);
  const floorItem = entryById(shakePlan, "rage-floor");
  h.check(Boolean(floorItem) && floorItem.layer === "ground" && floorItem.groundPoint.x === feet.x && floorItem.groundPoint.y === feet.y, "[rage] the hot floor/cracks are a ground item anchored on the target's feet");

  const legacy = rage.frameAt(0.1, { seed, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });
  h.check(legacy.every((item) => item.replaceActor === undefined) && legacy.some((item) => item.id === "rage-flash"), "[rage] legacy host on a judder frame: red flash instead of the takeover, still draws");
}

// ---- case-specific: sleep -----------------------------------------------------------------------

function sleepChecks(h) {
  h.section("sleep — world-anchored Zzz rise, head halo and ±1 depth layers (pixelfx:status/sleep)");
  const seed = sleep.defaultSeed;
  const head = sleep.debug.resolveWorlds({ resolveAnchor: host.api.resolveAnchor }, 0.7).head;
  const hostHit = host.api.resolveAnchor("target", "hit", sleep.debug.phaseTime(0.7));
  h.check(head.x === hostHit.x && head.y === hostHit.y && Math.abs(head.z - hostHit.z - 7) < 1e-9, `[sleep] head anchor = target hit + 7 world units at loop-local time (dz ${(head.z - hostHit.z).toFixed(3)})`);

  const first = sleep.debug.zsAt(0.3, { seed }).find((state) => state.i === 0);
  const middle = sleep.debug.zsAt(0.9, { seed }).find((state) => state.i === 0);
  const last = sleep.debug.zsAt(1.5, { seed }).find((state) => state.i === 0);
  h.check(first.world.z < middle.world.z && middle.world.z < last.world.z, `[sleep] a Z rises over its life (z ${first.world.z.toFixed(2)} -> ${middle.world.z.toFixed(2)} -> ${last.world.z.toFixed(2)})`);
  h.check(first.size <= middle.size && middle.size <= last.size && first.size === 0 && last.size === 2, `[sleep] a Z grows a step at a time (sizes ${first.size} -> ${middle.size} -> ${last.size})`);
  h.check(Math.abs(first.world.x - head.x) < 25 && Math.abs(middle.world.x - head.x) < 25, "[sleep] the letters stay around the head (|dx| < 25 world units)");
  const popping = sleep.debug.zsAt(2.2, { seed }).find((state) => state.i === 0);
  h.check(popping.popping === true && popping.u > 0.9, `[sleep] a Z pops into dream motes at the end of its life (u ${popping.u.toFixed(3)})`);

  // the ±1 sandwich is real and both layers paint at every sampled phase
  const plan = host.plan(sleep, 0.9, { seed });
  const back = entryById(plan, "sleep-halo");
  const front = entryById(plan, "sleep-zzz");
  const actorIndex = entryIndex(plan, (entry) => entry.kind === "actor" && entry.actorId === "target");
  const backIndex = entryIndex(plan, (entry) => entry.item === back);
  const frontIndex = entryIndex(plan, (entry) => entry.item === front);
  h.check(backIndex >= 0 && backIndex < actorIndex && actorIndex < frontIndex, `[sleep] halo behind the actor, Zs in front (${backIndex} < ${actorIndex} < ${frontIndex})`);
  let layersPaint = true;
  for (let i = 0; i < 12; i += 1) {
    const samplePlan = host.plan(sleep, (i / 12) * sleep.duration, { seed });
    const backItem = entryById(samplePlan, "sleep-halo");
    const frontItem = entryById(samplePlan, "sleep-zzz");
    if (itemFills(backItem).length === 0 || itemFills(frontItem).length === 0) layersPaint = false;
  }
  h.check(layersPaint, "[sleep] both ±1 layers paint content at every sampled phase of the loop");
  const states = sleep.debug.zsAt(0.9, { seed });
  const far = states.filter((state) => state.near === false);
  const near = states.filter((state) => state.near === true);
  h.check(
    far.length > 0 && near.length > 0 && far.every((state) => state.world.y < head.y) && near.every((state) => state.world.y > head.y),
    `[sleep] the layer split is the real ground-depth side (${far.length} Zs behind, ${near.length} in front of head y=${head.y.toFixed(2)})`,
  );
  let moteNear = 0;
  let moteFar = 0;
  for (let i = 0; i < 12; i += 1) {
    for (const mote of sleep.debug.motesAt((i / 12) * sleep.duration, { seed })) {
      if (mote.near) moteNear += 1;
      else moteFar += 1;
    }
  }
  h.check(moteNear > 20 && moteFar > 20, `[sleep] dream motes fill both depth layers over the loop (near ${moteNear}, far ${moteFar})`);

  // legacy host: no characterPixels needed — both loop layers still draw
  const legacy = sleep.frameAt(1.0, { seed, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });
  h.check(legacy.length === 2 && legacy.every((item) => item.actor === "target"), "[sleep] legacy host: both ±1 layers still render without characterPixels");
}

// ---- case-specific: slowed ----------------------------------------------------------------------

function slowedChecks(h) {
  h.section("slowed — glass clock dial behind the target + cold film in front + slow drops (pixelfx:status/slowed)");
  const seed = slowed.defaultSeed;
  attachedLayerChecks(h, slowed, "slowed");

  // four quarter-turn ticks per loop, and the flash peaks right on each tick
  const angles = [0.05, 0.65, 1.25, 1.85].map((t) => slowed.debug.handAt(t).angle);
  const ks = [0.05, 0.65, 1.25, 1.85].map((t) => slowed.debug.handAt(t).k);
  const steps = angles.slice(1).map((angle, index) => angle - angles[index]);
  h.check(ks.join(",") === "0,1,2,3" && steps.every((delta) => Math.abs(delta - Math.PI / 2) < 0.12), `[slowed] the long hand snaps a quarter turn on each of the four 0.6 s ticks (deltas ${steps.map((delta) => delta.toFixed(3)).join(", ")})`);
  const flashes = [0.432, 1.032, 1.632, 2.232].map((t) => slowed.debug.tickAt(t).flash);
  h.check(flashes.every((flash) => flash > 0.99) && slowed.debug.tickAt(0.2).flash < 0.4, `[slowed] the dial flashes on every tick and decays between (${flashes.map((flash) => flash.toFixed(2)).join("/")} then ${slowed.debug.tickAt(0.2).flash.toFixed(2)})`);
  h.check(slowed.debug.afterglowAt(0.432) > 0.99 && slowed.debug.afterglowAt(0.8) < slowed.debug.afterglowAt(0.5), "[slowed] the afterglow decays monotonically inside a step");

  // the cold film covers the body pixels and the host frame really shows it (the +1 item is drawn after the actor)
  const probe = probing(slowed);
  host.render(probe.probe, 0.9, { seed });
  const ctx = probe.ctx();
  const snapshot = slowed.debug.snapshotAt(0.9, { characterPixels: ctx.characterPixels, seed });
  const film = slowed.debug.filmAt(0.9, { characterPixels: ctx.characterPixels, seed });
  const shift = slowed.debug.filmShiftAt(0.9, { characterPixels: ctx.characterPixels, seed });
  const target = shift[0]?.to;
  const closer = shift.filter((entry) => channelTripleDist(entry.film, target) < channelTripleDist(entry.source, target)).length;
  const changed = shift.filter((entry) => entry.film.join(",") !== entry.source.join(",")).length;
  h.check(film.length === snapshot.pixels.length && snapshot.pixels.length > 100, `[slowed] the cold film covers every visible body pixel (${film.length} px)`);
  h.check(closer === shift.length && changed > shift.length * 0.95, `[slowed] every film pixel moves towards the pale cyan ramp (${closer}/${shift.length} closer, ${changed} recoloured)`);
  const frame = host.render(slowed, 0.9, { seed });
  const visible = film.filter((point) => colorAt(frame, point.x, point.y) === point.color).length;
  h.check(visible / film.length > 0.9, `[slowed] ${visible}/${film.length} film pixels are the top paint of the host frame (the +1 item covers the sprite)`);

  // slow drops only sink, then spread their floor rings at the feet
  const early = slowed.debug.dropsAt(0.4, { seed }, host.api.project);
  const later = slowed.debug.dropsAt(0.6, { seed }, host.api.project);
  const falling = early.filter((drop) => drop.phase === "fall").map((drop) => ({ a: drop, b: later.find((other) => other.i === drop.i) })).filter((pair) => pair.b && pair.b.phase === "fall");
  h.check(falling.length >= 2 && falling.every((pair) => pair.b.y > pair.a.y), `[slowed] ${falling.length} drops only sink in design y while they fall`);
  const rings = early.filter((drop) => drop.phase === "ring" && drop.ringProgress > 0 && drop.ringProgress < 1);
  const feetY = host.api.project({ x: 82, y: -30, z: 0 }).y;
  h.check(rings.length >= 2 && early.every((drop) => Math.abs(drop.floorY - feetY) < 1e-9), `[slowed] ${rings.length} drops spread slow rings on the floor at the target's feet`);

  // legacy host: no capability -> the dial/drops still render, no film
  const legacy = slowed.frameAt(1.0, { seed, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });
  h.check(legacy.length === 2 && legacy.every((item) => item.actor === "target"), "[slowed] legacy host: dial + drops still render without the film");
}

// ---- case-specific: leaf-storm ------------------------------------------------------------------

function leafStormChecks(h) {
  h.section("leaf-storm — leaf spiral + wind bands orbit the target, near/far ±1 by real depth (pixelfx:nature/leaf-storm)");
  const seed = leafStorm.defaultSeed;
  const feet = leafStorm.debug.resolveWorlds({ resolveAnchor: host.api.resolveAnchor }, 0.9).feet;
  attachedLayerChecks(h, leafStorm, "leaf-storm");

  const leaves = leafStorm.debug.leavesAt(0.9, { seed });
  h.check(leaves.length > 10, `[leaf-storm] ${leaves.length} leaves are alive mid-loop`);
  h.check(
    leaves.filter((leaf) => leaf.near).every((leaf) => leaf.world.y >= feet.y) && leaves.filter((leaf) => !leaf.near).every((leaf) => leaf.world.y < feet.y),
    `[leaf-storm] near leaves sit in front of the feet (y > ${feet.y.toFixed(1)}), far leaves behind — the ±1 split is real depth`,
  );

  // one leaf's true spiral: angle advances by turns*TAU*dk, height and ring radius grow
  const first = leafStorm.debug.leavesAt(0.3, { seed }).find((leaf) => leaf.i === 0);
  const later = leafStorm.debug.leavesAt(0.9, { seed }).find((leaf) => leaf.i === 0);
  const expectedTurn = (later.k - first.k) * first.turns * TAU;
  h.check(Math.abs(later.theta - first.theta - expectedTurn) < 1e-6, `[leaf-storm] the leaf sweeps its spiral (dtheta ${(later.theta - first.theta).toFixed(3)} rad = turns*TAU*dk)`);
  h.check(later.world.z > first.world.z + 5 && later.radius > first.radius + 1, `[leaf-storm] the spiral climbs and widens as it rises (z ${first.world.z.toFixed(2)} -> ${later.world.z.toFixed(2)}, radius ${first.radius.toFixed(2)} -> ${later.radius.toFixed(2)})`);

  // the wind bands rotate round the actor and wrap exactly at the loop period
  const bandsA = leafStorm.debug.windBandsAt(0.3, { seed });
  const bandsB = leafStorm.debug.windBandsAt(0.9, { seed });
  const expectedWind = bandsA[0].turns * TAU * ((0.9 - 0.3) / leafStorm.duration);
  h.check(Math.abs(bandsB[0].head - bandsA[0].head - expectedWind) < 1e-6, `[leaf-storm] wind bands orbit the target (dhead ${(bandsB[0].head - bandsA[0].head).toFixed(3)} rad)`);
  h.check(leafStorm.debug.windBandsAt(0.3 + leafStorm.duration, { seed })[0].head === bandsA[0].head, "[leaf-storm] the wind rotation is exactly one-period periodic");
  let bothWindLayers = true;
  for (let i = 0; i < 10; i += 1) {
    const dots = leafStorm.debug.windDotsAt((i / 10) * leafStorm.duration, { seed });
    if (!dots.some((dot) => dot.near) || !dots.some((dot) => !dot.near)) bothWindLayers = false;
  }
  h.check(bothWindLayers, "[leaf-storm] wind streaks populate both depth layers at every sampled phase");

  // the leaf tumble really turns edge-on (the sprite width collapses)
  let minWidth = 1;
  let maxWidth = 0;
  for (let i = 0; i <= 14; i += 1) {
    const leaf = leafStorm.debug.leavesAt(0.1 + i * 0.09, { seed }).find((state) => state.i === 0);
    if (!leaf) continue;
    const width = leafStorm.debug.leafWidthFactor(leaf);
    minWidth = Math.min(minWidth, width);
    maxWidth = Math.max(maxWidth, width);
  }
  h.check(minWidth < 0.2 && maxWidth > 0.95, `[leaf-storm] leaves flip edge-on as they tumble (width factor ${minWidth.toFixed(3)} .. ${maxWidth.toFixed(3)})`);

  const litterPlan = host.plan(leafStorm, 0.9, { seed });
  const litterItem = entryById(litterPlan, "leaf-storm-litter");
  h.check(Boolean(litterItem) && litterItem.layer === "ground" && litterItem.groundPoint.x === feet.x && litterItem.groundPoint.y === feet.y, "[leaf-storm] the litter/dust swirl is a ground item anchored on the target's feet");

  const legacy = leafStorm.frameAt(0.9, { seed, facing: { x: 1, y: 0 }, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });
  h.check(legacy.length === 3 && legacy.every((item) => typeof item.draw === "function"), "[leaf-storm] legacy host: ground + both ±1 layers still render");
}

// ---- reference players --------------------------------------------------------------------------

async function referencePlayerChecks(h) {
  h.section("side-view original reference players (runtime/player.js under the DOM stub)");
  const dom = installDomStub();
  try {
    for (const sample of SAMPLES) {
      const id = sample.id;
      const canvas = createFakeCanvas();
      const reference = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
      await reference.ready;
      h.check(Boolean(reference.player), `[${id}] createReferencePlayer creates the runtime player`);
      h.check(reference.meta && reference.meta.duration === sample.duration, `[${id}] original length == sample duration (${reference.meta?.duration}s)`);
      reference.render(sample.duration * 0.5);
      const image = lastCompositedImage(canvas);
      h.check(Boolean(image) && image.width === reference.meta.size[0] && image.height === reference.meta.size[1], `[${id}] original composites a full-size frame`);
      let lit = 0;
      if (image) {
        const counts = new Map();
        for (let i = 0; i < image.data.length; i += 4) {
          const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let mode = 0;
        for (const count of counts.values()) mode = Math.max(mode, count);
        lit = image.width * image.height - mode;
      }
      h.check(lit > 40, `[${id}] original frame has visible effect pixels (${lit} px differ from the modal backdrop)`);
      const hash = image ? hashBuffer(image.data) : 0;
      reference.render(sample.duration * 0.5);
      h.check(hash === hashBuffer(lastCompositedImage(canvas).data), `[${id}] original seek is deterministic`);
      reference.dispose();
      h.check(reference.player === null, `[${id}] original dispose releases the player`);
    }
  } finally {
    dom.restore();
  }
}

// ---- runner -------------------------------------------------------------------------------------

export async function run(h) {
  for (const sample of SAMPLES) genericChecks(h, sample);
  poisonedChecks(h);
  rageChecks(h);
  sleepChecks(h);
  slowedChecks(h);
  leafStormChecks(h);
  await referencePlayerChecks(h);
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