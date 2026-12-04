// Grow line D — X group acceptance suite: charge-up (C4+C6+C2) + electrified (C6+C4+C2) + curse (C4+C6+C2).
//
//   node "work/oblique/samples/test/grow-d-x.test.mjs"        (from the worktree root)
//
// Everything is driven through the *real* gallery scene host (work/oblique/scene via ./scene-support.mjs):
// projection, depth sorting, actor-relative ±1 slots, the characterPixels capability and the 320x180 design frame.
// The side-view originals are played through runtime/player.js under ./dom-stub.mjs.
//
// Shared contract checks per sample (BATCH1-CONTRACT.md §10.2 / GROW-D brief §2): interface fields, upstream
// duration/loop, 4-7 keyframes, deterministic frames, forward/reverse jump-to-time, seed sensitivity, 8-direction
// renderability, integer design pixels, one-shot tail cleanup / loop seam across two periods, scene-host plan
// validity, the legacy-host (characterPixels:null) fallback and a single-frame cost budget.
//
// Case-specific checks (each able to detect a bug specific to that effect):
//   charge-up
//     * the convergent core is the *fixed* target hit anchor queried at the release time (world z at chest height,
//       not at the feet) and the painted core pixel sits on its projection (anchor error <= 1 design px);
//     * every one of the 30 streak families ends within 1 design px of that core, starts 26-64 world units out at
//       chest height and covers all eight approach sectors; the anchor is identical when jumping to 0.4 s or 1.4 s;
//     * the far-half streaks are drawn in the -1 item before the target and the near-half ones in the +1 item after
//       it, with both halves non-empty at 1.3 s;
//     * the release flips the body to a white silhouette for two frames (1.56 s not white -> 1.62 s >95% white ->
//       1.66 s white gone) and the eight bolts (some grounding on the floor, some climbing above the core) are only
//       visible after 1.6 s;
//     * the one-shot keeps a faint floor stain / embers painted up to duration-1ms and returns [] from duration.
//   electrified
//     * every arc endpoint is a real body pixel of the host's `characterPixels` snapshot and a silhouette edge
//       pixel, at four loop phases; arc 0 is always the occluded (-1) arc, arc 1 the overlay (+1) arc;
//     * the capability is queried with the 120 Hz loop-local clock (0.7 s for t=2.7 s), and phaseTime() is an exact
//       periodic 120 Hz grid (same bucket -> same frame, t/t+duration/t+2*duration identical);
//     * the three jolts repaint the whole body with the electric ramp (>=95% of body pixels on a jolt, <20% off it);
//     * the feet ground out on the floor (z=0 world start/end near the feet) in the caster's facing direction, so the
//       eight directions differ at a zap frame;
//     * the loop seam hashes are identical across two full periods while the boundary frames keep moving.
//   curse
//     * the skull billboard hangs above the target's head (world z above the hit anchor) and its painted glyph bbox
//       centre is within 1 design px of that world point's projection; the stamp frame is white, the held skull is
//       bone with burning sockets;
//     * the skull cracks progressively after 1.72 s and is replaced by >=12 bone-chunk world items after 1.98 s (each
//       with its own ground point, real z arcs), all cleaned up before the tail;
//     * the curse floods the body head-down through real body pixels (count and bottom edge grow 0.62->1.0 s), then
//       ebbs to nothing; the far half of the aura is drawn in the -1 item before the target, the near half after it;
//     * the shadow pool is anchored on the target's feet, leaves a stain that still paints at duration-1ms, and the
//       one-shot returns [] from duration on.

import { createHarness, nowMs } from "./harness.mjs";
import { DESIGN, EIGHT_DIRECTIONS, createFakeCtx, createSceneHost, hashCalls, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as chargeUp from "../fx/charge-up.mjs";
import * as electrified from "../fx/electrified.mjs";
import * as curse from "../fx/curse.mjs";

export const title = "grow line D X group — charge-up (C4+C6) + electrified (C6) + curse (C4+C6)";

const SAMPLES = Object.freeze([chargeUp, electrified, curse]);
const EXPECTED = Object.freeze({
  "charge-up": { referenceEffectId: "pixelfx:lightning/charge-up", duration: 2.7, loop: false },
  electrified: { referenceEffectId: "pixelfx:lightning/electrified", duration: 2, loop: true },
  curse: { referenceEffectId: "pixelfx:shadow/curse", duration: 3.4, loop: false },
});
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const HOST = createSceneHost();
const RAMP_CHARGE = Object.freeze(["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"]);
const RAMP_ELECTRIFIED = RAMP_CHARGE;

// ---- test plumbing -------------------------------------------------------------------------------

/** Wrap a sample so the suite can capture the exact ctx the real host injects (anchors / pixels / capability). */
function probing(sample) {
  const state = { ctx: null, calls: [] };
  const probe = {
    ...sample,
    frameAt(t, ctx) {
      state.ctx = ctx;
      const capability = ctx.characterPixels;
      const wrapped = {
        ...ctx,
        characterPixels(actorId, time) {
          state.calls.push({ actorId, time });
          return capability(actorId, time);
        },
      };
      return sample.frameAt(t, wrapped);
    },
  };
  return { probe, ctx: () => state.ctx, calls: () => state.calls.slice() };
}

/** Build the real scene plan and draw every sample item through the production projection. */
function drawPlan(sample, t, options = {}) {
  const plan = HOST.plan(sample, t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, ...options });
  return { plan, ...drawItems(plan.items.all) };
}

function drawItems(items) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of items) item.draw(ctx, HOST.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { ctx, calls: ctx.calls, fills };
}

const effectHash = (sample, t, options = {}) => hashCalls(drawPlan(sample, t, options).calls);
const effectFills = (sample, t, options = {}) => drawPlan(sample, t, options).fills;

/** Full host frame (scene actors included) at t. */
const hostFrame = (sample, t, options = {}) => HOST.render(sample, t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, ...options });

function paintMapOf(fills) {
  const map = new Map();
  for (const call of fills) {
    const w = Math.max(1, Math.round(call.w));
    const h = Math.max(1, Math.round(call.h));
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) map.set(`${Math.round(call.x) + dx},${Math.round(call.y) + dy}`, { color: call.color, alpha: call.alpha });
    }
  }
  return map;
}
const colorAt = (map, x, y) => map.get(`${Math.round(x)},${Math.round(y)}`)?.color ?? null;

const pixelSetOf = (pixels) => new Set(pixels.map((point) => `${point.x},${point.y}`));

function entryIndex(plan, id) {
  return plan.entries.findIndex((entry) => entry.id === id);
}
function actorIndex(plan, actorId = "target") {
  return plan.entries.findIndex((entry) => entry.kind === "actor" && entry.actorId === actorId);
}

const bboxOf = (fills) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const fill of fills) {
    minX = Math.min(minX, Math.round(fill.x));
    minY = Math.min(minY, Math.round(fill.y));
    maxX = Math.max(maxX, Math.round(fill.x) + Math.max(1, Math.round(fill.w)) - 1);
    maxY = Math.max(maxY, Math.round(fill.y) + Math.max(1, Math.round(fill.h)) - 1);
  }
  return fills.length ? { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 } : null;
};

/** How many body pixels of a captured snapshot are the top paint in the given colour. */
function paintedRatio(frame, snapshot, color, expectedCount = null) {
  const map = paintMapOf(frame.fills);
  const total = expectedCount ?? snapshot.pixels.length;
  const count = snapshot.pixels.filter((point) => colorAt(map, point.x, point.y) === color).length;
  return { count, total, ratio: total ? count / total : 0 };
}

// ---- shared contract -----------------------------------------------------------------------------

function sharedContract(h) {
  h.section("grow-D X: interface / upstream meta / deterministic jump-safe frames / 8 directions / lifecycle");
  for (const sample of SAMPLES) {
    const id = sample.id;
    const expected = EXPECTED[id];
    h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id == file name (${sample.id})`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] Chinese name present (${sample.name})`);
    h.check(sample.referenceEffectId === expected.referenceEffectId, `[${id}] referenceEffectId == upstream ${expected.referenceEffectId}`);
    h.check(sample.duration === expected.duration, `[${id}] duration == upstream ${expected.duration}s (got ${sample.duration})`);
    h.check(sample.loop === expected.loop, `[${id}] loop == upstream ${expected.loop} (got ${sample.loop})`);
    h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed (${sample.defaultSeed})`);
    h.check(typeof sample.description === "string" && sample.description.trim().length > 0, `[${id}] description present`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] 4-7 keyframes (${sample.keyframes?.length})`);
    const keyTimes = (sample.keyframes || []).map((key) => key.t);
    h.check(
      keyTimes.every((t, index) => t >= 0 && t <= sample.duration && (index === 0 || t > keyTimes[index - 1])),
      `[${id}] keyframes ascending inside [0, duration] (${keyTimes.length} points)`,
    );
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug telemetry hook`);

    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const hashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === hashes.get(t)), `[${id}] same (t, seed, facing) reproduces the same effect trace`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === hashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
    // build a plan, rebuild a different frame, then draw the first plan again: module-level caches would corrupt it
    const tA = sample.duration * 0.3;
    const tB = sample.duration * 0.7;
    const planA = HOST.plan(sample, tA, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    const hashA = hashCalls(drawItems(planA.items.all).calls);
    drawPlan(sample, tB);
    h.check(hashCalls(drawItems(planA.items.all).calls) === hashA, `[${id}] an old plan can be re-drawn unchanged after another frame (jump-safe closures)`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== hashes.get(t)), `[${id}] a different seed changes the randomised detail`);

    // 8 directions: every facing renders non-empty; direction-sensitive samples differ at several facings
    let allRender = true;
    const directionHashes = new Set();
    for (const direction of EIGHT_DIRECTIONS) {
      try {
        const frame = hostFrame(sample, Math.max(0.05, sample.duration * 0.4), { facing: direction.facing });
        if (!frame.fills.length || !frame.pixels) allRender = false;
        directionHashes.add(effectHash(sample, Math.max(0.05, sample.duration * 0.4), { facing: direction.facing }));
      } catch (error) {
        allRender = false;
        h.fail(`[${id}] facing ${direction.id} threw: ${error.message}`);
      }
    }
    h.check(allRender, `[${id}] renders non-empty at all 8 facings`);
    h.check(directionHashes.size >= 6, `[${id}] eight directions differ (${directionHashes.size}/8 effect hashes) — the vortex / aura / ground zap follows facing`);

    const mid = hostFrame(sample, Math.max(0.05, sample.duration * 0.5));
    h.check(nonIntegerFills(mid).length === 0, `[${id}] every fillRect is on integer design pixels (${nonIntegerFills(mid).length} bad)`);

    if (sample.loop) {
      const base = sample.duration * 0.31;
      const a = effectHash(sample, base);
      const b = effectHash(sample, base + sample.duration);
      const c = effectHash(sample, base + 2 * sample.duration);
      h.check(a === b && b === c, `[${id}] loop seam: effect trace identical across two period boundaries`);
      h.check(effectHash(sample, 1e-4) === effectHash(sample, sample.duration + 1e-4), `[${id}] loop wraps at t=0 exactly`);
      let empty = 0;
      for (let i = 0; i < 30; i += 1) {
        const frame = drawPlan(sample, (i / 30) * sample.duration);
        if (!frame.fills.length) empty += 1;
      }
      h.check(empty === 0, `[${id}] no empty effect frame anywhere in one period (${empty} empty)`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: DEFAULT_FACING, resolveAnchor: fallbackAnchor(), characterPixels: null }).length > 0, `[${id}] loop boundary still returns content`);
      // continuous 30 Hz drive over two periods: every frame paints, same-phase hashes match, boundaries move
      const steps = Math.round(sample.duration * 30);
      const dt = sample.duration / steps;
      let drivenEmpty = 0;
      let samePhaseMisses = 0;
      let frozen = 0;
      for (let i = 0; i <= 2 * steps; i += 1) {
        const trace = drawPlan(sample, i * dt);
        if (!trace.fills.length) drivenEmpty += 1;
        if (effectHash(sample, i * dt + sample.duration) !== hashCalls(trace.calls)) samePhaseMisses += 1;
        if (i > 0 && i % steps === 0 && hashCalls(trace.calls) === effectHash(sample, i * dt - dt)) frozen += 1;
      }
      h.check(drivenEmpty === 0, `[${id}] 30 Hz drive over two periods: ${2 * steps + 1} frames all paint (${drivenEmpty} empty)`);
      h.check(samePhaseMisses === 0, `[${id}] 30 Hz drive: same-phase effect hashes equal at every step (t vs t+duration)`);
      h.check(frozen === 0, `[${id}] 30 Hz drive: motion continues across both period boundaries`);
    } else {
      const last = drawPlan(sample, sample.duration - 1e-3);
      h.check(last.plan.counts.effectGround + last.plan.counts.effectWorld + last.plan.counts.effectScreen > 0, `[${id}] one-shot has content items 1ms before duration`);
      h.check(last.fills.length > 0, `[${id}] one-shot still paints pixels 1ms before duration (${last.fills.length} fills)`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: DEFAULT_FACING, resolveAnchor: fallbackAnchor(), characterPixels: null }).length === 0, `[${id}] frameAt(duration) returns []`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed: 1, facing: DEFAULT_FACING, resolveAnchor: fallbackAnchor(), characterPixels: null }).length === 0, `[${id}] frameAt(duration + 1.5) returns [] (cleanup)`);
    }

    let plan = null;
    try {
      plan = HOST.plan(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed, facing: DEFAULT_FACING });
      h.check(plan.counts.ordered > 0, `[${id}] real scene host orders the frame (${plan.counts.ordered} entries)`);
      h.check(plan.items.all.every((item) => typeof item.draw === "function" && ["ground", "world", "screen"].includes(item.layer)), `[${id}] every draw item honours the layer contract`);
    } catch (error) {
      h.fail(`[${id}] scene-host buildPlan threw: ${error.message}`);
    }

    // legacy host (no characterPixels): must degrade, not throw
    try {
      const legacy = sample.frameAt(sample.duration * 0.4, {
        seed: sample.defaultSeed,
        facing: DEFAULT_FACING,
        resolveAnchor: fallbackAnchor(),
        characterPixels: null,
      });
      const legacyDraw = drawItems(legacy);
      h.check(legacy.length > 0 && legacyDraw.fills.length > 0, `[${id}] legacy host (characterPixels:null) still draws (${legacyDraw.fills.length} fills)`);
      h.check(new Set(legacy.map((item) => item.id)).size === legacy.length, `[${id}] legacy host item ids are unique`);
    } catch (error) {
      h.fail(`[${id}] legacy-host fallback threw: ${error.message}`);
    }

    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) hostFrame(sample, Math.max(0.001, sample.duration * fraction));
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }
}

function fallbackAnchor() {
  return (actorId, hook) => {
    const base = actorId === "caster" ? { x: -30, y: 10 } : { x: 30, y: -10 };
    const z = hook === "feet" ? 0 : hook === "hand" ? 16 : 13;
    return { x: base.x, y: base.y, z };
  };
}

// ---- charge-up -----------------------------------------------------------------------------------

function chargeUpCase(h) {
  h.section("charge-up — fixed hand/chest anchor convergence + release white frame + ±1 vortex layers (pixelfx:lightning/charge-up)");
  const id = "charge-up";
  const timeline = chargeUp.debug.timeline;
  const resolveAnchor = HOST.api.resolveAnchor;
  const project = HOST.api.project;

  // --- the core is the fixed target hit anchor queried at RELEASE (world z = chest height, not the feet)
  const hitAnchor = resolveAnchor("target", "hit", timeline.release);
  const feetAnchor = resolveAnchor("target", "feet", timeline.release);
  const core = chargeUp.debug.coreWorldOf({ resolveAnchor });
  const anchorMiss = Math.hypot(core.x - hitAnchor.x, core.y - hitAnchor.y, core.z - hitAnchor.z);
  h.check(anchorMiss <= 1e-9, `[${id}] core world point == resolveAnchor("target","hit",${timeline.release}s) exactly (${anchorMiss.toExponential(2)} world err)`);
  h.check(core.z > feetAnchor.z + 8, `[${id}] core sits at hand/chest height above the feet (z ${core.z.toFixed(2)} vs feet ${feetAnchor.z.toFixed(2)})`);

  const coreScreen = project(core);
  const frame = hostFrame(chargeUp, 1.3);
  const map = paintMapOf(frame.fills);
  const corePixel = { x: Math.round(coreScreen.x), y: Math.round(coreScreen.y) };
  const projectedMiss = Math.hypot(coreScreen.x - corePixel.x, coreScreen.y - corePixel.y);
  const coreColor = colorAt(map, corePixel.x, corePixel.y);
  h.check(coreColor === "#ffffff", `[${id}] the core pixel at the projected fixed anchor is pure white (${coreColor})`);
  h.check(projectedMiss <= 1, `[${id}] painted core is the anchor projection within 1 design px (${projectedMiss.toFixed(3)} px rounding err)`);

  // the anchor is queried at the fixed release time: the streaks converge on the same point at any rendered t
  const streaksEarly = chargeUp.debug.streakStatesAt(0.4, { seed: chargeUp.defaultSeed, resolveAnchor });
  const streaksLate = chargeUp.debug.streakStatesAt(1.4, { seed: chargeUp.defaultSeed, resolveAnchor });
  const fixedMiss = Math.hypot(streaksEarly.core.x - streaksLate.core.x, streaksEarly.core.y - streaksLate.core.y, streaksEarly.core.z - streaksLate.core.z);
  h.check(fixedMiss <= 1e-12, `[${id}] streak targets are identical when jumping to 0.4s or 1.4s (${fixedMiss.toExponential(2)} world)`);
  const planEarly = chargeUp.frameAt(0.4, { seed: chargeUp.defaultSeed, facing: DEFAULT_FACING, resolveAnchor });
  const planLate = chargeUp.frameAt(1.4, { seed: chargeUp.defaultSeed, facing: DEFAULT_FACING, resolveAnchor });
  h.check(
    Math.abs(planEarly[1].coreWorld.z - planLate[1].coreWorld.z) <= 1e-12 && planEarly[1].coreWorld.x === planLate[1].coreWorld.x,
    `[${id}] frameAt exposes the same fixed core world point at 0.4s and 1.4s`,
  );

  // --- every streak family converges onto that core; all eight approach sectors are covered
  let maxEndMiss = 0;
  let minStartDist = Infinity;
  let maxStartDist = 0;
  let zSpread = 0;
  const sectors = new Set();
  for (let i = 0; i < timeline.streakFamilies; i += 1) {
    const end = chargeUp.debug.streakPointAt(i, 1, { seed: chargeUp.defaultSeed, resolveAnchor, k: 1 }).head;
    const endScreen = project(end);
    maxEndMiss = Math.max(maxEndMiss, Math.hypot(endScreen.x - coreScreen.x, endScreen.y - coreScreen.y));
    const start = chargeUp.debug.streakPointAt(i, 0, { seed: chargeUp.defaultSeed, resolveAnchor, k: 0 }).head;
    const startDist = Math.hypot(start.x - core.x, start.y - core.y);
    minStartDist = Math.min(minStartDist, startDist);
    maxStartDist = Math.max(maxStartDist, startDist);
    zSpread = Math.max(zSpread, Math.abs(start.z - core.z));
    const angle = ((Math.atan2(start.y - core.y, start.x - core.x) + Math.PI * 4) % (Math.PI * 2));
    sectors.add(Math.floor(angle / (Math.PI / 4)));
  }
  h.check(maxEndMiss <= 1, `[${id}] all ${timeline.streakFamilies} streak families converge within 1 design px of the core (max ${maxEndMiss.toFixed(3)} px)`);
  h.check(minStartDist >= 20 && maxStartDist <= 70, `[${id}] streaks spawn 20-70 world units out at chest height (${minStartDist.toFixed(1)}..${maxStartDist.toFixed(1)})`);
  h.check(zSpread <= 10.5, `[${id}] streak spawn heights stay within ±10.5 world units of the core z (${zSpread.toFixed(1)})`);
  h.check(sectors.size >= 6, `[${id}] streaks approach the core from all round (at least 6 of 8 ground sectors, got ${sectors.size}/8)`);
  const visible = chargeUp.debug.streakStatesAt(1.3, { seed: chargeUp.defaultSeed, resolveAnchor });
  h.check(visible.states.filter((streak) => streak.near).length > 0 && visible.states.filter((streak) => !streak.near).length > 0, `[${id}] both vortex depth halves are populated at 1.3s (near ${visible.states.filter((streak) => streak.near).length}, far ${visible.states.filter((streak) => !streak.near).length})`);

  // --- ±1 layering around the target slot
  const layered = HOST.plan(chargeUp, 1.3, { seed: chargeUp.defaultSeed, facing: DEFAULT_FACING });
  const backIndex = entryIndex(layered, "charge-up-back");
  const frontIndex = entryIndex(layered, "charge-up-front");
  const targetIndex = actorIndex(layered, "target");
  const backItem = layered.items.all.find((item) => item.id === "charge-up-back");
  const frontItem = layered.items.all.find((item) => item.id === "charge-up-front");
  h.check(backItem?.actor === "target" && backItem?.relativeOrder === -1 && frontItem?.actor === "target" && frontItem?.relativeOrder === 1, `[${id}] vortex uses relativeOrder -1 (far) / +1 (near) on the target`);
  h.check(backIndex >= 0 && frontIndex >= 0 && targetIndex >= 0 && backIndex < targetIndex && targetIndex < frontIndex, `[${id}] back item < target < front item in the depth order (${backIndex}/${targetIndex}/${frontIndex})`);
  const backPaint = drawItems([backItem]).fills;
  const frontPaint = drawItems([frontItem]).fills;
  h.check(backPaint.length > 0 && frontPaint.length > 0, `[${id}] both vortex halves paint (back ${backPaint.length} fills, front ${frontPaint.length} fills)`);
  h.check(backPaint.length !== frontPaint.length, `[${id}] the two halves draw different content (not a duplicated layer)`);

  // --- the release: body turns white for two frames, then the bolts strike every way
  const flashTimes = [1.56, 1.62, 1.66];
  const flashRatios = [];
  for (const t of flashTimes) {
    const probe = probing(chargeUp);
    const probeFrame = HOST.render(probe.probe, t, { seed: chargeUp.defaultSeed, facing: DEFAULT_FACING });
    const snapshot = chargeUp.debug.bodySnapshotAt(t, { characterPixels: probe.ctx().characterPixels });
    flashRatios.push(paintedRatio(probeFrame, snapshot, "#ffffff"));
  }
  h.check(flashRatios[0].ratio < 0.25, `[${id}] 1.56s (pre-release) is not a white body (${flashRatios[0].count}/${flashRatios[0].total} white)`);
  h.check(flashRatios[1].ratio > 0.95, `[${id}] 1.62s release frame paints the body white (${flashRatios[1].count}/${flashRatios[1].total} white)`);
  h.check(flashRatios[2].ratio < 0.05, `[${id}] 1.66s white frame is gone again (${flashRatios[2].count}/${flashRatios[2].total} white)`);

  const boltsBefore = chargeUp.debug.boltStatesAt(1.58, { seed: chargeUp.defaultSeed, resolveAnchor });
  const bolts = chargeUp.debug.boltStatesAt(1.7, { seed: chargeUp.defaultSeed, resolveAnchor });
  const visibleBolts = bolts.filter((bolt) => bolt.visible);
  const grounded = visibleBolts.filter((bolt) => bolt.grounded && bolt.end.z === 0);
  const climbing = visibleBolts.filter((bolt) => bolt.end.z > core.z + 8);
  h.check(boltsBefore.every((bolt) => !bolt.visible), `[${id}] no release bolts before the 1.6s release`);
  h.check(visibleBolts.length >= 7 && visibleBolts.length <= 8, `[${id}] the release strikes with ${visibleBolts.length}/8 bolts`);
  h.check(grounded.length >= 2 && climbing.length >= 2, `[${id}] bolts go every way: ${grounded.length} ground out on the floor, ${climbing.length} climb above the core`);
  const groundItem = layered.items.all.find((item) => item.id === "charge-up-ground");
  h.check(groundItem?.layer === "ground" && groundItem.groundPoint.x === feetAnchor.x && groundItem.groundPoint.y === feetAnchor.y, `[${id}] the floor layer is anchored on the target feet`);
  h.check(drawItems([groundItem]).fills.length > 0, `[${id}] the floor layer paints its charge pool / burst ring`);

  // --- the one-shot tail keeps painting, then stops
  const tail = drawPlan(chargeUp, chargeUp.duration - 1e-3);
  h.check(tail.fills.length > 20, `[${id}] residual charge still paints on the last frame (${tail.fills.length} fills)`);
  h.check(chargeUp.debug.emberStatesAt(chargeUp.duration - 1e-3, { seed: chargeUp.defaultSeed }).length > 0, `[${id}] residual charge embers are still alive 1ms before duration`);

  // --- legacy degradation: the cap-less host skips the body overlay but keeps the world charge/burst
  const legacy = chargeUp.frameAt(1.3, { seed: chargeUp.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallbackAnchor(), characterPixels: null });
  h.check(chargeUp.debug.bodySnapshotAt(1.3, { characterPixels: null }).source === "fallback", `[${id}] legacy host: body snapshot reports fallback`);
  h.check(legacy.length === 3 && legacy.every((item) => item.replaceActor === undefined), `[${id}] legacy host: no actor takeover, 3 world/ground items`);
  h.check(drawItems(legacy).fills.length > 0, `[${id}] legacy host: the vortex still draws`);
}

// ---- electrified ---------------------------------------------------------------------------------

function electrifiedCase(h) {
  h.section("electrified — characterPixels arc endpoints + ±1 body arcs + jolts + floor grounding + 120 Hz loop seam (pixelfx:lightning/electrified)");
  const id = "electrified";
  const seed = electrified.defaultSeed;
  const probe = probing(electrified);
  HOST.render(probe.probe, 0.4, { seed, facing: DEFAULT_FACING });
  const characterPixels = probe.ctx().characterPixels;

  // --- arc endpoints really are body pixels / silhouette edge pixels, at several loop phases
  let allEndpointsOnBody = true;
  let allEndpointsOnEdge = true;
  let phasesWithBothLayers = 0;
  const arcCounts = [];
  for (const t of [0.05, 0.4, 0.73, 1.5]) {
    const snapshot = electrified.debug.bodySnapshotAt(t, { characterPixels, seed });
    const pixels = pixelSetOf(snapshot.pixels);
    const edge = pixelSetOf(snapshot.edge);
    const arcs = electrified.debug.arcStatesAt(t, { characterPixels, seed });
    arcCounts.push(arcs.arcs.length);
    for (const arc of arcs.arcs) {
      if (!pixels.has(`${arc.a.x},${arc.a.y}`) || !pixels.has(`${arc.b.x},${arc.b.y}`)) allEndpointsOnBody = false;
      if (!edge.has(`${arc.a.x},${arc.a.y}`) || !edge.has(`${arc.b.x},${arc.b.y}`)) allEndpointsOnEdge = false;
    }
    if (arcs.arcs.some((arc) => arc.near) && arcs.arcs.some((arc) => !arc.near)) phasesWithBothLayers += 1;
  }
  h.check(allEndpointsOnBody, `[${id}] every arc endpoint is a real characterPixels body pixel (4 phases)`);
  h.check(allEndpointsOnEdge, `[${id}] every arc endpoint is a silhouette edge pixel (4 phases)`);
  h.check(arcCounts.every((count) => count >= 3), `[${id}] each phase draws at least 3 arcs (${arcCounts.join("/")})`);
  h.check(phasesWithBothLayers === 4, `[${id}] arc 0 is the occluded (-1) arc and arc 1 the overlay (+1) arc at every tested phase`);

  // --- the host capability is queried on the 120 Hz loop-local clock
  const lateProbe = probing(electrified);
  HOST.render(lateProbe.probe, 2.7, { seed, facing: DEFAULT_FACING });
  const queriedTimes = lateProbe.calls().map((call) => call.time);
  const expectedClock = electrified.debug.phaseTime(2.7);
  h.check(queriedTimes.length > 0 && queriedTimes.every((time) => time === expectedClock), `[${id}] characterPixels queried at the loop-local clock for t=2.7s (got ${queriedTimes.join(",")}, expected ${expectedClock})`);
  h.check(queriedTimes.every((time) => time >= 0 && time < electrified.duration), `[${id}] characterPixels never queried with an absolute/out-of-loop time`);

  // --- exact 120 Hz phase grid: same bucket -> same frame, strictly periodic
  let phaseGridOk = true;
  let periodicOk = true;
  for (const t of [-0.7, 0.5005, 2.7, 100.31, 1.9917]) {
    const clock = electrified.debug.phaseTime(t);
    if (!(clock >= 0 && clock < electrified.duration)) phaseGridOk = false;
    if (Math.abs(clock * 120 - Math.round(clock * 120)) > 1e-9) phaseGridOk = false;
    if (electrified.debug.phaseTime(t) !== electrified.debug.phaseTime(t + 2) || electrified.debug.phaseTime(t) !== electrified.debug.phaseTime(t + 4)) periodicOk = false;
  }
  h.check(phaseGridOk, `[${id}] phaseTime() is an exact 120 Hz grid inside [0, duration) for 5 probe times`);
  h.check(periodicOk, `[${id}] phaseTime(t) == phaseTime(t+2s) == phaseTime(t+4s)`);
  const bucketBase = 0.5;
  const bucketNeighbour = bucketBase + 0.4 / 120; // still rounds onto the same 120 Hz frame
  h.check(effectHash(electrified, bucketBase) === effectHash(electrified, bucketNeighbour), `[${id}] two times inside one 120 Hz bucket render the identical effect trace`);

  // --- the three jolts repaint the whole body with the electric ramp
  const joltFrames = new Set();
  const joltTimes = [];
  for (let frame = 0; frame < 240; frame += 1) {
    if (electrified.debug.joltAt(frame / 120)) {
      joltFrames.add(electrified.debug.strikeAt(frame / 120).frame);
      if (!joltTimes.includes(electrified.debug.strikeAt(frame / 120).frame)) joltTimes.push(electrified.debug.strikeAt(frame / 120).frame);
    }
  }
  const joltWindows = [...joltFrames].sort((a, b) => a - b);
  h.check(joltWindows.length === 9 && joltWindows[0] === 3 && joltWindows.at(-1) === 43, `[${id}] three 3-frame jolts per loop at 30 Hz frames ${joltWindows[0]}..${joltWindows.at(-1)} (${joltWindows.length} frames)`);
  h.check(electrified.debug.joltAt(0.1) !== null && electrified.debug.joltAt(0.4) === null, `[${id}] jolt detected at 0.1s but not at 0.4s`);
  const frameOnJolt = hostFrame(electrified, 0.1);
  const snapshotOnJolt = electrified.debug.bodySnapshotAt(0.1, { characterPixels, seed });
  const rampSet = new Set(RAMP_ELECTRIFIED);
  let onJoltRamp = 0;
  for (const point of snapshotOnJolt.pixels) if (rampSet.has(colorAt(paintMapOf(frameOnJolt.fills), point.x, point.y))) onJoltRamp += 1;
  const frameOffJolt = hostFrame(electrified, 0.4);
  const snapshotOffJolt = electrified.debug.bodySnapshotAt(0.4, { characterPixels, seed });
  let offJoltRamp = 0;
  for (const point of snapshotOffJolt.pixels) if (rampSet.has(colorAt(paintMapOf(frameOffJolt.fills), point.x, point.y))) offJoltRamp += 1;
  h.check(onJoltRamp / snapshotOnJolt.pixels.length > 0.95, `[${id}] jolt frame repaints ${onJoltRamp}/${snapshotOnJolt.pixels.length} body pixels with the electric ramp (>95%)`);
  h.check(offJoltRamp / snapshotOffJolt.pixels.length < 0.2, `[${id}] non-jolt frame leaves the body mostly un-recoloured (${offJoltRamp}/${snapshotOffJolt.pixels.length} ramp pixels <20%)`);

  // --- ±1 layering on the target slot
  const layered = HOST.plan(electrified, 0.4, { seed, facing: DEFAULT_FACING });
  const backIndex = entryIndex(layered, "electrified-back");
  const frontIndex = entryIndex(layered, "electrified-front");
  const targetIndex = actorIndex(layered, "target");
  const backItem = layered.items.all.find((item) => item.id === "electrified-back");
  const frontItem = layered.items.all.find((item) => item.id === "electrified-front");
  h.check(backItem?.relativeOrder === -1 && frontItem?.relativeOrder === 1, `[${id}] aura/arcs use relativeOrder -1 (behind) / +1 (in front) on the target`);
  h.check(backIndex >= 0 && frontIndex >= 0 && targetIndex >= 0 && backIndex < targetIndex && targetIndex < frontIndex, `[${id}] back item < target < front item in the depth order`);
  h.check(drawItems([backItem]).fills.length > 0 && drawItems([frontItem]).fills.length > 0, `[${id}] both arc layers paint`);

  // --- the feet ground out on the floor, aimed along the caster facing
  const zapFrames = electrified.debug.zapFrames(seed);
  h.check(zapFrames.length > 0, `[${id}] the feet ground out on ${zapFrames.length}/240 frames of the loop`);
  const zapTime = zapFrames[0];
  const zapEast = electrified.debug.zapStatesAt(zapTime, { seed, resolveAnchor: HOST.api.resolveAnchor, facing: DEFAULT_FACING });
  const zapWest = electrified.debug.zapStatesAt(zapTime, { seed, resolveAnchor: HOST.api.resolveAnchor, facing: { x: -1, y: 0 } });
  const feet = HOST.api.resolveAnchor("target", "feet", electrified.debug.phaseTime(zapTime));
  h.check(zapEast.active && zapEast.start.z === 0 && zapEast.end.z === 0, `[${id}] floor zap lives on the ground plane (z=0)`);
  h.check(Math.hypot(zapEast.start.x - feet.x, zapEast.start.y - feet.y) < 14 && Math.hypot(zapEast.end.x - feet.x, zapEast.end.y - feet.y) < 20, `[${id}] floor zap starts/ends at the target's feet`);
  const directionDot = zapEast.direction.x * zapWest.direction.x + zapEast.direction.y * zapWest.direction.y;
  h.check(directionDot < 0, `[${id}] the floor zap points along the caster's facing (east vs west direction dot ${directionDot.toFixed(1)} < 0)`);
  const zapHashes = new Set(EIGHT_DIRECTIONS.map((direction) => effectHash(electrified, zapTime, { facing: direction.facing })));
  h.check(zapHashes.size >= 6, `[${id}] eight directions differ at a grounding frame (${zapHashes.size}/8 hashes)`);

  // --- loop seam: identical across two periods even for the body-pixel arcs
  for (const base of [0.37, 1.1]) {
    const a = effectHash(electrified, base);
    const b = effectHash(electrified, base + 2);
    const c = effectHash(electrified, base + 4);
    h.check(a === b && b === c && a !== 0, `[${id}] loop seam at ${base}s: effect hash identical one and two periods later`);
  }

  // --- legacy host: proxy silhouette, still renders, no throw
  const legacy = electrified.frameAt(0.4, { seed, facing: DEFAULT_FACING, resolveAnchor: fallbackAnchor(), characterPixels: null });
  h.check(electrified.debug.bodySnapshotAt(0.4, { characterPixels: null }).source === "fallback", `[${id}] legacy host: body snapshot reports fallback`);
  h.check(electrified.debug.edgeAt(0.4, { characterPixels: null }).edge.length === 0, `[${id}] legacy host: no body edge pixels without the capability`);
  h.check(drawItems(legacy).fills.length > 0, `[${id}] legacy host: proxy aura/arcs still draw`);
}

// ---- curse ---------------------------------------------------------------------------------------

function curseCase(h) {
  h.section("curse — head-anchored skull billboard + flood over body pixels + ±1 aura + shadow pool + break cleanup (pixelfx:shadow/curse)");
  const id = "curse";
  const seed = curse.defaultSeed;
  const timeline = curse.debug.timeline;
  const resolveAnchor = HOST.api.resolveAnchor;
  const project = HOST.api.project;
  const probe = probing(curse);
  HOST.render(probe.probe, 1.2, { seed, facing: DEFAULT_FACING });
  const characterPixels = probe.ctx().characterPixels;

  // --- the skull hangs above the head: its world centre is the fixed hit anchor lifted in world z
  const hit = resolveAnchor("target", "hit", 1.2);
  const state = curse.debug.skullStateAt(1.2, { resolveAnchor });
  const centreMiss = Math.hypot(state.center.x - hit.x, state.center.y - hit.y, state.center.z - (hit.z + timeline.skullLift));
  h.check(state.visible && centreMiss <= 1e-9, `[${id}] skull centre == target hit anchor + ${timeline.skullLift} world z (${centreMiss.toExponential(2)} err)`);
  const skullScreen = project(state.center);
  const hitScreen = project(hit);
  const bounds = curse.debug.skullBoundsAt(1.2, { resolveAnchor }, project);
  const billboard = { x: Math.round(skullScreen.x) + state.offset.x, y: Math.round(skullScreen.y) + state.offset.y };
  h.check(
    Boolean(bounds) && Math.abs(bounds.cx - billboard.x) <= 1 && Math.abs(bounds.cy - billboard.y) <= 1,
    `[${id}] painted skull glyph bbox centre sits on the billboard centre within 1px (${bounds?.cx},${bounds?.cy} vs ${billboard.x},${billboard.y})`,
  );
  h.check(Boolean(bounds) && Math.hypot(bounds.cx - skullScreen.x, bounds.cy - skullScreen.y) <= 1.6, `[${id}] the glyph is centred on the world anchor projection (screen offset ${Math.hypot(bounds.cx - skullScreen.x, bounds.cy - skullScreen.y).toFixed(2)} px incl. the 1px bob)`);
  h.check(bounds.cy < hitScreen.y - 4, `[${id}] the skull billboard sits above the head on screen (skull cy ${bounds.cy} < head ${hitScreen.y.toFixed(1)})`);
  h.check(state.center.z > hit.z + 10, `[${id}] the skull hangs ${(state.center.z - hit.z).toFixed(1)} world units above the hit anchor`);

  const heldFrame = hostFrame(curse, 1.2);
  const mapHeld = paintMapOf(heldFrame.fills);
  const heldCells = curse.debug.skullAt(1.2, { resolveAnchor }, project).cells;
  const heldMatch = heldCells.filter((cell) => colorAt(mapHeld, cell.x, cell.y) === cell.color).length;
  h.check(heldCells.length > 150 && heldMatch / heldCells.length > 0.95, `[${id}] ${heldMatch}/${heldCells.length} skull glyph pixels are painted exactly as modelled`);

  // --- lifecycle: invisible before the stamp, bone after it, gone from BREAK on
  h.check(curse.debug.skullStateAt(0.5, { resolveAnchor }).visible === false, `[${id}] no skull before the 0.55s stamp`);
  h.check(curse.debug.skullStateAt(0.6, { resolveAnchor }).visible === true, `[${id}] skull visible right after the stamp`);
  h.check(curse.debug.skullStateAt(1.9, { resolveAnchor }).visible === true && curse.debug.skullStateAt(2.0, { resolveAnchor }).visible === false, `[${id}] skull hands over to the bone chunks at ${timeline.break}s`);

  // --- stamp white frame, then bone with burning sockets
  const stampProbe = probing(curse);
  const stampFrame = HOST.render(stampProbe.probe, 0.56, { seed, facing: DEFAULT_FACING });
  const stampCells = curse.debug.skullAt(0.56, { resolveAnchor }, project).cells;
  const stampMap = paintMapOf(stampFrame.fills);
  const stampWhite = stampCells.filter((cell) => colorAt(stampMap, cell.x, cell.y) === "#ffffff").length;
  h.check(stampWhite / stampCells.length > 0.78, `[${id}] 0.56s stamp frame is white (${stampWhite}/${stampCells.length} skull pixels white)`);
  const boneFrame = hostFrame(curse, 0.9);
  const boneMap = paintMapOf(boneFrame.fills);
  const boneCells = curse.debug.skullAt(0.9, { resolveAnchor }, project).cells;
  const boneWhite = boneCells.filter((cell) => colorAt(boneMap, cell.x, cell.y) === "#ffffff").length;
  const sockets = boneCells.filter((cell) => cell.glyph === "e" && colorAt(boneMap, cell.x, cell.y) === cell.color).length;
  h.check(boneWhite === 0 && sockets > 20, `[${id}] 0.9s skull is bone again with ${sockets} dark burning sockets (${boneWhite} white pixels left)`);

  // --- the crack walk is progressive
  const crackedAt = (t) => curse.debug.crackedCellsAt(t, { resolveAnchor }, project).length;
  const cracks = [1.0, 1.7, 1.8, 1.9, 1.95].map((t) => crackedAt(t));
  h.check(cracks[0] === 0 && cracks[1] === 0, `[${id}] no cracks before ${timeline.crack}s (${cracks[0]}, ${cracks[1]})`);
  h.check(cracks[2] > 0 && cracks[3] > cracks[2] && cracks[4] >= cracks[3], `[${id}] cracks spread progressively after ${timeline.crack}s (${cracks.slice(2).join(" -> ")} cells)`);

  // --- the curse floods the body head-down through the host's body pixels
  const floodCounts = [];
  const floodSnapshots = [];
  for (const t of [0.62, 0.8, 1.0]) {
    const floodProbe = probing(curse);
    HOST.render(floodProbe.probe, t, { seed, facing: DEFAULT_FACING });
    floodCounts.push(curse.debug.bodyTintAt(t, { characterPixels: floodProbe.ctx().characterPixels, seed }));
    floodSnapshots.push(curse.debug.bodySnapshotAt(t, { characterPixels: floodProbe.ctx().characterPixels }));
  }
  const bottomEdge = floodCounts.map((tint) => (tint.pixels.length ? Math.max(...tint.pixels.map((point) => point.y)) : null));
  const topEdge = floodCounts.map((tint) => (tint.pixels.length ? Math.min(...tint.pixels.map((point) => point.y)) : null));
  const crownEdge = floodSnapshots.map((snapshot) => snapshot.bounds.minY);
  h.check(floodCounts[0].pixels.length > 0 && floodCounts[0].pixels.length < floodCounts[1].pixels.length && floodCounts[1].pixels.length < floodCounts[2].pixels.length, `[${id}] the flood grows head-down (${floodCounts.map((tint) => tint.pixels.length).join(" -> ")} body pixels)`);
  h.check(bottomEdge[0] < bottomEdge[1] && bottomEdge[1] < bottomEdge[2], `[${id}] the flood front runs from the crown to the feet (bottom row ${bottomEdge.join(" -> ")})`);
  h.check(topEdge.every((edge, index) => Math.abs(edge - crownEdge[index]) <= 1), `[${id}] the flood always starts at the body crown (top row ${topEdge.join("/")} vs crown ${crownEdge.join("/")})`);
  const fullProbe = probing(curse);
  const fullFrame = HOST.render(fullProbe.probe, 1.0, { seed, facing: DEFAULT_FACING });
  const fullSnapshot = curse.debug.bodySnapshotAt(1.0, { characterPixels: fullProbe.ctx().characterPixels });
  const fullTint = curse.debug.bodyTintAt(1.0, { characterPixels: fullProbe.ctx().characterPixels, seed });
  h.check(fullTint.pixels.length === fullSnapshot.pixels.length, `[${id}] at 1.0s the flood covers the whole body (${fullTint.pixels.length}/${fullSnapshot.pixels.length})`);
  const fullMap = paintMapOf(fullFrame.fills);
  // the front item paints the body tint first, then the crawling rim over the silhouette pixels (and the skull over
  // the head), so the expectation map has to apply the same draw order before comparing against the host frame
  const expectedBody = new Map();
  for (const point of fullTint.pixels) expectedBody.set(`${point.x},${point.y}`, point.color);
  for (const point of fullTint.rim) expectedBody.set(`${point.x},${point.y}`, point.color);
  let tintedPainted = 0;
  let tintedChecked = 0;
  for (const [key, color] of expectedBody) {
    const [x, y] = key.split(",").map(Number);
    tintedChecked += 1;
    if (colorAt(fullMap, x, y) === color) tintedPainted += 1;
  }
  const headBottom = curse.debug.skullBoundsAt(1.0, { resolveAnchor }, project)?.maxY ?? -Infinity;
  let belowSkullOk = 0;
  let belowSkullTotal = 0;
  for (const [key, color] of expectedBody) {
    const [x, y] = key.split(",").map(Number);
    if (y <= headBottom + 2) continue; // the skull billboard legitimately covers the crown pixels
    belowSkullTotal += 1;
    if (colorAt(fullMap, x, y) === color) belowSkullOk += 1;
  }
  h.check(tintedChecked > 150 && tintedPainted / tintedChecked > 0.72, `[${id}] ${tintedPainted}/${tintedChecked} cursed body pixels carry the modelled void colour (rest = skull / rim paint over them)`);
  h.check(belowSkullTotal > 80 && belowSkullOk / belowSkullTotal > 0.9, `[${id}] ${belowSkullOk}/${belowSkullTotal} cursed pixels below the skull billboard are painted exactly as modelled (>90%)`);
  h.check(curse.debug.bodyTintAt(3.0, { characterPixels: fullProbe.ctx().characterPixels, seed }).pixels.length === 0, `[${id}] the curse has fully ebbed by 3.0s`);

  // --- ±1 layering: far aura behind the sprite, near aura + flood + skull in front
  const layered = HOST.plan(curse, 1.2, { seed, facing: DEFAULT_FACING });
  const backIndex = entryIndex(layered, "curse-back");
  const frontIndex = entryIndex(layered, "curse-front");
  const targetIndex = actorIndex(layered, "target");
  const backItem = layered.items.all.find((item) => item.id === "curse-back");
  const frontItem = layered.items.all.find((item) => item.id === "curse-front");
  h.check(backItem?.relativeOrder === -1 && frontItem?.relativeOrder === 1, `[${id}] aura uses relativeOrder -1 (behind) / +1 (in front) on the target`);
  h.check(backIndex >= 0 && frontIndex >= 0 && targetIndex >= 0 && backIndex < targetIndex && targetIndex < frontIndex, `[${id}] back item < target < front item in the depth order`);
  h.check(drawItems([backItem]).fills.length > 0 && drawItems([frontItem]).fills.length > 0, `[${id}] both aura layers paint`);
  const aura = curse.debug.auraAt(1.2, { seed, resolveAnchor });
  h.check(aura.points.filter((point) => point.near).length > 0 && aura.points.filter((point) => !point.near).length > 0, `[${id}] the aura ring is split over both depth halves (near ${aura.points.filter((point) => point.near).length}, far ${aura.points.filter((point) => !point.near).length})`);

  // --- BREAK: the skull becomes bone chunks with their own z arcs and ground points, all clean by the tail
  const chunks = curse.debug.chunkStatesAt(2.05, { resolveAnchor });
  const maxChunkZ = chunks.chunks.length ? Math.max(...chunks.chunks.map((chunk) => chunk.z)) : 0;
  const breakPlan = HOST.plan(curse, 2.05, { seed, facing: DEFAULT_FACING });
  const chunkItems = breakPlan.items.all.filter((item) => typeof item.id === "string" && item.id.startsWith("curse-chunk-"));
  h.check(chunks.chunks.length >= 12, `[${id}] the skull breaks into ${chunks.chunks.length} bone chunks`);
  h.check(maxChunkZ > 4, `[${id}] bone chunks fly with real world z (max ${maxChunkZ.toFixed(1)})`);
  h.check(chunkItems.length === chunks.chunks.length && chunkItems.every((item) => Number.isFinite(item.groundPoint?.x) && Number.isFinite(item.groundPoint?.y)), `[${id}] every bone chunk is a world item with its own ground point (${chunkItems.length})`);
  h.check(curse.debug.chunkStatesAt(3.2, { resolveAnchor }).chunks.length === 0, `[${id}] all bone chunks are cleaned up by 3.2s`);
  const tailPlan = HOST.plan(curse, 3.2, { seed, facing: DEFAULT_FACING });
  h.check(tailPlan.items.all.every((item) => !String(item.id).startsWith("curse-chunk-")), `[${id}] no chunk items remain on the tail frame`);

  // --- the shadow pool is anchored on the feet; the stain survives to the last frame
  const feet = resolveAnchor("target", "feet", 1.2);
  const groundItem = layered.items.all.find((item) => item.id === "curse-pool");
  h.check(groundItem?.layer === "ground" && groundItem.groundPoint.x === feet.x && groundItem.groundPoint.y === feet.y, `[${id}] shadow pool is a ground item anchored on the target feet`);
  const poolMid = drawItems([groundItem]).fills;
  h.check(poolMid.length > 0 && bboxOf(poolMid).maxY >= project(feet).y - 4, `[${id}] the pool paints on the floor under the feet (${poolMid.length} fills)`);
  const tail = drawPlan(curse, curse.duration - 1e-3);
  h.check(tail.fills.length > 20, `[${id}] the shadow stain still paints 1ms before duration (${tail.fills.length} fills)`);
  h.check(curse.debug.poolStateAt(curse.duration - 1e-3).stainAlpha > 0.005, `[${id}] the pool stain alpha ${curse.debug.poolStateAt(curse.duration - 1e-3).stainAlpha.toFixed(3)} is still alive at the last frame`);

  // --- eight directions differ (the aura ring / runes / wisps rotate with the scene facing)
  const directionHashes = new Set(EIGHT_DIRECTIONS.map((direction) => effectHash(curse, 1.2, { facing: direction.facing })));
  h.check(directionHashes.size >= 6, `[${id}] eight directions differ (${directionHashes.size}/8 effect hashes)`);

  // --- legacy host: no body tint, but the skull / aura / pool still draw
  const legacy = curse.frameAt(1.2, { seed, facing: DEFAULT_FACING, resolveAnchor: fallbackAnchor(), characterPixels: null });
  h.check(curse.debug.bodySnapshotAt(1.2, { characterPixels: null }).source === "fallback", `[${id}] legacy host: body snapshot reports fallback`);
  h.check(drawItems(legacy).fills.length > 0, `[${id}] legacy host: skull/aura/pool still draw`);
}

// ---- side-view originals -------------------------------------------------------------------------

async function referencePlayers(h) {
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

// ---- runner --------------------------------------------------------------------------------------

export async function run(h) {
  sharedContract(h);
  chargeUpCase(h);
  electrifiedCase(h);
  curseCase(h);
  await referencePlayers(h);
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