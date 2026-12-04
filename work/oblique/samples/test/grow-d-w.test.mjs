// Grow line D — W group acceptance suite: HUD / screen text / loot (G6 + G8).
//
//   node "work/oblique/samples/test/grow-d-w.test.mjs"        (from the worktree root)
//
// Covers the four W-group adaptations required by the dispatch:
//   exclamation (pixelfx:ui/exclamation)      — world-z anchored overhead `!` billboard, always in front
//   crit-number (pixelfx:ui/crit-number)      — screen-space upright crit text on the projected hit point
//   level-up    (pixelfx:ui/level-up)         — composite: world light pillar/rings + body tint + HUD word
//   coin-drop   (pixelfx:spawn/coin-drop)     — world-space coin physics (z arc + bounces + spin + depth sort)
//
// Everything is driven through the *real* gallery scene host (work/oblique/scene via ./scene-support.mjs):
// projection, depth sorting, actor-relative ±1 slots, the characterPixels capability and the 320x180 design frame.
// The side-view originals are played through runtime/player.js under ./dom-stub.mjs.
//
// Generic contract checks per sample (BATCH1-CONTRACT.md §10.2): interface fields, duration == upstream meta,
// 4-7 keyframes, deterministic frames, jump-to-time (forward/reverse), 8-direction renderability, integer design
// pixels, one-shot tail cleanup, scene-host integration, single-frame cost and the reference-player smoke test.
//
// Case-specific checks (each able to detect a bug specific to that sample):
//   exclamation
//     * the mark is a screen-layer billboard drawn after the whole world pass (no world/ground items) and its
//       body pixels are still the top paint over the actor/pillar — "always in front";
//     * the anchor is exactly resolveAnchor("target","hit",t) lifted by HEAD_LIFT world z, projected; the glyph
//       foot lands within 2px of that projected point and the mark hangs above the recorded crown pixels;
//     * the closed-form spring: shoots up (lift < -6px at 0.06s), lands/squashes (sx > 1.4*sy), settles (|lift| <
//       1.5px), wobbles with a sign flip; surprise ticks on the two upstream beats; the pop frame is white;
//     * upright at all 8 facings: the normalized glyph pattern is identical while the anchor is moved by the
//       facing offset (the billboard is never sheared/rotated by the camera), and the mark tracks that anchor.
//   crit-number
//     * screen UI only (no world/ground items), drawn after the world pass; anchored at the fixed HIT_T
//       resolveAnchor("target","hit",0), text centre == projected hit within 1px on the settled beat;
//     * integer pixelText scale only (6 -> 5 -> 4 glyph px, every glyph fill is scale×scale), pop uses integer 5;
//     * 8 facings + a moved anchor keep the normalized glyph pattern identical and the HUD box size constant
//       (upright, projection-independent native HUD size); a 2x artificial projection moves the box but never
//       changes its size;
//     * the starburst is white-hot on the slam and cools to fire; the hard shake is integer and dies to exactly
//       zero by 0.32s (so the settled anchor can be asserted precisely); the CRIT tag appears/gone on its beats;
//       the shine sweeps left -> right; sparks/embers + a fading tail survive until duration-ε.
//   level-up
//     * a real three-layer composite: ground light plate, world pillar behind the target (relativeOrder -1),
//       climbing rings split back/front, a +1 body tint/halo overlay built from ctx.characterPixels, release
//       flare/sparks, rising motes, and screen rays + the HUD word drawn last;
//     * the light pillar bursts up (topZ rises from 0 to TOP), stands, retracts (botZ climbs) and is gone by GONE;
//       the rings climb in z over time; the far half of each ring is ordered before the actor and the near half
//       after it;
//     * the HUD word is integer 3x3 pixel cells, native size 105x15 design px, identical at 8 facings / moved
//       anchors / a scaled fake projection, and anchored to the projected hit point;
//     * the letters drop in one by one with a closed-form bounce (offset crosses 0 at the landing beat), the
//       shine sweeps, and the letters pop away in order until the word is gone;
//     * body tint: before the release there is no overlay; after it, the +1 overlay paints over (nearly) the whole
//       recorded body; legacy host without characterPixels skips the overlay but still renders the pillar + word.
//   coin-drop
//     * seven world-layer coins, each with its own groundPoint; the plan orders them by projected ground y
//       (depth sort), and their gold pixels are not screen UI;
//     * closed-form z flight: every coin peaks > 20 world units, z returns to exactly 0 on the floor, two damped
//       bounces (second peak > 1.5 units) and all coins are resting before the first wink;
//     * spin: an edge-on coin is a <=3px rim, a face-on coin is >=7px wide (|cos(phase)| squash), phase advances;
//     * coins burst from the target's chest height and land in the world; the poof is a growing smoke cluster on
//       the target's feet; the coins wink out in a staggered order with their own flash, and the floor afterglow
//       carries the last frame before duration (cleanup at duration).

import { createHarness, nowMs } from "./harness.mjs";
import { DESIGN, EIGHT_DIRECTIONS, createFakeCtx, createSceneHost, hashCalls, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as exclamation from "../fx/exclamation.mjs";
import * as critNumber from "../fx/crit-number.mjs";
import * as levelUp from "../fx/level-up.mjs";
import * as coinDrop from "../fx/coin-drop.mjs";
import * as upstreamExclamation from "../vendor/pixelfx/src/fx/ui/exclamation.js";
import * as upstreamCritNumber from "../vendor/pixelfx/src/fx/ui/crit-number.js";
import * as upstreamLevelUp from "../vendor/pixelfx/src/fx/ui/level-up.js";
import * as upstreamCoinDrop from "../vendor/pixelfx/src/fx/spawn/coin-drop.js";

export const title = "grow line D W group — exclamation / crit-number / level-up / coin-drop";

const SAMPLES = Object.freeze([exclamation, critNumber, levelUp, coinDrop]);
const UPSTREAM = Object.freeze(new Map([
  [exclamation.id, upstreamExclamation],
  [critNumber.id, upstreamCritNumber],
  [levelUp.id, upstreamLevelUp],
  [coinDrop.id, upstreamCoinDrop],
]));
const host = createSceneHost();
const PROJECT = host.api.project;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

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
  for (const item of plan.items.all) item.draw(ctx, PROJECT);
  return hashCalls(ctx.calls);
}

/** Draw one plan item onto a recording context and return its fillRect trace. */
function drawItem(item, project = PROJECT) {
  if (!item) return [];
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  item.draw(ctx, project);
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
    maxX = Math.max(maxX, fill.x + Math.max(1, fill.w) - 1);
    maxY = Math.max(maxY, fill.y + Math.max(1, fill.h) - 1);
  }
  return fills.length ? { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1 } : null;
};

/** Normalized integer ink signature: translation-independent, colour+offset based. */
function signatureOf(fills) {
  if (!fills.length) return "";
  const box = bboxOf(fills);
  return fills
    .map((fill) => `${fill.x - box.minX},${fill.y - box.minY},${fill.color}`)
    .sort()
    .join("|");
}

const itemOf = (plan, id) => plan.items.all.find((item) => item.id === id) ?? null;
const actorEntry = (plan, actorId) => plan.entries.find((entry) => entry.kind === "actor" && entry.actorId === actorId) ?? null;
const entryIndex = (plan, predicate) => plan.entries.findIndex(predicate);
const screenItem = (plan, id) => plan.screen.find((entry) => entry.id === id) ?? null;
const effectPixels = (image) => {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const count of counts.values()) mode = Math.max(mode, count);
  return image.width * image.height - mode;
};

/** An anchor resolver that shifts the target anchor by a world offset (to prove screen text stays upright). */
function shiftedTargetResolver(offset) {
  return (actorId, hook, time) => {
    const point = host.api.resolveAnchor(actorId, hook, time);
    if (actorId !== "target") return point;
    return { x: point.x + offset.x, y: point.y + offset.y, z: point.z };
  };
}

/** All single-pixel fills of an item (the samples only paint 1x1 pixels for marks/sparks). */
const onePixelFills = (fills) => fills.filter((fill) => fill.w === 1 && fill.h === 1);

export async function run(h) {
  // =================================================================================================
  h.section("W group — shared interface / upstream identity / determinism / 8 directions / integer pixels");
  for (const sample of SAMPLES) {
    const id = sample.id;
    const upstream = UPSTREAM.get(id);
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
    h.check(typeof sample.description === "string" && sample.description.length > 20, `[${id}] description 已写`);
    h.check(upstream.meta.duration === sample.duration && upstream.meta.loop === sample.loop, `[${id}] duration/loop 与上游 meta 一致（${upstream.meta.duration}s / loop=${upstream.meta.loop}）`);

    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const baseHashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] same (t, seed, facing) renders the same effect trace`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] reverse jump-to-time == forward play (no cross-frame state)`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== baseHashes.get(t)), `[${id}] seed changes seeded detail`);

    let allNonEmpty = true;
    for (const direction of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, Math.max(0.05, sample.duration * 0.4), { seed: sample.defaultSeed, facing: direction.facing });
      if (!frame.fills.length) allNonEmpty = false;
    }
    h.check(allNonEmpty, `[${id}] renders non-empty at all 8 facings`);

    let badFills = 0;
    for (const fraction of [0.05, 0.2, 0.4, 0.6, 0.8, 0.99]) {
      const frame = host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
      badFills += nonIntegerFills(frame).length;
    }
    h.check(badFills === 0, `[${id}] every fillRect is on integer design pixels (${badFills} bad across 6 sample times)`);

    const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
    h.check(lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen > 0, `[${id}] last frame before duration still has effect items`);
    const fallbackCtx = { seed: 1, facing: { x: 1, y: 0 }, characterPixels: null, resolveAnchor: () => ({ x: 30, y: -10, z: 13 }) };
    h.check(sample.frameAt(sample.duration, fallbackCtx).length === 0, `[${id}] frameAt(duration) returns []`);
    h.check(sample.frameAt(sample.duration + 1.5, fallbackCtx).length === 0, `[${id}] frameAt(duration + 1.5) returns [] (cleanup)`);
    h.check(sample.frameAt(-1, fallbackCtx).length === sample.frameAt(0, fallbackCtx).length, `[${id}] t < 0 clamps to the first frame`);

    // screen-layer contract (HUD samples): screen items never join the depth sort
    for (const item of host.plan(sample, sample.duration * 0.4, { seed: sample.defaultSeed }).items.all) {
      if (item.layer !== "screen") continue;
      h.check(item.groundPoint === undefined && item.actor === undefined && item.relativeOrder === undefined && item.replaceActor === undefined, `[${id}] screen item ${item.id} 不参与深度排序`);
    }

    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), { seed: sample.defaultSeed });
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] single frame ${perFrame.toFixed(2)}ms < 40ms`);
  }

  // =================================================================================================
  h.section("exclamation — world-z overhead `!` billboard, always in front (pixelfx:ui/exclamation)");
  const excProbe = probing(exclamation);
  host.render(excProbe.probe, 0.3, { seed: exclamation.defaultSeed });
  const excCtx = excProbe.ctx();
  const excOptions = { seed: exclamation.defaultSeed, resolveAnchor: excCtx.resolveAnchor };
  const excPlan = host.plan(exclamation, 0.3, { seed: exclamation.defaultSeed });

  const excItems = excPlan.items.all;
  h.check(excItems.length === 2 && excItems.every((item) => item.layer === "screen"), `[exclamation] the whole effect is 2 screen-layer items (${excItems.map((item) => item.id).join(", ")})`);
  h.check(excPlan.counts.effectScreen === 2 && excPlan.counts.effectWorld === 0 && excPlan.counts.effectGround === 0, "[exclamation] no world/ground items — the billboard is never depth-sorted");
  h.check(excPlan.screenOrder.join(">") === "exclamation-mark>exclamation-burst", `[exclamation] screen pass order mark > burst (${excPlan.screenOrder.join(">")})`);

  // anchor: exact world point resolveAnchor(target,hit) + HEAD_LIFT z, then projected
  const excTime = 0.3;
  const excHit = host.api.resolveAnchor("target", "hit", excTime);
  const excHead = exclamation.debug.headWorldOf(excCtx.resolveAnchor, excTime);
  h.check(excHead.x === excHit.x && excHead.y === excHit.y && excHead.z === excHit.z + exclamation.debug.timeline.headLift, `[exclamation] billboard anchor == target hit anchor + ${exclamation.debug.timeline.headLift} world z`);
  const excAnchorPx = PROJECT(excHead);
  const excState = exclamation.debug.markState(excTime);
  const bang = exclamation.debug.paintBangAt(excTime, excOptions, PROJECT);
  const bangBox = bboxOf(bang.calls);
  const bangCenterX = (bangBox.minX + bangBox.maxX) / 2;
  const bangFootY = bangBox.maxY + 1;
  const expectedFootY = Math.round(excAnchorPx.y + exclamation.debug.timeline.footRest - excState.lift);
  h.check(Math.abs(bangCenterX - Math.round(excAnchorPx.x)) <= 1.5, `[exclamation] glyph horizontally centred on the projected anchor (${bangCenterX.toFixed(1)} vs ${Math.round(excAnchorPx.x)}, ≤1.5px)`);
  h.check(Math.abs(bangFootY - expectedFootY) <= 1, `[exclamation] glyph foot lands on the spring-offset projected point (${bangFootY} vs ${expectedFootY}, ≤1px)`);

  // hangs above the recorded crown pixels
  const excCrown = excCtx.characterPixels("target", excTime).bounds.minY;
  h.check(bangBox.maxY <= excCrown + 2, `[exclamation] mark foot is above the recorded crown (foot ${bangBox.maxY}, crown ${excCrown})`);
  h.check(bangBox.maxY >= excCrown - 10, `[exclamation] mark sits close over the crown, not floating away (foot ${bangBox.maxY}, crown ${excCrown})`);

  // closed-form spring / squash / wobble
  h.check(exclamation.debug.springLift(0.06) < -6, `[exclamation] the mark shoots up (spring lift ${exclamation.debug.springLift(0.06).toFixed(2)}px at 0.06s)`);
  h.check(Math.abs(exclamation.debug.springLift(0.6)) < 1.5, `[exclamation] the spring has settled by 0.6s (${exclamation.debug.springLift(0.6).toFixed(2)}px)`);
  h.check(exclamation.debug.springLift(0.2) > 0.5, `[exclamation] the spring overshoots low on the way back (${exclamation.debug.springLift(0.2).toFixed(2)}px at 0.2s)`);
  const excUp = exclamation.debug.markState(0.03);
  const excLand = exclamation.debug.markState(exclamation.debug.timeline.landT + 0.01);
  h.check(excUp.sy > excUp.sx * 1.3, `[exclamation] the mark is stretched while it shoots up (sx ${excUp.sx.toFixed(2)} / sy ${excUp.sy.toFixed(2)})`);
  h.check(excLand.sq > 0.85 && excLand.sx > 1.2 && excLand.sy < 0.8 && excLand.sx > excLand.sy * 1.4, `[exclamation] the landing beat squashes the mark (sq ${excLand.sq.toFixed(2)}, sx ${excLand.sx.toFixed(2)} > sy ${excLand.sy.toFixed(2)} × 1.4)`);
  h.check(exclamation.debug.markState(0.03).wobble > 0.1 && exclamation.debug.markState(0.15).wobble < -0.05 && Math.abs(exclamation.debug.markState(1.0).wobble) < 0.01, "[exclamation] the wobble starts hard, flips sign and dies away");
  h.check(exclamation.debug.ticksAt(0.1).length === 6 && exclamation.debug.ticksAt(0.6).length === 6 && exclamation.debug.ticksAt(0.9).length === 0, "[exclamation] three surprise ticks flick out on each of the two upstream beats and stop");

  // upright at all 8 facings + tracks a moved anchor
  const excSignatures = [];
  const excAnchorErrors = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const offset = { x: direction.facing.x * 30, y: direction.facing.y * 30 };
    const resolveAnchor = shiftedTargetResolver(offset);
    const options = { seed: exclamation.defaultSeed, resolveAnchor };
    const localBang = exclamation.debug.paintBangAt(0.5, options, PROJECT);
    excSignatures.push(signatureOf(localBang.calls));
    const head = exclamation.debug.headWorldOf(resolveAnchor, 0.5);
    const shifted = PROJECT(head);
    const box = bboxOf(localBang.calls);
    const state = exclamation.debug.markState(0.5);
    const expected = Math.round(shifted.y + exclamation.debug.timeline.footRest - state.lift);
    excAnchorErrors.push(Math.abs(box.maxY + 1 - expected));
  }
  h.check(new Set(excSignatures).size === 1, "[exclamation] the normalized ! glyph pattern is identical at all 8 facings (upright, never sheared)");
  h.check(excAnchorErrors.every((error) => error <= 1), `[exclamation] the mark tracks a moved head anchor within 1px at all 8 facings (max ${Math.max(...excAnchorErrors)}px)`);

  // always in front: the glyph pixels survive as the top paint in the full host frame
  const excFrame = host.render(exclamation, 0.5, { seed: exclamation.defaultSeed });
  const excGlyphs = exclamation.debug.paintBangAt(0.5, { seed: exclamation.defaultSeed, resolveAnchor: host.api.resolveAnchor }, PROJECT).calls;
  const excTopPaint = excGlyphs.filter((fill) => {
    const pixel = pixelAt(excFrame, fill.x, fill.y);
    return pixel && pixel.color === fill.color;
  }).length;
  h.check(excGlyphs.length > 60 && excTopPaint === excGlyphs.length, `[exclamation] all ${excGlyphs.length} mark pixels are the top paint in the host frame (screen layer is drawn after the world pass)`);

  // pop + tail
  const excPop = exclamation.debug.markState(1.12);
  h.check(excPop.popped && excPop.white && excPop.visible, "[exclamation] at 1.12s the mark pops white & stretched");
  h.check(!exclamation.debug.markState(1.2).visible, "[exclamation] the mark is gone after its pop");
  const excTailItems = exclamation.frameAt(exclamation.duration - 1e-3, { seed: exclamation.defaultSeed, resolveAnchor: host.api.resolveAnchor });
  const excTailCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of excTailItems) item.draw(excTailCtx, PROJECT);
  h.check(excTailCtx.calls.filter((call) => call.op === "fillRect").length > 0, `[exclamation] the tail frame still paints (${excTailCtx.calls.filter((call) => call.op === "fillRect").length} fills at duration-ε)`);

  // =================================================================================================
  h.section("crit-number — screen-space upright crit text on the projected hit point (pixelfx:ui/crit-number)");
  const critProbe = probing(critNumber);
  host.render(critProbe.probe, 0.7, { seed: critNumber.defaultSeed });
  const critCtx = critProbe.ctx();
  const critOptions = { seed: critNumber.defaultSeed, resolveAnchor: critCtx.resolveAnchor };
  const critPlan = host.plan(critNumber, 0.7, { seed: critNumber.defaultSeed });
  h.check(critPlan.items.all.every((item) => item.layer === "screen"), "[crit-number] the whole effect is screen UI (no world/ground items)");
  h.check(critPlan.counts.effectScreen === 2 && critPlan.counts.effectWorld === 0 && critPlan.counts.effectGround === 0, "[crit-number] no world/ground items — drawn after the world pass");
  h.check(critPlan.screenOrder.join(">") === "crit-number-burst>crit-number-text", `[crit-number] screen pass order burst > text (${critPlan.screenOrder.join(">")})`);

  // fixed hit anchor
  const critHit = critNumber.debug.hitWorldOf(critOptions);
  const critHostHit = host.api.resolveAnchor("target", "hit", 0);
  h.check(critHit.x === critHostHit.x && critHit.y === critHostHit.y && critHit.z === critHostHit.z, "[crit-number] committed anchor == resolveAnchor(\"target\",\"hit\",hitTime) exactly");
  h.check(critNumber.debug.hitTime === 0, "[crit-number] hitTime is the effect-local hit instant (0s)");
  const critAnchorScreen = PROJECT(critHit);
  const critSettled = critNumber.debug.paintGlyphsAt(0.7, critOptions, PROJECT);
  h.check(Math.abs(critSettled.box.center.x - Math.round(critAnchorScreen.x)) <= 1 && Math.abs(critSettled.box.center.y - Math.round(critAnchorScreen.y)) <= 1, `[crit-number] the settled number centre == projected hit anchor (Δ ${Math.abs(critSettled.box.center.x - Math.round(critAnchorScreen.x)).toFixed(1)}, ${Math.abs(critSettled.box.center.y - Math.round(critAnchorScreen.y)).toFixed(1)}px)`);

  // integer scale only, and the pop uses one more integer step
  const critScales = [0, 0.02, 0.08, 0.2, 0.7, 1.0, 1.1].map((t) => critNumber.debug.stateAt(t).scale);
  h.check(critScales.every((scale) => Number.isInteger(scale) && scale >= 4 && scale <= 6), `[crit-number] glyph scale is always an integer (${[...new Set(critScales)].join("/")})`);
  h.check(critNumber.debug.stateAt(0).scale === 6 && critNumber.debug.stateAt(0.08).scale === 5 && critNumber.debug.stateAt(0.7).scale === 4, "[crit-number] the number slams in at 6 -> 5 -> 4 glyph px");
  const critCells = critSettled.calls;
  h.check(critCells.length > 40 && critCells.every((fill) => fill.w === critSettled.box.scale && fill.h === critSettled.box.scale), `[crit-number] every glyph fill is exactly ${critSettled.box.scale}x${critSettled.box.scale} design px (${critCells.length} cells)`);
  h.check(critSettled.box.height === 5 * critSettled.box.scale && critSettled.box.width === (critNumber.debug.textOf({}).length * 3 + (critNumber.debug.textOf({}).length - 1)) * critSettled.box.scale, `[crit-number] pixelText box ${critSettled.box.width}x${critSettled.box.height} matches the 3x5 integer font layout`);
  h.check(critNumber.debug.stateAt(1.1).scale === 5, "[crit-number] the pop stretches the number one integer step (scale 5)");

  // upright + native HUD size at 8 facings / moved anchors / scaled projection
  const critSignatures = [];
  const critSizes = [];
  const critAnchorErrors = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const offset = { x: direction.facing.x * 34, y: direction.facing.y * 34 };
    const resolveAnchor = shiftedTargetResolver(offset);
    const options = { seed: critNumber.defaultSeed, resolveAnchor };
    const run = critNumber.debug.paintGlyphsAt(0.7, options, PROJECT);
    critSignatures.push(signatureOf(run.calls));
    critSizes.push(`${run.box.width}x${run.box.height}`);
    const shiftedHit = PROJECT(critNumber.debug.hitWorldOf(options));
    critAnchorErrors.push(Math.abs(run.box.center.x - Math.round(shiftedHit.x)));
  }
  h.check(new Set(critSignatures).size === 1, "[crit-number] the normalized glyph pattern is identical at all 8 facings (upright, never turned by the camera)");
  h.check(new Set(critSizes).size === 1, `[crit-number] the HUD text keeps its native size at all 8 facings (${[...new Set(critSizes)].join(", ")})`);
  h.check(critAnchorErrors.every((error) => error <= 1), `[crit-number] the text centre tracks a moved hit anchor within 1px at all 8 facings (max ${Math.max(...critAnchorErrors)}px)`);
  const doubledProjection = (point) => {
    const projected = PROJECT(point);
    return { x: 160 + (projected.x - 160) * 2, y: 112 + (projected.y - 112) * 2 };
  };
  const doubled = critNumber.debug.paintGlyphsAt(0.7, critOptions, doubledProjection);
  h.check(doubled.box.width === critSettled.box.width && doubled.box.height === critSettled.box.height, `[crit-number] a 2x projection moves the text but never scales it (${doubled.box.width}x${doubled.box.height} == ${critSettled.box.width}x${critSettled.box.height})`);
  h.check(Math.abs(doubled.box.center.x - (160 + (critSettled.box.center.x - 160) * 2)) <= 1 && Math.abs(doubled.box.center.y - (112 + (critSettled.box.center.y - 112) * 2)) <= 1, "[crit-number] under the 2x projection the text box follows the projected anchor");

  // starburst heat, shake, tag, shine, tail
  const critSlam = critNumber.debug.paintBurstAt(0.02, critOptions, PROJECT).calls;
  const critCool = critNumber.debug.paintBurstAt(0.35, critOptions, PROJECT).calls;
  const whiteSlam = critSlam.filter((fill) => fill.color === "#ffffff" || fill.color === critNumber.debug.palette[6]).length;
  const fireCool = critCool.filter((fill) => critNumber.debug.palette.slice(2, 6).includes(fill.color)).length;
  h.check(critSlam.length > 200 && whiteSlam / critSlam.length > 0.45, `[crit-number] the starburst is white-hot on the slam (${whiteSlam}/${critSlam.length} white/cream fills)`);
  h.check(critCool.length > 100 && fireCool / critCool.length > 0.55 && critCool.filter((fill) => fill.color === "#ffffff").length / critCool.length < 0.2, `[crit-number] the starburst cools to fire (${fireCool}/${critCool.length} fire-ramp fills at 0.35s)`);
  const critShake = [0.02, 0.05, 0.1, 0.2, 0.5].map((t) => critNumber.debug.shakeAt(t));
  h.check(critShake.every((shake) => Number.isInteger(shake.x) && Number.isInteger(shake.y)), "[crit-number] the whole-pixel shake stays on integer design pixels");
  h.check(Math.max(...critShake.map((shake) => Math.max(Math.abs(shake.x), Math.abs(shake.y)))) > 1 && critShake[4].x === 0 && critShake[4].y === 0, "[crit-number] a hard shake runs on the slam and dies to exactly zero by 0.5s");
  h.check(critNumber.debug.shineProgress(0.4) !== null && critNumber.debug.shineProgress(0.4) < critNumber.debug.shineProgress(0.5) && critNumber.debug.shineProgress(0.5) < critNumber.debug.shineProgress(0.6) && critNumber.debug.shineProgress(0.7) === null, "[crit-number] the shine sweeps left -> right during 0.36-0.62s");
  h.check(critNumber.debug.labelBoxAt(0.05, critOptions) === null && critNumber.debug.labelBoxAt(0.2, critOptions) !== null && critNumber.debug.labelBoxAt(1.0, critOptions) === null, "[crit-number] the CRIT tag stamps in at 0.09s and is gone by 0.98s");
  const critTailItems = critNumber.frameAt(critNumber.duration - 1e-3, critOptions);
  const critTailCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of critTailItems) item.draw(critTailCtx, PROJECT);
  h.check(critTailCtx.calls.filter((call) => call.op === "fillRect").length > 0, `[crit-number] sparks/embers still paint at duration-ε (${critTailCtx.calls.filter((call) => call.op === "fillRect").length} fills)`);

  // =================================================================================================
  h.section("level-up — world pillar/rings + body tint + upright HUD word (pixelfx:ui/level-up)");
  const luProbe = probing(levelUp);
  host.render(luProbe.probe, 0.6, { seed: levelUp.defaultSeed });
  const luCtx = luProbe.ctx();
  const luOptions = { seed: levelUp.defaultSeed, resolveAnchor: luCtx.resolveAnchor, characterPixels: luCtx.characterPixels };
  const luPlan = host.plan(levelUp, 0.6, { seed: levelUp.defaultSeed });
  const luIds = new Set(luPlan.items.all.map((item) => item.id));
  h.check(["level-up-plate", "level-up-pillar", "level-up-rings-back", "level-up-body", "level-up-rings-front", "level-up-motes", "level-up-word"].every((id) => luIds.has(id)), `[level-up] all composite layers exist at 0.6s (${[...luIds].join(", ")})`);
  const luPillarIndex = entryIndex(luPlan, (entry) => entry.id === "level-up-pillar");
  const luRingsBackIndex = entryIndex(luPlan, (entry) => entry.id === "level-up-rings-back");
  const luTargetIndex = entryIndex(luPlan, (entry) => entry.kind === "actor" && entry.actorId === "target");
  const luBodyIndex = entryIndex(luPlan, (entry) => entry.id === "level-up-body");
  const luRingsFrontIndex = entryIndex(luPlan, (entry) => entry.id === "level-up-rings-front");
  h.check(luPillarIndex >= 0 && luRingsBackIndex >= 0 && luTargetIndex >= 0 && luBodyIndex >= 0 && luRingsFrontIndex >= 0, "[level-up] pillar/back rings/target/body/front rings are all in the plan");
  h.check(luPillarIndex < luTargetIndex && luRingsBackIndex < luTargetIndex, `[level-up] the light pillar and the far ring halves are drawn behind the target (${luPillarIndex}/${luRingsBackIndex} < target ${luTargetIndex})`);
  h.check(luBodyIndex > luTargetIndex && luRingsFrontIndex > luTargetIndex, `[level-up] the body tint and the near ring halves are drawn in front of the target (${luBodyIndex}/${luRingsFrontIndex} > target ${luTargetIndex})`);
  h.check(itemOf(luPlan, "level-up-pillar").relativeOrder === -1 && itemOf(luPlan, "level-up-body").relativeOrder === 1, "[level-up] the pillar uses relativeOrder -1 and the body tint +1");
  h.check(itemOf(luPlan, "level-up-plate").layer === "ground" && itemOf(luPlan, "level-up-pillar").layer === "world" && itemOf(luPlan, "level-up-word").layer === "screen", "[level-up] plate=ground / pillar=world / word=screen, and the HUD word is drawn last");

  // pillar lifecycle + rings climbing
  const luRel = levelUp.debug.timeline.release;
  const luRet = levelUp.debug.timeline.retract;
  const luGone = levelUp.debug.timeline.gone;
  h.check(levelUp.debug.pillarAt(luRel - 0.01).alive === false && levelUp.debug.pillarAt(luRel + 0.01).alive === true, "[level-up] the pillar appears exactly on the release beat");
  h.check(levelUp.debug.pillarAt(luRel + 0.02).topZ < levelUp.debug.pillarAt(luRel + 0.2).topZ && levelUp.debug.pillarAt(luRel + 0.2).topZ > levelUp.debug.timeline.pillarTop * 0.9, `[level-up] the pillar bursts up (topZ ${levelUp.debug.pillarAt(luRel + 0.02).topZ.toFixed(1)} -> ${levelUp.debug.pillarAt(luRel + 0.2).topZ.toFixed(1)} world units)`);
  h.check(levelUp.debug.pillarAt(luRet + 0.12).botZ > levelUp.debug.pillarAt(luRet + 0.04).botZ && levelUp.debug.pillarAt(luGone + 0.01).alive === false, "[level-up] the pillar lifts its foot and is gone by GONE");
  const luRingsEarly = levelUp.debug.ringsAt(0.5);
  const luRingsLate = levelUp.debug.ringsAt(0.7);
  const luClimb = luRingsEarly.length > 0 && luRingsEarly.every((ring) => {
    const later = luRingsLate.find((candidate) => Math.abs(candidate.born - ring.born) < 1e-9);
    return later && later.z > ring.z;
  });
  h.check(luClimb, `[level-up] each active ring climbs the pillar in world z over time (${luRingsEarly.map((ring) => ring.z.toFixed(1)).join("/")})`);

  // body tint built from the host capability
  const luSnapshot = luCtx.characterPixels("target", 0.6);
  const luBodyPaint = levelUp.debug.paintBodyAt(0.6, luOptions, PROJECT);
  const luBodyCoords = new Set(luSnapshot.pixels.map((point) => `${point.x},${point.y}`));
  const luCovered = luBodyPaint.calls.filter((fill) => luBodyCoords.has(`${fill.x},${fill.y}`)).length;
  h.check(luBodyPaint.item !== null && luCovered / luSnapshot.pixels.length > 0.9, `[level-up] the +1 body overlay tints ${luCovered}/${luSnapshot.pixels.length} recorded character pixels gold/white`);
  h.check(levelUp.debug.paintBodyAt(0.1, luOptions, PROJECT).item === null, "[level-up] no body overlay before the release (the target is untouched during the gather)");
  const luLegacy = levelUp.frameAt(0.6, { seed: levelUp.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: host.api.resolveAnchor, characterPixels: null });
  h.check(luLegacy.every((item) => item.id !== "level-up-body"), "[level-up] legacy host without characterPixels: no body takeover/overlay item");
  const luLegacyCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of luLegacy) item.draw(luLegacyCtx, PROJECT);
  h.check(luLegacyCtx.calls.filter((call) => call.op === "fillRect").length > 100, "[level-up] legacy host still paints the pillar/rings/motes/HUD word");
  const luLateBody = levelUp.debug.paintBodyAt(2.7, luOptions, PROJECT);
  h.check(luLateBody.item === null, "[level-up] the body tint has faded out by 2.7s");

  // HUD word: integer scale, native size, drop-in bounce, anchor, shine, pop-away
  const luWord = levelUp.debug.paintWordAt(1.2, { seed: levelUp.defaultSeed, resolveAnchor: host.api.resolveAnchor }, PROJECT);
  h.check(luWord.state.lettersOn === 8, `[level-up] all 8 letters of "LEVEL UP!" are on at 1.2s (${luWord.state.lettersOn})`);
  h.check(luWord.box.width === 105 && luWord.box.height === 15 && luWord.state.scale === 3, `[level-up] the HUD word is a native 105x15 design box at integer scale 3 (${luWord.box.width}x${luWord.box.height})`);
  h.check(luWord.calls.length > 100 && luWord.calls.every((fill) => fill.w === 3 && fill.h === 3), `[level-up] every HUD word fill is a 3x3 integer glyph/outline cell (${luWord.calls.length} fills)`);
  const luGlyphColors = new Set([...levelUp.debug.palette.slice(2), "#ffffff"]);
  const luGlyphBox = bboxOf(luWord.calls.filter((fill) => luGlyphColors.has(fill.color)));
  const luExpectedWidth = expectedWordGlyphWidth(levelUp.debug.textOf({}), 3);
  h.check(luGlyphBox.height === 15 && luGlyphBox.width === luExpectedWidth, `[level-up] the painted glyph body spans the whole native HUD word (${luGlyphBox.width}x${luGlyphBox.height}, expected ${luExpectedWidth}x15)`);

  const luOnSeries = [0.5, 0.55, 0.6, 0.7, 0.8, 0.9, 1.02, 1.1].map((t) => levelUp.debug.wordStateAt(t).lettersOn);
  h.check(luOnSeries.every((count, index) => index === 0 || count >= luOnSeries[index - 1]) && luOnSeries[0] === 1 && luOnSeries.at(-1) === 8, `[level-up] the letters drop in one by one (${luOnSeries.join(" -> ")})`);
  const luDrop = levelUp.debug.dropOffset;
  const luDropLand = levelUp.debug.timeline.dropLand;
  h.check(luDrop(0) === -18 && Math.abs(luDrop(luDropLand)) < 0.5, `[level-up] each letter falls from 18px above and reaches its row at the landing beat (${luDrop(luDropLand).toFixed(2)}px)`);
  h.check(luDrop(luDropLand + 0.05) < -0.5 && Math.abs(luDrop(luDropLand + 0.2)) < 0.5, "[level-up] the landing bounces the letter back up and settles");
  const luAnchor = PROJECT(levelUp.debug.hitWorldOf(host.api.resolveAnchor, 1.2));
  const luBox12 = levelUp.debug.wordBoxAt(1.2, { seed: levelUp.defaultSeed, resolveAnchor: host.api.resolveAnchor }, PROJECT);
  h.check(Math.abs(luBox12.center.x - Math.round(luAnchor.x)) <= 1, `[level-up] the word is horizontally centred on the projected hit anchor (Δ ${Math.abs(luBox12.center.x - Math.round(luAnchor.x))}px)`);
  h.check(luBox12.y === Math.round(luAnchor.y) - 30, "[level-up] the word hangs a fixed HUD offset above the projected world anchor");

  const luSignatures = [];
  const luWidths = [];
  const luAnchorErrors = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const offset = { x: direction.facing.x * 38, y: direction.facing.y * 38 };
    const resolveAnchor = shiftedTargetResolver(offset);
    const options = { seed: levelUp.defaultSeed, resolveAnchor };
    const word = levelUp.debug.paintWordAt(1.2, options, PROJECT);
    luSignatures.push(signatureOf(word.calls));
    luWidths.push(`${word.box.width}x${word.box.height}`);
    const shiftedHit = PROJECT(levelUp.debug.hitWorldOf(resolveAnchor, 1.2));
    luAnchorErrors.push(Math.abs(word.box.center.x - Math.round(shiftedHit.x)));
  }
  h.check(new Set(luSignatures).size === 1, "[level-up] the normalized LEVEL UP! pixel pattern is identical at all 8 facings (upright HUD word)");
  h.check(new Set(luWidths).size === 1, `[level-up] the HUD word size never changes with facing (${[...new Set(luWidths)].join(", ")})`);
  h.check(luAnchorErrors.every((error) => error <= 1), `[level-up] the word tracks a moved world anchor within 1px at all 8 facings (max ${Math.max(...luAnchorErrors)}px)`);
  const luDoubled = levelUp.debug.paintWordAt(1.2, { seed: levelUp.defaultSeed, resolveAnchor: host.api.resolveAnchor }, (point) => {
    const projected = PROJECT(point);
    return { x: 160 + (projected.x - 160) * 2, y: 112 + (projected.y - 112) * 2 };
  });
  h.check(luDoubled.box.width === luWord.box.width && luDoubled.box.height === luWord.box.height, `[level-up] a 2x projection moves the HUD word but never scales it (${luDoubled.box.width}x${luDoubled.box.height})`);

  const luShine = [1.2, 1.3, 1.4, 1.5].map((t) => levelUp.debug.wordStateAt(t).shineProgress);
  h.check(luShine[0] === null && luShine.slice(1, 3).every((value, index) => value !== null && value > luShine[index]), `[level-up] a shine sweeps the word left -> right at 1.24s (${luShine.map((value) => (value === null ? "off" : value.toFixed(2))).join(" -> ")})`);

  const luPopping = levelUp.debug.wordStateAt(2.45);
  h.check(luPopping.letters[0].on === false && luPopping.letters[7].on === true && luPopping.lettersOn < 8, `[level-up] the letters pop away from the left one by one (${luPopping.lettersOn}/8 still on at 2.45s)`);
  h.check(levelUp.debug.wordStateAt(2.7).lettersOn === 0, "[level-up] the whole HUD word has popped away by 2.7s");
  const luTailItems = levelUp.frameAt(levelUp.duration - 1e-3, { seed: levelUp.defaultSeed, resolveAnchor: host.api.resolveAnchor, characterPixels: null });
  const luTailCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of luTailItems) item.draw(luTailCtx, PROJECT);
  h.check(luTailCtx.calls.filter((call) => call.op === "fillRect").length > 0, `[level-up] the last frame before duration still paints the fading motes (${luTailCtx.calls.filter((call) => call.op === "fillRect").length} fills)`);

  // =================================================================================================
  h.section("coin-drop — world-space coin arc/bounce/spin + depth sort (pixelfx:spawn/coin-drop)");
  const cdOrigin = coinDrop.debug.originOf(host.api.resolveAnchor);
  const cdOptions = { seed: coinDrop.defaultSeed, resolveAnchor: host.api.resolveAnchor };
  const cdCoins = coinDrop.debug.coinsOf(host.api.resolveAnchor, coinDrop.defaultSeed);
  h.check(cdCoins.length === 7, `[coin-drop] 7 coins are planned (${cdCoins.length})`);
  const cdTargetFeet = host.api.resolveAnchor("target", "feet", 0);
  const cdTargetHit = host.api.resolveAnchor("target", "hit", 0);
  h.check(cdOrigin.ground.x === cdTargetFeet.x && cdOrigin.ground.y === cdTargetFeet.y && cdOrigin.z === cdTargetHit.z, "[coin-drop] the burst origin is the target's feet ground point + hit/chest height");

  const cdPlan = host.plan(coinDrop, 0.6, { seed: coinDrop.defaultSeed });
  const cdCoinItems = cdPlan.items.all.filter((item) => typeof item.id === "string" && item.id.startsWith("coin-drop-coin-"));
  h.check(cdCoinItems.length === 7 && cdCoinItems.every((item) => item.layer === "world" && Number.isFinite(item.groundPoint?.x) && Number.isFinite(item.groundPoint?.y)), `[coin-drop] every coin is its own world item with a ground point (${cdCoinItems.length})`);
  const cdPlanSortYs = cdPlan.entries
    .filter((entry) => entry.kind === "world" && typeof (entry.id ?? entry.label) === "string" && (entry.id ?? entry.label).startsWith("coin-drop-coin-"))
    .map((entry) => entry.sortY);
  h.check(cdPlanSortYs.length === 7 && cdPlanSortYs.every((value, index) => index === 0 || value >= cdPlanSortYs[index - 1]), `[coin-drop] the 7 coins are depth-sorted by projected ground y (${cdPlanSortYs.map((value) => value.toFixed(1)).join(" <= ")})`);
  let cdGroundMatches = true;
  for (const coin of cdCoins) {
    const entry = cdPlan.items.all.find((item) => item.id === `coin-drop-coin-${coin.index}`);
    const state = coinDrop.debug.coinStateAt(coin, cdOrigin, 0.6);
    if (!entry || Math.abs(entry.groundPoint.x - state.ground.x) > 1e-9 || Math.abs(entry.groundPoint.y - state.ground.y) > 1e-9) cdGroundMatches = false;
  }
  h.check(cdGroundMatches, "[coin-drop] every coin item's groundPoint is its current world ground position (real depth item)");
  h.check(cdPlan.items.all.every((item) => item.layer !== "screen"), "[coin-drop] no screen UI — the loot lives in the world (depth-sorted)");

  // z arc + landing + bounces
  let cdPeaks = true;
  let cdLandsZero = true;
  let cdRestsZero = true;
  let cdBounces = 0;
  let cdRestDistinct = new Set();
  for (const coin of cdCoins) {
    const state = (t) => coinDrop.debug.coinStateAt(coin, cdOrigin, t);
    cdPeaks = cdPeaks && coin.peakZ > 20 && Math.abs(state(coin.born + coin.t1 / 2).z - coin.peakZ) < 2;
    cdLandsZero = cdLandsZero && Math.abs(state(coin.firstLand).z) < 0.5 && Math.abs(state(coin.secondLand).z) < 0.5;
    cdRestsZero = cdRestsZero && state(coin.restT + 1e-6).z === 0 && state(coin.restT + 0.2).z === 0;
    const bouncePeak = state(coin.firstLand + coin.t2 / 2).z;
    if (bouncePeak > 1.5) cdBounces += 1;
    cdRestDistinct.add(coin.restT.toFixed(3));
  }
  h.check(cdPeaks, `[coin-drop] every coin flies a real z arc with a peak > 20 world units (peak sample == closed-form peak)`);
  h.check(cdBounces >= 4, `[coin-drop] ${cdBounces}/7 coins visibly bounce off the floor (second arc peak > 1.5 world units)`);
  h.check(cdLandsZero && cdRestsZero, "[coin-drop] the coins touch z≈0 on both floor hits and rest at exactly z=0");
  h.check(cdRestDistinct.size >= 4, `[coin-drop] the coins settle at different times (${cdRestDistinct.size} distinct rest beats)`);
  const cdFirstWink = Math.min(...cdCoins.map((coin) => coin.out));
  h.check(cdCoins.every((coin) => coin.restT < cdFirstWink), `[coin-drop] every coin has settled before the first wink (${cdFirstWink.toFixed(2)}s)`);

  // spin: edge-on rim <=3px wide, face-on >=7px
  const cdSpinCoin = cdCoins[3];
  const cdPhases = [0.2, 0.6, 1.0, 1.4].map((t) => coinDrop.debug.coinStateAt(cdSpinCoin, cdOrigin, t).phase);
  h.check(cdPhases.every((phase, index) => index === 0 || phase !== cdPhases[index - 1]), `[coin-drop] the coin keeps spinning (${cdPhases.map((phase) => phase.toFixed(2)).join(" -> ")})`);
  const cdEdgeT = findTime((t) => {
    const state = coinDrop.debug.coinStateAt(cdSpinCoin, cdOrigin, t);
    return state.started && !state.gone && !state.rest && Math.abs(state.cos) < 0.2;
  }, 0.15, 2.2);
  const cdFaceT = findTime((t) => {
    const state = coinDrop.debug.coinStateAt(cdSpinCoin, cdOrigin, t);
    return state.started && !state.gone && !state.rest && Math.abs(state.cos) > 0.9;
  }, 0.15, 2.2);
  const cdEdgeBox = bboxOf(coinDrop.debug.paintCoinSpriteAt(cdEdgeT, cdSpinCoin.index, cdOptions, PROJECT).calls);
  const cdFaceBox = bboxOf(coinDrop.debug.paintCoinSpriteAt(cdFaceT, cdSpinCoin.index, cdOptions, PROJECT).calls);
  h.check(Boolean(cdEdgeBox) && cdEdgeBox.width <= 3, `[coin-drop] an edge-on coin is a thin rim (${cdEdgeBox?.width}px wide at ${cdEdgeT.toFixed(3)}s)`);
  h.check(Boolean(cdFaceBox) && cdFaceBox.width >= 7, `[coin-drop] a face-on coin is a full round face (${cdFaceBox?.width}px wide at ${cdFaceT.toFixed(3)}s)`);

  // poof at the feet + flight starts at chest height
  const cdPoofPlan = itemOf(cdPlan, "coin-drop-poof");
  h.check(cdPoofPlan.layer === "world" && cdPoofPlan.groundPoint.x === cdTargetFeet.x && cdPoofPlan.groundPoint.y === cdTargetFeet.y, "[coin-drop] the poof is a world item anchored at the target's feet");
  const cdPoofStart = bboxOf(drawItem(itemOf(host.plan(coinDrop, 0.1, { seed: coinDrop.defaultSeed }), "coin-drop-poof")));
  const cdPoofWide = bboxOf(drawItem(itemOf(host.plan(coinDrop, 0.3, { seed: coinDrop.defaultSeed }), "coin-drop-poof")));
  h.check(Boolean(cdPoofStart) && Boolean(cdPoofWide) && cdPoofWide.width > cdPoofStart.width + 4, `[coin-drop] the smoke poof expands (${cdPoofStart?.width}px -> ${cdPoofWide?.width}px)`);
  h.check(drawItem(itemOf(host.plan(coinDrop, 1.2, { seed: coinDrop.defaultSeed }), "coin-drop-poof")).length === 0, "[coin-drop] the smoke poof has cleared by 1.2s");
  let cdSpawnAtChest = true;
  for (const coin of cdCoins) {
    const startZ = coinDrop.debug.coinStateAt(coin, cdOrigin, coin.born).z;
    if (Math.abs(startZ - cdTargetHit.z) > 3) cdSpawnAtChest = false;
  }
  h.check(cdSpawnAtChest, `[coin-drop] every coin is born at the target's chest height (${cdOrigin.z.toFixed(1)} world z)`);

  // staggered wink-out + tail cleanup
  h.check(cdCoins.every((coin, index) => index === 0 || coin.out > cdCoins[index - 1].out), `[coin-drop] the coins wink out in a staggered order (${cdCoins.map((coin) => coin.out.toFixed(2)).join(", ")})`);
  const cdLast = cdCoins.at(-1);
  const cdLastPlan = host.plan(coinDrop, cdLast.out + 0.05, { seed: coinDrop.defaultSeed });
  const cdLastItem = cdLastPlan.items.all.find((item) => item.id === `coin-drop-coin-${cdLast.index}`);
  h.check(Boolean(cdLastItem), `[coin-drop] the last coin still draws its wink flash at out+0.05s`);
  const cdLastGone = host.plan(coinDrop, cdLast.out + 0.2, { seed: coinDrop.defaultSeed });
  h.check(!cdLastGone.items.all.some((item) => item.id === `coin-drop-coin-${cdLast.index}`), "[coin-drop] the coin item is removed after its wink");
  const cdTailItems = coinDrop.frameAt(coinDrop.duration - 1e-3, cdOptions);
  const cdTailCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of cdTailItems) item.draw(cdTailCtx, PROJECT);
  h.check(cdTailCtx.calls.filter((call) => call.op === "fillRect").length > 0, `[coin-drop] the floor afterglow still paints at duration-ε (${cdTailCtx.calls.filter((call) => call.op === "fillRect").length} fills)`);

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

/** First t in [from, to] (step 1ms) satisfying the predicate, or the midpoint when none matches. */
function findTime(predicate, from, to) {
  for (let t = from; t <= to; t += 0.001) {
    if (predicate(t)) return t;
  }
  return (from + to) / 2;
}

/** Width of the painted glyph body of a 3x5 word (cells actually occupied, not the advance width). */
function expectedWordGlyphWidth(text, scale) {
  const layout = levelUp.debug.layoutOf(text, scale);
  const cells = levelUp.debug.letters;
  let min = Infinity;
  let max = -Infinity;
  [...String(text)].forEach((ch, index) => {
    const rows = cells[ch] ?? cells[" "];
    rows.forEach((line, row) => {
      void row;
      [...line].forEach((cell, col) => {
        if (cell !== "1") return;
        const cx = index * (3 + layout.spacing) + col;
        min = Math.min(min, cx);
        max = Math.max(max, cx);
      });
    });
  });
  return Number.isFinite(min) ? (max - min + 1) * scale : 0;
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
    console.log(`\nok 1 suite (grow-d-w: exclamation + crit-number + level-up + coin-drop), ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href) {
  await main();
}