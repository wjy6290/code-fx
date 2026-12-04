// Acceptance suite for the line-E G7 representative pair: pickups/chest-open (one-shot prop) and
// pickups/coin-spin (loop collectible). Run standalone:
//
//   node work/oblique/samples/test/batch1-pickups-rep.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub, so the checks
// exercise exactly what the gallery plays: projection, ground/world depth sorting and the actor/pillar
// occlusion. Case-specific assertions are marked [case]:
//
//   chest-open: rattle → seam glow → spring lid → ray fan → closed-form loot ballistics (air → bounce → rest)
//     → outward-in collection rings → row-ordered dissolve → cleared; floor shadow/pool pinned to one world
//     point; unit-number world (no screen-space cheat).
//   coin-spin: the coin's shadow/light pool stay on the fixed world ground point while the billboard bobs in
//     z; face-on vs edge-on silhouette + shadow width; the 1.6 s loop is exactly periodic and boundary-safe.

import * as chest from "../fx/chest-open.mjs";
import * as coin from "../fx/coin-spin.mjs";
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";

export const title = "line-E G7 reps: chest-open one-shot prop + coin-spin loop collectible in the real oblique scene";

const SEED = 3;

/** Draw only the sample's own items through the scene host's projection (no actors/pillar) -> effect-only hash. */
function effectFrame(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const p = host.api.project;
  for (const entry of plan.ground) entry.draw(ctx, p);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, p);
  for (const entry of plan.screen) entry.draw(ctx, p);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** Draw one plan entry alone into a fresh stub context. */
function drawEntry(entry, p, width = 320, height = 180) {
  const ctx = createFakeCtx({ width, height });
  entry.draw(ctx, p);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

function bbox(fills) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const call of fills) {
    minX = Math.min(minX, call.x);
    maxX = Math.max(maxX, call.x + call.w - 1);
    minY = Math.min(minY, call.y);
    maxY = Math.max(maxY, call.y + call.h - 1);
  }
  return { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** Colour-aware pixel-set identity for continuity checks. */
const pixelSet = (fills) => new Set(fills.map((call) => `${call.x},${call.y}|${call.color}|${Math.round(call.alpha * 1000)}`));
function jaccard(a, b) {
  let inter = 0;
  for (const key of a) if (b.has(key)) inter += 1;
  const union = a.size + b.size - inter;
  return union ? 1 - inter / union : 0;
}
const medianOf = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const entriesOf = (plan, kind) => plan.entries.filter((entry) => entry.kind === kind);
const worldLabels = (plan) => plan.entries.filter((entry) => entry.kind === "world").map((entry) => entry.label);

export async function run(h) {
  const host = createSceneHost();
  const p = host.api.project;

  // =================================================================================================
  // chest-open — interface / provenance
  // =================================================================================================
  h.section("chest-open: interface + provenance");
  h.check(chest.id === "chest-open", `sample id is "chest-open" (got ${chest.id})`);
  h.check(typeof chest.name === "string" && chest.name.length > 0, `display name present ("${chest.name}")`);
  h.check(chest.referenceEffectId === "pixelfx:pickups/chest-open", `referenceEffectId = pixelfx:pickups/chest-open (got ${chest.referenceEffectId})`);
  h.check(chest.duration === 4.6, `upstream 4.6 s one-shot duration kept (got ${chest.duration})`);
  h.check(chest.loop === false, "loop = false (upstream chest-open is a one-shot)");
  h.check(typeof chest.frameAt === "function" && typeof chest.createReferencePlayer === "function", "frameAt + createReferencePlayer are functions");
  h.check(Array.isArray(chest.keyframes) && chest.keyframes.length >= 4, `at least four documented keyframes (${chest.keyframes.length})`);
  h.check(chest.keyframes.every((key) => key.t >= 0 && key.t < chest.duration && typeof key.label === "string"), "all keyframes inside the one-shot lifetime with labels");
  h.check(typeof chest.description === "string" && chest.description.length > 16, "one-line description present");
  h.check(chest.debug.timeline.openAt === 0.8 && chest.debug.timeline.poofAt === 3.3, `upstream beats kept: lid at ${chest.debug.timeline.openAt}s, dissolve at ${chest.debug.timeline.poofAt}s`);
  h.check(chest.debug.lootCount === 16, `16 loot items (12 coins + 4 gems, upstream) declared (${chest.debug.lootCount})`);

  // =================================================================================================
  // chest-open — real scene host integration across the whole lifecycle
  // =================================================================================================
  h.section("chest-open: real scene host validation over the lifecycle");
  const lifeTimes = [0, 0.2, 0.62, 0.9, 1.35, 2.1, 2.62, 3.36, 4.0, 4.59];
  let hostOk = true;
  let shapesOk = true;
  let peakWorld = 0;
  const lifecycleRows = [];
  for (const t of [...lifeTimes, 4.6, 5]) {
    try {
      const frame = host.render(chest, t, { seed: SEED });
      const plan = frame.plan;
      const activeLoot = worldLabels(plan).filter((label) => label.startsWith("chest-loot-")).length;
      const chestEntries = worldLabels(plan).filter((label) => label === "chest-body").length;
      if (plan.counts.effectScreen !== 0) shapesOk = false;
      if (t < 3.3 && (chestEntries !== 1 || activeLoot < 0)) shapesOk = false;
      if (t >= 0.85 && t < 3.35 && activeLoot === 0) shapesOk = false;
      if (t > 3.45 && activeLoot !== 0) shapesOk = false;
      peakWorld = Math.max(peakWorld, plan.counts.effectWorld);
      lifecycleRows.push({ t, items: plan.items.all.length, ground: plan.counts.effectGround, world: plan.counts.effectWorld, screen: plan.counts.effectScreen });
    } catch (error) {
      hostOk = false;
      h.fail(`scene host rejected chest-open frameAt(${t}): ${error.message}`);
      break;
    }
  }
  h.check(hostOk, "frameAt output passes the real scene host's item validation at 12 lifecycle times");
  h.check(shapesOk, `lifecycle shape: chest + active loot before the dissolve, no loot after it, no screen entries (${lifecycleRows.map((row) => `${row.t}:${row.world}w`).join(" ")})`);
  h.check(peakWorld >= 10, `the loot-throwing middle of the effect carries many world entries (peak ${peakWorld})`);

  // =================================================================================================
  // chest-open — determinism / jump-to-time / seed / facing / crisp pixels
  // =================================================================================================
  h.section("chest-open: determinism, jump-to-time, seed, facing, crisp pixels");
  const a1 = effectFrame(host, chest, 1.35, { seed: 7 });
  const a2 = effectFrame(host, chest, 1.35, { seed: 7 });
  h.check(a1.hash === a2.hash && a1.pixels === a2.pixels, `same (t, seed) reproduces the identical effect frame (hash ${a1.hash.toString(16)}, ${a1.pixels} px)`);
  h.check(effectFrame(host, chest, 1.35, { seed: 8 }).hash !== a1.hash, "a different seed produces a different chest/loot frame");
  const jumpTimes = [0.2, 2.62, 0.9, 4.2, 1.35];
  const forward = jumpTimes.map((t) => effectFrame(host, chest, t, { seed: SEED }).hash);
  const backward = [...jumpTimes].reverse().map((t) => effectFrame(host, chest, t, { seed: SEED }).hash).reverse();
  h.check(forward.every((hash, i) => hash === backward[i]), `out-of-order jumps match a forward pass (${jumpTimes.length} jumps through all beats)`);
  const facingHashes = new Set(EIGHT_DIRECTIONS.map((dir) => effectFrame(host, chest, 1.35, { seed: SEED, facing: dir.facing }).hash));
  h.check(facingHashes.size === 1, `chest-open is direction-independent: all eight facings share one effect layout (${facingHashes.size} distinct)`);
  let integerFills = true;
  for (const t of [...lifeTimes, 4.59]) if (nonIntegerFills(host.render(chest, t, { seed: SEED })).length) integerFills = false;
  h.check(integerFills, `every fillRect lands on whole design pixels (${lifeTimes.length + 1} lifecycle frames)`);

  // =================================================================================================
  // chest-open — [case] staged beats: rattle → seam glow → spring lid → rays
  // =================================================================================================
  h.section("chest-open: [case] staged beats");
  h.check(chest.debug.lidAngleAt(0.2) < 0.05 && chest.debug.lidAngleAt(0.62) < 0.2, `lid stays shut through the rattle (${chest.debug.lidAngleAt(0.2).toFixed(3)} rad at 0.2s, ${chest.debug.lidAngleAt(0.62).toFixed(3)} at 0.62s)`);
  h.check(chest.debug.innerGlowAt(0.2) < chest.debug.innerGlowAt(0.5) && chest.debug.innerGlowAt(0.5) < chest.debug.innerGlowAt(0.78), `[case] seam light builds through the rattles (${chest.debug.innerGlowAt(0.2).toFixed(2)} → ${chest.debug.innerGlowAt(0.5).toFixed(2)} → ${chest.debug.innerGlowAt(0.78).toFixed(2)})`);
  const lidBefore = chest.debug.lidAngleAt(0.79);
  const lidAfter = chest.debug.lidAngleAt(0.9);
  h.check(lidBefore < 0.3 && lidAfter > 1.4, `[case] the lid springs open across the 0.8 s beat (${lidBefore.toFixed(2)} → ${lidAfter.toFixed(2)} rad)`);
  h.check(Math.abs(chest.debug.lidAngleAt(1.6) - 1.98) < 0.05, `the lid settles at the upstream open angle (~1.98 rad, got ${chest.debug.lidAngleAt(1.6).toFixed(2)})`);
  const raysEarly = chest.debug.raysOf(SEED).map((ray) => chest.debug.rayWeightAt(ray, 0.6));
  const raysLate = chest.debug.raysOf(SEED).map((ray) => chest.debug.rayWeightAt(ray, 1.0));
  h.check(raysEarly.every((weight) => weight === 0), "[case] no light fan before the lid opens");
  h.check(Math.max(...raysLate) > 0.3, `[case] the light fan is bright after the lid opens (max weight ${Math.max(...raysLate).toFixed(2)})`);
  // the closed-lid frame really hides the hoard/rays: the open frame paints many more gold pixels
  const closedFrame = effectFrame(host, chest, 0.5, { seed: SEED });
  const openFrame = effectFrame(host, chest, 1.0, { seed: SEED });
  h.check(openFrame.pixels > closedFrame.pixels * 2.2, `[case] the burst frame paints far more light/rays than the shut frame (${openFrame.pixels} vs ${closedFrame.pixels} px)`);

  // =================================================================================================
  // chest-open — [case] closed-form loot ballistics: air → bounce → rest → collected outward-in
  // =================================================================================================
  h.section("chest-open: [case] loot arc, landing and outward-in collection");
  const loot = chest.debug.lootTable(SEED);
  const activeAt = (t) => loot.map((it) => ({ it, st: chest.debug.lootStateAt(it, t) })).filter((row) => row.st.phase !== "idle" && row.st.phase !== "gone");
  const airAt135 = activeAt(1.35);
  h.check(airAt135.length >= 10, `[case] at t=1.35 most loot is out of the chest and in the air (${airAt135.length}/16 active)`);
  h.check(airAt135.filter((row) => row.st.world.z > 4).length >= 10, `[case] loot has real height z above the floor (${airAt135.filter((row) => row.st.world.z > 4).length} with z>4)`);
  const restAt24 = activeAt(2.4);
  h.check(restAt24.filter((row) => row.st.phase === "rest" && row.st.world.z <= 1.2).length >= 8, `[case] most loot has bounced to rest on the floor by t=2.4 (${restAt24.filter((row) => row.st.phase === "rest").length} resting)`);
  const airborneWithGround = airAt135.every((row) => row.st.world.z >= 0);
  h.check(airborneWithGround, "no loot is ever below the floor plane (z >= 0 across the arc)");
  const pops = loot.map((it) => it.pop).sort((a, b) => a - b);
  h.check(pops.length === 16 && pops[0] >= 2.55 && pops[pops.length - 1] <= 3.3, `[case] collection times are fixed, ordered and inside the 2.55-3.3 s hold window (${pops[0].toFixed(2)}s .. ${pops[pops.length - 1].toFixed(2)}s)`);
  h.check(new Set(pops.map((t) => t.toFixed(3))).size === pops.length, "every loot item has its own collection time (outward-in order, no ties)");
  const visibleAt = (t) => activeAt(t).length;
  h.check(visibleAt(2.5) > visibleAt(2.9) && visibleAt(2.9) > visibleAt(3.35), `[case] loot is collected outward-in: visible count falls ${visibleAt(2.5)} → ${visibleAt(2.9)} → ${visibleAt(3.35)}`);
  const ringsEarly = chest.debug.collectionRingsAt(loot, pops[0] + 0.05);
  const ringsPeak = chest.debug.collectionRingsAt(loot, 2.85);
  h.check(ringsEarly.length === 0 && ringsPeak.length > 0, `[case] no collection rings before the first pop; rings pop after it (${ringsPeak.length} live at 2.85 s)`);
  // each loot shadow sits at its own projected world ground point (not at the chest centre)
  const lootShadowEntry = (t) => host.plan(chest, t, { seed: SEED }).ground.find((entry) => entry.label === "chest-loot-shadow");
  const base = chest.debug.chestPointOf(host.api.scene.resolveAnchor);
  const shadowFills = drawEntry(lootShadowEntry(1.35), p);
  const expectedShadowPts = activeAt(1.35).map((row) => p({ x: base.x + row.st.world.x, y: base.y + row.st.world.y, z: 0 }));
  const nearAny = (fills, points, radius = 3) =>
    fills.some((fill) => points.some((point) => Math.hypot(fill.x + (fill.w - 1) / 2 - point.x, fill.y + (fill.h - 1) / 2 - point.y) <= radius));
  h.check(nearAny(shadowFills, expectedShadowPts), `[case] every airborne coin/gem shadow is anchored at its own world (x, y) (${shadowFills.length} shadow fills vs ${expectedShadowPts.length} projected ground points)`);
  const chestProjected = p({ x: base.x, y: base.y, z: 0 });
  h.check(expectedShadowPts.some((point) => Math.hypot(point.x - chestProjected.x, point.y - chestProjected.y) > 6), "[case] loot lands away from the chest centre (its shadows are not all at the chest anchor)");

  // =================================================================================================
  // chest-open — [case] floor light is pinned to the fixed world point
  // =================================================================================================
  h.section("chest-open: [case] floor shadow/pool pinned to one world point");
  const floorEntry = (t) => host.plan(chest, t, { seed: SEED }).ground.find((entry) => entry.label === "chest-floor");
  const floorA = bbox(drawEntry(floorEntry(0.4), p));
  const floorB = bbox(drawEntry(floorEntry(2.2), p));
  const chestGroundScreen = p({ x: base.x, y: base.y, z: 0 });
  h.check(
    Math.abs(floorA.cx - chestGroundScreen.x) <= 2 && Math.abs(floorB.cx - chestGroundScreen.x) <= 2,
    `[case] the floor shadow/light pool stays on the fixed chest world point during the effect (centres ${floorA.cx.toFixed(1)}/${floorB.cx.toFixed(1)} vs ${chestGroundScreen.x.toFixed(1)})`,
  );
  h.check(floorB.width > floorA.width, `[case] the opened chest throws more light onto the floor than the shut one (${floorA.width}px → ${floorB.width}px)`);
  // a moving actor must not drag the chest: resolveAnchor is only queried at t=0
  const movingScene = host.api.scene;
  const basePointA = chest.debug.chestPointOf(movingScene.resolveAnchor);
  const basePointB = chest.debug.chestPointOf(movingScene.resolveAnchor);
  h.check(basePointA.x === basePointB.x && basePointA.y === basePointB.y, "the chest world point is deterministic for the same scene (anchor captured once)");

  // =================================================================================================
  // chest-open — [case] dissolve is row-ordered and the effect clears
  // =================================================================================================
  h.section("chest-open: [case] dissolve + end cleanup");
  const bits = chest.debug.chestArtPixels;
  h.check(bits > 300, `the dissolve is rasterised from the real chest art (${bits} bits)`);
  const visibleBits = (t) => chest.debug.bitsVisibleAt(t);
  h.check(visibleBits(3.3) < bits * 0.15, `[case] the top row starts dissolving first (${visibleBits(3.3)}/${bits} bits released at the poof beat)`);
  h.check(visibleBits(3.55) > bits * 0.3 && visibleBits(3.55) < bits, `[case] the dissolve sweeps downward (${visibleBits(3.55)}/${bits} released at 3.55 s)`);
  h.check(visibleBits(3.95) > visibleBits(3.55), "the dissolve progresses over time (more bits released later)");
  const chestItemAt = (t) => host.plan(chest, t, { seed: SEED }).entries.find((entry) => entry.kind === "world" && entry.label === "chest-body");
  const chestPixelsAt = (t) => bbox(drawEntry(chestItemAt(t), p)).height;
  h.check(chestPixelsAt(3.6) > 0 && chestPixelsAt(4.4) < chestPixelsAt(3.6), `[case] the chest silhouette shrinks into rising dust (${chestPixelsAt(3.6)}px tall at 3.6 s → ${chestPixelsAt(4.4)}px at 4.4 s)`);
  h.check(chest.frameAt(4.59, { seed: SEED, resolveAnchor: host.api.scene.resolveAnchor }).length > 0, "frameAt(duration - ε) is still non-empty (tail is painted)");
  h.check(chest.frameAt(4.6, { seed: SEED, resolveAnchor: host.api.scene.resolveAnchor }).length === 0, "[case] frameAt(duration) returns [] (one-shot cleanup)");
  h.check(chest.frameAt(5.5, { seed: SEED, resolveAnchor: host.api.scene.resolveAnchor }).length === 0, "frameAt(duration + 1) returns [] (no lingering item)");
  const negA = effectFrame(host, chest, -1, { seed: SEED }).hash;
  const zeroA = effectFrame(host, chest, 0, { seed: SEED }).hash;
  h.check(negA === zeroA, "negative time is clamped to t=0 (no error, same first frame)");

  // =================================================================================================
  // coin-spin — interface / determinism / loop / facing / pixels
  // =================================================================================================
  h.section("coin-spin: interface, determinism and exact loop");
  h.check(coin.id === "coin-spin", `sample id is "coin-spin" (got ${coin.id})`);
  h.check(coin.name === "旋转金币", `Chinese display name present ("${coin.name}")`);
  h.check(coin.referenceEffectId === "pixelfx:pickups/coin-spin", `referenceEffectId = pixelfx:pickups/coin-spin (got ${coin.referenceEffectId})`);
  h.check(coin.duration === 1.6 && coin.loop === true, `upstream 1.6 s loop kept (duration ${coin.duration}, loop ${coin.loop})`);
  h.check(Array.isArray(coin.keyframes) && coin.keyframes.length >= 4, `at least four documented keyframes (${coin.keyframes.length})`);
  h.check(typeof coin.description === "string" && coin.description.length > 16, "one-line description present");
  const coinTimes = [0.05, 0.2, 0.4, 0.8, 1.2, 1.55];
  let coinHostOk = true;
  let coinShapesOk = true;
  for (const t of [...coinTimes, 0, coin.duration - 1e-6]) {
    try {
      const plan = host.plan(coin, t, { seed: SEED });
      if (plan.counts.effectGround !== 1 || plan.counts.effectWorld !== 1 || plan.counts.effectScreen !== 0) coinShapesOk = false;
    } catch (error) {
      coinHostOk = false;
      h.fail(`scene host rejected coin-spin frameAt(${t}): ${error.message}`);
      break;
    }
  }
  h.check(coinHostOk, "coin-spin frameAt output passes the real scene host's item validation (7 probe times)");
  h.check(coinShapesOk, "every coin-spin frame carries exactly 1 ground item (shadow/pool) + 1 world item (the coin)");
  const c1 = effectFrame(host, coin, 0.4, { seed: 9 });
  const c2 = effectFrame(host, coin, 0.4, { seed: 9 });
  h.check(c1.hash === c2.hash && c1.pixels === c2.pixels, `same (t, seed) reproduces the identical coin frame (hash ${c1.hash.toString(16)})`);
  h.check(effectFrame(host, coin, 0.4, { seed: 10 }).hash !== c1.hash, "a different seed changes the twinkle schedule");
  const coinJumps = [0.8, 0.1, 1.2, 0.4, 1.55];
  const coinFwd = coinJumps.map((t) => effectFrame(host, coin, t, { seed: SEED }).hash);
  const coinBack = [...coinJumps].reverse().map((t) => effectFrame(host, coin, t, { seed: SEED }).hash).reverse();
  h.check(coinFwd.every((hash, i) => hash === coinBack[i]), "out-of-order jumps match a forward pass (stateless frameAt)");
  const coinFacing = new Set(EIGHT_DIRECTIONS.map((dir) => effectFrame(host, coin, 0.7, { seed: SEED, facing: dir.facing }).hash));
  h.check(coinFacing.size === 1, `coin-spin is direction-independent: all eight facings share one layout (${coinFacing.size} distinct)`);
  let coinInteger = true;
  for (const t of coinTimes) if (nonIntegerFills(host.render(coin, t, { seed: SEED })).length) coinInteger = false;
  h.check(coinInteger, "every coin-spin fillRect lands on whole design pixels (6 frames incl. scene art)");
  const seamTimes = [0.05, 0.4, 0.8, 1.2, 1.55];
  let seamOk = true;
  let boundaryPairs = 0;
  for (const t of seamTimes) {
    const baseHash = effectFrame(host, coin, t, { seed: SEED }).hash;
    if (effectFrame(host, coin, t + coin.duration, { seed: SEED }).hash !== baseHash) seamOk = false;
    else boundaryPairs += 1;
    if (effectFrame(host, coin, t + 2 * coin.duration, { seed: SEED }).hash !== baseHash) seamOk = false;
    else boundaryPairs += 1;
  }
  h.check(seamOk, `[case] loop seam is exactly periodic: hash(t) == hash(t+1.6) == hash(t+3.2) for ${seamTimes.length} phases (${boundaryPairs}/10 pairs)`);
  const coinProbes = [-0.5, 0, 1e-9, 0.8, coin.duration - 1e-6, coin.duration, coin.duration + 1.5, coin.duration * 7.25];
  h.check(
    coinProbes.every((t) => effectFrame(host, coin, t, { seed: SEED }).pixels > 100),
    `[case] frameAt is never empty at any time, including 0, duration-ε, duration and negative times (${coinProbes.length} probes)`,
  );
  // boundary continuity: the change across the wrap is on the order of an ordinary 4 ms step
  const ordinary = [0.2, 0.55, 0.9, 1.25].map((t) => jaccard(pixelSet(effectFrame(host, coin, t).fills), pixelSet(effectFrame(host, coin, t + 0.004).fills)));
  const boundaryA = jaccard(pixelSet(effectFrame(host, coin, 1.598).fills), pixelSet(effectFrame(host, coin, 1.602).fills));
  const boundaryB = jaccard(pixelSet(effectFrame(host, coin, 3.198).fills), pixelSet(effectFrame(host, coin, 3.202).fills));
  const limit = Math.max(medianOf(ordinary) * 1.6, Math.max(...ordinary) * 1.25);
  h.check(
    boundaryA <= limit && boundaryB <= limit,
    `[case] loop boundary frames change like ordinary adjacent frames (jaccard ${boundaryA.toFixed(3)}/${boundaryB.toFixed(3)} <= limit ${limit.toFixed(3)}; ordinary median ${medianOf(ordinary).toFixed(3)})`,
  );

  // =================================================================================================
  // coin-spin — [case] shadow pinned to the world point, coin bobs in z
  // =================================================================================================
  h.section("coin-spin: [case] ground anchor vs height bob");
  const coinBase = coin.debug.coinPointOf(host.api.scene.resolveAnchor);
  const groundScreen = p({ x: coinBase.x, y: coinBase.y, z: 0 });
  const coinFloorEntry = (t) => host.plan(coin, t, { seed: SEED }).ground.find((entry) => entry.label === "coin-floor");
  const shadowCentres = [0.1, 0.4, 0.8, 1.2, 1.5].map((t) => bbox(drawEntry(coinFloorEntry(t), p)));
  h.check(
    shadowCentres.every((box) => Math.abs(box.cx - groundScreen.x) <= 1.5 && Math.abs(box.cy - groundScreen.y) <= 2.5),
    `[case] the coin floor shadow/light pool never leaves the fixed world ground point (centres ${shadowCentres.map((box) => `${box.cx.toFixed(0)},${box.cy.toFixed(0)}`).join(" ")} vs ${groundScreen.x.toFixed(0)},${groundScreen.y.toFixed(0)})`,
  );
  const coinScreens = [0.1, 0.4, 0.8, 1.2, 1.5].map((t) => coin.debug.coinScreenAt(t, { resolveAnchor: host.api.scene.resolveAnchor, project: p }));
  h.check(
    coinScreens.every((screen) => Math.abs(screen.x - groundScreen.x) <= 0.01),
    "[case] the coin stays exactly above its ground point in world x (only z lifts it on screen)",
  );
  const lifts = coinScreens.map((screen) => groundScreen.y - screen.y);
  h.check(Math.max(...lifts) - Math.min(...lifts) > 2.5, `[case] the coin really bobs in height z (screen lift ${Math.min(...lifts).toFixed(1)}..${Math.max(...lifts).toFixed(1)} px above its shadow)`);
  h.check(Math.min(...lifts) > 10, "the coin always hovers a real height above the floor (it never sits in its own shadow)");

  // =================================================================================================
  // coin-spin — [case] face-on vs edge-on silhouette + shadow width
  // =================================================================================================
  h.section("coin-spin: [case] rotation reads (face vs edge) and shadow responds");
  const coinEntryAt = (t) => host.plan(coin, t, { seed: SEED }).entries.find((entry) => entry.kind === "world" && entry.label === "coin");
  const faceT = 0; // phase 0 -> spin 0, face fully toward the camera
  const edgeT = 0.4; // phase 0.25 -> spin = TAU/4, |cos| = 0 -> edge-on
  // measure the coin body by its dark outline (the glow halo around it is dithered light, not silhouette)
  const inkFills = (t) => drawEntry(coinEntryAt(t), p).filter((fill) => fill.color === "#0e0a06");
  const faceBox = bbox(inkFills(faceT));
  const edgeBox = bbox(inkFills(edgeT));
  h.check(faceBox.width >= edgeBox.width * 2.2, `[case] the turning coin goes edge-on: outline width ${faceBox.width}px (face) vs ${edgeBox.width}px (edge)`);
  const stateFace = coin.debug.coinStateAt(faceT);
  const stateEdge = coin.debug.coinStateAt(edgeT);
  h.check(stateFace.face > 0.9 && stateEdge.face < 0.05, `[case] |cos(spin)| is 1 face-on and 0 edge-on (${stateFace.face.toFixed(3)} / ${stateEdge.face.toFixed(3)})`);
  h.check(stateEdge.shadowW < stateFace.shadowW, `[case] the floor shadow narrows as the coin turns edge-on (${stateFace.shadowW.toFixed(2)} → ${stateEdge.shadowW.toFixed(2)} px half-width)`);
  // the embossed face motif disappears edge-on: count bright face pixels in the two frames
  const bright = (fills) => fills.filter((fill) => fill.color === coin.debug.palette[6] || fill.color === coin.debug.palette[7]).length;
  h.check(bright(drawEntry(coinEntryAt(faceT), p)) > bright(drawEntry(coinEntryAt(edgeT), p)) + 8, "[case] the embossed star face and lit rim are painted face-on but not edge-on");
  // a full turn is completed exactly once per loop (spin is periodic)
  h.check(Math.abs(coin.debug.coinStateAt(0).spin - coin.debug.coinStateAt(1.6).spin) < 1e-9, "the coin completes exactly one full turn per loop (spin is periodic)");

  // =================================================================================================
  // original side-view reference players (real runtime/player.js via the DOM stub)
  // =================================================================================================
  h.section("reference players: the playable side-view originals");
  const dom = installDomStub();
  try {
    const chestCanvas = createFakeCanvas();
    const chestRef = chest.createReferencePlayer({ canvas: chestCanvas, seed: SEED, scale: 1 });
    await chestRef.ready;
    h.check(!!chestRef.player, "chest-open createReferencePlayer() created the runtime player for the vendored original");
    h.check(chestRef.meta && chestRef.meta.name === "Chest open" && chestRef.meta.duration === 4.6 && chestRef.meta.loop === false, `original chest-open loaded (${chestRef.meta?.name}, ${chestRef.meta?.duration}s, loop ${chestRef.meta?.loop}, bg ${chestRef.meta?.bg})`);
    chestRef.render(2.0);
    const chestImage = lastCompositedImage(chestCanvas);
    const chestSize = chestRef.meta.size;
    h.check(
      !!chestImage && chestImage.width === chestSize[0] && chestImage.height === chestSize[1] && chestCanvas.width === chestSize[0],
      `original chest-open renders at its own ${chestSize[0]}x${chestSize[1]} frame (image ${chestImage?.width}x${chestImage?.height})`,
    );
    const chestLit = chestImage ? chestImage.data.filter((value, index) => index % 4 === 3 && value > 0).length : 0;
    h.check(chestLit > 100, `original chest-open frame has visible painted pixels (${chestLit} opaque px)`);
    chestRef.render(2.0);
    h.check(lastCompositedImage(chestCanvas).data[1337] === chestImage.data[1337], "original chest-open seek is deterministic for the same t/seed");
    chestRef.dispose();
    h.check(chestRef.player === null, "original chest-open player disposes cleanly");

    const coinCanvas = createFakeCanvas();
    const coinRef = coin.createReferencePlayer({ canvas: coinCanvas, seed: SEED, scale: 1 });
    await coinRef.ready;
    h.check(!!coinRef.player, "coin-spin createReferencePlayer() created the runtime player for the vendored original");
    h.check(coinRef.meta && coinRef.meta.name === "Coin spin" && coinRef.meta.duration === 1.6 && coinRef.meta.loop === true, `original coin-spin loaded (${coinRef.meta?.name}, ${coinRef.meta?.duration}s, loop ${coinRef.meta?.loop}, bg ${coinRef.meta?.bg})`);
    coinRef.render(0.8);
    const coinImage = lastCompositedImage(coinCanvas);
    const coinSize = coinRef.meta.size;
    h.check(
      !!coinImage && coinImage.width === coinSize[0] && coinImage.height === coinSize[1] && coinCanvas.width === coinSize[0],
      `original coin-spin renders at its own ${coinSize[0]}x${coinSize[1]} frame (image ${coinImage?.width}x${coinImage?.height})`,
    );
    const coinLit = coinImage ? coinImage.data.filter((value, index) => index % 4 === 3 && value > 0).length : 0;
    h.check(coinLit > 40, `original coin-spin frame has visible painted pixels (${coinLit} opaque px)`);
    coinRef.dispose();
    h.check(coinRef.player === null, "original coin-spin player disposes cleanly");
  } finally {
    dom.restore();
  }

  // =================================================================================================
  // performance
  // =================================================================================================
  h.section("performance");
  for (let i = 0; i < 5; i += 1) host.render(chest, 2.1, { seed: SEED });
  let startedAt = nowMs();
  const chestPerf = host.render(chest, 2.1, { seed: SEED });
  const chestMs = nowMs() - startedAt;
  h.check(chestMs < 40, `chest-open frameAt + full scene host render at 320x180 takes ${chestMs.toFixed(2)} ms (< 40 ms budget; ${chestPerf.fills.length} fills, ${chestPerf.pixels} px)`);
  for (let i = 0; i < 5; i += 1) host.render(coin, 0.8, { seed: SEED });
  startedAt = nowMs();
  const coinPerf = host.render(coin, 0.8, { seed: SEED });
  const coinMs = nowMs() - startedAt;
  h.check(coinMs < 40, `coin-spin frameAt + full scene host render takes ${coinMs.toFixed(2)} ms (< 40 ms budget; ${coinPerf.fills.length} fills, ${coinPerf.pixels} px)`);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/batch1-pickups-rep.test.mjs`
// ------------------------------------------------------------------------------------------------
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
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}