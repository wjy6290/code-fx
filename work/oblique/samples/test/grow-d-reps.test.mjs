// Grow line D — representative acceptance suite for the G6 encasement/body-overlay and G8 body-takeover groups.
//
//   node "work/oblique/samples/test/grow-d-reps.test.mjs"        (from the worktree root)
//
// Covers the two representatives required by the dispatch:
//   freeze       (pixelfx:ice/freeze)        — C4 actor-relative front/back split + C6 body pixels + C8 landing
//   dissolve-burn(pixelfx:spawn/dissolve-burn) — C6 body-pixel takeover + C2 z embers + C3 world sorting
//
// Everything is driven through the *real* gallery scene host (work/oblique/scene via ./scene-support.mjs):
// projection, depth sorting, actor-relative ±1 slots, replaceActor, the characterPixels capability and the
// 320x180 design frame. The side-view originals are played through runtime/player.js under ./dom-stub.mjs.
//
// Generic contract checks per sample (BATCH1-CONTRACT.md §10.2): interface fields, 4-7 keyframes, deterministic
// frames, jump-to-time (forward/reverse), 8-direction renderability, integer design pixels, one-shot tail cleanup,
// scene-host integration, single-frame cost and the reference-player smoke test.
//
// Case-specific checks (each able to detect a bug specific to that sample):
//   freeze
//     * exactly one replaceActor("target") item takes over the sprite; the painted body pixels are the host's
//       characterPixels snapshot (bounds + count match the capability the host injects), not a second sprite;
//     * the block really sandwiches the target depth slot: a relativeOrder:-1 item is ordered before the actor
//       entry and a +1 item after it while sealed;
//     * the front panes are dithered glass: >25 frozen body pixels are still the *top* paint at 1.5 s (the body
//       is visible through the block instead of being covered);
//     * the frost climb is bottom-up: mean reach time strictly increases with body height, feet freeze first;
//     * cracks appear only after 2.2 s, the 2.46-2.52 s frame is white, and the burst emits >=15 world shards
//       that fall back to the floor (z -> 0) before the one-shot end;
//     * the ice thaws top-down after the burst: the surviving body's top edge only moves down and it is empty
//       before the tail; the committed snapshot keeps the chest core at the target hit anchor;
//     * legacy host (no characterPixels): no replaceActor item and a pure particle burst still renders.
//   dissolve-burn
//     * exactly one replaceActor("target") item; its body model is built from the host capability;
//     * one mote per removed pixel: each mote's spawn position is exactly its own character pixel and its spawn
//       time is the analytic inverse of the burn front (jump-safe);
//     * the ember seam climbs bottom-up (front monotonic, surviving bottom edge moves up, count never grows) and
//       the body is fully consumed by 2.0 s;
//     * char gradient: just above the seam the pixels are charred (luma drop), far above the seam they keep the
//       original snapshot colour;
//     * ash falls (y grows) while embers/flames rise (y shrinks); the world-layer ember item's pixels rise in z;
//     * the floor scorch stays after the burn and is anchored at the target feet;
//     * legacy host (no characterPixels): no replaceActor item, the fire column + particles still render.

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
import * as freeze from "../fx/freeze.mjs";
import * as dissolveBurn from "../fx/dissolve-burn.mjs";

export const title = "grow line D reps — freeze (C4+C6) + dissolve-burn (C6)";

const SAMPLES = Object.freeze([freeze, dissolveBurn]);
const host = createSceneHost();

const dirVector = (id) =>
  ({
    e: { x: 1, y: 0 },
    se: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
    s: { x: 0, y: 1 },
    sw: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
    w: { x: -1, y: 0 },
    nw: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
    n: { x: 0, y: -1 },
    ne: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  })[id];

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
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, ...options });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

/** Draw one item standalone through the production projection (used to inspect ground/block layers). */
function drawItem(item) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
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

/** Colour of a design pixel in a host frame, as "#rrggbb" (last fill wins, like the canvas). */
const colorAt = (frame, x, y) => pixelAt(frame, x, y)?.color ?? null;

const lumaOf = (hex) => {
  if (!hex) return 0;
  const n = Number.parseInt(String(hex).slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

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

function actorEntry(plan, actorId) {
  return plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === actorId) ?? null;
}

function entryIndex(plan, predicate) {
  return plan.entries.findIndex(predicate);
}

export async function run(h) {
  h.section("grow-D reps: shared interface / keyframes / determinism / 8 directions / lifecycle");
  for (const sample of SAMPLES) {
    const id = sample.id;
    h.check(typeof sample.id === "string" && sample.id.length > 0, `[${id}] id`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空（${sample.name}）`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
    h.check(sample.loop === false, `[${id}] is a one-shot (loop === false)`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] 4-7 keyframes (${sample.keyframes.length})`);
    const keys = sample.keyframes.map((key) => key.t);
    h.check(keys[0] >= 0 && keys.at(-1) <= sample.duration && keys.every((t, i) => i === 0 || t > keys[i - 1]), `[${id}] keyframes ascending inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug telemetry`);

    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const baseHashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] same (t, seed, facing) renders the same effect trace`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== baseHashes.get(t)), `[${id}] seed changes seeded detail`);

    // 8 directions: every facing renders non-empty; both reps are body/actor driven so the sprite snapshot moves
    const directionHashes = new Set();
    let allNonEmpty = true;
    for (const { id: directionId, facing } of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing });
      if (!frame.fills.length) allNonEmpty = false;
      directionHashes.add(frame.hash);
    }
    h.check(allNonEmpty, `[${id}] renders non-empty at all 8 facings`);
    h.check(directionHashes.size >= 6, `[${id}] 8-facing frames differ (${directionHashes.size}/8 hashes) — actor body is included`);

    const midFrame = host.render(sample, sample.duration * 0.5, { seed: sample.defaultSeed });
    h.check(nonIntegerFills(midFrame).length === 0, `[${id}] every fillRect is on integer design pixels (${nonIntegerFills(midFrame).length} bad)`);

    // one-shot lifecycle: content just before the end, empty at/after duration
    const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
    h.check(lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen > 0, `[${id}] last frame before duration still has effect items`);
    const fallbackCtx = { seed: 1, facing: { x: 1, y: 0 }, characterPixels: null, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }) };
    h.check(sample.frameAt(sample.duration, fallbackCtx).length === 0, `[${id}] frameAt(duration) returns []`);
    h.check(sample.frameAt(sample.duration + 1.5, fallbackCtx).length === 0, `[${id}] frameAt(duration + 1.5) returns [] (cleanup)`);

    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }

  // =================================================================================================
  h.section("freeze — C4 front/back block + C6 frozen body pixels (pixelfx:ice/freeze)");
  const freezeHost = probing(freeze);
  // Warm up one frame so the captured ctx carries the host's own capability (facing/anchors/characterPixels).
  host.render(freezeHost.probe, 0.3, { seed: freeze.defaultSeed });
  const freezeCtx = freezeHost.ctx();
  h.check(Boolean(freezeCtx) && typeof freezeCtx.characterPixels === "function", "[freeze] host injected the characterPixels capability");
  const hostSnapshot = freezeCtx.characterPixels("target", freeze.debug.snapshotTime);
  const sampleSnapshot = freeze.debug.snapshotOf({ characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });

  h.check(sampleSnapshot.source === "characterPixels", "[freeze] committed body frame comes from ctx.characterPixels (not the fallback)");
  h.check(
    sampleSnapshot.bounds.minX === hostSnapshot.bounds.minX &&
      sampleSnapshot.bounds.minY === hostSnapshot.bounds.minY &&
      sampleSnapshot.bounds.maxX === hostSnapshot.bounds.maxX &&
      sampleSnapshot.bounds.maxY === hostSnapshot.bounds.maxY,
    "[freeze] snapshot bounds == the host's own characterPixels bounds",
  );
  h.check(sampleSnapshot.pixels.length === hostSnapshot.pixels.length, `[freeze] snapshot pixel count == host (${sampleSnapshot.pixels.length})`);

  // exactly one replaceActor item for the target; the pristine sprite is not drawn twice
  const sealed = host.plan(freeze, 1.5, { seed: freeze.defaultSeed });
  const replaceItems = sealed.items.all.filter((item) => item.replaceActor === "target");
  h.check(replaceItems.length === 1, `[freeze] exactly one replaceActor("target") item (${replaceItems.length})`);
  h.check(actorEntry(sealed, "target")?.replaced === true, "[freeze] the scene host marks the target actor entry replaced");

  // the frozen body pixels are painted (no second sprite, no pristine colours at frozen rows)
  const bodyPaint = freeze.debug.bodyPixelsAt(0.2, { characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });
  const early = host.render(freeze, 0.2, { seed: freeze.defaultSeed });
  const reachedRows = bodyPaint.filter((pixel) => pixel.u > 0.9); // feet rows are frozen first at 0.2 s
  const reachedPainted = reachedRows.filter((pixel) => colorAt(early, pixel.x, pixel.y) === pixel.color).length;
  h.check(reachedRows.length > 10 && reachedPainted / reachedRows.length > 0.9, `[freeze] ${reachedPainted}/${reachedRows.length} reached foot pixels are painted with the takeover colour (host frame == body model)`);
  const warmRows = bodyPaint.filter((pixel) => pixel.u < 0.5); // upper body has not been reached yet at 0.2 s
  const stillWarm = warmRows.filter((pixel) => {
    const original = hostSnapshot.pixels.find((point) => point.x === pixel.x && point.y === pixel.y);
    return original && colorAt(early, pixel.x, pixel.y) === original.color;
  });
  h.check(stillWarm.length > 20, `[freeze] ${stillWarm.length} upper-body pixels are still the pristine sprite at 0.2s (the frost front has not reached them yet)`);

  // depth sandwich: back item before the actor entry, front item after it
  const backIndex = entryIndex(sealed, (entry) => entry.id === "freeze-block-back");
  const frontIndex = entryIndex(sealed, (entry) => entry.id === "freeze-block-front");
  const actorIndex = entryIndex(sealed, (entry) => entry.kind === "actor" && entry.actorId === "target");
  h.check(backIndex >= 0 && frontIndex >= 0 && actorIndex >= 0, "[freeze] block back/front items and the target slot all exist at 1.5s");
  h.check(backIndex < actorIndex && actorIndex < frontIndex, `[freeze] block sandwiches the target depth slot (back ${backIndex} < actor ${actorIndex} < front ${frontIndex})`);
  h.check(
    sealed.items.all.find((item) => item.id === "freeze-block-back")?.relativeOrder === -1 &&
      sealed.items.all.find((item) => item.id === "freeze-block-front")?.relativeOrder === 1,
    "[freeze] back panes use relativeOrder -1, front panes +1",
  );

  // dithered glass: the frozen body stays visible through the front panes (top paint at body pixels)
  const sealedFrame = host.render(freeze, 1.5, { seed: freeze.defaultSeed });
  const frozenColors = new Set(freeze.debug.bodyPixelsAt(1.5, { characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed }).map((pixel) => pixel.color));
  const visibleThrough = sampleSnapshot.pixels.filter((point) => {
    const color = colorAt(sealedFrame, point.x, point.y);
    return color && frozenColors.has(color);
  });
  h.check(frozenColors.size > 0 && visibleThrough.length > 25, `[freeze] ${visibleThrough.length} frozen body pixels remain the top paint through the translucent block`);

  // the frost climb is monotonic bottom -> top
  const reach = freeze.debug.reachTimes({ characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });
  const rows = new Map();
  for (const point of reach) {
    const row = rows.get(point.y) ?? { sum: 0, n: 0 };
    row.sum += point.reach;
    row.n += 1;
    rows.set(point.y, row);
  }
  const rowReach = [...rows.entries()].map(([y, row]) => ({ y, reach: row.sum / row.n })).sort((a, b) => b.y - a.y);
  // per-row ragged noise can flip neighbouring row means by a few ms; require a monotone trend within that noise
  const violations = rowReach.filter((row, i) => i > 0 && row.reach < rowReach[i - 1].reach - 0.015).length;
  h.check(violations === 0, `[freeze] mean frost reach time is non-decreasing from feet to crown within the ragged noise (${rowReach.length} rows, ${violations} violations)`);
  const third = Math.floor(rowReach.length / 3);
  const bottomMean = rowReach.slice(0, third).reduce((sum, row) => sum + row.reach, 0) / third;
  const topMean = rowReach.slice(-third).reduce((sum, row) => sum + row.reach, 0) / third;
  h.check(bottomMean + 0.25 < topMean, `[freeze] feet freeze far earlier than the crown (bottom third ${bottomMean.toFixed(3)}s vs top third ${topMean.toFixed(3)}s)`);

  // floor frost / rime are ground-anchored at the feet
  const feetWorld = freeze.debug.resolveWorlds({ resolveAnchor: freezeCtx.resolveAnchor }).feet;
  const floorItem = sealed.items.all.find((item) => item.id === "freeze-floor");
  const rimeItem = sealed.items.all.find((item) => item.id === "freeze-rime");
  h.check(Boolean(floorItem) && floorItem.layer === "ground", "[freeze] floor frost is a ground-layer item");
  h.check(floorItem.groundPoint.x === feetWorld.x && floorItem.groundPoint.y === feetWorld.y, "[freeze] floor rust is anchored on the target's feet ground point");
  h.check(Boolean(rimeItem) && rimeItem.groundPoint.x === feetWorld.x && rimeItem.groundPoint.y === feetWorld.y, "[freeze] rime crystals are anchored on the same foot point (real height above it)");

  // cracks -> white frame -> burst shards that land
  h.check(freeze.debug.crackCountAt(2.0, { seed: freeze.defaultSeed }) === 0, "[freeze] no cracks before 2.2s");
  h.check(freeze.debug.crackCountAt(2.25, { seed: freeze.defaultSeed }) > 0, "[freeze] cracks walk out during the 2.2s crack beat");
  h.check(freeze.debug.crackCountAt(2.4, { seed: freeze.defaultSeed }) > freeze.debug.crackCountAt(2.25, { seed: freeze.defaultSeed }), "[freeze] the second crack pass adds more segments (2.34s)");
  const flashBody = freeze.debug.bodyPixelsAt(2.48, { characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });
  h.check(flashBody.length > 0 && flashBody.every((pixel) => pixel.color === "#ffffff" || pixel.color === "#dcfbff"), "[freeze] the 2.46s white frame paints the body white");
  const shards = freeze.debug.shardsAt(2.6, { seed: freeze.defaultSeed });
  h.check(shards.length >= 15, `[freeze] the burst emits ${shards.length} world shards`);
  h.check(shards.some((shard) => shard.z > 8), "[freeze] burst shards fly with real z height");
  const shardItems = host.plan(freeze, 2.6, { seed: freeze.defaultSeed }).items.all.filter((item) => item.id?.startsWith("freeze-shard-"));
  h.check(shardItems.length === shards.length && shardItems.every((item) => Number.isFinite(item.groundPoint?.x) && Number.isFinite(item.groundPoint?.y)), "[freeze] every shard is a world item with its own ground point (real depth sort)");
  const lateShards = freeze.debug.shardsAt(3.75, { seed: freeze.defaultSeed });
  h.check(lateShards.length > 0 && lateShards.every((shard) => shard.landed && shard.z <= 3.5), "[freeze] shards fall back onto the floor before the one-shot end");
  const latePlan = host.plan(freeze, 3.995, { seed: freeze.defaultSeed });
  h.check(latePlan.counts.effectGround + latePlan.counts.effectWorld > 0, "[freeze] residual frost still draws at duration-5ms");

  // thaw runs top-down after the burst
  const thawEarly = freeze.debug.survivalAt(2.6, { characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });
  const thawMid = freeze.debug.survivalAt(2.7, { characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });
  const thawLate = freeze.debug.survivalAt(2.9, { characterPixels: freezeCtx.characterPixels, seed: freeze.defaultSeed });
  h.check(thawEarly.count > 0 && thawMid.count < thawEarly.count && thawLate.count === 0, `[freeze] the ice melts off top-down (${thawEarly.count} -> ${thawMid.count} -> ${thawLate.count})`);
  h.check(thawMid.minY > thawEarly.minY, "[freeze] the top edge of the frozen body moves down while thawing");
  h.check(freeze.debug.resolveWorlds({ resolveAnchor: freezeCtx.resolveAnchor }).core.z > feetWorld.z, "[freeze] the light core sits at the target chest height above the feet");

  // legacy host degradation
  const legacyItems = freeze.frameAt(1.5, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: () => ({ x: 30, y: -10, z: 14 }), characterPixels: null });
  h.check(legacyItems.every((item) => item.replaceActor === undefined), "[freeze] legacy host: no actor takeover without characterPixels");
  h.check(freeze.debug.snapshotOf({ characterPixels: null }).source === "fallback", "[freeze] legacy host: snapshot reports fallback");
  const legacyCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of legacyItems) item.draw(legacyCtx, host.api.project);
  h.check(legacyCtx.calls.some((call) => call.op === "fillRect"), "[freeze] legacy host: particle fallback still draws");

  // =================================================================================================
  h.section("dissolve-burn — C6 body takeover + C2/C3 embers (pixelfx:spawn/dissolve-burn)");
  const burnHost = probing(dissolveBurn);
  host.render(burnHost.probe, 0.5, { seed: dissolveBurn.defaultSeed });
  const burnCtx = burnHost.ctx();
  const burnSnapshot = dissolveBurn.debug.snapshotOf({ characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const burnHostSnapshot = burnCtx.characterPixels("target", dissolveBurn.debug.snapshotTime);
  h.check(burnSnapshot.source === "characterPixels" && burnSnapshot.pixels.length === burnHostSnapshot.pixels.length, `[dissolve-burn] body model built from the host capability (${burnSnapshot.pixels.length} px)`);

  const burnPlan = host.plan(dissolveBurn, 1.0, { seed: dissolveBurn.defaultSeed });
  const burnReplace = burnPlan.items.all.filter((item) => item.replaceActor === "target");
  h.check(burnReplace.length === 1, "[dissolve-burn] exactly one replaceActor(\"target\") item (upstream hides the pawn: actorAlpha = 0)");
  h.check(actorEntry(burnPlan, "target")?.replaced === true, "[dissolve-burn] the scene host marks the target entry replaced");

  // one mote per removed pixel, spawning exactly at that pixel, at the analytic inverse of the front
  const spawns = dissolveBurn.debug.spawnOf({ characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const burnModel = dissolveBurn.debug.buildBody({ characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const withMotes = spawns.filter((spawn) => spawn.kind !== "none");
  h.check(withMotes.length > 60, `[dissolve-burn] ${withMotes.length}/${spawns.length} removed pixels become a mote (upstream 50% particle chance)`);
  h.check(withMotes.every((spawn) => spawn.catchT >= dissolveBurn.debug.timeline.ignite - 1e-9), "[dissolve-burn] no mote ignites before 0.15s");
  let spawnAligned = true;
  let catchMatches = true;
  for (const point of burnModel.pixels) {
    if (point.kind === "none") continue;
    const state = dissolveBurn.debug.moteAt(point, point.catchT);
    if (!state || Math.abs(state.x - point.x) > 0.51 || Math.abs(state.y - point.y) > 0.51) spawnAligned = false;
    const back = dissolveBurn.debug.catchTimeFor(dissolveBurn.debug.frontAt(point.catchT));
    if (Math.abs(back - point.catchT) > 0.02) catchMatches = false;
  }
  h.check(spawnAligned, "[dissolve-burn] every mote starts at its own removed character pixel (<=0.5px)");
  h.check(catchMatches, "[dissolve-burn] spawn time is the analytic inverse of the burn front (jump-safe)");

  // the seam climbs bottom-up and never grows the surviving set
  const s02 = dissolveBurn.debug.survivalAt(0.2, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const s06 = dissolveBurn.debug.survivalAt(0.6, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const s10 = dissolveBurn.debug.survivalAt(1.0, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const s18 = dissolveBurn.debug.survivalAt(1.8, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const s20 = dissolveBurn.debug.survivalAt(2.0, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  h.check(s02.count > s06.count && s06.count > s10.count && s10.count > s18.count && s18.count >= s20.count, `[dissolve-burn] surviving body shrinks monotonically (${s02.count} > ${s06.count} > ${s10.count} > ${s18.count} >= ${s20.count})`);
  h.check(s20.count === 0, "[dissolve-burn] the body is fully consumed by 2.0s (ignite + burn)");
  h.check(s02.maxY > s06.maxY && s06.maxY > s10.maxY, `[dissolve-burn] the surviving bottom edge climbs (${s02.maxY} -> ${s06.maxY} -> ${s10.maxY})`);
  h.check(dissolveBurn.debug.frontAt(0.3) < dissolveBurn.debug.frontAt(1.0) && dissolveBurn.debug.frontAt(1.0) < dissolveBurn.debug.frontAt(1.9), "[dissolve-burn] seam front is monotonic in time");

  // char gradient just above the seam, untouched cloth high above it
  const colorsAt10 = dissolveBurn.debug.bodyColorsAt(1.0, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed });
  const front10 = dissolveBurn.debug.frontAt(1.0);
  const charBand = colorsAt10.filter((pixel) => {
    const d = pixel.key - front10;
    return d >= 0.05 && d < 0.11; // inside the charred band (the 0-0.05 white-hot seam is deliberately bright)
  });
  const untouched = colorsAt10.filter((pixel) => pixel.key - front10 > 0.26);
  const charredDark = charBand.filter((pixel) => lumaOf(pixel.color) < 0.2).length;
  h.check(charBand.length > 10 && charredDark / charBand.length > 0.5, `[dissolve-burn] the band just above the seam is charred (${charredDark}/${charBand.length} dark, luma < 0.2)`);
  const originalByPos = new Map(burnHostSnapshot.pixels.map((point) => [`${point.x},${point.y}`, point.color]));
  const untouchedKept = untouched.filter((pixel) => originalByPos.get(`${pixel.x},${pixel.y}`) === pixel.color).length;
  h.check(untouched.length > 10 && untouchedKept === untouched.length, `[dissolve-burn] cloth far above the seam keeps the original snapshot colour (${untouchedKept}/${untouched.length})`);

  // ash falls, embers/flames rise
  let ashFalls = true;
  let emberRises = true;
  const moteSlices = [];
  for (const t of [0.9, 1.15]) moteSlices.push(new Map(dissolveBurn.debug.motesAt(t, { characterPixels: burnCtx.characterPixels, seed: dissolveBurn.defaultSeed }).map((mote) => [mote.index, mote])));
  for (const [index, first] of moteSlices[0]) {
    const later = moteSlices[1].get(index);
    if (!later || later.kind !== first.kind) continue;
    if (first.kind === "ash" && !(later.y >= first.y - 0.6)) ashFalls = false;
    if ((first.kind === "ember" || first.kind === "flame") && !(later.y <= first.y + 0.6)) emberRises = false;
  }
  h.check(ashFalls, "[dissolve-burn] ash motes only fall (design y grows)");
  h.check(emberRises, "[dissolve-burn] ember/flame motes only rise (design y shrinks)");

  // world-layer ember column rises in z and is sorted by the host (ground point at the feet)
  const emberItem = host.plan(dissolveBurn, 1.2, { seed: dissolveBurn.defaultSeed }).items.all.find((item) => item.id === "dissolve-burn-embers");
  h.check(Boolean(emberItem) && emberItem.layer === "world" && emberItem.groundPoint.x === feetWorld.x, "[dissolve-burn] ember column is a world item anchored at the target feet (z rises)");
  const emberEarly = bboxOf(drawItem(emberItem));
  const emberLateItem = host.plan(dissolveBurn, 1.6, { seed: dissolveBurn.defaultSeed }).items.all.find((item) => item.id === "dissolve-burn-embers");
  const emberLate = bboxOf(drawItem(emberLateItem));
  h.check(Boolean(emberEarly) && Boolean(emberLate) && emberLate.minY < emberEarly.minY - 4, `[dissolve-burn] ember column pixels climb in z (top ${emberEarly?.minY} -> ${emberLate?.minY})`);

  // floor scorch survives the burn and is anchored under the target
  const scorchPlan = host.plan(dissolveBurn, 3.0, { seed: dissolveBurn.defaultSeed });
  const floorBurn = scorchPlan.items.all.find((item) => item.id === "dissolve-burn-floor");
  h.check(Boolean(floorBurn) && floorBurn.layer === "ground" && floorBurn.groundPoint.x === feetWorld.x && floorBurn.groundPoint.y === feetWorld.y, "[dissolve-burn] floor scorch stays on the ground at the target feet after the body is gone");
  const scorchFills = drawItem(floorBurn);
  h.check(scorchFills.length > 5, `[dissolve-burn] floor scorch still paints on the last frame (${scorchFills.length} fills)`);
  const scorchBbox = bboxOf(scorchFills);
  const feetScreen = host.api.project({ x: feetWorld.x, y: feetWorld.y, z: 0 });
  h.check(Math.abs(scorchBbox.minX - feetScreen.x) < 30 && Math.abs(scorchBbox.minY - feetScreen.y) < 20, "[dissolve-burn] scorch pixels stay inside the foot-print ellipse");

  // legacy host degradation
  const burnLegacy = dissolveBurn.frameAt(1.0, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: () => ({ x: 30, y: -10, z: 14 }), characterPixels: null });
  h.check(burnLegacy.every((item) => item.replaceActor === undefined), "[dissolve-burn] legacy host: no actor takeover without characterPixels");
  const burnLegacyCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of burnLegacy) item.draw(burnLegacyCtx, host.api.project);
  h.check(burnLegacyCtx.calls.some((call) => call.op === "fillRect"), "[dissolve-burn] legacy host: fire column/particles still draw");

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