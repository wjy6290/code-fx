// Grow line D — T group acceptance suite: teleport / spawn arrival-departure beams.
//
//   node "work/oblique/samples/test/grow-d-t.test.mjs"        (from the worktree root)
//
// Covers the five T-group samples required by the dispatch:
//   warp-in      (pixelfx:scifi/warp-in)      — C6 takeover while the pawn arrives inside a vertical beam
//   warp-out     (pixelfx:scifi/warp-out)     — C6 takeover while the pawn leaves up a vertical beam
//   respawn-beam (pixelfx:spawn/respawn-beam) — C6 rebuild written by a top-down scan bar inside a beam
//   blink-in     (pixelfx:arcane/blink-in)    — C6 takeover: bits -> point -> line -> squeezed silhouette
//   blink-out    (pixelfx:arcane/blink-out)   — C6 takeover: white frame -> squeeze -> line -> pop -> ghost
//
// Everything is driven through the *real* gallery scene host (work/oblique/scene via ./scene-support.mjs):
// projection, depth sorting, actor-relative ±1 slots, replaceActor, the characterPixels capability and the
// 320x180 design frame. The side-view originals are played through runtime/player.js under ./dom-stub.mjs.
//
// Generic contract checks per sample (BATCH1-CONTRACT.md §10.2): interface fields, 4-7 keyframes, deterministic
// frames, jump-to-time (forward/reverse), seed sensitivity, 8-direction renderability, integer design pixels, the
// one-shot tail cleanup, the legacy-host fallback (characterPixels:null, no replaceActor, still draws), the real
// scene-host plan validity, single-frame cost and the reference-player smoke test.
//
// Case-specific checks (each able to detect a bug specific to that sample):
//   warp-in
//     * exactly one replaceActor("target") item while the pawn is hidden (t < DONE) and none after (the host
//       draws the sprite again) — the upstream actorAlpha switch is pinned at DONE = 1.82 s;
//     * the body takeover paints the host's own characterPixels snapshot: one item, one sprite, no second body;
//     * the scan writes the body crown -> toe: per-row mean write time rises with y, the scan row only moves down;
//     * the beam is a screen-vertical billboard: every painted row of the column item shares one projected x,
//       no horizontal drift with height (the explicit dispatch invariant);
//     * the column's geometry is world-space: it slams down at SLAM, stands, and snaps shut *upward* after SNAP;
//     * the floor/ring items are anchored on the target's feet anchor.
//   warp-out
//     * the takeover starts exactly at FLASH (0.42 s) and the pawn is hidden from then on;
//     * the body lets go head-first: per-row mean break time rises with y, the held set only shrinks and is empty
//       by BREAK1 + 0.12;
//     * every released pixel becomes a spark that rises (per-pixel y strictly decreases);
//     * the column opens at BREAK0, its foot stays on the floor until LIFT, then lifts off (bottomZ rises) and the
//       column is gone at GONE; the painted column is screen-vertical;
//     * the floor ring is anchored on the target's feet anchor.
//   respawn-beam
//     * the takeover ends exactly at DONE + 0.04 (the upstream actorAlpha switch);
//     * the scan is top-down: the scan row is strictly monotone down and the per-row write time rises from crown
//       to toe (the dispatch's "scan band moves down" requirement);
//     * early in the write only the crown rows are painted; at the end the whole body is painted;
//     * the column retracts bottom-first after LIFT (bottomZ rises, column gone by ~1.85) and stays screen-vertical;
//     * the floor light is anchored on the target's feet anchor.
//   blink-in
//     * the takeover ends exactly at ARRIVE (0.48 s) and the host draws the pawn again from then on;
//     * the bits spiral inward (mean distance to their line target only shrinks), then a line opens into a
//       horizontally squeezed silhouette: width grows monotonically from 0 to the full committed width;
//     * the arrival frame is white (the whole committed silhouette is painted white as the pawn reappears);
//     * the floor ring is anchored on the target's feet anchor.
//   blink-out
//     * the takeover starts exactly at OUT (0.32 s) and the pawn is hidden from then on;
//     * the silhouette squeezes monotonically to a line and the line only collapses until POP (0.52 s);
//     * the after-image is translucent, only fades, and is completely gone before the effect ends (the dispatch's
//       "no body residue in the tail" requirement);
//     * the floor ring is anchored on the target's feet anchor.

import { createHarness, nowMs } from "./harness.mjs";
import { DESIGN, EIGHT_DIRECTIONS, createFakeCtx, createSceneHost, hashCalls, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as warpIn from "../fx/warp-in.mjs";
import * as warpOut from "../fx/warp-out.mjs";
import * as respawnBeam from "../fx/respawn-beam.mjs";
import * as blinkIn from "../fx/blink-in.mjs";
import * as blinkOut from "../fx/blink-out.mjs";

export const title = "grow line D — T group teleport / spawn beams (5 samples)";

const SAMPLES = Object.freeze([warpIn, warpOut, respawnBeam, blinkIn, blinkOut]);
const host = createSceneHost();
const E_FACING = { x: 1, y: 0 };

/** Legacy-host anchor: a fixed world point, deliberately away from the scene actors. */
const FALLBACK_ANCHOR = (actorId, hook, time = 0) => {
  const base = actorId === "caster" ? { x: -30, y: 10 } : { x: 30, y: -10 };
  const z = hook === "feet" ? 0 : hook === "hand" ? 16 : 13;
  return { x: base.x, y: base.y, z };
};
const fallbackCtx = (seed = 1) => ({ seed, facing: E_FACING, resolveAnchor: FALLBACK_ANCHOR, characterPixels: null });

/** Wrap a sample so the test can capture the exact ctx the real host injects (seed/facing/anchors/pixels). */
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

/** Effect-only trace hash (the sample's own items drawn through the production projection). */
function effectHash(sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, facing: E_FACING, ...options });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

/** Draw one item standalone through the production projection (returns its fills). */
function drawItem(item) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Last-fill paint map for a list of fills (the pixel-art compositor's result for 1x1 fills). */
function paintOf(fills) {
  const map = new Map();
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) map.set(`${Math.round(fill.x) + dx},${Math.round(fill.y) + dy}`, fill);
    }
  }
  return map;
}

const bboxOf = (fills) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const fill of fills) {
    minX = Math.min(minX, fill.x);
    minY = Math.min(minY, fill.y);
    maxX = Math.max(maxX, fill.x + fill.w);
    maxY = Math.max(maxY, fill.y + fill.h);
  }
  return fills.length ? { minX, minY, maxX, maxY } : null;
};

const colorAt = (frame, x, y) => pixelAt(frame, x, y)?.color ?? null;
const replaceActors = (plan) => plan.items.all.filter((item) => item.replaceActor).map((item) => item.replaceActor);
function actorEntry(plan, actorId) {
  return plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === actorId) ?? null;
}
const itemOf = (plan, id) => plan.items.all.find((item) => item.id === id) ?? null;

/** Captured host ctx for one sample (characterPixels + resolveAnchor are the real capabilities). */
async function hostCtxOf(sample) {
  const probed = probing(sample);
  host.render(probed.probe, Math.max(0.05, sample.duration * 0.2), { seed: sample.defaultSeed, facing: E_FACING });
  return probed.ctx();
}

/** Pixels of a runtime-player frame whose colour differs from the frame's modal backdrop colour. */
function effectPixels(image) {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const count of counts.values()) mode = Math.max(mode, count);
  return image.width * image.height - mode;
}

/** Verify a column item paints every one of its screen rows at (almost) the same projected x. */
function analyseColumnVerticality(sample, itemId, t, ctx, tolerance = 1.5) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, facing: E_FACING });
  const item = itemOf(plan, itemId);
  if (!item) return { ok: false, reason: `missing item ${itemId}` };
  const fills = drawItem(item);
  if (!fills.length) return { ok: false, reason: "column item painted nothing" };
  const feet = ctx.resolveAnchor("target", "feet", t);
  const base = host.api.project({ x: feet.x, y: feet.y, z: 0 });
  const expectedX = Math.round(base.x);
  const rows = new Map();
  for (const fill of fills) {
    const X = Math.round(fill.x);
    const Y = Math.round(fill.y);
    const row = rows.get(Y) ?? { min: Infinity, max: -Infinity };
    row.min = Math.min(row.min, X);
    row.max = Math.max(row.max, X);
    rows.set(Y, row);
  }
  let worst = 0;
  for (const row of rows.values()) {
    const center = (row.min + row.max) / 2;
    worst = Math.max(worst, Math.abs(center - expectedX));
  }
  // the projected x of the world column must not depend on z at all
  const zs = [0, 1, 17, 55, 90, 111];
  const xs = zs.map((z) => host.api.project({ x: feet.x, y: feet.y, z }).x);
  const spreadX = Math.max(...xs) - Math.min(...xs);
  return { ok: rows.size >= 30 && worst <= tolerance && spreadX === 0, rows: rows.size, worst, spreadX, expectedX };
}

export async function run(h) {
  // =================================================================================================
  h.section("grow-D T: shared interface / keyframes / determinism / 8 directions / lifecycle / fallback");
  for (const sample of SAMPLES) {
    const id = sample.id;
    h.check(typeof sample.id === "string" && sample.id.length > 0, `[${id}] id`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空（${sample.name}）`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
    h.check(sample.loop === false, `[${id}] is a one-shot (loop === false)`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed ${sample.defaultSeed}`);
    h.check(typeof sample.description === "string" && sample.description.trim().length > 0, `[${id}] description 非空`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] 4-7 keyframes (${sample.keyframes.length})`);
    const keys = sample.keyframes.map((key) => key.t);
    h.check(keys[0] >= 0 && keys.at(-1) <= sample.duration && keys.every((t, i) => i === 0 || t > keys[i - 1]), `[${id}] keyframes ascending inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug telemetry`);

    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const baseHashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] same (t, seed, facing) renders the same effect trace`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== baseHashes.get(t)), `[${id}] a different seed changes randomised detail`);

    // 8 directions: every facing renders non-empty (these samples are body/beam driven, so they are not
    // direction-sensitive by design — the contract only requires renderability here)
    let allNonEmpty = true;
    const directionHashes = new Set();
    for (const { id: directionId, facing } of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, Math.max(0.05, sample.duration * 0.4), { seed: sample.defaultSeed, facing });
      if (!frame.fills.length) allNonEmpty = false;
      directionHashes.add(frame.hash);
      if (!frame.plan || !frame.plan.items.all.length) allNonEmpty = false;
    }
    h.check(allNonEmpty, `[${id}] renders non-empty at all 8 facings (${directionHashes.size}/8 distinct hashes)`);

    const midFrame = host.render(sample, sample.duration * 0.5, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(nonIntegerFills(midFrame).length === 0, `[${id}] every fillRect is on integer design pixels (${nonIntegerFills(midFrame).length} bad)`);

    // one-shot lifecycle: content just before the end, empty at/after duration, negative clamps to 0
    const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen > 0, `[${id}] last frame before duration still has effect items`);
    h.check(sample.frameAt(sample.duration, fallbackCtx()).length === 0, `[${id}] frameAt(duration) returns []`);
    h.check(sample.frameAt(sample.duration + 1.5, fallbackCtx()).length === 0, `[${id}] frameAt(duration + 1.5) returns [] (cleanup)`);
    h.check(effectHash(sample, -1) === effectHash(sample, 0), `[${id}] t < 0 clamps to the first frame`);

    // legacy host: no characterPixels capability -> no takeover item, but the effect still paints
    const legacy = sample.frameAt(sample.duration * 0.4, fallbackCtx(sample.defaultSeed));
    h.check(Array.isArray(legacy) && legacy.length > 0 && legacy.every((item) => item.replaceActor === undefined), `[${id}] legacy host: no replaceActor without characterPixels`);
    const legacyIds = new Set();
    let legacyDuplicates = 0;
    for (const item of legacy) {
      if (item.id !== undefined) {
        if (legacyIds.has(item.id)) legacyDuplicates += 1;
        legacyIds.add(item.id);
      }
    }
    h.check(legacyDuplicates === 0, `[${id}] legacy host: item ids are unique in the fallback frame`);
    const legacyCtxObj = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
    for (const item of legacy) item.draw(legacyCtxObj, host.api.project);
    h.check(legacyCtxObj.calls.some((call) => call.op === "fillRect"), `[${id}] legacy host: fallback still draws a frame`);

    // real scene-host plan validity across the lifecycle
    let planValid = true;
    for (const fraction of [0.05, 0.3, 0.5, 0.75, 0.99]) {
      try {
        host.plan(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed, facing: E_FACING });
      } catch {
        planValid = false;
      }
    }
    h.check(planValid, `[${id}] scene host builds a valid plan across the whole lifecycle`);

    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed, facing: E_FACING });
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }

  // =================================================================================================
  h.section("warp-in — vertical arrival beam + C6 body takeover (pixelfx:scifi/warp-in)");
  {
    const sample = warpIn;
    const timeline = sample.debug.timeline;
    const stamp = timeline.snapshotTime;
    const ctx = await hostCtxOf(sample);
    h.check(Boolean(ctx) && typeof ctx.characterPixels === "function", "[warp-in] host injected the characterPixels capability");
    const hostSnapshot = ctx.characterPixels("target", stamp);
    const snapshot = sample.debug.snapshotOf({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(snapshot.source === "characterPixels", "[warp-in] committed body frame comes from ctx.characterPixels (not the fallback)");
    h.check(
      snapshot.bounds.minX === hostSnapshot.bounds.minX && snapshot.bounds.minY === hostSnapshot.bounds.minY && snapshot.bounds.maxX === hostSnapshot.bounds.maxX && snapshot.bounds.maxY === hostSnapshot.bounds.maxY && snapshot.pixels.length === hostSnapshot.pixels.length,
      `[warp-in] snapshot == the host's own characterPixels (${snapshot.pixels.length} px, bounds ${snapshot.bounds.width}x${snapshot.bounds.height})`,
    );

    // actorAlpha switch: hidden (takeover) until DONE, host draws the sprite from DONE on
    const before = host.plan(sample, timeline.done - 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    const after = host.plan(sample, timeline.done + 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(replaceActors(before).length === 1 && replaceActors(before)[0] === "target", `[warp-in] exactly one replaceActor("target") item before DONE (${replaceActors(before).length})`);
    h.check(actorEntry(before, "target")?.replaced === true, "[warp-in] the scene host marks the target entry replaced before DONE");
    h.check(replaceActors(after).length === 0, `[warp-in] no takeover after DONE (${replaceActors(after).length} replaceActor items) — the host draws the pawn again`);
    h.check(actorEntry(after, "target")?.replaced === false, "[warp-in] the target entry is no longer replaced after DONE");
    h.check(sample.debug.timeline.snapshotTime === sample.debug.timeline.done, "[warp-in] body pose is committed at DONE (no jitter at the hand-off)");

    // the single takeover item paints exactly the host snapshot pixels with the expected cooling colours
    const bodyPaintT = timeline.done - 0.01;
    const painted = drawItem(itemOf(host.plan(sample, bodyPaintT, { seed: sample.defaultSeed, facing: E_FACING }), "warp-in-body"));
    const paint = paintOf(painted);
    const expected = sample.debug.bodyPixelsAt(bodyPaintT, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const matches = expected.filter((point) => paint.get(`${point.x},${point.y}`)?.color === point.color).length;
    h.check(expected.length === snapshot.pixels.length && matches / expected.length > 0.85, `[warp-in] the takeover paints the committed body (${matches}/${expected.length} pixels at their expected colour, no second sprite)`);

    // the scan writes crown -> toe and the bar only moves down
    const rows = sample.debug.rowTimes({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const byRow = new Map();
    for (const point of rows) {
      const row = byRow.get(point.y) ?? { sum: 0, n: 0 };
      row.sum += point.rowT;
      row.n += 1;
      byRow.set(point.y, row);
    }
    const rowMeans = [...byRow.entries()].map(([y, row]) => ({ y, rowT: row.sum / row.n })).sort((a, b) => a.y - b.y);
    const violations = rowMeans.filter((row, i) => i > 0 && row.rowT < rowMeans[i - 1].rowT - 0.02).length;
    h.check(violations === 0, `[warp-in] row write time is non-decreasing crown -> toe (${rowMeans.length} rows, ${violations} violations)`);
    const third = Math.max(1, Math.floor(rowMeans.length / 3));
    const topMean = rowMeans.slice(0, third).reduce((sum, row) => sum + row.rowT, 0) / third;
    const bottomMean = rowMeans.slice(-third).reduce((sum, row) => sum + row.rowT, 0) / third;
    h.check(bottomMean - topMean > 0.3, `[warp-in] the toe is written far later than the crown (+${(bottomMean - topMean).toFixed(3)}s)`);
    h.check(sample.debug.scanRowAt(timeline.scanStart + 0.05, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }) < sample.debug.scanRowAt(timeline.scanStart + 0.4, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }), "[warp-in] the scan bar only moves down while writing");
    const early = sample.debug.bodyPixelsAt(timeline.scanStart + 0.05, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(early.length === 0 || Math.max(...early.map((point) => point.y)) < snapshot.bounds.minY + snapshot.bounds.height * 0.5, `[warp-in] the first scan frames have only the crown written (${early.length} px)`);
    const done = sample.debug.bodyPixelsAt(timeline.done - 1e-3, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(done.length === snapshot.pixels.length, `[warp-in] the whole body is written by DONE (${done.length}/${snapshot.pixels.length})`);

    // the column is an exact screen-vertical billboard anchored at the feet
    const vertical = analyseColumnVerticality(sample, "warp-in-beam", 1.0, ctx);
    h.check(vertical.ok, `[warp-in] column is screen-vertical: ${vertical.rows} rows, worst row-centre drift ${vertical.worst?.toFixed(2)}px, projected x spread over z ${vertical.spreadX}px`);
    const beamItem = itemOf(host.plan(sample, 1.0, { seed: sample.defaultSeed, facing: E_FACING }), "warp-in-beam");
    const feet = ctx.resolveAnchor("target", "feet", 1.0);
    h.check(Boolean(beamItem) && beamItem.groundPoint.x === feet.x && beamItem.groundPoint.y === feet.y, "[warp-in] the column is anchored on the target's feet anchor");
    const floorItem = itemOf(host.plan(sample, 1.0, { seed: sample.defaultSeed, facing: E_FACING }), "warp-in-floor");
    h.check(Boolean(floorItem) && floorItem.layer === "ground" && floorItem.groundPoint.x === feet.x && floorItem.groundPoint.y === feet.y, "[warp-in] the floor light / rings are ground items on the same feet anchor");

    // world-space beam beats: slam down at SLAM, stand, snap shut upward after SNAP
    h.check(sample.debug.beamStateAt(0.2) === null, "[warp-in] no column before the slam");
    const slammed = sample.debug.beamStateAt(timeline.slam + 0.2);
    h.check(Boolean(slammed) && slammed.bottomZ === 0 && slammed.topZ === timeline.beamHeight, "[warp-in] after the slam the column stands on the floor to full height");
    const snapping = sample.debug.beamStateAt(timeline.snap + 0.07);
    const snapLate = sample.debug.beamStateAt(timeline.snap + 0.11);
    h.check(Boolean(snapping) && snapping.bottomZ > 5 && Boolean(snapLate) && snapLate.bottomZ > snapping.bottomZ, `[warp-in] the column snaps shut upward (bottomZ ${snapping?.bottomZ?.toFixed(1)} -> ${snapLate?.bottomZ?.toFixed(1)})`);
    h.check(sample.debug.beamStateAt(timeline.snapEnd + 1e-3) === null, "[warp-in] the column is gone after the snap window");

    // legacy host: the beam column still draws, no takeover
    const legacy = sample.frameAt(1.0, fallbackCtx());
    h.check(legacy.every((item) => item.replaceActor === undefined), "[warp-in] legacy host: no body takeover without characterPixels");
    h.check(itemOf({ items: { all: legacy } }, "warp-in-beam") !== null, "[warp-in] legacy host: the column still draws");
  }

  // =================================================================================================
  h.section("warp-out — departure up the beam + C6 breakup (pixelfx:scifi/warp-out)");
  {
    const sample = warpOut;
    const timeline = sample.debug.timeline;
    const stamp = timeline.snapshotTime;
    const ctx = await hostCtxOf(sample);
    const hostSnapshot = ctx.characterPixels("target", stamp);
    const snapshot = sample.debug.snapshotOf({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(snapshot.source === "characterPixels" && snapshot.pixels.length === hostSnapshot.pixels.length, `[warp-out] committed body frame from ctx.characterPixels (${snapshot.pixels.length} px)`);

    // actorAlpha switch: the pawn is visible (hand-drawn) until FLASH, the takeover owns the slot from FLASH on
    const before = host.plan(sample, timeline.flash - 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    const after = host.plan(sample, timeline.flash + 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(replaceActors(before).length === 0, `[warp-out] no takeover before FLASH (${replaceActors(before).length})`);
    h.check(actorEntry(before, "target")?.replaced === false, "[warp-out] the host draws the pawn before FLASH");
    h.check(replaceActors(after).length === 1 && replaceActors(after)[0] === "target", `[warp-out] exactly one replaceActor("target") from FLASH (${replaceActors(after).length})`);
    h.check(actorEntry(after, "target")?.replaced === true, "[warp-out] the target entry is replaced from FLASH");

    // the breakup runs head -> toe and the held set only shrinks
    const trend = sample.debug.breakTrend({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(trend !== null && trend.delta > 0.3, `[warp-out] per-row break time rises crown -> toe (+${trend?.delta?.toFixed(3)}s, ${trend?.rows} rows)`);
    const heldEarly = sample.debug.survivalAt(timeline.flash + 0.02, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const heldMid = sample.debug.survivalAt(0.9, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const heldLate = sample.debug.survivalAt(1.2, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(heldEarly.held === heldEarly.total && heldEarly.held > heldMid.held && heldMid.held > 0 && heldLate.held === 0, `[warp-out] held body only shrinks and is fully released by 1.2s (${heldEarly.held} -> ${heldMid.held} -> ${heldLate.held})`);
    h.check(heldMid.maxY !== null && heldMid.maxY > snapshot.bounds.minY, "[warp-out] after the head breaks the surviving body's bottom edge is far below the crown");

    // every released pixel becomes a rising spark
    const bitsEarly = new Map(sample.debug.bitsAt(0.8, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }).map((bit) => [bit.index, bit]));
    const bitsLate = new Map(sample.debug.bitsAt(1.0, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }).map((bit) => [bit.index, bit]));
    let shared = 0;
    let rises = 0;
    for (const [index, first] of bitsEarly) {
      const later = bitsLate.get(index);
      if (!later) continue;
      shared += 1;
      if (later.y <= first.y + 0.5) rises += 1;
    }
    h.check(shared > 10 && rises === shared, `[warp-out] every airborne spark rises between 0.8s and 1.0s (${rises}/${shared})`);
    h.check([...bitsEarly.values()].every((bit) => bit.startY !== undefined && bit.y <= bit.startY + 0.5), "[warp-out] sparks have already climbed above their own body pixel");

    // the column opens at BREAK0, waits on the floor, lifts off from LIFT, gone at GONE; always screen-vertical
    h.check(sample.debug.beamStateAt(timeline.break0 - 1e-3) === null, "[warp-out] no column before the breakup opens");
    const standing = sample.debug.beamStateAt(timeline.break0 + 0.1);
    h.check(Boolean(standing) && standing.bottomZ === 0, "[warp-out] the column stands on the floor while the body streams up");
    const liftEarly = sample.debug.beamStateAt(timeline.lift + 0.02);
    const liftLate = sample.debug.beamStateAt(1.52);
    h.check(Boolean(liftEarly) && liftEarly.bottomZ > 0 && Boolean(liftLate) && liftLate.bottomZ > liftEarly.bottomZ, `[warp-out] the column's foot lifts off after LIFT (bottomZ ${liftEarly?.bottomZ?.toFixed(1)} -> ${liftLate?.bottomZ?.toFixed(1)})`);
    h.check(sample.debug.beamStateAt(timeline.gone + 1e-3) === null, "[warp-out] the column has left the frame at GONE");
    const vertical = analyseColumnVerticality(sample, "warp-out-beam", 0.9, ctx);
    h.check(vertical.ok, `[warp-out] column is screen-vertical: ${vertical.rows} rows, worst row-centre drift ${vertical.worst?.toFixed(2)}px, projected x spread over z ${vertical.spreadX}px`);
    const feet = ctx.resolveAnchor("target", "feet", 0.9);
    const floorItem = itemOf(host.plan(sample, 0.9, { seed: sample.defaultSeed, facing: E_FACING }), "warp-out-floor");
    h.check(Boolean(floorItem) && floorItem.layer === "ground" && floorItem.groundPoint.x === feet.x && floorItem.groundPoint.y === feet.y, "[warp-out] the floor ring is anchored on the target's feet anchor");
    const beamItem = itemOf(host.plan(sample, 0.9, { seed: sample.defaultSeed, facing: E_FACING }), "warp-out-beam");
    h.check(Boolean(beamItem) && beamItem.groundPoint.x === feet.x && beamItem.groundPoint.y === feet.y, "[warp-out] the column is anchored on the same feet anchor");

    // the takeover paints the host body white right after the flash
    const paint = paintOf(drawItem(itemOf(host.plan(sample, timeline.flash + 0.04, { seed: sample.defaultSeed, facing: E_FACING }), "warp-out-body")));
    const whiteCount = [...paint.values()].filter((fill) => fill.color === "#ffffff").length;
    h.check(whiteCount >= snapshot.pixels.length / 2, `[warp-out] the flash frame paints the body white (${whiteCount} white pixels)`);

    const legacy = sample.frameAt(0.9, fallbackCtx());
    h.check(legacy.every((item) => item.replaceActor === undefined), "[warp-out] legacy host: no takeover without characterPixels");
  }

  // =================================================================================================
  h.section("respawn-beam — top-down scan rebuild (pixelfx:spawn/respawn-beam)");
  {
    const sample = respawnBeam;
    const timeline = sample.debug.timeline;
    const stamp = timeline.snapshotTime;
    const ctx = await hostCtxOf(sample);
    const hostSnapshot = ctx.characterPixels("target", stamp);
    const snapshot = sample.debug.snapshotOf({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(snapshot.source === "characterPixels" && snapshot.pixels.length === hostSnapshot.pixels.length, `[respawn-beam] committed body frame from ctx.characterPixels (${snapshot.pixels.length} px)`);

    // actorAlpha switch: hidden until DONE + 0.04, host draws the sprite from then on
    const before = host.plan(sample, timeline.release - 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    const after = host.plan(sample, timeline.release + 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(replaceActors(before).length === 1 && actorEntry(before, "target")?.replaced === true, `[respawn-beam] takeover owns the slot until DONE+0.04 (${replaceActors(before).length} item)`);
    h.check(replaceActors(after).length === 0 && actorEntry(after, "target")?.replaced === false, `[respawn-beam] no takeover from DONE+0.04 (${replaceActors(after).length}) — the host draws the pawn again`);

    // the scan is top-down: the bar only moves down and early rows are written crown-first
    const scanA = sample.debug.scanRowAt(timeline.writeStart + 0.05, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const scanB = sample.debug.scanRowAt(timeline.writeStart + 0.5, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const scanC = sample.debug.scanRowAt(timeline.done - 0.02, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(scanA < scanB && scanB < scanC, `[respawn-beam] scan bar only moves down (${scanA} -> ${scanB} -> ${scanC})`);
    const trend = sample.debug.writeTrend({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(trend !== null && trend.delta > 0.3, `[respawn-beam] per-row write time rises crown -> toe (+${trend?.delta?.toFixed(3)}s, ${trend?.rows} rows)`);
    const early = sample.debug.bodyPixelsAt(timeline.writeStart + 0.1, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(early.length > 0 && early.length < snapshot.pixels.length && Math.max(...early.map((point) => point.y)) < snapshot.bounds.minY + snapshot.bounds.height * 0.6, `[respawn-beam] early write only covers the crown rows (${early.length}/${snapshot.pixels.length} px)`);
    const finished = sample.debug.bodyPixelsAt(timeline.done + 0.01, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(finished.length === snapshot.pixels.length, `[respawn-beam] the whole body is written by DONE (${finished.length}/${snapshot.pixels.length})`);

    // the column is screen-vertical and anchored on the feet
    const vertical = analyseColumnVerticality(sample, "respawn-beam-column", 0.8, ctx);
    h.check(vertical.ok, `[respawn-beam] column is screen-vertical: ${vertical.rows} rows, worst row-centre drift ${vertical.worst?.toFixed(2)}px, projected x spread over z ${vertical.spreadX}px`);
    const feet = ctx.resolveAnchor("target", "feet", 0.8);
    const columnItem = itemOf(host.plan(sample, 0.8, { seed: sample.defaultSeed, facing: E_FACING }), "respawn-beam-column");
    const floorItem = itemOf(host.plan(sample, 0.8, { seed: sample.defaultSeed, facing: E_FACING }), "respawn-beam-floor");
    h.check(Boolean(columnItem) && columnItem.groundPoint.x === feet.x && columnItem.groundPoint.y === feet.y, "[respawn-beam] the column is anchored on the target's feet anchor");
    h.check(Boolean(floorItem) && floorItem.layer === "ground" && floorItem.groundPoint.x === feet.x && floorItem.groundPoint.y === feet.y, "[respawn-beam] the floor hotspot / shock rings are anchored on the same feet point");

    // bottom-first retraction after LIFT, gone by ~1.85
    const liftStart = sample.debug.beamStateAt(timeline.lift - 1e-3);
    const lifting = sample.debug.beamStateAt(timeline.lift + 0.06);
    const lifted = sample.debug.beamStateAt(timeline.lift + 0.15);
    h.check(Boolean(liftStart) && liftStart.bottomZ === 0, "[respawn-beam] the column still stands on the floor at LIFT");
    h.check(Boolean(lifting) && lifting.bottomZ > 0 && Boolean(lifted) && lifted.bottomZ > lifting.bottomZ, `[respawn-beam] the column retracts bottom-first (bottomZ ${lifting?.bottomZ?.toFixed(1)} -> ${lifted?.bottomZ?.toFixed(1)})`);
    h.check(sample.debug.beamStateAt(timeline.lift + 0.42) === null, "[respawn-beam] the column is gone at the end of the retraction");
  }

  // =================================================================================================
  h.section("blink-in — bits -> point -> line -> squeezed silhouette (pixelfx:arcane/blink-in)");
  {
    const sample = blinkIn;
    const timeline = sample.debug.timeline;
    const stamp = timeline.snapshotTime;
    const ctx = await hostCtxOf(sample);
    const hostSnapshot = ctx.characterPixels("target", stamp);
    const snapshot = sample.debug.snapshotOf({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(snapshot.source === "characterPixels" && snapshot.pixels.length === hostSnapshot.pixels.length, `[blink-in] committed body frame from ctx.characterPixels (${snapshot.pixels.length} px)`);

    // actorAlpha switch at ARRIVE
    const before = host.plan(sample, timeline.arrive - 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    const after = host.plan(sample, timeline.arrive + 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(replaceActors(before).length === 1 && actorEntry(before, "target")?.replaced === true, `[blink-in] takeover owns the slot until ARRIVE (${replaceActors(before).length} item)`);
    h.check(replaceActors(after).length === 0 && actorEntry(after, "target")?.replaced === false, `[blink-in] no takeover from ARRIVE (${replaceActors(after).length}) — the host draws the pawn again`);
    h.check(sample.debug.actorHidden(timeline.arrive - 0.01) === true && sample.debug.actorHidden(timeline.arrive + 0.01) === false, "[blink-in] the takeover window matches the upstream actorAlpha switch exactly");

    // the bits spiral inward (distance to their line target only shrinks)
    const bitsEarly = sample.debug.bitsAt(0.12, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const bitsLate = sample.debug.bitsAt(0.24, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const mean = (list) => (list.length ? list.reduce((sum, bit) => sum + bit.distance, 0) / list.length : Infinity);
    h.check(bitsEarly.length > 20 && mean(bitsLate) < mean(bitsEarly) * 0.5, `[blink-in] the bits spiral inward (mean distance ${mean(bitsEarly).toFixed(1)}px -> ${mean(bitsLate).toFixed(1)}px)`);

    // the line grows, then the silhouette opens sideways to the full committed width
    h.check(sample.debug.lineHeightAt(0.3, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }) > 0 && sample.debug.lineHeightAt(0.34, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }) > sample.debug.lineHeightAt(0.3, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }), "[blink-in] the line of light grows during the GROW beat");
    const widths = [0.39, 0.42, 0.45, timeline.arrive - 1e-3].map((t) => sample.debug.silhouetteWidthAt(t, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }));
    const fullWidth = snapshot.bounds.width;
    h.check(widths.every((width, i) => i === 0 || width > widths[i - 1]) && widths.at(-1) > fullWidth * 0.9, `[blink-in] the silhouette opens sideways monotonically (${widths.map((w) => w.toFixed(1)).join(" -> ")} of ${fullWidth}px)`);

    // the arrival frame is white: the takeover paints the whole silhouette white right before the pawn returns
    const squeezePlan = host.plan(sample, timeline.arrive - 0.01, { seed: sample.defaultSeed, facing: E_FACING });
    const squeezePaint = paintOf(drawItem(itemOf(squeezePlan, "blink-in-body")));
    const whitePixels = snapshot.pixels.filter((point) => ["#ffffff", "#d6f8ff"].includes(squeezePaint.get(`${point.x},${point.y}`)?.color)).length;
    h.check(whitePixels / snapshot.pixels.length > 0.85, `[blink-in] the silhouette is white when it opens (${whitePixels}/${snapshot.pixels.length})`);

    // the floor ring is anchored on the feet anchor
    const feet = ctx.resolveAnchor("target", "feet", 0.7);
    const floorItem = itemOf(host.plan(sample, 0.7, { seed: sample.defaultSeed, facing: E_FACING }), "blink-in-floor");
    h.check(Boolean(floorItem) && floorItem.layer === "ground" && floorItem.groundPoint.x === feet.x && floorItem.groundPoint.y === feet.y, "[blink-in] the arrival ring is anchored on the target's feet anchor");

    const legacy = sample.frameAt(0.3, fallbackCtx());
    h.check(legacy.every((item) => item.replaceActor === undefined), "[blink-in] legacy host: no takeover without characterPixels");
  }

  // =================================================================================================
  h.section("blink-out — squeeze -> line -> pop -> after-image (pixelfx:arcane/blink-out)");
  {
    const sample = blinkOut;
    const timeline = sample.debug.timeline;
    const stamp = timeline.snapshotTime;
    const ctx = await hostCtxOf(sample);
    const hostSnapshot = ctx.characterPixels("target", stamp);
    const snapshot = sample.debug.snapshotOf({ characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(snapshot.source === "characterPixels" && snapshot.pixels.length === hostSnapshot.pixels.length, `[blink-out] committed body frame from ctx.characterPixels (${snapshot.pixels.length} px)`);

    // actorAlpha switch at OUT
    const before = host.plan(sample, timeline.out - 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    const after = host.plan(sample, timeline.out + 1e-3, { seed: sample.defaultSeed, facing: E_FACING });
    h.check(replaceActors(before).length === 0 && actorEntry(before, "target")?.replaced === false, `[blink-out] no takeover before OUT (${replaceActors(before).length}) — the host draws the pawn`);
    h.check(replaceActors(after).length === 1 && actorEntry(after, "target")?.replaced === true, `[blink-out] exactly one replaceActor("target") from OUT (${replaceActors(after).length})`);
    h.check(sample.debug.actorVisible(timeline.out - 0.01) === true && sample.debug.actorVisible(timeline.out + 0.01) === false, "[blink-out] the takeover window matches the upstream actorAlpha switch exactly");

    // the silhouette squeezes monotonically to a line
    const squeezeW = [timeline.out + 0.06, timeline.out + 0.09, timeline.out + 0.115].map((t) => sample.debug.silhouetteWidthAt(t, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }));
    h.check(sample.debug.silhouetteWidthAt(timeline.out + 0.02, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }) === snapshot.bounds.width, "[blink-out] the full silhouette is painted right after the flash");
    h.check(squeezeW.every((width, i) => i === 0 || width < squeezeW[i - 1]) && squeezeW.at(-1) < snapshot.bounds.width * 0.2, `[blink-out] the silhouette squeezes monotonically (${squeezeW.map((w) => w.toFixed(1)).join(" -> ")} of ${snapshot.bounds.width}px)`);

    // the line only collapses until POP
    const lineEarly = sample.debug.lineHeightAt(timeline.out + timeline.squeeze + 0.02, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    const lineLate = sample.debug.lineHeightAt(timeline.pop - 1e-3, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(lineEarly > 4 && lineLate < lineEarly * 0.35, `[blink-out] the line collapses toward the pop (${lineEarly.toFixed(1)}px -> ${lineLate.toFixed(1)}px half-height)`);
    h.check(sample.debug.phaseAt(timeline.out - 0.01) === "charge" && sample.debug.phaseAt(timeline.out + 0.01) === "flash" && sample.debug.phaseAt(timeline.pop + 0.01) === "afterimage", "[blink-out] the phase machine matches the upstream beats");

    // the after-image is translucent, only fades, and is gone before the one-shot ends
    const ghostA = sample.debug.afterimageAlphaAt(timeline.pop + 0.05);
    const ghostB = sample.debug.afterimageAlphaAt(timeline.pop + 0.3);
    h.check(ghostA > 0 && ghostB < ghostA && sample.debug.afterimageAlphaAt(timeline.pop + 0.61) === 0, `[blink-out] the after-image only fades (alpha ${ghostA.toFixed(3)} -> ${ghostB.toFixed(3)} -> 0)`);
    h.check(sample.debug.afterimagePixels(sample.duration - 1e-3, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed }).length === 0, "[blink-out] no body pixels remain in the tail (no after-image residue)");
    h.check(sample.debug.phaseAt(sample.duration - 1e-3) === "tail", "[blink-out] the last frame is the afterglow tail, not the body");

    // the floor ring is anchored on the feet anchor
    const feet = ctx.resolveAnchor("target", "feet", timeline.pop + 0.1);
    const floorItem = itemOf(host.plan(sample, timeline.pop + 0.1, { seed: sample.defaultSeed, facing: E_FACING }), "blink-out-floor");
    h.check(Boolean(floorItem) && floorItem.layer === "ground" && floorItem.groundPoint.x === feet.x && floorItem.groundPoint.y === feet.y, "[blink-out] the pop ring is anchored on the target's feet anchor");

    const legacy = sample.frameAt(0.7, fallbackCtx());
    h.check(legacy.every((item) => item.replaceActor === undefined), "[blink-out] legacy host: no takeover without characterPixels");
  }

  // =================================================================================================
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
      const painted = image ? effectPixels(image) : 0;
      h.check(painted > 50, `[${id}] original frame has visible effect pixels (${painted} px differ from the modal backdrop colour)`);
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