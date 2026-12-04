// Grow line D — R group acceptance suite: frozen + petrified + hit-flash + glitch (C4/C6 body encasement &
// pixel-takeover cases).
//
//   node "work/oblique/samples/test/grow-d-r.test.mjs"        (from the worktree root)
//
// Everything is driven through the *real* gallery scene host (`./scene-support.mjs` → `../../scene/index.mjs`):
// projection, depth sorting, the actor-relative ±1 slots, replaceActor, the characterPixels capability, the
// 320x180 design frame and the plan validation. The side-view originals are played through runtime/player.js
// under ./dom-stub.mjs.
//
// Generic contract per sample (BATCH1-CONTRACT.md §10.2 / GROW-D-BRIEF §2): interface fields, 4-7 keyframes,
// deterministic frames, jump-to-time (forward/reverse), seed sensitivity, 8-direction renderability, integer design
// pixels, one-shot tail cleanup / loop seam across two further periods, real scene-host plan, single-frame cost
// < 40 ms and the reference-player smoke test.
//
// Case-specific checks (each able to detect a bug specific to that sample):
//   frozen
//     * exactly one replaceActor("target") owns the sprite slot and the scene host marks it replaced;
//     * the takeover body is the host characterPixels snapshot (same coordinates), and the scene-facing mirror is
//       exact: west-facing body pixels are the pixel-exact mirror of east-facing ones (2 distinct sets over the 8
//       directions, matching the host spriteFacing mirror table);
//     * the cold-aura back item (-1) and the front ice-rim item (+1) sandwich the target depth slot in every frame;
//     * strict loop periodicity: the effect trace is identical at t, t+2, t+4 for several phases, and the committed
//       body pose is the loop-local snapshot (statue does not breathe across the seam);
//     * the frost ferns creep inward from the outline: rim frost exists before core frost, coverage/deepest band
//       grow with the loop phase; six icicles hang under body bottom edges and one droplet demonstrably falls.
//   petrified
//     * the takeover flips exactly at CREEP (0.95 s): no replaceActor before, exactly one after, and the host frame
//       shows the original sprite colours at 0.2 s but none at 1.2 s (stone covered the body);
//     * the stone front climbs monotonically up the live body before CREEP (count grows, top edge moves up);
//     * the stone really is the grey ramp (channel spread) and the cracks are gated by CRACK (0 -> growing) with
//       the white pre-shatter frame;
//     * the shatter is real world geometry: >=12 tumbling chunk world items with their own ground points and z
//       arcs, all landed/resting on the floor by 3.3 s; grit/dust items exist;
//     * one-shot cleanup: takeover still hides the actor at 2.5/3.2/3.79 s, content at 3.799 s, [] at 3.8/5.3 s;
//       legacy host (no characterPixels) has no takeover and still draws.
//   hit-flash
//     * the takeover exists only on the flash frames (0..0.36 s) and the host frame is the untouched original
//       sprite again at 0.42 s;
//     * the white beat paints every body pixel near-white, the red beat paints the red ramp, and the cool beat
//       provably cools back toward the original colours (mean per-pixel distance shrinks monotonically);
//     * the blow point and the seven comic hit lines are anchored on the target chest, on the caster's side
//       (== the world x sign of the caster-vs-target feet anchors);
//     * the last frame before 0.5 s still paints the ember tail.
//   glitch
//     * the takeover is present in every frame of the loop (upstream actorAlpha = 0);
//     * rows really are sliced: burst rows carrying a tear are painted at snapshot x + dx (>2 px for the strong
//       bursts), untorn rows keep their x, and the tear table changes with the seed;
//     * the RGB split ghosts are painted on the body (red left / cyan right of the body columns), calm frames have
//       none, and the interlace/roll/poster repertoire all occur somewhere in the loop;
//     * strict loop periodicity across three periods (effect trace hash) and a scan bar that sweeps twice per loop
//       with resets at 1.2 s and at the seam.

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
import { spriteFacing } from "../../scene/index.mjs";
import * as frozen from "../fx/frozen.mjs";
import * as petrified from "../fx/petrified.mjs";
import * as hitFlash from "../fx/hit-flash.mjs";
import * as glitch from "../fx/glitch.mjs";

export const title = "grow line D — R group: frozen + petrified + hit-flash + glitch";

const SAMPLES = Object.freeze([frozen, petrified, hitFlash, glitch]);
const EXPECTED = Object.freeze({
  frozen: { uid: "pixelfx:status/frozen", duration: 2, loop: true },
  petrified: { uid: "pixelfx:status/petrified", duration: 3.8, loop: false },
  "hit-flash": { uid: "pixelfx:impacts/hit-flash", duration: 0.5, loop: false },
  glitch: { uid: "pixelfx:scifi/glitch", duration: 2.4, loop: true },
});
const EAST = Object.freeze({ x: 1, y: 0 });
const host = createSceneHost();
const project = host.api.project;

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

const lumaOf = (hex) => {
  if (!hex) return 0;
  const n = Number.parseInt(String(hex).slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};
const rgbOf = (hex) => {
  const n = Number.parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const channelDistance = (a, b) => {
  const A = rgbOf(a);
  const B = rgbOf(b);
  return Math.abs(A[0] - B[0]) + Math.abs(A[1] - B[1]) + Math.abs(A[2] - B[2]);
};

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
  for (const item of plan.items.all) item.draw(ctx, project);
  return hashCalls(ctx.calls);
}

/** Effect-only trace with fills/pixels (non-empty assertions). */
function effectTrace(sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, ...options });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, fills, hash: hashCalls(ctx.calls) };
}

const colorAt = (frame, x, y) => pixelAt(frame, x, y)?.color ?? null;
const actorEntry = (plan) => plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === "target") ?? null;
const replaceItems = (plan) => plan.items.all.filter((item) => item.replaceActor === "target");

function drawItems(items) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of items) item.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Capture the live host ctx for a sample (one warm-up render), then hand it to the debug hooks. */
function capabilityOf(sample) {
  const warm = probing(sample);
  host.render(warm.probe, Math.max(0.01, sample.duration * 0.2), { seed: sample.defaultSeed });
  const ctx = warm.ctx();
  if (!ctx || typeof ctx.characterPixels !== "function") throw new Error(`[${sample.id}] host did not inject characterPixels`);
  return { ctx, capability: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor };
}

export async function run(h) {
  /* ==============================================================================================
   * Generic contract floor (all four R samples)
   * ============================================================================================ */
  h.section("grow-D R group: shared interface / determinism / 8 directions / lifecycle / perf");
  host.setFacing(EAST);
  for (const sample of SAMPLES) {
    const id = sample.id;
    const expected = EXPECTED[id];
    h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id (${sample.id})`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空（${sample.name}）`);
    h.check(sample.referenceEffectId === expected.uid, `[${id}] referenceEffectId == upstream ${expected.uid}`);
    h.check(Number.isFinite(sample.duration) && sample.duration === expected.duration, `[${id}] duration == upstream ${expected.duration}s (${sample.duration})`);
    h.check(sample.loop === expected.loop, `[${id}] loop == upstream ${expected.loop}`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed (${sample.defaultSeed})`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] 4-7 keyframes (${sample.keyframes.length})`);
    const keyTimes = sample.keyframes.map((key) => key.t);
    h.check(keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])), `[${id}] keyframes ascending inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug telemetry`);
    h.check(typeof sample.description === "string" && sample.description.length > 10, `[${id}] description`);

    // determinism / jump-to-time / seed sensitivity (effect-only traces, so the host's absolute clock does not leak)
    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const baseHashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] same (t, seed, facing) renders the same effect trace`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== baseHashes.get(t)), `[${id}] different seed changes randomised detail`);

    // 8 directions: every facing renders non-empty and the host frame (actor sprite included) differs
    const directionHashes = new Set();
    let allNonEmpty = true;
    for (const direction of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing: direction.facing });
      if (!frame.fills.length) allNonEmpty = false;
      directionHashes.add(frame.hash);
    }
    h.check(allNonEmpty, `[${id}] renders non-empty at all 8 facings`);
    h.check(directionHashes.size >= 6, `[${id}] 8-facing host frames differ (${directionHashes.size}/8) — actor body is included`);
    host.setFacing(EAST);

    const midFrame = host.render(sample, sample.duration * 0.5, { seed: sample.defaultSeed });
    h.check(nonIntegerFills(midFrame).length === 0, `[${id}] every fillRect is on integer design pixels (${nonIntegerFills(midFrame).length} bad)`);

    // lifecycle
    if (sample.loop) {
      const base = sample.duration * 0.31;
      const a = effectHash(sample, base);
      h.check(a === effectHash(sample, base + sample.duration) && a === effectHash(sample, base + 2 * sample.duration), `[${id}] loop seam: effect trace identical at t, t+duration, t+2*duration`);
      const atDuration = sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: EAST, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }), characterPixels: null });
      h.check(atDuration.length > 0, `[${id}] loop returns content at duration (${atDuration.length} items)`);
      let emptyFrames = 0;
      for (let i = 0; i < 60; i += 1) if (!effectTrace(sample, (i / 60) * sample.duration).fills.length) emptyFrames += 1;
      h.check(emptyFrames === 0, `[${id}] no empty effect frame over one period (${emptyFrames} empty)`);
    } else {
      const last = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
      const lastFills = drawItems(last.items.all);
      h.check(last.counts.effectGround + last.counts.effectWorld + last.counts.effectScreen + replaceItems(last).length > 0 && lastFills.length > 0, `[${id}] last frame before duration still has effect content (${lastFills.length} fills)`);
      h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: EAST, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }), characterPixels: null }).length === 0, `[${id}] frameAt(duration) returns []`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed: sample.defaultSeed, facing: EAST, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }), characterPixels: null }).length === 0, `[${id}] frameAt(duration + 1.5) returns [] (cleanup)`);
    }

    // real scene-host plan validity
    const plan = host.plan(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed });
    const issues = [];
    for (const item of plan.items.all) {
      if (typeof item.draw !== "function") issues.push("item without draw");
      if (item.layer === "screen") {
        if (item.groundPoint !== undefined) issues.push("screen item with groundPoint");
        if (item.actor !== undefined || item.relativeOrder !== undefined) issues.push("screen item with actor/relativeOrder");
        if (item.replaceActor !== undefined) issues.push("screen item with replaceActor");
      }
      if (!["ground", "world", "screen"].includes(item.layer)) issues.push(`bad layer ${item.layer}`);
      if (item.replaceActor !== undefined && item.layer !== "world") issues.push("replaceActor outside world layer");
    }
    h.check(issues.length === 0, `[${id}] scene-host plan is valid (${issues.length} issues)`);
    h.check(plan.counts.ordered > 0, `[${id}] scene host orders the frame`);

    // performance
    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }

  /* ==============================================================================================
   * frozen — C4/C6 encasement takeover, mirror, ±1 sandwich, seam, frost ferns, icicles
   * ============================================================================================ */
  h.section("frozen — C6 body-pixel ice shell + C4 front/back split (pixelfx:status/frozen)");
  {
    const { capability, resolveAnchor } = capabilityOf(frozen);
    const bodyAt = (t, facing = EAST) => frozen.debug.bodyPixelsAt(t, { characterPixels: capability, seed: frozen.defaultSeed, facing });

    // 1) exactly one takeover item, actor slot replaced
    const plans = [host.plan(frozen, 0.3, { seed: frozen.defaultSeed }), host.plan(frozen, 1.1, { seed: frozen.defaultSeed })];
    h.check(
      plans.every((plan) => replaceItems(plan).length === 1 && actorEntry(plan)?.replaced === true),
      "[frozen] exactly one replaceActor(\"target\") item owns the sprite slot and the scene host marks it replaced (loop hides the pawn)",
    );

    // 2) the takeover body is the host snapshot at loop-local SNAPSHOT_T, mirrored exactly with the scene facing
    const snapshotTime = frozen.debug.timeline.snapshotTime;
    const hostSnapshot = capability("target", snapshotTime);
    const eBody = bodyAt(0.2, EAST);
    const eCoords = new Set(eBody.pixels.map((p) => `${p.x},${p.y}`));
    const snapshotCoords = new Set(hostSnapshot.pixels.map((p) => `${p.x},${p.y}`));
    const sameSnapshot = eBody.pixels.length === hostSnapshot.pixels.length && [...snapshotCoords].every((key) => eCoords.has(key));
    const axis = hostSnapshot.bounds.minX + hostSnapshot.bounds.maxX;
    const wBody = bodyAt(0.2, { x: -1, y: 0 });
    const mirrorExpected = new Set(eBody.pixels.map((p) => `${axis - p.x},${p.y},${p.color}`));
    const wSet = new Set(wBody.pixels.map((p) => `${p.x},${p.y},${p.color}`));
    const exactMirror = mirrorExpected.size === wSet.size && [...mirrorExpected].every((key) => wSet.has(key));
    const mirrorSets = new Set();
    for (const direction of EIGHT_DIRECTIONS) {
      const body = bodyAt(0.2, direction.facing);
      const mirror = spriteFacing(direction.facing).mirror;
      mirrorSets.add(`${mirror}|${body.pixels.map((p) => `${p.x},${p.y},${p.color}`).sort().join(";")}`);
    }
    h.check(
      sameSnapshot && exactMirror && mirrorSets.size === 2 && wBody.mirror === true && eBody.mirror === false,
      `[frozen] body takeover == host characterPixels at loop-local SNAPSHOT_T=${snapshotTime}s (${eBody.pixels.length} px) and mirrors exactly with spriteFacing: west == pixel mirror of east, 2 distinct body sets over the 8 directions`,
    );

    // 3) the cold-aura back item (-1) and the ice-rim front item (+1) sandwich the target depth slot every frame
    const sandwich = [0.3, 1.1, 1.9].every((t) => {
      const plan = host.plan(frozen, t, { seed: frozen.defaultSeed });
      const actorIndex = plan.entries.findIndex((entry) => entry.kind === "actor" && entry.actorId === "target");
      const backIndex = plan.entries.findIndex((entry) => entry.id === "frozen-shell-back");
      const frontIndex = plan.entries.findIndex((entry) => entry.id === "frozen-ice-front");
      const back = plan.items.all.find((item) => item.id === "frozen-shell-back");
      const front = plan.items.all.find((item) => item.id === "frozen-ice-front");
      return backIndex >= 0 && frontIndex >= 0 && backIndex < actorIndex && actorIndex < frontIndex && back.relativeOrder === -1 && front.relativeOrder === 1;
    });
    h.check(sandwich, "[frozen] back aura (-1) + front ice rim (+1) sandwich the target depth slot at 0.3/1.1/1.9 s");

    // 4) strict periodicity, committed (non-breathing) pose across the seam
    const seamOk = [0.08, 0.42, 0.93, 1.53].every((base) => {
      const h0 = effectHash(frozen, base);
      return h0 === effectHash(frozen, base + 2) && h0 === effectHash(frozen, base + 4);
    });
    const poseFrozen = JSON.stringify(frozen.debug.bodyPixelsAt(0.37, { characterPixels: capability, seed: frozen.defaultSeed })) === JSON.stringify(frozen.debug.bodyPixelsAt(2.37, { characterPixels: capability, seed: frozen.defaultSeed }));
    h.check(seamOk && poseFrozen && snapshotTime === 0, "[frozen] loop seam exact across 3 periods at 4 phases and the committed statue pose does not breathe (body pixels at t == t+2, SNAPSHOT_T=0)");

    // 5) frost ferns creep inward from the outline (rim before core, coverage grows with the loop phase)
    const cov = (t) => frozen.debug.frostCoverageAt(t, { characterPixels: capability, seed: frozen.defaultSeed });
    const covEarly = cov(0.02);
    const covPeak = cov(0.5);
    h.check(
      covEarly.fernPixels >= 30 &&
        covEarly.reached < covPeak.reached &&
        covEarly.rimFrozen > 0.1 &&
        covPeak.rimFrozen >= covEarly.rimFrozen &&
        covEarly.deepest < covPeak.deepest,
      `[frozen] frost ferns creep in from the outline: ${covEarly.fernPixels} fern px, reached ${covEarly.reached} -> ${covPeak.reached}, rim frost ${(covEarly.rimFrozen * 100).toFixed(0)}% -> ${(covPeak.rimFrozen * 100).toFixed(0)}%, deepest band ${covEarly.deepest} -> ${covPeak.deepest}`,
    );

    // 6) six icicles hang under body bottom edges + a droplet really falls + floor frost at the target feet
    const anchors = frozen.debug.icicleAnchors(0.6, { characterPixels: capability, seed: frozen.defaultSeed });
    const bodyPixels = new Set(bodyAt(0.6).pixels.map((p) => `${p.x},${p.y}`));
    const hangsOk =
      anchors.length === 6 &&
      anchors.every((icicle) => bodyPixels.has(`${icicle.pickX},${icicle.pickY}`) && !bodyPixels.has(`${icicle.pickX},${icicle.baseY}`) && icicle.baseY >= bodyAt(0.6).bounds.minY + 3);
    const dropsA = frozen.debug.iciclesAt(0.9, { characterPixels: capability, seed: frozen.defaultSeed });
    const dropsB = frozen.debug.iciclesAt(0.94, { characterPixels: capability, seed: frozen.defaultSeed });
    let fallingDrop = null;
    for (const first of dropsA) {
      const later = dropsB.find((state) => state.index === first.index);
      if (first.drop && later && later.drop && later.drop.y > first.drop.y + 0.5) fallingDrop = { index: first.index, from: first.drop.y, to: later.drop.y };
    }
    const floorItem = host.plan(frozen, 1.1, { seed: frozen.defaultSeed }).items.all.find((item) => item.id === "frozen-floor");
    const feetAt = resolveAnchor("target", "feet", frozen.debug.phaseTime(1.1));
    const floorAnchored = floorItem && floorItem.groundPoint.x === feetAt.x && floorItem.groundPoint.y === feetAt.y && drawItems([floorItem]).length > 20;
    h.check(
      hangsOk && fallingDrop !== null && floorAnchored,
      `[frozen] 6 icicles hang under body bottom edges; a droplet falls (y ${fallingDrop ? fallingDrop.from.toFixed(1) : "-"} -> ${fallingDrop ? fallingDrop.to.toFixed(1) : "-"}); floor frost anchored at target feet (${floorItem ? floorItem.groundPoint.x : "-"},${floorItem ? floorItem.groundPoint.y : "-"})`,
    );
  }

  /* ==============================================================================================
   * petrified — creep overlay before CRACK, statue takeover, cracks, shatter, one-shot cleanup
   * ============================================================================================ */
  h.section("petrified — C6 stone takeover with CREEP phase flip (pixelfx:status/petrified)");
  {
    const { capability } = capabilityOf(petrified);
    const opt = { characterPixels: capability, seed: petrified.defaultSeed };

    // 1) the phase flip: no takeover before CREEP, exactly one after; original sprite colours visible -> gone
    const before = host.plan(petrified, 0.94, { seed: petrified.defaultSeed });
    const after = host.plan(petrified, 0.96, { seed: petrified.defaultSeed });
    const spriteFrame = host.render(petrified, 0.2, { seed: petrified.defaultSeed });
    const liveEarly = capability("target", 0.2);
    const visibleEarly = liveEarly.pixels.filter((point) => colorAt(spriteFrame, point.x, point.y) === point.color).length;
    const stoneFrame = host.render(petrified, 1.2, { seed: petrified.defaultSeed });
    const committed = petrified.debug.buildStatue(opt);
    const stillOriginal = committed.pixels.filter((point) => colorAt(stoneFrame, point.x, point.y) === point.original).length;
    h.check(
      petrified.debug.takesOverAt(0.94) === false &&
        petrified.debug.takesOverAt(0.96) === true &&
        replaceItems(before).length === 0 &&
        replaceItems(after).length === 1 &&
        actorEntry(after)?.replaced === true &&
        visibleEarly >= 150 &&
        stillOriginal === 0,
      `[petrified] takeover flips at CREEP: no replaceActor at 0.94s, exactly one at 0.96s; host frame shows ${visibleEarly}/${liveEarly.pixels.length} original sprite pixels at 0.2s but ${stillOriginal}/${committed.pixels.length} original colours at 1.2s (stone covered the body)`,
    );

    // 2) the stone front climbs the live body monotonically before CREEP
    const counts = [0.2, 0.3, 0.45, 0.7].map((t) => petrified.debug.creepAt(t, opt));
    const monotone = counts.every((entry, i) => i === 0 || (entry.count > counts[i - 1].count && entry.minY < counts[i - 1].minY));
    h.check(
      monotone && counts[0].count > 0 && counts[3].count > counts[0].count * 3,
      `[petrified] stone front climbs the live sprite before CREEP: counts ${counts.map((entry) => entry.count).join(" -> ")} px, top edge ${counts.map((entry) => entry.minY).join(" -> ")}`,
    );

    // 3) the stone really is the grey ramp (low channel spread)
    const statue = petrified.debug.statueStateAt(1.2, opt);
    const grey = statue.pixels.filter((point) => petrified.debug.greyness(point.stone) <= 30).length;
    const creepGrey = petrified.debug.creepAt(0.7, opt);
    const creepGreyCount = creepGrey.pixels.filter((point) => petrified.debug.greyness(point.color) <= 30).length;
    h.check(
      statue.pixels.length > 150 && grey / statue.pixels.length >= 0.95 && creepGreyCount >= creepGrey.pixels.length * 0.85,
      `[petrified] stone colours are the grey ramp: statue ${grey}/${statue.pixels.length} px with channel spread <= 30, creep overlay ${creepGreyCount}/${creepGrey.pixels.length} grey`,
    );

    // 4) cracks gated by CRACK, growing, white pre-shatter frame
    const c0 = petrified.debug.statueStateAt(1.7, opt).crackCount;
    const c1 = petrified.debug.statueStateAt(1.85, opt).crackCount;
    const c2 = petrified.debug.statueStateAt(2.1, opt).crackCount;
    const preFlash = petrified.debug.statueStateAt(2.19, opt);
    h.check(
      c0 === 0 && c1 > 0 && c2 > c1 && preFlash.white === true && preFlash.shake !== 0,
      `[petrified] cracks gated by CRACK: ${c0} -> ${c1} -> ${c2} crack points (1.7/1.85/2.1s); white pre-shatter frame at 2.19s (shake ${preFlash.shake})`,
    );

    // 5) the shatter is real world geometry: chunk world items with ground points + z arcs, all resting by 3.3s
    const burstPlan = host.plan(petrified, 2.32, { seed: petrified.defaultSeed });
    const chunkItems = burstPlan.items.all.filter((item) => typeof item.id === "string" && item.id.startsWith("petrified-chunk-"));
    const chunksEarly = petrified.debug.chunksAt(2.32, opt);
    const chunksLate = petrified.debug.chunksAt(3.3, opt);
    const maxZ = Math.max(0, ...chunksEarly.map((state) => state.z));
    const allRest = chunksLate.length > 0 && chunksLate.every((state) => state.rest && state.z <= 0.6);
    const burstExtras = burstPlan.items.all.filter((item) => item.id === "petrified-grit" || item.id === "petrified-dust").length;
    h.check(
      chunkItems.length >= 12 &&
        chunkItems.every((item) => Number.isFinite(item.groundPoint?.x) && Number.isFinite(item.groundPoint?.y)) &&
        maxZ > 8 &&
        allRest &&
        burstExtras === 2,
      `[petrified] shatter is world geometry: ${chunkItems.length} chunk world items with own ground points, peak z ${maxZ.toFixed(1)}; ${chunksLate.length} chunks rest on the floor by 3.3s (z<=0.6); grit+dust items ${burstExtras}/2`,
    );

    // 6) one-shot cleanup + the takeover keeps hiding the actor + legacy host fallback
    const hiding = [2.5, 3.2, 3.79].every((t) => {
      const plan = host.plan(petrified, t, { seed: petrified.defaultSeed });
      return replaceItems(plan).length === 1 && actorEntry(plan)?.replaced === true;
    });
    const tail = host.render(petrified, 3.799, { seed: petrified.defaultSeed });
    const emptyFallback = { seed: 1, facing: EAST, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }), characterPixels: null };
    const legacy = petrified.frameAt(1.5, emptyFallback);
    const legacyFills = drawItems(legacy);
    h.check(
      hiding &&
        tail.fills.length > 0 &&
        petrified.frameAt(3.8, emptyFallback).length === 0 &&
        petrified.frameAt(5.3, emptyFallback).length === 0 &&
        legacy.every((item) => item.replaceActor === undefined) &&
        legacyFills.length > 0,
      `[petrified] one-shot cleanup: replaceActor still hides the actor at 2.5/3.2/3.79s, ${tail.fills.length} tail fills at 3.799s, [] at 3.8/5.3s; legacy host (no characterPixels) has no takeover and still draws (${legacyFills.length} fills)`,
    );
  }

  /* ==============================================================================================
   * hit-flash — flash-frame-only takeover, white/red/cool colour beats, restore, blow geometry
   * ============================================================================================ */
  h.section("hit-flash — C6 body-pixel flash only on the flash frames (pixelfx:impacts/hit-flash)");
  {
    const { capability, resolveAnchor } = capabilityOf(hitFlash);
    const opt = { characterPixels: capability, seed: hitFlash.defaultSeed, resolveAnchor };

    // 1) takeover only during the 0..0.36 s flash window; host sprite restored after it
    const flashing = [0.01, 0.09, 0.2].every((t) => {
      const plan = host.plan(hitFlash, t, { seed: hitFlash.defaultSeed });
      return replaceItems(plan).length === 1 && actorEntry(plan)?.replaced === true;
    });
    const restoredPlans = [0.37, 0.42, 0.49].every((t) => {
      const plan = host.plan(hitFlash, t, { seed: hitFlash.defaultSeed });
      return replaceItems(plan).length === 0 && actorEntry(plan)?.replaced === false;
    });
    h.check(
      flashing && restoredPlans && hitFlash.debug.takesOverAt(0.35) === true && hitFlash.debug.takesOverAt(0.36) === false,
      "[hit-flash] replaceActor exists only on the flash frames (0.01/0.09/0.2s) and the host draws the original sprite again at 0.37/0.42/0.49s",
    );

    // 2) white beat: every body pixel painted near-white
    const whitePaint = hitFlash.debug.bodyPaintAt(0.01, opt);
    const whiteColors = whitePaint.pixels.map((point) => point.color);
    const whiteOk = whiteColors.length > 150 && whiteColors.every((color) => color && lumaOf(color) >= 0.9);
    h.check(
      whiteOk,
      `[hit-flash] white beat paints every body pixel near-white (${whiteColors.filter((color) => lumaOf(color) >= 0.9).length}/${whiteColors.length} px luma >= 0.9 at t=0.01s)`,
    );

    // 3) red beat: the red ramp (r channel dominates), with a distinct outline colour
    const redPaint = hitFlash.debug.bodyPaintAt(0.09, opt);
    const redColors = redPaint.pixels.map((point) => point.color);
    const redDominant = redColors.filter((color) => {
      const [r, g, b] = rgbOf(color);
      return r > 1.4 * g && r > 1.35 * b;
    }).length;
    const redDistinct = new Set(redColors).size;
    h.check(
      redColors.length > 150 && redDominant === redColors.length && redDistinct >= 3 && redPaint.outline.every((point) => point.color === "#ff5a50"),
      `[hit-flash] red beat flushes the body to the red ramp (${redDominant}/${redColors.length} red-dominant, ${redDistinct} distinct colours) with the #ff5a50 outline (${redPaint.outline.length} outline px)`,
    );

    // 4) cool beat provably cools back toward the original colours (mean channel distance shrinks)
    const meanDistance = (t) => {
      const paint = hitFlash.debug.bodyPaintAt(t, opt);
      const rows = paint.pixels.filter((point) => point.color);
      return rows.reduce((sum, point) => sum + channelDistance(point.color, point.original), 0) / Math.max(1, rows.length);
    };
    const d16 = meanDistance(0.16);
    const d20 = meanDistance(0.2);
    const d30 = meanDistance(0.3);
    const d35 = meanDistance(0.35);
    h.check(
      d16 > d20 && d20 > d30 && d30 > d35 && d16 > 50 && d35 < 15,
      `[hit-flash] cooling mixed colours move back toward the sprite colours: mean channel distance ${d16.toFixed(1)} (0.16s) > ${d20.toFixed(1)} (0.2s) > ${d30.toFixed(1)} (0.3s) > ${d35.toFixed(1)} (0.35s)`,
    );

    // 5) after the flash the host frame is the untouched original sprite again
    const restoredFrame = host.render(hitFlash, 0.42, { seed: hitFlash.defaultSeed });
    const live = capability("target", 0.42);
    const matches = live.pixels.filter((point) => colorAt(restoredFrame, point.x, point.y) === point.color).length;
    h.check(
      matches >= live.pixels.length * 0.92,
      `[hit-flash] host frame at 0.42s is the untouched original sprite (${matches}/${live.pixels.length} live sprite pixels keep their own colour)`,
    );

    // 6) the blow point + seven comic hit lines are anchored on the target chest from the caster's side
    const blow = hitFlash.debug.blowAt(0.05, opt);
    const lines = hitFlash.debug.hitLinesAt(0.06, opt);
    const anchorTarget = resolveAnchor("target", "feet", hitFlash.debug.timeline.snapshotTime);
    const anchorCaster = resolveAnchor("caster", "feet", hitFlash.debug.timeline.snapshotTime);
    const expectedSide = anchorCaster.x < anchorTarget.x ? -1 : 1;
    const blowExact = blow.blow.x === blow.chest.x + blow.side * 12 && blow.blow.y === blow.chest.y - 5;
    const innerRadii = lines.map((line) => Math.hypot(line.inner.x - blow.chest.x, line.inner.y - blow.chest.y));
    const angles = lines.map((line) => Math.atan2(line.outer.y - blow.chest.y, line.outer.x - blow.chest.x)).sort((a, b) => a - b);
    const angularSpan = angles.length ? angles[angles.length - 1] - angles[0] : 0;
    h.check(
      blow.side === expectedSide &&
        blowExact &&
        lines.length === 7 &&
        innerRadii.every((radius) => radius >= 5 && radius <= 20) &&
        angularSpan > 2.0,
      `[hit-flash] blow point == chest + side*12,-5 (side ${blow.side}, caster x ${anchorCaster.x} < target x ${anchorTarget.x}); ${lines.length} comic lines, inner radius ${Math.min(...innerRadii).toFixed(1)}..${Math.max(...innerRadii).toFixed(1)} px, angular span ${angularSpan.toFixed(2)} rad`,
    );
  }

  /* ==============================================================================================
   * glitch — always-on C6 row slicing, RGB split, loop seam, corruption repertoire
   * ============================================================================================== */
  h.section("glitch — C6 per-row bitmap corruption (pixelfx:scifi/glitch)");
  {
    const { capability } = capabilityOf(glitch);
    const opt = { characterPixels: capability, seed: glitch.defaultSeed };

    // 1) the takeover is present in every frame (upstream actorAlpha = 0)
    const always = [0, 0.5, 1.2, 2.39].every((t) => {
      const plan = host.plan(glitch, t, { seed: glitch.defaultSeed });
      return replaceItems(plan).length === 1 && actorEntry(plan)?.replaced === true;
    });
    h.check(always, "[glitch] exactly one replaceActor(\"target\") item in every frame (upstream actorAlpha = 0)");

    // 2) row slicing: strong bursts displace whole rows by > 2 px, and the tear table changes with the seed
    let burstTime = null;
    let burstState = null;
    for (let i = 0; i < 480 && burstTime === null; i += 1) {
      const t = (i / 480) * glitch.duration;
      const state = glitch.debug.stateFor(t, opt);
      if (state.burst && state.tears.some((tear) => Math.abs(tear.dx) > 2)) {
        burstTime = t;
        burstState = state;
      }
    }
    const otherSeed = glitch.debug.stateFor(burstTime ?? 0, { ...opt, seed: glitch.defaultSeed + 13 });
    const tearSignature = (state) => state.tears.map((tear) => `${tear.y0}:${tear.h}:${tear.dx}`).join("|");
    h.check(
      burstTime !== null &&
        burstState.tears.length >= 1 &&
        burstState.tears.some((tear) => Math.abs(tear.dx) > 2) &&
        tearSignature(otherSeed) !== tearSignature(burstState),
      `[glitch] burst at ${burstTime?.toFixed(3)}s slices ${burstState?.tears.length} rows (max |dx| ${Math.max(...(burstState?.tears ?? [{ dx: 0 }]).map((tear) => Math.abs(tear.dx)))}) and the tear table changes with the seed (${tearSignature(burstState)} vs ${tearSignature(otherSeed)})`,
    );

    // 3) the painted body really is the sliced body: torn rows at x+dx, untorn rows at x; interlace drops rows
    const sliced = glitch.debug.bodySlicesAt(burstTime ?? 0, opt);
    const sliceOk = sliced.pixels.every((point) => (point.tear ? point.drawX === point.x + point.tear.dx : point.drawX === point.x));
    const tearFrame = host.render(glitch, burstTime ?? 0, { seed: glitch.defaultSeed });
    const tornPaint = sliced.pixels.filter((point) => point.tear && !point.skipped);
    const paintedAtSlice = tornPaint.filter((point) => colorAt(tearFrame, point.drawX, point.drawY) !== null).length;
    const interlaceFrameTime = (() => {
      for (let i = 0; i < 480; i += 1) {
        const t = (i / 480) * glitch.duration;
        if (glitch.debug.stateFor(t, opt).interlace) return t;
      }
      return null;
    })();
    const interlaceState = interlaceFrameTime === null ? null : glitch.debug.stateFor(interlaceFrameTime, opt);
    h.check(
      sliceOk &&
        tornPaint.length > 10 &&
        paintedAtSlice === tornPaint.length &&
        interlaceState !== null &&
        interlaceState.body.filter((point) => point.skipped).length > 40,
      `[glitch] painted body == sliced body: every torn pixel drawn at snapshot x+dx (${tornPaint.length} px), untorn rows unmoved; interlace frame at ${interlaceFrameTime?.toFixed(3)}s drops ${interlaceState ? interlaceState.body.filter((point) => point.skipped).length : 0} rows`,
    );

    // 4) RGB split ghosts are painted around the body (red left / cyan right), calm frames have none
    const splitState = burstState;
    const splitFrame = host.render(glitch, burstTime ?? 0, { seed: glitch.defaultSeed });
    let ghostRed = 0;
    let ghostCyan = 0;
    for (const point of splitState.body) {
      if (point.skipped) continue;
      if (colorAt(splitFrame, point.drawX - splitState.split, point.drawY) === "#ff2e63") ghostRed += 1;
      if (colorAt(splitFrame, point.drawX + splitState.split, point.drawY) === "#2ef2ff") ghostCyan += 1;
    }
    const calmState = glitch.debug.stateFor(0.2, opt);
    const calmFrame = host.render(glitch, 0.2, { seed: glitch.defaultSeed });
    let calmRed = 0;
    for (const point of calmState.body) if (colorAt(calmFrame, point.x, point.y) === "#ff2e63") calmRed += 1;
    h.check(
      splitState.split !== 0 &&
        ghostRed >= 25 &&
        ghostCyan >= 25 &&
        calmState.split === 0 &&
        calmState.tears.length === 0 &&
        calmRed === 0,
      `[glitch] RGB split ghosts at the burst (split ${splitState.split}: ${ghostRed} red / ${ghostCyan} cyan body columns) and none in the calm frame (split 0, ${calmRed} stray red px)`,
    );

    // 5) strict loop periodicity across three periods + every driven frame non-empty
    const seamOk = [0.13, 0.77, 1.31, 1.9].every((base) => {
      const h0 = effectHash(glitch, base);
      return h0 === effectHash(glitch, base + glitch.duration) && h0 === effectHash(glitch, base + 2 * glitch.duration);
    });
    let emptyDriven = 0;
    for (let i = 0; i < 120; i += 1) if (!effectTrace(glitch, (i / 120) * glitch.duration).fills.length) emptyDriven += 1;
    h.check(
      seamOk && emptyDriven === 0 && glitch.frameAt(glitch.duration, { seed: glitch.defaultSeed, facing: EAST, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }), characterPixels: null }).length > 0,
      `[glitch] loop seam exact at t, t+2.4, t+4.8 for 4 phases; ${120 - emptyDriven}/120 driven frames non-empty; content at duration`,
    );

    // 6) corruption repertoire + the scan bar sweeps twice per loop with resets at 1.2 s and at the seam
    const flags = glitch.debug.repertoire(glitch.defaultSeed, { characterPixels: capability });
    const bar = (t) => glitch.debug.stateFor(t, opt).bar;
    const sweeps = bar(0.05) < bar(0.6) && bar(1.25) < bar(1.8) && bar(1.19) > bar(1.21) && bar(2.39) > bar(0.05);
    h.check(
      flags.split > 0 && flags.interlace > 0 && flags.roll > 0 && flags.poster > 0 && flags.torn > 0 && flags.burst >= 20 && flags.calm >= 30 && sweeps,
      `[glitch] corruption repertoire over one loop: split ${flags.split}, interlace ${flags.interlace}, roll ${flags.roll}, poster ${flags.poster}, torn ${flags.torn}, burst ${flags.burst}, calm ${flags.calm}; scan bar sweeps twice (resets at 1.2s and the seam)`,
    );
  }

  /* ==============================================================================================
   * side-view original reference players
   * ============================================================================================ */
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
      const counts = new Map();
      let painted = 0;
      if (image) {
        for (let i = 0; i < image.data.length; i += 4) {
          const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let mode = 0;
        for (const count of counts.values()) mode = Math.max(mode, count);
        painted = image.width * image.height - mode;
      }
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
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed})`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href) {
  await main();
}