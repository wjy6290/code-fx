// Batch-1 space group acceptance suite — homing-missile / laser-grid / black-hole.
//
// Standalone: `node work/oblique/samples/test/batch1-space.test.mjs` (from the worktree root).
// Drives the *real* gallery scene host (work/oblique/scene) through ./scene-support.mjs and the shared
// ./harness.mjs assertion style, plus the side-view original reference players through runtime/player.js under
// ./dom-stub.mjs.
//
// Generic contract (§10 of BATCH1-CONTRACT.md): interface fields, deterministic frames, jump-to-time,
// 8-direction renderability, integer design pixels, one-shot tail cleanup / loop seam across two periods,
// scene-host integration, single-frame cost < 40ms and the reference player smoke test.
//
// Case-specific assertions from the task book:
//   * homing-missile — 8 facings: the blast/impact world point == resolveAnchor("target","hit",impactTime)
//     within 1e-9 at any evaluated frame (the capture time is fixed, not the frame time); the smoke trail
//     points already shed keep the exact world positions they were shed at when a later frame is evaluated;
//     the missile climbs/flips/dives (stage sequence) and the tail clears to [].
//   * laser-grid — two *real* scene pillar anchors declared through `export const scene`; every beam endpoint
//     that attaches to a pillar equals resolveAnchor(postId,"top",t) (world + projected <= 1px) at several
//     times; the anchors are distinct and world-fixed; the sweep contact travels between the posts on the floor
//     and every spark's origin world point *is* that contact point; loop seam.
//   * black-hole — for frames where an actor's depth lies inside the disc radius the plan contains the far
//     world item before the actor and the near world item after it (explicit groundPoint depth ordering, sortY
//     on opposite sides of the actor); debris radius shrinks monotonically with its own loop phase; loop seam.
//
// Note on loop seams: the scene actors breathe on the absolute clock, so a whole-frame hash cannot be periodic
// in the sample duration; the seam assertion therefore hashes the *effect* items only (plan order, ground items,
// world items, screen items) — exactly the sample's own frame. That is what `hash(t) === hash(t + duration)`
// means for a loop sample running in a live scene.

import { createHarness, nowMs } from "./harness.mjs";
import {
  DEFAULT_FACING,
  EIGHT_DIRECTIONS,
  createFakeCtx,
  createSceneHost,
  entryOf,
  hashCalls,
  nonIntegerFills,
  pixelAt,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, resolveAnchor as layoutResolveAnchor } from "../../scene/layout.mjs";
import * as homingMissile from "../fx/homing-missile.mjs";
import * as laserGrid from "../fx/laser-grid.mjs";
import * as blackHole from "../fx/black-hole.mjs";

export const title = "batch-1 space samples: homing-missile / laser-grid / black-hole";

const EPS = 1e-9;

const CASES = [
  {
    mod: homingMissile,
    kind: "one-shot",
    referenceEffectId: "pixelfx:projectiles/homing-missile",
    upstream: { size: [248, 140], duration: 3.8, loop: false },
  },
  {
    mod: laserGrid,
    kind: "loop",
    referenceEffectId: "pixelfx:scifi/laser-grid",
    upstream: { size: [128, 84], duration: 3, loop: true },
  },
  {
    mod: blackHole,
    kind: "loop",
    referenceEffectId: "pixelfx:shadow/black-hole",
    upstream: { size: [184, 132], duration: 4, loop: true },
  },
];

// ---- helpers -------------------------------------------------------------------------------------

const modName = (mod) => `[${mod.id}]`;

/** Anchor resolver that mirrors the scene host: the sample's own `scene` props/actors + the current facing. */
function resolverOf(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actorId, hook, time = 0) => layoutResolveAnchor(actorId, hook, time, { facing, registry });
}

function renderHash(sample, t, options = {}) {
  return host.render(sample, t, { seed: sample.defaultSeed ?? 1, ...options }).hash;
}

/** Hash of the sample's own draw output only (plan order + effect ground/world/screen items, no scene actors). */
function effectHash(sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: 320, height: 180 });
  const draw = (entry) => {
    ctx.save();
    entry.draw(ctx, host.api.project);
    ctx.restore();
  };
  for (const entry of plan.ground) draw(entry);
  for (const entry of plan.entries) if (entry.kind === "world") draw(entry);
  for (const entry of plan.screen) draw(entry);
  return hashCalls(ctx.calls);
}

const itemIdsOf = (sample, t, options = {}) =>
  sample.frameAt(t, { seed: sample.defaultSeed ?? 1, facing: DEFAULT_FACING, resolveAnchor: resolverOf(sample), ...options }).map((item) => item.id);

const effectItemCount = (plan) => plan.counts.effectGround + plan.counts.effectWorld + plan.counts.effectScreen;

const sameWorld = (a, b, eps = EPS) =>
  !!a && !!b && Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps && Math.abs((a.z ?? 0) - (b.z ?? 0)) <= eps;

const worldDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

function projectedDistance(a, b) {
  const pa = host.api.project(a);
  const pb = host.api.project(b);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y);
}

/** Pixels that differ from the single most common colour of a composited reference frame (the backdrop). */
function effectPixels(image) {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const n of counts.values()) mode = Math.max(mode, n);
  return image.width * image.height - mode;
}

const host = createSceneHost();

const h = createHarness();
const startedAt = nowMs();
const sections = [];

// ---- generic delivery contract (per sample) ------------------------------------------------------

function runGeneric(sampleCase) {
  const { mod, kind, referenceEffectId, upstream } = sampleCase;
  const label = modName(mod);
  h.section(`${label} generic contract`);

  // interface
  h.check(typeof mod.id === "string" && mod.id.length > 0, `${label} id is a non-empty string (${mod.id})`);
  h.check(typeof mod.name === "string" && mod.name.trim().length > 0, `${label} has a display name (${mod.name})`);
  h.check(mod.referenceEffectId === referenceEffectId, `${label} referenceEffectId = ${referenceEffectId}`);
  h.check(Number.isFinite(mod.duration) && mod.duration > 0, `${label} duration is a positive number (${mod.duration}s)`);
  h.check(mod.duration === upstream.duration, `${label} duration keeps the upstream ${upstream.duration}s (${mod.duration}s)`);
  h.check(typeof mod.loop === "boolean" && mod.loop === upstream.loop, `${label} loop marker = ${upstream.loop}`);
  h.check(typeof mod.frameAt === "function", `${label} frameAt is a function`);
  h.check(typeof mod.createReferencePlayer === "function", `${label} createReferencePlayer is a function`);
  h.check(typeof mod.debug === "object" && mod.debug !== null, `${label} exposes debug telemetry`);
  const keyframes = mod.keyframes ?? [];
  h.check(Array.isArray(keyframes) && keyframes.length >= 4, `${label} documents ${keyframes.length} keyframes (>= 4)`);
  const keyTimes = keyframes.map((key) => key.t);
  h.check(
    keyTimes.every((t, index) => Number.isFinite(t) && t >= 0 && t <= mod.duration && (index === 0 || t > keyTimes[index - 1])),
    `${label} keyframe times ascend inside [0, duration]`,
  );
  h.check(typeof mod.description === "string" && mod.description.length > 8, `${label} has a one-line description`);

  // determinism + jump-to-time
  const probeTimes = [...new Set([0.11, mod.duration * 0.27, mod.duration * 0.53, mod.duration * 0.78, Math.max(0.001, mod.duration - 1e-3)])];
  const forward = new Map(probeTimes.map((t) => [t, renderHash(mod, t)]));
  let deterministic = true;
  for (const t of probeTimes) if (renderHash(mod, t) !== forward.get(t)) deterministic = false;
  h.check(deterministic, `${label} same (t, seed, facing) reproduces the identical frame at 5 probe times`);
  let jumpOk = true;
  for (const t of [...probeTimes].reverse()) if (renderHash(mod, t) !== forward.get(t)) jumpOk = false;
  for (const t of [...probeTimes].sort((x, y) => (x * 7919) % 11 - (y * 7919) % 11)) if (renderHash(mod, t) !== forward.get(t)) jumpOk = false;
  h.check(jumpOk, `${label} reverse + shuffled jump-to-time matches a linear pass`);

  // determinism
  h.check(
    probeTimes.every((t) => renderHash(mod, t, { seed: (mod.defaultSeed ?? 1) + 13 }) !== forward.get(t)),
    `${label} a different seed changes the frame at every probe time`,
  );

  // eight directions
  let allRender = true;
  let allDirectionFramesNonEmpty = true;
  const directionHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    try {
      const frame = host.render(mod, Math.max(0.05, mod.duration * 0.4), { seed: mod.defaultSeed ?? 1, facing: { ...direction.facing } });
      if (!frame.plan || effectItemCount(frame.plan) === 0) allDirectionFramesNonEmpty = false;
      directionHashes.add(frame.hash);
    } catch {
      allRender = false;
    }
  }
  h.check(allRender && allDirectionFramesNonEmpty, `${label} all eight facings render with a non-empty effect frame`);
  if (kind === "one-shot") {
    h.check(directionHashes.size >= 6, `${label} direction-sensitive: at least 6 distinct frames across the eight facings (${directionHashes.size})`);
  } else {
    const effectHashes = new Set(EIGHT_DIRECTIONS.map((direction) => effectHash(mod, mod.duration * 0.4, { facing: { ...direction.facing } })));
    h.check(effectHashes.size === 1, `${label} world-fixed effect: the eight facings draw the same effect frame (${effectHashes.size} hash)`);
  }

  // crisp integer pixels
  const pixelTimes = [0.09, mod.duration * 0.33, mod.duration * 0.61, Math.max(0.001, mod.duration - 1e-3)];
  let integerPixels = true;
  for (const t of pixelTimes) {
    if (nonIntegerFills(host.render(mod, t, { seed: mod.defaultSeed ?? 1 })).length > 0) integerPixels = false;
  }
  h.check(integerPixels, `${label} every fillRect lands on whole design pixels at 4 times`);

  // lifecycle: one-shot clears / loop is seamless across two period boundaries
  if (kind === "one-shot") {
    const last = host.plan(mod, mod.duration - 1e-3, { seed: mod.defaultSeed ?? 1 });
    h.check(effectItemCount(last) > 0, `${label} one-shot: content still present at duration-1ms (${effectItemCount(last)} items)`);
    h.check(mod.frameAt(mod.duration, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolverOf(mod) }).length === 0, `${label} one-shot: frameAt(duration) returns []`);
    h.check(mod.frameAt(mod.duration + 1.5, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolverOf(mod) }).length === 0, `${label} one-shot: frameAt(duration+1.5) stays empty`);
  } else {
    const seamBases = [0, mod.duration * 0.31, mod.duration * 0.72];
    let seamOk = true;
    for (const base of seamBases) {
      const a = effectHash(mod, base);
      if (a !== effectHash(mod, base + mod.duration) || a !== effectHash(mod, base + 2 * mod.duration)) seamOk = false;
    }
    h.check(seamOk, `${label} loop: effect hash equal across 3 bases x 2 period boundaries`);
    const nearSeam = [mod.duration - 1e-6, 0, 1e-6, mod.duration * 0.5];
    h.check(
      nearSeam.every((t) => mod.frameAt(t, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolverOf(mod) }).length > 0),
      `${label} loop: no empty frame at the seam or mid-cycle`,
    );
    h.check(mod.frameAt(mod.duration, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolverOf(mod) }).length > 0, `${label} loop: duration wraps instead of clearing`);
  }

  // scene-host integration
  const plan = host.plan(mod, Math.max(0.01, mod.duration * 0.5), { seed: mod.defaultSeed ?? 1 });
  h.check(plan.counts.ordered > 0 && effectItemCount(plan) > 0, `${label} scene host builds a non-empty sorted plan (${plan.counts.ordered} entries)`);
  h.check(plan.entries.every((entry) => Number.isFinite(entry.sortY)), `${label} every sorted entry has a finite depth`);

  // performance
  const perfTimes = [0.08, 0.24, 0.41, 0.57, 0.73, 0.89].map((p) => Math.max(0.001, mod.duration * p));
  const t0 = nowMs();
  for (const t of perfTimes) host.render(mod, t, { seed: mod.defaultSeed ?? 1 });
  const perFrame = (nowMs() - t0) / perfTimes.length;
  h.check(perFrame < 40, `${label} frameAt + scene render averages ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- homing-missile: fixed-time anchors, frozen trail, stages, blast alignment -------------------

function runHomingSpecific() {
  const mod = homingMissile;
  const { launchT, impactT, fly, end } = mod.debug.timeline;
  const label = modName(mod);
  h.section(`${label} fixed-time anchors / frozen smoke trail / impact alignment`);

  h.check(launchT < impactT && impactT < end, `${label} timeline keeps launch(${launchT}s) -> impact(${impactT}s) -> end(${end}s)`);
  h.check(Math.abs(impactT - launchT - fly) <= 1e-12, `${label} flight window equals the upstream 1.15s`);

  const resolver = resolverOf(mod);
  const anchors = mod.debug.castAnchors(resolver, DEFAULT_FACING);
  h.check(sameWorld(anchors.launch, resolver("caster", "hand", launchT)), `${label} launch point == resolveAnchor("caster","hand",${launchT}s) exactly`);
  h.check(sameWorld(anchors.impact, resolver("target", "hit", impactT)), `${label} impact point == resolveAnchor("target","hit",${impactT}s) exactly`);
  h.check(sameWorld(anchors.targetFeet, resolver("target", "feet", impactT)), `${label} scorch/shock point == resolveAnchor("target","feet",${impactT}s) exactly`);

  // eight facings: the impact world point is the hit anchor at the FIXED impact time, at every evaluated frame,
  // and it is distinguishable from the live (breathing) anchor at another frame time.
  let allFacingsOk = true;
  let distinguishable = false;
  const renderTimes = [0.62, impactT, 2.6, 3.4];
  for (const direction of EIGHT_DIRECTIONS) {
    const res = resolverOf(mod, direction.facing);
    const fixedImpact = res("target", "hit", impactT);
    const liveAtLateFrame = res("target", "hit", 2.6);
    if (Math.abs(liveAtLateFrame.z - fixedImpact.z) > 0.1 || Math.abs(liveAtLateFrame.x - fixedImpact.x) > 0.1) distinguishable = true;
    for (const t of renderTimes) {
      const state = mod.debug.stateAt({ resolveAnchor: res, t, facing: direction.facing, seed: mod.defaultSeed });
      if (!state.blast) {
        // before impact the committed impact point is still the trajectory end point
        const before = mod.debug.castAnchors(res, direction.facing).impact;
        if (!sameWorld(before, fixedImpact)) allFacingsOk = false;
        continue;
      }
      if (!sameWorld(state.blast.world, fixedImpact)) allFacingsOk = false;
      if (worldDistance(state.blast.groundPoint, res("target", "feet", impactT)) > EPS) allFacingsOk = false;
    }
  }
  h.check(allFacingsOk, `${label} 8 facings x 4 evaluated frames: blast centre == target hit anchor @${impactT}s (<=1e-9)`);
  h.check(distinguishable, `${label} the fixed-time hit anchor differs from the live anchor at t=2.6s (fixed capture is observable)`);

  // smoke trail: points already shed keep their exact world position when a later frame is evaluated
  const t1 = 0.9;
  const t2 = 1.35;
  const early = mod.debug.stateAt({ resolveAnchor: resolver, t: t1, facing: DEFAULT_FACING, seed: mod.defaultSeed });
  const late = mod.debug.stateAt({ resolveAnchor: resolver, t: t2, facing: DEFAULT_FACING, seed: mod.defaultSeed });
  const earlyByTime = new Map(early.trail.map((puff) => [puff.te, puff]));
  let frozen = true;
  for (const puff of late.trail) {
    const earlier = earlyByTime.get(puff.te);
    if (!earlier) continue;
    if (!sameWorld(earlier.world, puff.world, 0)) frozen = false;
  }
  h.check(early.trail.length > 0 && late.trail.length > early.trail.length, `${label} the trail grows between t=${t1}s and t=${t2}s (${early.trail.length} -> ${late.trail.length} puffs)`);
  h.check(frozen, `${label} every puff shed before t=${t1}s keeps the identical world position in the t=${t2}s frame`);
  // the trail hangs where the missile passed — not at its current position: each puff is at its own path point
  let atPathPoint = true;
  let leftBehind = true;
  const missileNow = mod.debug.stateAt({ resolveAnchor: resolver, t: t2, facing: DEFAULT_FACING, seed: mod.defaultSeed }).flight.world;
  for (const puff of late.trail) {
    const path = mod.debug.pathAt(anchors, puff.te, DEFAULT_FACING);
    if (worldDistance(puff.world, path) > 7) atPathPoint = false;
    if (worldDistance(puff.world, missileNow) < 2) leftBehind = false;
  }
  h.check(atPathPoint, `${label} every trail puff sits within 7 world units of the path point at its own emission time`);
  h.check(leftBehind, `${label} trail puffs are not attached to the missile's current position`);

  // stages: ignition -> launch -> climb -> flip -> dive -> impact -> aftermath
  const stages = [0.1, 0.33, 0.7, 1.0, 1.1, 1.42, 1.46, 2.0].map((t) => mod.debug.stageAt(t));
  h.check(
    stages.join(",") === "ignite,launch,climb,flip,flip,dive,impact,aftermath",
    `${label} stage sequence ${stages.join(" -> ")}`,
  );
  const allStages = new Set(["launch", "climb", "flip", "dive", "impact"]);
  for (let t = 0; t < end; t += 0.02) allStages.delete(mod.debug.stageAt(t));
  h.check(allStages.size === 0, `${label} keeps every upstream stage name (launch/climb/flip/dive/impact)`);
  // dense sweep: the exposed stage id must advance monotonically through each stage exactly once
  const compressedStages = [];
  for (let t = 0; t <= end; t += 0.005) {
    const stage = mod.debug.stageAt(Math.min(t, end));
    if (compressedStages[compressedStages.length - 1] !== stage) compressedStages.push(stage);
  }
  const expectedStageOrder = "ignite,launch,climb,flip,dive,impact,aftermath";
  h.check(
    compressedStages.join(",") === expectedStageOrder,
    `${label} the exposed stage sequence advances monotonically and covers each stage once: ${compressedStages.join(" -> ")}`,
  );

  // the missile exists during flight and its item is anchored on the trajectory; it is gone on the impact frame
  const flightWorld = mod.debug.pathAt(anchors, 1.0, DEFAULT_FACING);
  const flightItems = mod.frameAt(1.0, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver });
  const missile = flightItems.find((item) => item.id === "missile");
  h.check(!!missile && sameWorld(missile.groundPoint, { x: flightWorld.x, y: flightWorld.y }), `${label} the missile item is anchored on the world trajectory ground point`);
  const impactItems = mod.frameAt(impactT + 0.2, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver });
  const blast = impactItems.find((item) => item.id === "impact-blast");
  h.check(!!blast && blast.actor === "target" && blast.relativeOrder === 1, `${label} the blast is pinned in front of the target actor`);
  h.check(!impactItems.some((item) => item.id === "missile"), `${label} the missile is gone once the impact has happened`);

  // pixel-level evidence: the fire really covers the exact projected hit anchor on the blast frame
  const blastFrame = host.render(mod, impactT + 0.12, { seed: mod.defaultSeed, facing: DEFAULT_FACING });
  const impactScreen = host.api.project(anchors.impact);
  h.check(!!pixelAt(blastFrame, impactScreen.x, impactScreen.y), `${label} the projected hit anchor is painted on the impact frame`);

  // one-shot tail cleanup
  h.check(mod.frameAt(mod.duration, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver }).length === 0, `${label} frameAt(duration) is empty`);
  h.check(mod.frameAt(end + 1, { seed: mod.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver }).length === 0, `${label} the tail stays empty after the end`);
}

// ---- laser-grid: real pillar anchors, beams welded to them, sweep contact sparks -----------------

function runLaserSpecific() {
  const mod = laserGrid;
  const label = modName(mod);
  h.section(`${label} real scene pillars / beam endpoints on top anchors / sweep contact sparks`);

  const props = mod.scene?.props ?? [];
  h.check(Array.isArray(props) && props.length === 2, `${label} declares exactly two scene props (real host-drawn pillars)`);
  h.check(
    props.map((prop) => prop.id).join(",") === "laser-post-a,laser-post-b",
    `${label} prop ids are laser-post-a / laser-post-b`,
  );
  h.check(props.every((prop) => prop.halfWidth > 0 && prop.height > 0 && Number.isFinite(prop.world?.x) && Number.isFinite(prop.world?.y)), `${label} both posts declare world / halfWidth / height`);
  h.check(props[0].world.x !== props[1].world.x, `${label} the two posts sit at distinct world positions`);

  const resolver = resolverOf(mod);
  const tops = mod.debug.postTopsOf(resolver);
  h.check(worldDistance(tops.a, tops.b) > 50, `${label} the two top anchors are distinct world points (${worldDistance(tops.a, tops.b).toFixed(1)} units apart)`);
  h.check(Math.abs(tops.a.z - props[0].height) <= EPS && Math.abs(tops.b.z - props[1].height) <= EPS, `${label} each top anchor is lifted by its declared pillar height`);

  // world-fixed anchors: identical across time and independent of facing
  let fixedAcrossTime = true;
  for (const t of [0, 0.9, 2.1, mod.duration - 1e-3]) {
    const at = mod.debug.postTopsOf(resolver, t);
    if (!sameWorld(at.a, tops.a) || !sameWorld(at.b, tops.b)) fixedAcrossTime = false;
  }
  h.check(fixedAcrossTime, `${label} pillar-top anchors do not move with time (world-fixed props)`);
  const westResolver = resolverOf(mod, { x: -1, y: 0 });
  const westTops = mod.debug.postTopsOf(westResolver);
  h.check(sameWorld(westTops.a, tops.a) && sameWorld(westTops.b, tops.b), `${label} pillar-top anchors are independent of scene facing`);

  // beams: every declared pillar-end equals the resolved anchor; grid cables connect A and B exactly
  let endpointsOk = true;
  let projectedOk = true;
  let gridConnectsTops = true;
  let sweepOnFloor = true;
  let beamCountsOk = true;
  for (const t of [0.18, 1.05, 2.37]) {
    const { tops: frameTops, beams } = mod.beamsAt(t, { resolveAnchor: resolver, seed: mod.defaultSeed });
    const grid = beams.filter((beam) => beam.kind === "grid");
    const sweep = beams.filter((beam) => beam.kind === "sweep");
    if (grid.length !== 5 || sweep.length !== 2) beamCountsOk = false;
    for (const beam of beams) {
      const anchorA = beam.anchorA ? mod.debug.postTopsOf(resolver)[beam.anchorA === "laser-post-a" ? "a" : "b"] : null;
      const anchorB = beam.anchorB ? mod.debug.postTopsOf(resolver)[beam.anchorB === "laser-post-a" ? "a" : "b"] : null;
      if (anchorA && !sameWorld(beam.a, anchorA)) endpointsOk = false;
      if (anchorB && !sameWorld(beam.b, anchorB)) endpointsOk = false;
      if (anchorA && projectedDistance(beam.a, anchorA) > 1) projectedOk = false;
      if (anchorB && projectedDistance(beam.b, anchorB) > 1) projectedOk = false;
      if (beam.kind === "grid" && (!sameWorld(beam.a, frameTops.a) || !sameWorld(beam.b, frameTops.b))) gridConnectsTops = false;
      if (beam.kind === "sweep") {
        const attach = sameWorld(beam.a, frameTops.a) || sameWorld(beam.a, frameTops.b);
        if (!attach || !(Math.abs(beam.b.z) <= EPS)) sweepOnFloor = false;
      }
    }
  }
  h.check(beamCountsOk, `${label} 5 grid cables + 2 sweep beams every frame`);
  h.check(endpointsOk, `${label} every declared beam endpoint equals resolveAnchor(postId,"top",t) exactly (world)`);
  h.check(projectedOk, `${label} every anchored beam endpoint projects onto the top anchor within 1px`);
  h.check(gridConnectsTops, `${label} every grid cable starts exactly on post A's head and ends exactly on post B's head`);
  h.check(sweepOnFloor, `${label} each sweep beam starts on a pillar head and ends on the floor (z = 0)`);

  // the sweep contact travels between the posts and its sparks are spawned at exactly that contact point
  const sweeps = [0.2, 0.9, 1.6, 2.4].map((t) => mod.sweepAt(t, { resolveAnchor: resolver, seed: mod.defaultSeed }));
  let contactOk = true;
  let sparksOk = true;
  let contactInSpan = true;
  for (const sweep of sweeps) {
    const contact = sweep.contact;
    if (!(Math.abs(contact.z) <= EPS)) contactOk = false;
    if (!(contact.x > tops.a.x && contact.x < tops.b.x)) contactInSpan = false;
    if (!(contact.y >= tops.a.y - 1.5 && contact.y <= tops.a.y + 9.5)) contactOk = false;
    if (!Array.isArray(sweep.sparks) || sweep.sparks.length === 0) sparksOk = false;
    for (const spark of sweep.sparks ?? []) {
      if (!sameWorld(spark.from, contact)) sparksOk = false;
      if (worldDistance(spark.world, contact) > 45) sparksOk = false;
    }
    if (!sameWorld(sweep.contactHistory[0].contact, contact)) contactOk = false;
  }
  h.check(contactOk, `${label} the sweep contact sits on the floor (z=0) between the post depths, and heads the scorch history`);
  h.check(contactInSpan, `${label} the sweep contact stays between the two pillar x positions`);
  h.check(sparksOk, `${label} every sweep spark's origin world point IS the contact point, and starts at it`);
  h.check(Math.abs(sweeps[0].contact.x - sweeps[2].contact.x) > 20, `${label} the contact travels along the span between frames (${sweeps[0].contact.x.toFixed(1)} -> ${sweeps[2].contact.x.toFixed(1)})`);

  // pixel-level evidence: the swept contact point is lit in the drawn frame
  const sweepFrame = host.render(mod, 1.4, { seed: mod.defaultSeed, facing: DEFAULT_FACING });
  const sweepContact = host.api.project(mod.sweepAt(1.4, { resolveAnchor: resolver, seed: mod.defaultSeed }).contact);
  h.check(!!pixelAt(sweepFrame, sweepContact.x, sweepContact.y), `${label} the floor contact is painted in the rendered frame`);
  h.check(sweepFrame.plan.propIds.includes("laser-post-a") && sweepFrame.plan.propIds.includes("laser-post-b"), `${label} the host draws both declared pillars in the plan`);
}

// ---- black-hole: near/far world split around the actor, monotone debris radius --------------------

function runBlackHoleSpecific() {
  const mod = blackHole;
  const label = modName(mod);
  h.section(`${label} tilted disc front/back split around the actor / spiralling debris / loop seam`);

  const resolver = resolverOf(mod);
  const feetAtZero = resolver("target", "feet", 0);
  const geometry = mod.debug.geometryAt(1.2, { resolveAnchor: resolver, seed: mod.defaultSeed });
  const timeline = mod.debug.timeline;
  h.check(Math.abs(geometry.center.x - feetAtZero.x) <= EPS && Math.abs(geometry.center.y - (feetAtZero.y + timeline.centerOffset.y)) <= EPS, `${label} the hole centre is the target's feet anchor at t=0 plus the fixed world offset (does not follow the frame)`);
  h.check(geometry.radius === timeline.outerRadius && geometry.radius > 0 && geometry.tilt !== 0, `${label} exposes a tilted disc radius ${geometry.radius} and tilt ${geometry.tilt}`);
  h.check(geometry.nearSample.y > geometry.center.y && geometry.farSample.y < geometry.center.y, `${label} the near disc sample is in front (+y) and the far sample behind (-y)`);
  h.check(host.api.project(geometry.nearSample).y - host.api.project(geometry.farSample).y > 10, `${label} the tilt is readable on screen: near sample projects >10px below the far sample`);

  // depth condition: the target's depth lies inside the disc radius, so the split must interleave with it
  const targetDepthInside = Math.abs(feetAtZero.y - geometry.center.y) <= geometry.radius;
  h.check(targetDepthInside, `${label} precondition: the target's depth lies inside the disc radius (|${feetAtZero.y} - ${geometry.center.y}| <= ${geometry.radius})`);

  let orderOk = true;
  let sortOk = true;
  let halvesPresent = true;
  const farGround = [];
  const nearGround = [];
  for (const t of [0.15, 1.2, 2.35, 3.4]) {
    const plan = host.plan(mod, t, { seed: mod.defaultSeed, facing: DEFAULT_FACING });
    const far = entryOf(plan, "blackhole-disc-far");
    const near = entryOf(plan, "blackhole-disc-near");
    const core = entryOf(plan, "blackhole-core");
    const target = entryOf(plan, "target");
    if (!far || !near || !core || !target) {
      halvesPresent = false;
      continue;
    }
    farGround.push(far.groundPoint);
    nearGround.push(near.groundPoint);
    const order = plan.order;
    if (!(order.indexOf("blackhole-disc-far") < order.indexOf("blackhole-core") && order.indexOf("blackhole-core") < order.indexOf("target") && order.indexOf("target") < order.indexOf("blackhole-disc-near"))) orderOk = false;
    if (!(far.sortY < target.sortY && target.sortY < near.sortY)) sortOk = false;
  }
  h.check(halvesPresent, `${label} every sampled frame emits both disc halves as world items (plus the shadow core)`);
  h.check(orderOk, `${label} draw order is far half -> shadow -> actor target -> near half (front/back structure readable)`);
  h.check(sortOk, `${label} far half sortY < target sortY < near half sortY (explicit groundPoint depth ordering around the actor)`);
  h.check(farGround.every((g, i) => g && nearGround[i] && g.y < feetAtZero.y && nearGround[i].y > feetAtZero.y), `${label} the two halves' ground anchors sit on opposite sides of the actor's depth`);

  // debris: radius shrinks monotonically with its own loop progress
  const d0 = mod.debug.debrisAt(0.2, { resolveAnchor: resolver, seed: mod.defaultSeed });
  const d1 = mod.debug.debrisAt(0.4, { resolveAnchor: resolver, seed: mod.defaultSeed });
  h.check(d0.length >= 12 && d1.length === d0.length, `${label} exposes ${d0.length} spiralling debris pieces`);
  let monotone = true;
  let allAdvanced = true;
  let bounded = true;
  for (let i = 0; i < d0.length; i += 1) {
    if (!(d1[i].u > d0[i].u)) allAdvanced = false;
    if (!(d1[i].radius < d0[i].radius)) monotone = false;
    if (!(d0[i].radius > mod.debug.timeline.shadowRadius && d1[i].radius < d0[i].radius && d0[i].radius <= mod.debug.timeline.outerRadius + 20)) bounded = false;
  }
  h.check(allAdvanced, `${label} every debris piece advances its own phase between t=0.2s and t=0.4s (no loop wrap in the probe)`);
  h.check(monotone, `${label} every debris radius shrinks strictly with time over the probe (spiral inward)`);
  h.check(bounded, `${label} debris radii stay outside the shadow and inside the disc volume`);

  // pixel evidence: both sampled halves are actually painted
  const frame = host.render(mod, 1.2, { seed: mod.defaultSeed, facing: DEFAULT_FACING });
  const nearScreen = host.api.project(geometry.nearSample);
  const farScreen = host.api.project(geometry.farSample);
  h.check(!!pixelAt(frame, nearScreen.x, nearScreen.y) && !!pixelAt(frame, farScreen.x, farScreen.y), `${label} the near and far disc samples are painted in the rendered frame`);

  // the effect is world-fixed: identical effect frame for all eight facings
  const effectHashes = new Set(EIGHT_DIRECTIONS.map((direction) => effectHash(mod, 1.6, { facing: { ...direction.facing } })));
  h.check(effectHashes.size === 1, `${label} world-fixed effect draws the same effect frame for all eight facings`);
}

// ---- side-view original reference players --------------------------------------------------------

async function runReferencePlayers() {
  h.section("side-view original reference players (runtime/player.js under the DOM stub)");
  const dom = installDomStub();
  try {
    for (const { mod, upstream } of CASES) {
      const label = modName(mod);
      const canvas = createFakeCanvas();
      let ref;
      try {
        ref = mod.createReferencePlayer({ canvas, seed: mod.defaultSeed, scale: 1 });
        await ref.ready;
      } catch (error) {
        h.fail(`${label} createReferencePlayer threw: ${error.message}`);
        continue;
      }
      h.check(!!ref.player && !!ref.meta, `${label} reference player is ready (${ref.meta?.name})`);
      h.check(
        ref.meta && ref.meta.size?.[0] === upstream.size[0] && ref.meta.size?.[1] === upstream.size[1] && ref.meta.duration === upstream.duration && ref.meta.loop === upstream.loop,
        `${label} original meta ${upstream.size.join("x")} / ${upstream.duration}s / loop=${upstream.loop}`,
      );
      const t = Math.min(ref.meta.duration * 0.55, mod.duration * 0.55);
      ref.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === upstream.size[0] && image.height === upstream.size[1], `${label} original renders a full-size frame at ${t.toFixed(2)}s`);
      const lit = effectPixels(image);
      h.check(lit > 50, `${label} original frame has visible effect pixels (${lit} px differ from the backdrop)`);
      const first = hashBuffer(image.data);
      ref.render(t);
      h.check(first === hashBuffer(lastCompositedImage(canvas).data), `${label} original seek is deterministic`);
      ref.dispose();
      h.check(ref.player === null, `${label} dispose() releases the runtime player`);
    }
  } finally {
    dom.restore();
  }
}

// ---- run ----------------------------------------------------------------------------------------

const suite = async () => {
  for (const sampleCase of CASES) {
    runGeneric(sampleCase);
    sections.push(sampleCase.mod.id);
  }
  runHomingSpecific();
  sections.push("homing-missile:fixed-time");
  runLaserSpecific();
  sections.push("laser-grid:anchors");
  runBlackHoleSpecific();
  sections.push("black-hole:split");
  await runReferencePlayers();
  sections.push("reference-players");
};

await suite();

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  console.log(h.failures.map((line) => `  - ${line}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(`\nok ${sections.length} sections, ${okCount} checks, 0 failures (${elapsed}s)`);
}
