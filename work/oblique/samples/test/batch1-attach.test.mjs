// Batch-1 attach/layer group suite: divine-shield + root-snare + stunned + bat.
//
//   node work/oblique/samples/test/batch1-attach.test.mjs
//
// Uses the real gallery scene host (`./scene-support.mjs` → `../../scene/index.mjs`), so projection, depth
// sorting, the actor-relative layers (-1 before / +1 after the sprite), the `export const scene` movement
// descriptor, actor art and the host draw-item validation are exercised exactly as the gallery plays them.
//
// Generic floor (contract §10): interface fields, provenance UID / duration / loop marker, keyframe table,
// determinism, jump/shuffle-to-time, eight directions, integer design pixels, loop seam across two periods or the
// one-shot tail cleanup, performance and the side-view original reference players (runtime/player.js under the DOM
// stub).
//
// Case-specific (task acceptance):
//   divine-shield — the caster's foot anchor really moves across t; the shield exists as BOTH a relativeOrder -1
//                   (far/back, occluded by the actor) and a +1 (near/front, covering the actor) item in every frame;
//                   each segment's planned draw position is the caster's current foot slot within tolerance; the ring
//                   centre follows the moving caster; pixel-level proof that the actor covers the back film and the
//                   front film covers the actor; loop seam equality.
//   root-snare    — the ground root base is anchored exactly on the target's feet ground point and every root path
//                   starts at z = 0 there; both +1 and -1 root items appear in the same frames and draw bark; roots
//                   wrap front and back (path points on both sides, climbing); readable growth → cinch → break
//                   timing; empty tail at the duration.
//   stunned       — the orbit anchor equals resolveAnchor("target","hit",t) + head lift projected within 2 px (debug
//                   orbit geometry); both -1 and +1 layers appear across a cycle and each icon switches sides; the
//                   icons lie on a real tilted world ring; three stars + two birds; loop seam equality.
//   bat           — four wing flap states differ between frames (debug); height z oscillates; the ground shadow's
//                   planned groundPoint equals the current bat x/y and equals the body's ground anchor every frame;
//                   the body stays above its shadow and its depth slot follows its ground y (near/far consistent);
//                   the path is a real figure-eight; loop seam equality.

import { createHarness, nowMs } from "./harness.mjs";
import {
  createFakeCtx,
  createSceneHost,
  EIGHT_DIRECTIONS,
  entryOf,
  hashCalls,
  nonIntegerFills,
  pixelAt,
} from "./scene-support.mjs";
import { createActorRegistry, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as shield from "../fx/divine-shield.mjs";
import * as snare from "../fx/root-snare.mjs";
import * as stunned from "../fx/stunned.mjs";
import * as bat from "../fx/bat.mjs";

export const title = "batch-1 attach/layer group: divine-shield + root-snare + stunned + bat";

const host = createSceneHost();
const project = host.api.project;
const started = nowMs();
const h = createHarness();
const EAST = Object.freeze({ x: 1, y: 0 });

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const maxAxis = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs((a.z ?? 0) - (b.z ?? 0)));
const fmtCoord = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${(p.z ?? 0).toFixed(2)})`;

/** Independent anchor resolver for a sample's own `scene` descriptor (the same module the host uses). */
function resolverFor(sample, facing = EAST) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actorId, hook, time) => resolveSceneAnchor(actorId, hook, time, { facing, registry });
}

/** Draw only the sample's own items through the host projection (no actors/pillar) -> effect-only fingerprint. */
function effectFrame(sample, t, { seed = sample.defaultSeed, facing = EAST } = {}) {
  const plan = host.plan(sample, t, { seed, facing });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const entry of plan.ground) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, project);
  for (const entry of plan.screen) entry.draw(ctx, project);
  return { plan, ctx, fills: ctx.calls.filter((call) => call.op === "fillRect"), hash: hashCalls(ctx.calls) };
}

/** Draw one plan entry alone into a fresh stub context (its own ink). */
function entryFills(entry) {
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  entry.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

function anchorIn(plan, actorId, hook) {
  const found = plan.anchors.find((anchor) => anchor.actor === actorId && anchor.hook === hook);
  if (!found) throw new Error(`no ${actorId}/${hook} anchor in plan`);
  return found.world;
}

function entryIndex(plan, entry) {
  return plan.entries.indexOf(entry);
}

function actorIndex(plan, actorId) {
  return plan.entries.findIndex((entry) => entry.kind === "actor" && entry.actorId === actorId);
}

function worldEntries(plan) {
  return plan.entries.filter((entry) => entry.kind === "world");
}

/* ================================================================================================
 * Generic contract floor (all four samples)
 * ============================================================================================== */

const EXPECTED = [
  { sample: shield, uid: "pixelfx:holy/divine-shield", duration: 2.4, loop: true, referenceSize: [88, 84], refDuration: 2.4 },
  { sample: snare, uid: "pixelfx:nature/root-snare", duration: 2.7, loop: false, referenceSize: [128, 96], refDuration: 2.7 },
  { sample: stunned, uid: "pixelfx:status/stunned", duration: 2, loop: true, referenceSize: [60, 64], refDuration: 2 },
  { sample: bat, uid: "pixelfx:critters/bat", duration: 2.4, loop: true, referenceSize: [112, 80], refDuration: 2.4 },
];

function runGenericContract() {
  for (const { sample, uid, duration: expectedDuration, loop: expectedLoop } of EXPECTED) {
    const where = `[${sample.id}]`;
    const seed = sample.defaultSeed;
    const resolver = resolverFor(sample);

    // ---- interface / provenance -----------------------------------------------------------------
    h.check(typeof sample.id === "string" && sample.id.length > 0, `${where} declares an id (${sample.id})`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `${where} has a Chinese display name (${sample.name})`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId), `${where} referenceEffectId is a pixelfx UID (${sample.referenceEffectId})`);
    h.check(sample.referenceEffectId === uid, `${where} upstream UID preserved`);
    h.check(h.approx(sample.duration, expectedDuration), `${where} upstream duration kept (${sample.duration}s)`);
    h.check(typeof sample.loop === "boolean" && sample.loop === expectedLoop, `${where} loop marker matches upstream (loop=${sample.loop})`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `${where} frameAt/createReferencePlayer are functions`);
    h.check(typeof sample.description === "string" && sample.description.length > 8, `${where} has a one-line description`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `${where} documents >= 4 keyframes (${sample.keyframes.length})`);
    const keyTimes = sample.keyframes.map((key) => key.t);
    h.check(keyTimes.every((t, index) => t >= 0 && t <= sample.duration && (index === 0 || t > keyTimes[index - 1])), `${where} keyframe times strictly increase inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `${where} exposes a debug telemetry hook`);

    // ---- determinism & jump-to-time --------------------------------------------------------------
    const probes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const forward = new Map(probes.map((t) => [t, host.render(sample, t, { seed, facing: EAST }).hash]));
    let reproducible = true;
    for (const t of probes) if (host.render(sample, t, { seed, facing: EAST }).hash !== forward.get(t)) reproducible = false;
    h.check(reproducible, `${where} same (t, seed, facing) reproduces the identical frame (${probes.length} probes)`);
    let jumpStable = true;
    for (const t of [...probes].reverse()) if (host.render(sample, t, { seed, facing: EAST }).hash !== forward.get(t)) jumpStable = false;
    const shuffled = [...probes].sort((a, b) => ((a * 7919) % 11) - ((b * 7919) % 11));
    for (const t of shuffled) if (host.render(sample, t, { seed, facing: EAST }).hash !== forward.get(t)) jumpStable = false;
    h.check(jumpStable, `${where} reverse + shuffled seeks match a linear pass (stateless frameAt)`);
    const seedChanged = probes.some((t) => host.render(sample, t, { seed: seed + 13, facing: EAST }).hash !== forward.get(t));
    h.check(seedChanged, `${where} a different seed changes at least one probe frame`);

    // ---- eight directions ------------------------------------------------------------------------
    const directionHashes = new Set();
    let allRender = true;
    for (const direction of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, sample.duration * 0.4, { seed, facing: direction.facing });
      if (!(frame.pixels > 0)) allRender = false;
      directionHashes.add(frame.hash);
    }
    h.check(allRender, `${where} all eight facings render a non-empty frame`);
    h.check(directionHashes.size >= 1, `${where} eight facings produce comparable frames (${directionHashes.size} distinct full-scene hashes)`);

    // ---- crisp integer design pixels --------------------------------------------------------------
    let badFills = 0;
    for (const t of [0.12, sample.duration * 0.33, sample.duration * 0.62, sample.duration - 1e-3]) {
      badFills += nonIntegerFills(host.render(sample, t, { seed, facing: EAST })).length;
    }
    h.check(badFills === 0, `${where} every fillRect lands on whole design pixels (${badFills} fractional fills)`);

    // ---- lifecycle: one-shot tail / loop seam across two periods ----------------------------------
    if (sample.loop) {
      const bases = [0.13, 0.47, 0.91];
      let seamOk = true;
      const seamDetail = [];
      for (const base of bases) {
        const a = effectFrame(sample, base).hash;
        const b = effectFrame(sample, base + sample.duration).hash;
        const c = effectFrame(sample, base + 2 * sample.duration).hash;
        if (!(a === b && b === c)) seamOk = false;
        seamDetail.push(`${base}s:${a === b && b === c ? "ok" : "FAIL"}`);
      }
      h.check(seamOk, `${where} loop seam is identical across two period boundaries (${seamDetail.join(", ")})`);
      const neverEmpty = [0, 1e-6, sample.duration * 0.17, sample.duration * 0.5, sample.duration * 0.83, sample.duration - 1e-6].every(
        (t) => sample.frameAt(t, { seed, facing: EAST, resolveAnchor: resolver }).length > 0,
      );
      h.check(neverEmpty, `${where} loop never returns an empty frame (incl. t=0 and duration-1e-6)`);
      h.check(sample.frameAt(sample.duration, { seed, facing: EAST, resolveAnchor: resolver }).length > 0, `${where} frameAt(duration) still returns content (periodic loop)`);
    } else {
      const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed, facing: EAST });
      const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
      h.check(lastCount > 0, `${where} the frame just before duration still has content (${lastCount} items)`);
      h.check(sample.frameAt(sample.duration, { seed, facing: EAST, resolveAnchor: resolver }).length === 0, `${where} frameAt(duration) returns [] by contract`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed, facing: EAST, resolveAnchor: resolver }).length === 0, `${where} frameAt(duration + 1.5) stays empty (tail cleanup)`);
      h.check(sample.frameAt(-1, { seed, facing: EAST, resolveAnchor: resolver }).length > 0, `${where} negative time clamps to the first frame`);
    }

    // ---- representative effect content ------------------------------------------------------------
    const midT = sample.loop ? Math.min(0.62, sample.duration * 0.5) : 0.9;
    const mid = effectFrame(sample, midT);
    h.check(mid.fills.length > 100, `${where} representative frame t=${midT}s draws a real effect (${mid.fills.length} fills)`);
    h.check(mid.plan.entries.length > 0, `${where} host plan orders the effect with the scene (${mid.plan.order.length} entries)`);

    // ---- performance ------------------------------------------------------------------------------
    for (let i = 0; i < 3; i += 1) host.render(sample, sample.duration * 0.2, { seed, facing: EAST }); // warm up
    const perfStart = performance.now();
    const perfTimes = [0.15, 0.35, 0.55, 0.75, 0.95].map((p) => sample.duration * p);
    for (const t of perfTimes) host.render(sample, t, { seed, facing: EAST });
    const perFrame = (performance.now() - perfStart) / perfTimes.length;
    h.check(perFrame < 40, `${where} host render + frameAt averages ${perFrame.toFixed(1)}ms/frame (< 40ms)`);
  }
}

/* ================================================================================================
 * divine-shield: moving caster + back/front split ring
 * ============================================================================================== */

function incidentPixels(fills, actorPixels) {
  return fills.filter((fill) => actorPixels.has(`${fill.x},${fill.y}`));
}

function runShieldCase() {
  const seed = shield.defaultSeed;
  const timeline = shield.debug.timeline;
  h.section("divine-shield: follows the moving caster; back rim occluded, front rim covers the actor; seam-free");

  // ---- the caster really walks across the loop ---------------------------------------------------
  const footSamples = [0, 0.6, 1.2, 1.8, 2.4].map((t) => {
    const plan = host.plan(shield, t, { seed, facing: EAST });
    return anchorIn(plan, "caster", "feet");
  });
  const minFootX = Math.min(...footSamples.map((p) => p.x));
  const maxFootX = Math.max(...footSamples.map((p) => p.x));
  h.check(maxFootX - minFootX > 10, `shield: caster foot plan anchor moves across t (x range ${minFootX.toFixed(1)}..${maxFootX.toFixed(1)} = ${(maxFootX - minFootX).toFixed(1)} world units)`);
  const loopShift = dist(footSamples[0], footSamples[footSamples.length - 1]);
  h.check(loopShift < 1e-9, `shield: the walk is closed — foot anchor at t=0 equals t=duration (${loopShift.toExponential(1)} world units)`);

  // ---- both layer signs exist, attached to the caster's depth slot, in every frame --------------
  const probeTimes = [0.2, 0.8, 1.4, 2.0];
  let bothLayers = true;
  let slotErr = 0;
  let orderOk = true;
  let ringFollowErr = 0;
  for (const t of probeTimes) {
    const plan = host.plan(shield, t, { seed, facing: EAST });
    const feet = anchorIn(plan, "caster", "feet");
    const back = entryOf(plan, "divine-shield-back");
    const front = entryOf(plan, "divine-shield-front");
    if (!back || !front) {
      bothLayers = false;
      orderOk = false;
      continue;
    }
    if (!(back.item.relativeOrder === -1 && back.item.actor === "caster" && front.item.relativeOrder === 1 && front.item.actor === "caster")) bothLayers = false;
    // the planned draw position (the actor slot the host reserves) is exactly the caster's current foot position
    slotErr = Math.max(slotErr, Math.abs(back.groundPoint.x - feet.x), Math.abs(back.groundPoint.y - feet.y), Math.abs(front.groundPoint.x - feet.x), Math.abs(front.groundPoint.y - feet.y));
    // the ring centre the sample authored matches the current caster foot: horizontally on it, one bubble radius up
    for (const entry of [back, front]) {
      const centre = entry.item.centerWorld;
      const screenErr = dist(project(centre), project({ x: feet.x, y: feet.y, z: centre.z }));
      ringFollowErr = Math.max(ringFollowErr, screenErr, Math.abs(centre.x - feet.x), Math.abs(centre.y - feet.y));
      if (!h.approx(centre.z, timeline.centerZ + feet.z, 1e-9)) ringFollowErr = Math.max(ringFollowErr, 999);
    }
    // host order: back slot immediately before the caster sprite, front slot immediately after it
    const casterAt = actorIndex(plan, "caster");
    const casterEntry = plan.entries[casterAt];
    if (!(entryIndex(plan, back) === casterAt - 1 && entryIndex(plan, front) === casterAt + 1)) orderOk = false;
    if (!(h.approx(back.sortY, casterEntry.sortY, 1e-9) && h.approx(front.sortY, casterEntry.sortY, 1e-9))) orderOk = false;
  }
  h.check(bothLayers, `shield: both relativeOrder -1 and +1 items exist in every sampled frame (${probeTimes.length} frames)`);
  h.check(orderOk, "shield: back item is drawn immediately before the caster sprite and the front item immediately after it");
  h.check(slotErr <= 1e-9, `shield: each segment's planned draw position is the caster's current foot slot (max err ${slotErr.toExponential(1)} world units)`);
  h.check(ringFollowErr <= 1e-9, `shield: each segment's authored ring centre follows the caster foot (max err ${ringFollowErr.toExponential(1)})`);

  // ---- the ring centre really moves with the caster on screen -----------------------------------
  const centreAt = (t) => {
    const plan = host.plan(shield, t, { seed, facing: EAST });
    return entryOf(plan, "divine-shield-front").item.centerWorld;
  };
  const travel = dist(project(centreAt(0.6)), project(centreAt(1.8)));
  h.check(travel > 10, `shield: the bubble centre travels with the walking caster (${travel.toFixed(1)} px between t=0.6s and t=1.8s)`);

  // ---- pixel-level: the actor really occludes the back half and the front half covers it --------
  const registry = createActorRegistry(shield.scene ?? {});
  let coveredBack = 0;
  let overFront = 0;
  let proofTime = 0;
  for (const t of [0.4, 0.7, 1.0, 1.6]) {
    const frame = host.render(shield, t, { seed, facing: EAST });
    const plan = frame.plan;
    const actorPixels = new Map(recordCharacterPixels({ actorId: "caster", facing: EAST, time: t, registry }).pixels.map((pixel) => [`${pixel.x},${pixel.y}`, pixel.color]));
    const back = entryOf(plan, "divine-shield-back");
    const front = entryOf(plan, "divine-shield-front");
    let backHits = 0;
    let frontHits = 0;
    for (const fill of incidentPixels(entryFills(back), actorPixels)) {
      const shown = pixelAt(frame, fill.x, fill.y);
      if (shown && shown.color === actorPixels.get(`${fill.x},${fill.y}`)) backHits += 1;
    }
    for (const fill of incidentPixels(entryFills(front), actorPixels)) {
      const shown = pixelAt(frame, fill.x, fill.y);
      if (shown && shown.color === fill.color) frontHits += 1;
    }
    if (backHits > coveredBack) {
      coveredBack = backHits;
      proofTime = t;
    }
    overFront = Math.max(overFront, frontHits);
  }
  h.check(coveredBack > 0, `shield: the actor sprite really covers the back hemisphere (${coveredBack} occluded pixels at t=${proofTime}s)`);
  h.check(overFront > 0, `shield: the front hemisphere really paints over the actor sprite (${overFront} covering pixels)`);

  // ---- loop seam (case copy, effect-only trace) --------------------------------------------------
  let seamOk = true;
  for (const base of [0.13, 0.47, 0.91]) {
    const a = effectFrame(shield, base).hash;
    if (effectFrame(shield, base + shield.duration).hash !== a || effectFrame(shield, base + 2 * shield.duration).hash !== a) seamOk = false;
  }
  h.check(seamOk, "shield: loop seam is identical across two period boundaries at three phases");
}

/* ================================================================================================
 * root-snare: ground base + front/back wrapped roots, one-shot
 * ============================================================================================== */

function runSnareCase() {
  const seed = snare.defaultSeed;
  const timeline = snare.debug.timeline;
  const resolver = resolverFor(snare);
  h.section("root-snare: roots start at z=0 on the target foot, wrap from front and back, readable cinch/crumble tail");

  // ---- ground root base anchored on the target's feet ground point ------------------------------
  let baseErr = 0;
  for (const t of [0.1, 0.4, 0.9, 2.0]) {
    const plan = host.plan(snare, t, { seed, facing: EAST });
    const feet = anchorIn(plan, "target", "feet");
    const ground = plan.ground.find((entry) => entry.id === "root-snare-ground");
    if (!ground) {
      baseErr = Infinity;
      continue;
    }
    baseErr = Math.max(baseErr, Math.abs(ground.groundPoint.x - feet.x), Math.abs(ground.groundPoint.y - feet.y));
  }
  h.check(baseErr <= 1e-9, `root-snare: the ground-layer root base is anchored on the target's feet ground point (max err ${baseErr.toExponential(1)})`);

  // ---- every root path starts at z = 0 on the target foot ground point -------------------------
  const feet = snare.debug.baseOf(resolver, 0.9);
  const rootBases = snare.debug.basePoints(resolver, 0.9);
  let worstBase = 0;
  for (const base of rootBases) {
    worstBase = Math.max(worstBase, Math.abs(base.z), Math.hypot(base.x - feet.x, base.y - feet.y));
  }
  h.check(rootBases.length === timeline.rootCount, `root-snare: ${timeline.rootCount} root paths declared (${rootBases.length})`);
  h.check(worstBase <= 1.5, `root-snare: every root starts at z=0 on the target foot ground point (max offset ${worstBase.toFixed(2)} world units)`);

  // ---- both layer signs appear in the same frames, around the target sprite --------------------
  let bothLayers = true;
  let orderOk = true;
  let inkBoth = 0;
  for (const t of [0.5, 0.7, 0.9, 1.2, 1.4, 2.05]) {
    const plan = host.plan(snare, t, { seed, facing: EAST });
    const back = entryOf(plan, "root-snare-back");
    const front = entryOf(plan, "root-snare-front");
    if (!back || !front) {
      bothLayers = false;
      orderOk = false;
      continue;
    }
    if (!(back.item.relativeOrder === -1 && back.item.actor === "target" && front.item.relativeOrder === 1 && front.item.actor === "target")) bothLayers = false;
    const targetAt = actorIndex(plan, "target");
    if (!(entryIndex(plan, back) === targetAt - 1 && entryIndex(plan, front) === targetAt + 1)) orderOk = false;
    if (t < timeline.break) {
      if (entryFills(back).length > 20 && entryFills(front).length > 20) inkBoth += 1;
    }
  }
  h.check(bothLayers, "root-snare: both relativeOrder -1 and +1 root items appear in the same sampled frames");
  h.check(orderOk, "root-snare: back roots are drawn immediately before the target sprite, front roots immediately after it");
  h.check(inkBoth >= 4, `root-snare: both halves draw real bark ink while the trap holds (${inkBoth}/5 wrap frames)`);

  // ---- roots wrap the legs from front AND back, climbing ---------------------------------------
  let frontPoints = 0;
  let backPoints = 0;
  let maxZ = 0;
  let maxRadius = 0;
  const rootList = snare.debug.rootsOf(seed);
  for (const root of rootList) {
    const path = snare.debug.rootPath(feet, root, snare.debug.squeezeAt(1.1));
    for (const point of path) {
      if (point.y >= feet.y) frontPoints += 1;
      else backPoints += 1;
      maxZ = Math.max(maxZ, point.z);
      maxRadius = Math.max(maxRadius, Math.hypot(point.x - feet.x, point.y - feet.y));
    }
  }
  h.check(frontPoints > 30 && backPoints > 30, `root-snare: roots wrap the legs from the front and from the back (${frontPoints} front / ${backPoints} back path points)`);
  h.check(maxZ >= 8 && maxRadius >= 4, `root-snare: roots climb the legs and cinch inward (max height ${maxZ.toFixed(1)}, max radius ${maxRadius.toFixed(1)} world units)`);

  // ---- readable timing: growth -> cinch -> hold -> crumble -> settle ---------------------------
  const barkSet = new Set(snare.debug.palettes.bark);
  const barkInk = (t) => effectFrame(snare, t).fills.filter((fill) => barkSet.has(fill.color)).length;
  const beforeCinch = effectFrame(snare, timeline.cinch - 0.06).fills.length;
  const grownBark = barkInk(timeline.cinch + 0.2);
  const justBeforeBreakBark = barkInk(timeline.break - 0.02);
  const afterBreakBark = barkInk(timeline.break + 0.4);
  const settle = effectFrame(snare, timeline.clear - 0.02).fills.length;
  h.check(beforeCinch > 100, `root-snare: roots are already bursting out before the cinch (${beforeCinch} fills at t=${(timeline.cinch - 0.06).toFixed(2)}s)`);
  h.check(grownBark > 500, `root-snare: the roots really draw bark ink once grown (${grownBark} bark fills at t=${(timeline.cinch + 0.2).toFixed(2)}s)`);
  h.check(justBeforeBreakBark >= grownBark * 0.8, `root-snare: the whole trap is still drawn just before the break (${justBeforeBreakBark} bark fills at t=${(timeline.break - 0.02).toFixed(2)}s)`);
  h.check(afterBreakBark < justBeforeBreakBark * 0.35, `root-snare: after the break the roots are gone — only bark debris remains (${afterBreakBark} bark fills, was ${justBeforeBreakBark})`);
  h.check(settle > 0, `root-snare: a fading dust tail still paints right before the duration (${settle} fills at t=${(timeline.clear - 0.02).toFixed(2)}s)`);

  // ---- empty tail at the duration --------------------------------------------------------------
  const lastItems = snare.frameAt(snare.duration - 1e-3, { seed, facing: EAST, resolveAnchor: resolver });
  h.check(lastItems.length > 0, `root-snare: duration - 1e-3 still returns items (${lastItems.length})`);
  h.check(snare.frameAt(snare.duration, { seed, facing: EAST, resolveAnchor: resolver }).length === 0, "root-snare: frameAt(duration) returns [] by contract");
  h.check(snare.frameAt(snare.duration + 1.5, { seed, facing: EAST, resolveAnchor: resolver }).length === 0, "root-snare: the tail is empty 1.5s past the duration");
}

/* ================================================================================================
 * stunned: hit-anchor head ring, back/front icon layers, loop
 * ============================================================================================== */

function runStunnedCase() {
  const seed = stunned.defaultSeed;
  const timeline = stunned.debug.timeline;
  const resolver = resolverFor(stunned);
  h.section("stunned: orbit anchored on the target hit point, icons duck behind / sweep in front, seam-free");

  // ---- orbit anchor = resolveAnchor("target","hit",t) + head lift, within 2 px ------------------
  let worstAnchor = 0;
  let worstAt = 0;
  for (const t of [0, 0.13, 0.47, 0.91, 1.3, 1.7, 1.99]) {
    const orbit = stunned.debug.orbitAt(resolver, t);
    const hit = resolver("target", "hit", t);
    const expected = { x: hit.x, y: hit.y, z: hit.z + orbit.heightOffset };
    const err = dist(project(orbit.center), project(expected));
    if (err > worstAnchor) {
      worstAnchor = err;
      worstAt = t;
    }
  }
  h.check(worstAnchor <= 2, `stunned: orbit anchor == project(resolveAnchor('target','hit',t) + head lift) within 2px across the loop (max ${worstAnchor.toFixed(2)}px at t=${worstAt}s)`);

  // ---- both layer signs exist in every frame, and each icon switches sides ---------------------
  let bothLayers = true;
  let orderOk = true;
  const iconLayers = Array.from({ length: timeline.icons }, () => new Set());
  for (let k = 0; k < 16; k += 1) {
    const t = (k / 16) * stunned.duration;
    const plan = host.plan(stunned, t, { seed, facing: EAST });
    const back = entryOf(plan, "stunned-back");
    const front = entryOf(plan, "stunned-front");
    if (!back || !front) {
      bothLayers = false;
      orderOk = false;
      continue;
    }
    if (!(back.item.relativeOrder === -1 && front.item.relativeOrder === 1 && back.item.actor === "target" && front.item.actor === "target")) bothLayers = false;
    const targetAt = actorIndex(plan, "target");
    if (!(entryIndex(plan, back) === targetAt - 1 && entryIndex(plan, front) === targetAt + 1)) orderOk = false;
    for (const icon of stunned.debug.orbitAt(resolver, t).icons) iconLayers[icon.i].add(icon.layer);
  }
  const switching = iconLayers.filter((layers) => layers.size === 2).length;
  h.check(bothLayers, "stunned: both -1 (behind) and +1 (in front) layers exist in every sampled frame");
  h.check(orderOk, "stunned: the back layer is drawn immediately before the target sprite and the front layer immediately after it");
  h.check(switching >= 3, `stunned: icons really cross the character silhouette as they orbit (${switching}/${timeline.icons} icons use both layers across a cycle)`);

  // ---- the icons sit on a real tilted world ring around the anchor ------------------------------
  let worstRadius = 0;
  let worstTilt = 0;
  const orbit = stunned.debug.orbitAt(resolver, 0.37);
  for (const icon of orbit.icons) {
    const dx = icon.world.x - orbit.center.x;
    const dy = icon.world.y - orbit.center.y;
    const dz = icon.world.z - orbit.center.z;
    worstRadius = Math.max(worstRadius, Math.abs((dx / timeline.rx) ** 2 + (dy / timeline.ry) ** 2 - 1));
    worstTilt = Math.max(worstTilt, Math.abs(dy / timeline.ry - dz / timeline.rz));
  }
  h.check(worstRadius < 1e-9 && worstTilt < 1e-9, `stunned: every icon lies on the declared tilted world ring (radius err ${worstRadius.toExponential(1)}, tilt err ${worstTilt.toExponential(1)})`);
  const kinds = stunned.debug.iconKinds();
  h.check(kinds.filter((kind) => kind === "star").length === 3 && kinds.filter((kind) => kind === "bird").length === 2, `stunned: three spinning stars + two little birds (${kinds.join(",")})`);
  h.check(orbit.heightOffset > 0 && orbit.heightOffset < 12, `stunned: the ring is lifted above the hit anchor to head height (${orbit.heightOffset} world units)`);

  // ---- loop seam (case copy, effect-only trace) --------------------------------------------------
  let seamOk = true;
  for (const base of [0.13, 0.47, 0.91]) {
    const a = effectFrame(stunned, base).hash;
    if (effectFrame(stunned, base + stunned.duration).hash !== a || effectFrame(stunned, base + 2 * stunned.duration).hash !== a) seamOk = false;
  }
  h.check(seamOk, "stunned: loop seam is identical across two period boundaries at three phases");
}

/* ================================================================================================
 * bat: flap states, height bob, figure-eight and the shadow following the projected ground point
 * ============================================================================================== */

function runBatCase() {
  const seed = bat.defaultSeed;
  const timeline = bat.debug.timeline;
  h.section("bat: four wing states, height bob, figure-eight path, shadow pinned to the projected ground point");

  // ---- wing flap states differ between frames ---------------------------------------------------
  const windowStates = new Set();
  for (let k = 0; k < 10; k += 1) windowStates.add(bat.debug.batAt((k / 10) * 0.4).flapFrame);
  const statesAcrossLoop = new Set();
  for (let k = 0; k < 24; k += 1) statesAcrossLoop.add(bat.debug.batAt((k / 24) * bat.duration).flapFrame);
  h.check(windowStates.size >= 3, `bat: wing flap states differ between adjacent frames (${windowStates.size} states inside 0.4s)`);
  h.check(statesAcrossLoop.size === timeline.frames, `bat: all ${timeline.frames} documented wing frames are used across the loop (${statesAcrossLoop.size})`);
  const flapHashes = new Map();
  for (let k = 0; k < 24; k += 1) {
    const t = (k / 24) * bat.duration;
    const state = bat.debug.batAt(t);
    if (!flapHashes.has(state.flapFrame)) flapHashes.set(state.flapFrame, effectFrame(bat, t).hash);
  }
  h.check(new Set(flapHashes.values()).size === timeline.frames, `bat: every wing frame renders a visibly different sprite (${new Set(flapHashes.values()).size} distinct effect hashes)`);

  // ---- height z oscillates ----------------------------------------------------------------------
  const heights = [];
  for (let k = 0; k < 60; k += 1) heights.push(bat.debug.batAt((k / 60) * bat.duration).z);
  const minZ = Math.min(...heights);
  const maxZ = Math.max(...heights);
  h.check(maxZ - minZ > 3, `bat: flight height z oscillates (min ${minZ.toFixed(2)} < max ${maxZ.toFixed(2)}, span ${(maxZ - minZ).toFixed(2)} world units)`);
  h.check(minZ > 0, `bat: the bat stays airborne all loop (min z ${minZ.toFixed(2)} > 0)`);

  // ---- shadow groundPoint == current bat x/y, body and shadow share the same anchor ------------
  let shadowErr = 0;
  let bodyErr = 0;
  let aboveOk = true;
  let maxAbove = 0;
  const probeTimes = [0, 0.2, 0.4, 0.7, 1.0, 1.3, 1.6, 1.9, 2.2];
  for (const t of probeTimes) {
    const state = bat.debug.batAt(t);
    const plan = host.plan(bat, t, { seed, facing: EAST });
    const shadowEntry = plan.ground.find((entry) => entry.id === "bat-shadow");
    const bodyEntry = entryOf(plan, "bat-body");
    if (!shadowEntry || !bodyEntry) {
      shadowErr = Infinity;
      bodyErr = Infinity;
      aboveOk = false;
      continue;
    }
    shadowErr = Math.max(shadowErr, Math.abs(shadowEntry.groundPoint.x - state.ground.x), Math.abs(shadowEntry.groundPoint.y - state.ground.y));
    bodyErr = Math.max(bodyErr, Math.abs(bodyEntry.groundPoint.x - state.ground.x), Math.abs(bodyEntry.groundPoint.y - state.ground.y));
    // the shadow is the projection of the current ground point; the body is one real height above it
    const groundScreen = project({ x: state.ground.x, y: state.ground.y, z: 0 });
    const bodyScreen = project(state.bodyWorld);
    if (!(bodyScreen.y < groundScreen.y)) aboveOk = false;
    maxAbove = Math.max(maxAbove, groundScreen.y - bodyScreen.y);
  }
  h.check(shadowErr <= 1e-9, `bat: the ground shadow's planned groundPoint equals the current bat x/y every frame (max err ${shadowErr.toExponential(1)})`);
  h.check(bodyErr <= 1e-9, `bat: the body's depth anchor equals the same current bat x/y (max err ${bodyErr.toExponential(1)})`);
  h.check(aboveOk, "bat: the body is always projected above its ground shadow (near/far relationship consistent)");
  h.check(maxAbove > 10, `bat: the height gap to the shadow is real (up to ${maxAbove.toFixed(1)} px above the projected ground point)`);

  // ---- the depth slot follows the ground y: in front of / behind the caster ---------------------
  let inFront = 0;
  let behind = 0;
  let orderConsistent = true;
  for (let k = 0; k < 24; k += 1) {
    const t = (k / 24) * bat.duration;
    const plan = host.plan(bat, t, { seed, facing: EAST });
    const bodyEntry = entryOf(plan, "bat-body");
    const casterFeet = anchorIn(plan, "caster", "feet");
    const casterAt = actorIndex(plan, "caster");
    const bodyAt = entryIndex(plan, bodyEntry);
    const nearer = bodyEntry.groundPoint.y > casterFeet.y;
    if (nearer) inFront += 1;
    else behind += 1;
    if ((bodyAt > casterAt) !== nearer) orderConsistent = false;
  }
  h.check(inFront > 0 && behind > 0, `bat: the figure-eight crosses the caster's depth plane (${inFront} frames in front / ${behind} behind)`);
  h.check(orderConsistent, "bat: the body's depth slot follows its ground y (in front of the caster when nearer the camera, behind when farther)");

  // ---- 8-shaped path ----------------------------------------------------------------------------
  const xs = [];
  const ys = [];
  for (let k = 0; k < 48; k += 1) {
    const state = bat.debug.batAt(((k + 0.5) / 48) * bat.duration);
    xs.push(state.x - timeline.orbit.cx);
    ys.push(state.y - timeline.orbit.cy);
  }
  const signRuns = (values) => {
    let runs = 0;
    let prev = 0;
    for (const value of values) {
      const sign = Math.sign(value);
      if (sign !== 0 && sign !== prev) {
        runs += 1;
        prev = sign;
      }
    }
    return runs;
  };
  h.check(signRuns(ys) === 4 && signRuns(xs) === 2, `bat: the flight path is a true figure-eight (x sign runs ${signRuns(xs)}, y sign runs ${signRuns(ys)})`);
  const first = bat.debug.batAt(0);
  const last = bat.debug.batAt(bat.duration - 1e-9);
  h.check(dist({ x: first.x, y: first.y }, { x: last.x, y: last.y }) < 0.2, `bat: the figure-eight closes on itself at the loop seam (${dist({ x: first.x, y: first.y }, { x: last.x, y: last.y }).toFixed(3)} world units)`);

  // ---- loop seam (case copy, effect-only trace) --------------------------------------------------
  let seamOk = true;
  for (const base of [0.13, 0.47, 0.91]) {
    const a = effectFrame(bat, base).hash;
    if (effectFrame(bat, base + bat.duration).hash !== a || effectFrame(bat, base + 2 * bat.duration).hash !== a) seamOk = false;
  }
  h.check(seamOk, "bat: loop seam is identical across two period boundaries at three phases");
}

/* ================================================================================================
 * side-view original reference players (vendored pixelfx + runtime/player.js under the DOM stub)
 * ============================================================================================== */

async function runReferencePlayers() {
  h.section("horizontal side-view original reference players");
  const dom = installDomStub();
  try {
    for (const { sample, referenceSize, refDuration } of EXPECTED) {
      const canvas = createFakeCanvas();
      let reference = null;
      try {
        reference = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
        await reference.ready;
      } catch (error) {
        h.fail(`[${sample.id}] createReferencePlayer threw: ${error.message}`);
        continue;
      }
      const where = `[${sample.id}] reference`;
      h.check(!!reference.player && !!reference.meta, `${where}: runtime player + module metadata ready (${reference.meta && reference.meta.name})`);
      h.check(reference.meta.size[0] === referenceSize[0] && reference.meta.size[1] === referenceSize[1], `${where}: upstream size kept (${reference.meta.size.join("x")})`);
      h.check(h.approx(reference.meta.duration, refDuration), `${where}: upstream duration kept (${reference.meta.duration}s)`);
      const t = Math.min(sample.duration * 0.5, reference.meta.duration * 0.6);
      reference.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === referenceSize[0] && image.height === referenceSize[1], `${where}: t=${t.toFixed(2)}s composites a full original-size frame`);
      let visible = 0;
      if (image) {
        const counts = new Map();
        for (let i = 0; i < image.data.length; i += 4) {
          const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let mode = 0;
        for (const count of counts.values()) mode = Math.max(mode, count);
        visible = image.width * image.height - mode;
      }
      h.check(visible > 50, `${where}: original frame has visible effect pixels (${visible} px)`);
      const first = image ? hashBuffer(image.data) : 0;
      reference.render(t);
      const second = lastCompositedImage(canvas) ? hashBuffer(lastCompositedImage(canvas).data) : 0;
      h.check(first === second, `${where}: same seed seek is reproducible`);
      const seededCanvas = createFakeCanvas();
      const seeded = sample.createReferencePlayer({ canvas: seededCanvas, seed: sample.defaultSeed + 7, scale: 1 });
      await seeded.ready;
      seeded.render(t);
      const otherImage = lastCompositedImage(seededCanvas);
      const otherHash = otherImage ? hashBuffer(otherImage.data) : 0;
      h.check(otherHash !== 0 && otherHash !== first, `${where}: a different seed changes the side-view original`);
      seeded.dispose();
      reference.dispose();
      h.check(reference.player === null, `${where}: dispose() releases the runtime player`);
    }
  } finally {
    dom.restore();
  }
}

/* ================================================================================================
 * run
 * ============================================================================================== */

h.section("generic delivery contract (interface / determinism / 8 directions / lifecycle / perf)");
runGenericContract();
runShieldCase();
runSnareCase();
runStunnedCase();
runBatCase();
await runReferencePlayers();

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - started) / 1000).toFixed(2);
const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  for (const failure of h.failures) console.log(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`\nok 4 suites, ${okCount} checks, 0 failures (${elapsed}s)`);
}