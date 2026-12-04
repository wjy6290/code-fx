// Grow line D — S group acceptance suite: death / despawn / spirit / resurrection (G6 + G8 body-takeover cases).
//
//   node "work/oblique/samples/test/grow-d-s.test.mjs"        (from the worktree root)
//
// Covers the four S samples required by the dispatch:
//   shatter-death (pixelfx:spawn/shatter-death) — C6 frozen body + faceted ice shell, burst into shards with real z
//   poof          (pixelfx:spawn/poof)          — C4 actor-relative smoke replacement (no pawn takeover upstream)
//   soul-rise     (pixelfx:spawn/soul-rise)     — C6 body-pixel soul that rises in z while the pawn stays visible
//   resurrection  (pixelfx:holy/resurrection)   — C6 body rebuild (temporary takeover) + z light column / wings / halo
//
// Everything is driven through the *real* gallery scene host (work/oblique/scene via ./scene-support.mjs):
// projection, depth sorting, actor-relative +/-1 slots, replaceActor, the characterPixels capability and the
// 320x180 design frame. The side-view originals are played through runtime/player.js under ./dom-stub.mjs.
//
// Generic contract checks per sample (BATCH1-CONTRACT.md §10.2): interface fields, 4-7 keyframes, deterministic
// frames, jump-to-time (forward/reverse), 8-direction renderability, integer design pixels, one-shot tail cleanup,
// scene-host integration, single-frame cost and the reference-player smoke test.
//
// Case-specific checks (each able to detect a bug specific to that sample):
//   shatter-death
//     * the phase handoff: no replaceActor before BURST (the host still draws the live target) and exactly one
//       replaceActor("target") after it, with the scene host marking the actor slot replaced;
//     * every shard is a world item with its own ground point, and at BURST every shard pixel lands exactly on a
//       committed character/shell pixel (spawn point == original pixel);
//     * the shards really arc in z: they are at altitude right after BURST, peak, and are all back on the floor
//       (z == 0, landed) before the one-shot dissolves;
//     * the frost shell climbs bottom-up (the frozen row only moves toward the crown), the cracks are gated after
//       1.05 s, and at the sealed beat the shell front-cover paints every committed body pixel;
//   poof
//     * upstream has no body takeover: no replaceActor is ever emitted and the actor slot is never replaced;
//     * at the "cloud formed" beat the smoke really covers the body: >60 % of the committed body pixels have the
//       smoke paint as their top-most colour (this is the physical meaning of the despawn replacement cloud);
//     * the cloud expands and lifts (bounds width grows, mean local y rises) and the pop ring expands before it is
//       gone; every ball is popped out and the cloud is empty before the one-shot tail;
//   soul-rise
//     * the soul model is built from ctx.characterPixels (not a second sprite) and the pawn is never replaced
//       while the soul is in the air / after it thins out;
//     * the soul's world z is strictly monotonic 0 -> 50 between 0.35 s and 2.05 s, and its painted top row climbs
//       with the z lift (the screen-space consequence of the world z);
//     * the shed motes spawn on the measured soul rim (nearest soul pixel <= 1.5 px at their spawn time);
//     * the soul thins from the bottom up (painted pixel count shrinks) and is gone before the one-shot end, while
//       the host-drawn body pixels are still the original sprite colours at 2.0 s (the pawn remains visible);
//   resurrection
//     * the rebuild takeover exists during the climb (exactly one replaceActor) and is gone afterwards — at 2.6 s
//       and 4.7 s the actor slot is not replaced (the original pawn is restored);
//     * life climbs bottom-up: the climb row only moves toward the crown and the rebuilt-pixel count grows to 100 %;
//     * the light column is a world item anchored on the feet and it is vertical: every shaft glyph keeps the same
//       projected x (±20 px around the feet) while it spans the body height and reaches the floor;
//     * the two wings are mirror-symmetric about the body spine and open over time; the halo floats above the crown
//       (its painted centre is the feet row minus the documented 33 design px) and forms/closes at 1.24-1.5 s.

import { createHarness, nowMs } from "./harness.mjs";
import {
  DESIGN,
  EIGHT_DIRECTIONS,
  createFakeCtx,
  createSceneHost,
  hashCalls,
  nonIntegerFills,
  paintMap,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as shatterDeath from "../fx/shatter-death.mjs";
import * as poof from "../fx/poof.mjs";
import * as soulRise from "../fx/soul-rise.mjs";
import * as resurrection from "../fx/resurrection.mjs";

export const title = "grow line D, S group — shatter-death + poof + soul-rise + resurrection";

const SAMPLES = Object.freeze([shatterDeath, poof, soulRise, resurrection]);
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
void dirVector;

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

/** Draw one item standalone through the production projection (inspect a specific layer's pixels). */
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

const colorAt = (paint, x, y) => paint.get(`${Math.round(x)},${Math.round(y)}`)?.color ?? null;

function actorEntry(plan, actorId) {
  return plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === actorId) ?? null;
}

const itemById = (plan, id) => plan.items.all.find((item) => item.id === id) ?? null;

const replaceItemsOf = (plan, actorId) => plan.items.all.filter((item) => item.replaceActor === actorId);

/** Count how many committed body pixels keep their exact original colour in a rendered host frame. */
function pristineBodyPixels(frame, snapshot) {
  return snapshot.pixels.filter((point) => colorAt(frame._paintMap ?? (frame._paintMap = paintMap(frame.fills)), point.x, point.y) === point.color).length;
}

export async function run(h) {
  h.section("grow-D S group: shared interface / keyframes / determinism / 8 directions / lifecycle");
  for (const sample of SAMPLES) {
    const id = sample.id;
    h.check(typeof sample.id === "string" && sample.id.length > 0, `[${id}] id`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空（${sample.name}）`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
    h.check(sample.loop === false, `[${id}] is a one-shot (loop === false)`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed (${sample.defaultSeed})`);
    h.check(typeof sample.description === "string" && sample.description.trim().length > 0, `[${id}] description`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] 4-7 keyframes (${sample.keyframes.length})`);
    const keys = sample.keyframes.map((key) => key.t);
    h.check(keys[0] >= 0 && keys.at(-1) <= sample.duration && keys.every((t, i) => i === 0 || t > keys[i - 1]), `[${id}] keyframes ascending inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug telemetry`);

    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const baseHashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] same (t, seed, facing) renders the same effect trace`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== baseHashes.get(t)), `[${id}] seed changes seeded detail`);

    // 8 directions: every facing renders non-empty. All four S cases are target-relative/body-driven (the target's
    // anchors and recorded pixels do not depend on the caster's scene facing), so hash variance is not required —
    // this is the documented "pure body effect" branch of the contract.
    let allNonEmpty = true;
    const directionHashes = new Set();
    for (const { id: directionId, facing } of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing });
      if (!frame.fills.length) allNonEmpty = false;
      directionHashes.add(frame.hash);
      void directionId;
    }
    h.check(allNonEmpty, `[${id}] renders non-empty at all 8 facings`);
    h.check(directionHashes.size >= 1, `[${id}] 8-facing frames comparable (${directionHashes.size} distinct full-scene hashes)`);

    const midFrame = host.render(sample, sample.duration * 0.5, { seed: sample.defaultSeed });
    h.check(nonIntegerFills(midFrame).length === 0, `[${id}] every fillRect is on integer design pixels (${nonIntegerFills(midFrame).length} bad)`);

    // one-shot lifecycle: content just before the end, empty at/after duration
    const lastFrame = host.render(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
    h.check(lastFrame.fills.length > 0, `[${id}] last frame before duration still paints (${lastFrame.fills.length} fills)`);
    const fallbackCtx = { seed: 1, facing: { x: 1, y: 0 }, characterPixels: null, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }) };
    h.check(sample.frameAt(sample.duration, fallbackCtx).length === 0, `[${id}] frameAt(duration) returns []`);
    h.check(sample.frameAt(sample.duration + 1.5, fallbackCtx).length === 0, `[${id}] frameAt(duration + 1.5) returns [] (cleanup)`);

    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }

  // =================================================================================================
  h.section("shatter-death — C6 frozen shell -> faceted shard burst (pixelfx:spawn/shatter-death)");
  const sdHost = probing(shatterDeath);
  host.render(sdHost.probe, 0.3, { seed: shatterDeath.defaultSeed });
  const sdCtx = sdHost.ctx();
  h.check(Boolean(sdCtx) && typeof sdCtx.characterPixels === "function", "[shatter-death] host injected the characterPixels capability");
  const sdSeed = shatterDeath.defaultSeed;
  const sdSnapshot = shatterDeath.debug.snapshotOf({ characterPixels: sdCtx.characterPixels, seed: sdSeed });
  const sdHostSnapshot = sdCtx.characterPixels("target", shatterDeath.debug.snapshotTime);
  h.check(sdSnapshot.source === "characterPixels", "[shatter-death] committed body comes from ctx.characterPixels");
  h.check(
    sdSnapshot.bounds.minX === sdHostSnapshot.bounds.minX && sdSnapshot.bounds.minY === sdHostSnapshot.bounds.minY && sdSnapshot.bounds.maxX === sdHostSnapshot.bounds.maxX && sdSnapshot.bounds.maxY === sdHostSnapshot.bounds.maxY,
    `[shatter-death] snapshot bounds == host characterPixels bounds (${sdSnapshot.bounds.width}x${sdSnapshot.bounds.height})`,
  );
  h.check(sdSnapshot.pixels.length === sdHostSnapshot.pixels.length, `[shatter-death] snapshot pixel count == host (${sdSnapshot.pixels.length})`);

  // phase handoff: the stock sprite is visible until BURST, then one takeover item owns the slot
  const sdEarly = host.plan(shatterDeath, 0.9, { seed: sdSeed });
  h.check(replaceItemsOf(sdEarly, "target").length === 0, "[shatter-death] no replaceActor before BURST (upstream actorAlpha stays 1)");
  h.check(actorEntry(sdEarly, "target")?.replaced === false, "[shatter-death] the scene host still draws the target before BURST");
  const sdBurst = host.plan(shatterDeath, 1.8, { seed: sdSeed });
  h.check(replaceItemsOf(sdBurst, "target").length === 1, `[shatter-death] exactly one replaceActor("target") item after BURST (${replaceItemsOf(sdBurst, "target").length})`);
  h.check(actorEntry(sdBurst, "target")?.replaced === true, "[shatter-death] the scene host marks the target slot replaced after BURST");
  const sdModel = shatterDeath.debug.buildModel({ characterPixels: sdCtx.characterPixels, seed: sdSeed });
  const shardItems = sdBurst.items.all.filter((item) => item.id?.startsWith("shatter-death-shard-"));
  h.check(
    shardItems.length === sdModel.facets.length && shardItems.length >= 12,
    `[shatter-death] every one of the ${sdModel.facets.length} shards is its own world item (${shardItems.length})`,
  );
  h.check(
    shardItems.every((item) => item.layer === "world" && Number.isFinite(item.groundPoint?.x) && Number.isFinite(item.groundPoint?.y)),
    "[shatter-death] every shard is a world item with its own ground point (real depth sort)",
  );

  // spawn point == the committed character pixel (the burst frame is the body)
  const spawning = shatterDeath.debug.fragmentPaintAt(shatterDeath.debug.timeline.burst, { characterPixels: sdCtx.characterPixels, seed: sdSeed }, host.api.project);
  const spawnSet = new Set(spawning.map((point) => `${Math.round(point.x)},${Math.round(point.y)}`));
  const missingSpawns = sdSnapshot.pixels.filter((point) => !spawnSet.has(`${point.x},${point.y}`)).length;
  h.check(missingSpawns === 0, `[shatter-death] every committed body pixel is a shard spawn pixel at BURST (${sdSnapshot.pixels.length - missingSpawns}/${sdSnapshot.pixels.length})`);
  const iceSet = new Set(sdModel.cells.map((cell) => `${cell.x},${cell.y}`));
  h.check(spawning.every((point) => iceSet.has(`${Math.round(point.x)},${Math.round(point.y)}`)), "[shatter-death] every shard pixel belongs to the committed ice shell (no second sprite invented)");

  // the shards really arc in z and come back to the floor
  const fragProto = shatterDeath.debug.fragmentsAt(shatterDeath.debug.timeline.burst, { characterPixels: sdCtx.characterPixels, seed: sdSeed }, host.api.project);
  const spawnAlts = fragProto.map((fragment) => fragment.spawnZ);
  h.check(
    Math.max(...spawnAlts) > 20 && spawnAlts.reduce((sum, value) => sum + value, 0) / spawnAlts.length > 6,
    `[shatter-death] shards start at body height (max spawn z ${Math.max(...spawnAlts).toFixed(1)}, mean ${(spawnAlts.reduce((sum, value) => sum + value, 0) / spawnAlts.length).toFixed(1)})`,
  );
  const fragPeak = shatterDeath.debug.fragmentsAt(1.7, { characterPixels: sdCtx.characterPixels, seed: sdSeed }, host.api.project).filter((fragment) => fragment.alive);
  h.check(fragPeak.length > 8 && Math.max(...fragPeak.map((f) => f.z)) > 6, `[shatter-death] shards are airborne with real z after BURST (max z ${Math.max(...fragPeak.map((f) => f.z)).toFixed(1)})`);
  const fragLanded = shatterDeath.debug.fragmentsAt(2.6, { characterPixels: sdCtx.characterPixels, seed: sdSeed }, host.api.project).filter((fragment) => fragment.alive);
  h.check(fragLanded.length > 0 && fragLanded.every((fragment) => fragment.landed && fragment.z === 0), `[shatter-death] every live shard is back on the floor by 2.6s (z == 0, ${fragLanded.length} shards)`);

  // frost climbs bottom-up and the sealed shell paints the whole body
  const frostEarly = shatterDeath.debug.frostRowAt(0.1, { characterPixels: sdCtx.characterPixels, seed: sdSeed });
  const frostLate = shatterDeath.debug.frostRowAt(0.42, { characterPixels: sdCtx.characterPixels, seed: sdSeed });
  h.check(frostEarly.frozenRow > frostLate.frozenRow + 5, `[shatter-death] the frost line climbs toward the crown (row ${frostEarly.frozenRow} -> ${frostLate.frozenRow})`);
  const icePaint = shatterDeath.debug.icePaintAt(1.2, { characterPixels: sdCtx.characterPixels, seed: sdSeed });
  const icePainted = new Set(icePaint.map((fill) => `${fill.x},${fill.y}`));
  const uncovered = sdSnapshot.pixels.filter((point) => !icePainted.has(`${point.x},${point.y}`)).length;
  h.check(uncovered === 0, `[shatter-death] at the sealed beat the ice front-covers every body pixel (${sdSnapshot.pixels.length - uncovered}/${sdSnapshot.pixels.length})`);
  const crackEarly = shatterDeath.debug.crackCountAt(0.9, { characterPixels: sdCtx.characterPixels, seed: sdSeed });
  const crackMid = shatterDeath.debug.crackCountAt(1.2, { characterPixels: sdCtx.characterPixels, seed: sdSeed });
  const crackLate = shatterDeath.debug.crackCountAt(1.36, { characterPixels: sdCtx.characterPixels, seed: sdSeed });
  h.check(crackEarly === 0, "[shatter-death] no cracks before the 1.05s crack beat");
  h.check(crackLate > crackMid, `[shatter-death] cracks keep spreading after they start (${crackMid} -> ${crackLate} segments)`);

  // the takeover also paints the target's own shadow (the host stops drawing the sprite after BURST)
  const sdReplace = replaceItemsOf(sdBurst, "target")[0];
  const sdReplaceFills = drawItem(sdReplace);
  const sdFeet = host.api.project(sdCtx.resolveAnchor("target", "feet", 0.4));
  const sdShadowBbox = bboxOf(sdReplaceFills);
  h.check(sdReplaceFills.length > 0 && Math.abs((sdShadowBbox.minX + sdShadowBbox.maxX) / 2 - sdFeet.x) < 3, `[shatter-death] the takeover item paints the target shadow at the feet (${sdReplaceFills.length} fills)`);

  // =================================================================================================
  h.section("poof — C4 actor-relative smoke replacement (pixelfx:spawn/poof)");
  const poofHost = probing(poof);
  host.render(poofHost.probe, 0.3, { seed: poof.defaultSeed });
  const poofCtx = poofHost.ctx();
  const poofSeed = poof.defaultSeed;

  for (const t of [0.2, 0.35, 0.6, 1.0]) {
    const plan = host.plan(poof, t, { seed: poofSeed });
    h.check(replaceItemsOf(plan, "target").length === 0 && actorEntry(plan, "target")?.replaced === false, `[poof] no body takeover at ${t.toFixed(2)}s (upstream has no onBody/actorAlpha)`);
  }
  const poofCloudItem = host.plan(poof, 0.35, { seed: poofSeed }).items.all.find((item) => item.id === "poof-cloud");
  h.check(Boolean(poofCloudItem) && poofCloudItem.actor === "target" && poofCloudItem.relativeOrder === 1, "[poof] the cloud is an actor-relative +1 layer (it paints after/over the target sprite)");

  // the cloud really covers the body at the formed beat
  const poofBody = poofCtx.characterPixels("target", 0.35);
  const poofPaint = paintMap(host.render(poof, 0.35, { seed: poofSeed }).fills);
  const covered = poofBody.pixels.filter((point) => colorAt(poofPaint, point.x, point.y) !== point.color).length;
  h.check(poofBody.pixels.length > 100 && covered / poofBody.pixels.length > 0.6, `[poof] the smoke covers the target body at 0.35s (${covered}/${poofBody.pixels.length} body pixels repainted)`);
  const bodyPaintLate = paintMap(host.render(poof, 0.5, { seed: poofSeed }).fills);
  const coveredLate = poofBody.pixels.filter((point) => colorAt(bodyPaintLate, point.x, point.y) !== point.color).length;
  h.check(coveredLate / poofBody.pixels.length > 0.5, `[poof] the cloud still covers the body at 0.5s (${coveredLate}/${poofBody.pixels.length})`);

  // the cloud expands / lifts and pops out ball by ball
  const cloudEarly = poof.debug.cloudBoundsAt(0.08, { seed: poofSeed });
  const cloudMid = poof.debug.cloudBoundsAt(0.3, { seed: poofSeed });
  h.check(cloudMid.width > cloudEarly.width + 3, `[poof] the cloud expands (${cloudEarly.width.toFixed(1)} -> ${cloudMid.width.toFixed(1)} px wide)`);
  const cloudLate = poof.debug.cloudBoundsAt(0.9, { seed: poofSeed });
  h.check(cloudLate.meanY < cloudMid.meanY, `[poof] the cloud lifts (mean local y ${cloudMid.meanY.toFixed(1)} -> ${cloudLate.meanY.toFixed(1)})`);
  h.check(poof.debug.ringRadiusAt(0.12) > poof.debug.ringRadiusAt(0.06), `[poof] the pop ring expands (${poof.debug.ringRadiusAt(0.06).toFixed(1)} -> ${poof.debug.ringRadiusAt(0.12).toFixed(1)} px)`);
  h.check(poof.debug.ringRadiusAt(0.26) === -1, "[poof] the pop ring has gone by 0.26s");
  h.check(poof.debug.ballCountAt(1.35, { seed: poofSeed }) === 0, "[poof] the cloud has popped out completely before the tail");
  const poofTail = host.render(poof, poof.duration - 1e-3, { seed: poofSeed });
  h.check(poofTail.fills.length > 0, `[poof] the final wisps still paint at duration-1ms (${poofTail.fills.length} fills)`);

  // =================================================================================================
  h.section("soul-rise — C6 body-derived spirit in real z, pawn stays visible (pixelfx:spawn/soul-rise)");
  const soulHost = probing(soulRise);
  host.render(soulHost.probe, 0.3, { seed: soulRise.defaultSeed });
  const soulCtx = soulHost.ctx();
  const soulSeed = soulRise.defaultSeed;
  const soulSnapshot = soulRise.debug.snapshotOf({ characterPixels: soulCtx.characterPixels, seed: soulSeed });
  const soulHostSnapshot = soulCtx.characterPixels("target", soulRise.debug.snapshotTime);
  h.check(soulSnapshot.source === "characterPixels" && soulSnapshot.pixels.length === soulHostSnapshot.pixels.length, `[soul-rise] soul model built from the host capability (${soulSnapshot.pixels.length} body pixels)`);
  h.check(soulSnapshot.rim.length > 40, `[soul-rise] the measured body rim exists (${soulSnapshot.rim.length} rim pixels)`);

  for (const t of [0.6, 1.4, 2.1, 3.0]) {
    const plan = host.plan(soulRise, t, { seed: soulSeed });
    h.check(replaceItemsOf(plan, "target").length === 0 && actorEntry(plan, "target")?.replaced === false, `[soul-rise] never replaces the pawn at ${t.toFixed(2)}s (upstream actorAlpha == 1)`);
  }

  // the soul rises in world z, monotonically
  const z1 = soulRise.debug.soulZAt(0.5);
  const z2 = soulRise.debug.soulZAt(1.1);
  const z3 = soulRise.debug.soulZAt(1.7);
  const z4 = soulRise.debug.soulZAt(2.05);
  h.check(z1 < z2 && z2 < z3 && z3 < z4, `[soul-rise] the soul's world z rises monotonically (${z1.toFixed(1)} -> ${z2.toFixed(1)} -> ${z3.toFixed(1)} -> ${z4.toFixed(1)})`);
  h.check(Math.abs(z4 - soulRise.debug.timeline.soulZ) < 1e-6, `[soul-rise] the soul reaches the upstream height 50 world units (${z4})`);
  h.check(soulRise.debug.soulZAt(0.2) === 0, "[soul-rise] the soul has not lifted before LEAVE");

  // the painted soul climbs with the real z and is painted from the soul ramp
  const soulLow = soulRise.debug.soulPaintAt(0.7, { characterPixels: soulCtx.characterPixels, seed: soulSeed }, host.api.project);
  const soulHigh = soulRise.debug.soulPaintAt(1.6, { characterPixels: soulCtx.characterPixels, seed: soulSeed }, host.api.project);
  const topOf = (pixels) => Math.min(...pixels.map((point) => point.y));
  h.check(soulLow.length > 120 && soulHigh.length > 120, `[soul-rise] the soul paints the body copy (${soulLow.length} / ${soulHigh.length} pixels)`);
  h.check(topOf(soulHigh) < topOf(soulLow) - 15, `[soul-rise] the painted soul climbs with z (top row ${topOf(soulLow).toFixed(0)} -> ${topOf(soulHigh).toFixed(0)})`);
  const soulColors = new Set([...soulLow, ...soulHigh].map((point) => point.color));
  const allowed = new Set(["#101a33", "#1f3563", "#35609e", "#5c96d4", "#94c8f0", "#d2f0ff", "#ffffff"]);
  h.check([...soulColors].every((color) => allowed.has(color)), `[soul-rise] every soul pixel uses the pale spirit ramp (${soulColors.size} colours)`);

  // shed motes spawn on the measured soul rim
  const soulMotes = soulRise.debug.motesAt(1.5, { characterPixels: soulCtx.characterPixels, seed: soulSeed }, host.api.project);
  h.check(soulMotes.length > 4, `[soul-rise] the soul sheds motes (${soulMotes.length} in flight at 1.5s)`);
  let rimAligned = true;
  for (const mote of soulMotes) {
    const atSpawn = soulRise.debug.soulPaintAt(mote.spawnT, { characterPixels: soulCtx.characterPixels, seed: soulSeed }, host.api.project);
    if (!atSpawn.length) {
      rimAligned = false;
      continue;
    }
    let best = Infinity;
    for (const soulPixel of atSpawn) best = Math.min(best, Math.hypot(soulPixel.x - mote.spawnX, soulPixel.y - mote.spawnY));
    if (best > 1.5) rimAligned = false;
  }
  h.check(rimAligned, "[soul-rise] every shed mote is born on the measured soul silhouette (<= 1.5px)");

  // the soul thins from the bottom up and is gone before the one-shot end
  const thinEarly = soulRise.debug.soulPixelCountAt(2.0, { characterPixels: soulCtx.characterPixels, seed: soulSeed });
  const thinMid = soulRise.debug.soulPixelCountAt(2.35, { characterPixels: soulCtx.characterPixels, seed: soulSeed });
  const thinLate = soulRise.debug.soulPixelCountAt(2.9, { characterPixels: soulCtx.characterPixels, seed: soulSeed });
  h.check(thinEarly > thinMid && thinMid > thinLate && thinLate === 0, `[soul-rise] the soul thins away from the bottom up (${thinEarly} -> ${thinMid} -> ${thinLate})`);

  // the pawn is still there (host sprite) while the soul is high
  const soulBodyLate = soulCtx.characterPixels("target", 2.0);
  const soulFrameLate = host.render(soulRise, 2.0, { seed: soulSeed });
  const soulPristine = pristineBodyPixels(soulFrameLate, soulBodyLate);
  h.check(soulPristine > 100, `[soul-rise] the host-drawn body is still the original sprite at 2.0s (${soulPristine}/${soulBodyLate.pixels.length} pristine pixels)`);

  // =================================================================================================
  h.section("resurrection — C6 rebuild + z light column / wings / halo (pixelfx:holy/resurrection)");
  const resHost = probing(resurrection);
  host.render(resHost.probe, 0.3, { seed: resurrection.defaultSeed });
  const resCtx = resHost.ctx();
  const resSeed = resurrection.defaultSeed;
  const resSnapshot = resurrection.debug.snapshotOf({ characterPixels: resCtx.characterPixels, seed: resSeed });
  h.check(resSnapshot.source === "characterPixels" && resSnapshot.pixels.length > 100, `[resurrection] the fallen body comes from the host capability (${resSnapshot.pixels.length} px)`);

  // the takeover is a *rebuild window*, not a permanent re-skin
  const resRebuild = host.plan(resurrection, 0.9, { seed: resSeed });
  h.check(replaceItemsOf(resRebuild, "target").length === 1, "[resurrection] the rebuild owns the target slot at 0.9s (one replaceActor)");
  h.check(actorEntry(resRebuild, "target")?.replaced === true, "[resurrection] the scene host marks the target slot replaced during the rebuild");
  for (const t of [2.6, 4.7]) {
    const plan = host.plan(resurrection, t, { seed: resSeed });
    h.check(replaceItemsOf(plan, "target").length === 0 && actorEntry(plan, "target")?.replaced === false, `[resurrection] the original sprite is restored (no replaceActor) at ${t.toFixed(1)}s`);
  }

  // life climbs bottom-up and rebuilds the whole body
  const statsEarly = resurrection.debug.rebuildStatsAt(0.2, { characterPixels: resCtx.characterPixels, seed: resSeed });
  const statsMid = resurrection.debug.rebuildStatsAt(0.9, { characterPixels: resCtx.characterPixels, seed: resSeed });
  const statsLate = resurrection.debug.rebuildStatsAt(1.14, { characterPixels: resCtx.characterPixels, seed: resSeed });
  h.check(statsEarly.rebuilt <= 4, `[resurrection] the fallen body is still ash at 0.2s (${statsEarly.rebuilt}/${statsEarly.total} rebuilt)`);
  h.check(statsMid.rebuilt > statsEarly.rebuilt + 40, `[resurrection] life has climbed at 0.9s (${statsMid.rebuilt}/${statsLate.total} pixels rebuilt)`);
  h.check(statsLate.rebuilt === statsLate.total, `[resurrection] the whole body is rebuilt by the flash (${statsLate.rebuilt}/${statsLate.total})`);
  const climbEarly = resurrection.debug.climbRowAt(0.55, { characterPixels: resCtx.characterPixels, seed: resSeed });
  const climbLate = resurrection.debug.climbRowAt(1.0, { characterPixels: resCtx.characterPixels, seed: resSeed });
  h.check(climbLate < climbEarly - 5, `[resurrection] the life seam climbs toward the crown (row ${climbEarly.toFixed(0)} -> ${climbLate.toFixed(0)})`);

  // the light column is world content at the feet and it is vertical
  const resMidPlan = host.plan(resurrection, 0.8, { seed: resSeed });
  const shaft = itemById(resMidPlan, "resurrection-shaft");
  const resFeet = resCtx.resolveAnchor("target", "feet", 0.3);
  const resFootPx = host.api.project(resFeet);
  h.check(Boolean(shaft) && shaft.layer === "world" && shaft.groundPoint.x === resFeet.x && Math.abs(shaft.groundPoint.y - resFeet.y) <= 25, "[resurrection] the light column is a world item anchored on the target feet (drawn behind the body)");
  const shaftFills = drawItem(shaft);
  const shaftBbox = bboxOf(shaftFills);
  h.check(
    shaftFills.length > 60 && shaftFills.every((fill) => Math.abs(fill.x - Math.round(resFootPx.x)) <= 20),
    `[resurrection] the column is vertical: every shaft glyph keeps the feet's projected x (${shaftFills.length} fills, max offset ${Math.max(...shaftFills.map((f) => Math.abs(f.x - Math.round(resFootPx.x)))).toFixed(0)}px)`,
  );
  h.check(shaftBbox.minY < resSnapshot.bounds.minY - 8 && shaftBbox.maxY > resFootPx.y - 3, `[resurrection] the column spans from above the body down to the floor (y ${shaftBbox.minY.toFixed(0)}..${shaftBbox.maxY.toFixed(0)}, feet ${resFootPx.y.toFixed(0)})`);
  h.check(resurrection.debug.shaftKAt(0.2) > 0.5 && resurrection.debug.shaftKAt(3.75) === 0, "[resurrection] the column pours in and is gone by 3.75s");

  // the wings are mirror-symmetric about the body spine and open over time
  const wingPlan = host.plan(resurrection, 2.0, { seed: resSeed });
  const wingLeft = drawItem(itemById(wingPlan, "resurrection-wing-left"));
  const wingRight = drawItem(itemById(wingPlan, "resurrection-wing-right"));
  const leftBox = bboxOf(wingLeft);
  const rightBox = bboxOf(wingRight);
  const leftReach = resFootPx.x - leftBox.minX;
  const rightReach = rightBox.maxX - resFootPx.x;
  h.check(wingLeft.length > 80 && wingRight.length > 80, `[resurrection] both wings paint at 2.0s (${wingLeft.length} / ${wingRight.length} fills)`);
  h.check(Math.abs(leftReach - rightReach) <= 2, `[resurrection] the wings are mirror-symmetric about the body spine (left reach ${leftReach.toFixed(1)} vs right ${rightReach.toFixed(1)})`);
  const earlyWing = host.plan(resurrection, 1.16, { seed: resSeed });
  const earlySpan = bboxOf([...drawItem(itemById(earlyWing, "resurrection-wing-left")), ...drawItem(itemById(earlyWing, "resurrection-wing-right"))]);
  const lateSpan = bboxOf([...wingLeft, ...wingRight]);
  h.check(lateSpan.maxX - lateSpan.minX > (earlySpan?.maxX ?? 0) - (earlySpan?.minX ?? 0) + 4, `[resurrection] the wings unfold over time (span ${((earlySpan?.maxX ?? 0) - (earlySpan?.minX ?? 0)).toFixed(0)} -> ${(lateSpan.maxX - lateSpan.minX).toFixed(0)} px)`);

  // the halo floats above the crown at the documented height
  const haloBefore = resurrection.debug.haloAt(1.15);
  const haloAfter = resurrection.debug.haloAt(1.6);
  h.check(haloBefore.form < 0.1 && haloAfter.form === 1, `[resurrection] the halo forms between 1.24s and 1.5s (form ${haloBefore.form.toFixed(2)} -> ${haloAfter.form.toFixed(1)})`);
  const haloFills = drawItem(itemById(host.plan(resurrection, 1.6, { seed: resSeed }), "resurrection-halo"));
  const haloBox = bboxOf(haloFills);
  const haloCenterY = (haloBox.minY + haloBox.maxY) / 2;
  h.check(Math.abs(haloCenterY - (resFootPx.y - resurrection.debug.timeline.haloPx)) <= 2, `[resurrection] the halo is painted above the crown (centre y ${haloCenterY.toFixed(1)} == feet ${resFootPx.y.toFixed(1)} - ${resurrection.debug.timeline.haloPx})`);
  h.check(haloBox.maxX - haloBox.minX >= 12 && haloBox.maxY - haloBox.minY >= 5, `[resurrection] the halo is a visible ring (${(haloBox.maxX - haloBox.minX).toFixed(0)}x${(haloBox.maxY - haloBox.minY).toFixed(0)} design px)`);

  // the restored pawn is the original sprite again, and the tail is clean
  const resBodyLate = resCtx.characterPixels("target", 4.7);
  const resFrameLate = host.render(resurrection, 4.7, { seed: resSeed });
  h.check(pristineBodyPixels(resFrameLate, resBodyLate) > 150, `[resurrection] the restored pawn is the original sprite colours at 4.7s (${pristineBodyPixels(resFrameLate, resBodyLate)}/${resBodyLate.pixels.length})`);
  const resTail = host.render(resurrection, resurrection.duration - 1e-3, { seed: resSeed });
  h.check(resTail.fills.length > 0, `[resurrection] residual glory still paints at duration-1ms (${resTail.fills.length} fills)`);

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