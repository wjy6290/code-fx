// Acceptance suite for the Line-E "critters-fly-a" slice: pixelfx critters/bird + butterfly + eyeball, rebuilt for
// the fixed-camera oblique pixel prototype (320x180 design canvas, real world height z, ground shadows).
//
//   node work/oblique/samples/test/grow-critters-fly-a.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) through the recording Canvas stub, exactly like the
// gallery plays it: projection, ground/world depth sorting against the two actors + stone pillar, and the item
// contract. Every check that catches a case-specific "adapted wrong" mistake is marked [case]:
//   bird      — body is a real flight height above its shadow (projected Y gap == z*heightZ), closed world route,
//               an integer number of wingbeats per loop with none during the glide, the depth slot really changes
//               against the pillar/caster along the route, and the loose feather drifts off in world space;
//   butterfly — same height/route evidence, whole-number wingbursts (6+7 = 13 per loop) with open-wing glides,
//               the depth slot changes along the route, and every dust mote is born on the historical route;
//   eyeball   — z stays inside the 26..34 band while bobbing, gaze snaps to >=2 directions per loop with holds and
//               overshoot, exactly one blink per loop, depth slot changes, and the optic nerve trails behind/below
//               in world space and closes the loop.
//
// Every sample also takes the COMMON.md section 4 generic set: interface, real-host integration at >= 10 times,
// determinism + shuffled jump-to-time + seed sensitivity, eight facings (direction-independent), integer pixels,
// exact loop seam across two period boundaries, never-empty probes, boundary-adjacent continuity (Jaccard), the
// vendored side-view original through runtime/player.js under the DOM stub, and a < 40 ms frame budget.

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, entryOf, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as bird from "../fx/bird.mjs";
import * as butterfly from "../fx/butterfly.mjs";
import * as eyeball from "../fx/eyeball.mjs";

export const title = "grow critters-fly-a: world-loop bird/butterfly + hovering eyeball (real z, ground shadows, integer flap phases)";

const SEED = 1;
const CONFIGS = Object.freeze([
  Object.freeze({
    sample: bird,
    id: "bird",
    referenceEffectId: "pixelfx:critters/bird",
    upstreamName: "Bird",
    duration: 2.4,
    bg: "sky",
    groundCount: 1,
    worldCount: 2,
    bodyId: "bird-body",
    shadowId: "bird-shadow",
    childWorldIds: ["bird-feather"],
    minGap: 15,
    zMin: 20,
    zMax: 40,
  }),
  Object.freeze({
    sample: butterfly,
    id: "butterfly",
    referenceEffectId: "pixelfx:critters/butterfly",
    upstreamName: "Butterfly",
    duration: 3.2,
    bg: "sky",
    groundCount: 2,
    worldCount: 2,
    bodyId: "butterfly-body",
    shadowId: "butterfly-shadow",
    childWorldIds: ["butterfly-dust"],
    minGap: 15,
    zMin: 20,
    zMax: 34,
  }),
  Object.freeze({
    sample: eyeball,
    id: "eyeball",
    referenceEffectId: "pixelfx:critters/eyeball",
    upstreamName: "Eyeball",
    duration: 3.2,
    bg: "ground",
    groundCount: 2,
    worldCount: 2,
    bodyId: "eyeball-body",
    shadowId: "eyeball-shadow",
    childWorldIds: ["eyeball-nerve"],
    minGap: 20,
    zMin: 26,
    zMax: 34,
  }),
]);

// ---- small helpers --------------------------------------------------------------------------------
const projectOf = (host) => host.api.project;

/** Draw only the sample's own items through the real host projection (no actors/pillar) -> effect-only trace. */
function effectFrame(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = projectOf(host);
  for (const entry of plan.ground) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, project);
  for (const entry of plan.screen) entry.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const pixelSet = fills.map((call) => `${call.x},${call.y},${call.w},${call.h}|${call.color}|${Math.round(call.alpha * 1000)}`);
  return { plan, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls), pixelSet };
}

/** Draw one plan entry alone into a fresh stub context; returns its fillRect calls. */
function itemFills(entry, project) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  entry.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

const fillCenter = (fill) => ({ x: fill.x + (Math.max(1, fill.w) - 1) / 2, y: fill.y + (Math.max(1, fill.h) - 1) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a, b, eps = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;

const groundEntryOf = (plan, id) => plan.ground.find((entry) => entry.label === id) ?? null;
const sortedSet = (list) => [...new Set(list)].sort();
const jsonEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pointsNear = (a, b, eps = 1e-9) =>
  !!a && !!b && a.length === b.length && a.every((point, index) => near(point.x, b[index].x, eps) && near(point.y, b[index].y, eps) && near(point.z ?? 0, b[index].z ?? 0, eps));
const lookNear = (a, b, eps = 1e-9) => !!a && !!b && a.segment === b.segment && near(a.lx, b.lx, eps) && near(a.ly, b.ly, eps);

function medianOf(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Colour-aware pixel-set Jaccard distance (0 = identical appearance, 1 = nothing in common). */
function jaccardDist(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  let shared = 0;
  for (const key of A) if (B.has(key)) shared += 1;
  const union = A.size + B.size - shared;
  return union ? 1 - shared / union : 0;
}

/** Count non-background pixels of a side-view original frame (mode colour = background). */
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

/** Geometry evidence that a critter really floats: body draw item vs its ground shadow item, same world (x,y). */
function heightEvidence(host, config, count = 24) {
  const project = projectOf(host);
  const rows = [];
  let sameGroundPoint = true;
  let imageYMatchesHeight = true;
  let sortOnGround = true;
  for (let i = 0; i < count; i += 1) {
    const t = (i / count) * config.duration;
    const plan = host.plan(config.sample, t, { seed: SEED });
    const body = entryOf(plan, config.bodyId);
    const shadow = groundEntryOf(plan, config.shadowId);
    if (!body || !shadow) return { ok: false, rows, sameGroundPoint, imageYMatchesHeight, sortOnGround, missing: true };
    const bodyWorld = body.item.bodyWorld;
    const shadowGround = body.item.shadowGround;
    if (!bodyWorld || !shadowGround) return { ok: false, rows, sameGroundPoint, imageYMatchesHeight, sortOnGround, missing: true };
    if (!near(body.groundPoint.x, shadow.groundPoint.x) || !near(body.groundPoint.y, shadow.groundPoint.y)) sameGroundPoint = false;
    if (!near(bodyWorld.x, shadowGround.x) || !near(bodyWorld.y, shadowGround.y)) sameGroundPoint = false;
    if (!near(shadow.groundPoint.x, shadowGround.x) || !near(shadow.groundPoint.y, shadowGround.y)) sameGroundPoint = false;
    const groundScreen = project({ x: shadowGround.x, y: shadowGround.y, z: 0 });
    const bodyScreen = project(bodyWorld);
    const gap = groundScreen.y - bodyScreen.y;
    if (!near(gap, bodyWorld.z * 0.85, 1e-9)) imageYMatchesHeight = false;
    if (!near(body.sortY, groundScreen.y, 1e-9)) sortOnGround = false;
    rows.push({ t, z: bodyWorld.z, gap, groundScreen, bodyScreen, body, shadow });
  }
  const gaps = rows.map((row) => row.gap);
  const zs = rows.map((row) => row.z);
  return {
    ok: true,
    rows,
    sameGroundPoint,
    imageYMatchesHeight,
    sortOnGround,
    minGap: Math.min(...gaps),
    maxGap: Math.max(...gaps),
    zMin: Math.min(...zs),
    zMax: Math.max(...zs),
  };
}

/**
 * World-depth evidence: the body's ground contact point moves along the route, so its slot in plan.order really
 * changes against the pillar and the caster (i.e. the route is 2-D, not a screen-space slide).
 */
function sortEvidence(host, config, count = 240) {
  let behindPillar = 0;
  let frontPillar = 0;
  let behindCaster = 0;
  let frontCaster = 0;
  const combos = new Set();
  for (let i = 0; i < count; i += 1) {
    const t = (i / count) * config.duration;
    const plan = host.plan(config.sample, t, { seed: SEED });
    const index = plan.order.indexOf(config.bodyId);
    const pillar = plan.order.indexOf("pillar");
    const caster = plan.order.indexOf("caster");
    if (index < 0 || pillar < 0 || caster < 0) return null;
    if (index < pillar) behindPillar += 1;
    else frontPillar += 1;
    if (index < caster) behindCaster += 1;
    else frontCaster += 1;
    combos.add(`${index < pillar ? "behind" : "front"}-pillar,${index < caster ? "behind" : "front"}-caster`);
  }
  return { behindPillar, frontPillar, behindCaster, frontCaster, combos: [...combos].sort() };
}

// ---- generic COMMON.md section 4 checks for one sample -------------------------------------------
async function genericChecks(h, host, config) {
  const { sample } = config;
  const id = config.id;
  const project = projectOf(host);
  const tag = `[${id}]`;

  // ---- interface / provenance ------------------------------------------------------------------
  h.check(sample.id === id, `${tag} exported id is "${id}" (file name must equal id) (got ${sample.id})`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `${tag} display name present ("${sample.name}")`);
  h.check(sample.referenceEffectId === config.referenceEffectId, `${tag} referenceEffectId = ${config.referenceEffectId} (got ${sample.referenceEffectId})`);
  h.check(sample.duration === config.duration, `${tag} upstream loop period kept: duration = ${config.duration}s (got ${sample.duration})`);
  h.check(sample.loop === true, `${tag} loop = true (upstream critter loop)`);
  h.check(sample.defaultSeed === SEED, `${tag} default seed = ${SEED} (got ${sample.defaultSeed})`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `${tag} frameAt + createReferencePlayer are functions`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `${tag} 4-7 documented keyframes (${sample.keyframes.length})`);
  h.check(
    sample.keyframes.every((key, index) => Number.isFinite(key.t) && key.t >= 0 && key.t < config.duration && (index === 0 || key.t > sample.keyframes[index - 1].t)) &&
      sample.keyframes.every((key) => typeof key.label === "string" && key.label.length > 0),
    `${tag} keyframes are ascending, inside [0, duration) and labelled`,
  );
  h.check(sample.description.length > 24, `${tag} description states the kept beats + the oblique rebuild`);
  h.check(typeof sample.debug === "object" && sample.debug !== null && sample.debug.timeline?.duration === config.duration, `${tag} debug telemetry exposes the timeline`);

  // ---- real scene host integration at >= 10 times ----------------------------------------------
  const timeList = Array.from({ length: 11 }, (_, index) => (index / 11) * config.duration);
  timeList.push(config.duration - 1e-6);
  let hostOk = true;
  let layerOk = true;
  for (const t of timeList) {
    try {
      const plan = host.plan(sample, t, { seed: SEED });
      if (plan.counts.effectGround !== config.groundCount || plan.counts.effectWorld !== config.worldCount || plan.counts.effectScreen !== 0) layerOk = false;
      if (plan.screen.length !== 0 || plan.screenOrder.length !== 0) layerOk = false;
      for (const entry of plan.ground) {
        if (!Number.isFinite(entry.groundPoint?.x) || !Number.isFinite(entry.groundPoint?.y)) layerOk = false;
      }
      for (const entry of plan.entries.filter((item) => item.kind === "world")) {
        if (!Number.isFinite(entry.groundPoint?.x) || !Number.isFinite(entry.groundPoint?.y)) layerOk = false;
      }
      for (const childId of config.childWorldIds) {
        if (!entryOf(plan, childId)) layerOk = false;
      }
    } catch (error) {
      hostOk = false;
      h.fail(`${tag} scene host rejected a frame: ${error.message}`);
      break;
    }
  }
  h.check(hostOk, `${tag} real scene host builds+validates frames at ${timeList.length} times (0 and duration-ε included)`);
  h.check(
    layerOk,
    `${tag} layer contract: ${config.groundCount} ground / ${config.worldCount} world / 0 screen items every frame, all with finite ground points`,
  );

  // ---- determinism, seed sensitivity, shuffled jump-to-time -------------------------------------
  const base = effectFrame(host, sample, config.duration * 0.37, { seed: SEED });
  h.check(effectFrame(host, sample, config.duration * 0.37, { seed: SEED }).hash === base.hash, `${tag} same (t, seed) reproduces the identical effect trace (hash ${base.hash.toString(16)}, ${base.pixels} px)`);
  h.check(effectFrame(host, sample, config.duration * 0.37, { seed: SEED + 13 }).hash !== base.hash, `${tag} a different seed changes the randomised details (loop phase skew + seeded surface details)`);
  const jumpTimes = [0.71, 0.19, config.duration * 0.82, 0.05, config.duration * 0.55];
  const forward = jumpTimes.map((t) => effectFrame(host, sample, t, { seed: SEED }).hash);
  const backward = [...jumpTimes].reverse().map((t) => effectFrame(host, sample, t, { seed: SEED }).hash).reverse();
  h.check(forward.every((hash, index) => hash === backward[index]), `${tag} frames evaluated backwards match a forward pass (${jumpTimes.length} shuffled jumps)`);

  // ---- eight facings: accepted, non-empty, direction-independent -------------------------------
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    try {
      const frame = host.render(sample, config.duration * 0.4, { seed: SEED, facing: direction.facing });
      if (!frame || frame.pixels < 100 || frame.fills.length === 0) facingOk = false;
    } catch (error) {
      facingOk = false;
      h.fail(`${tag} facing ${direction.id} threw: ${error.message}`);
    }
    facingHashes.add(effectFrame(host, sample, config.duration * 0.4, { seed: SEED, facing: direction.facing }).hash);
  }
  host.setFacing({ x: 1, y: 0 });
  h.check(facingOk, `${tag} all eight facings render a valid non-empty frame`);
  h.check(facingHashes.size === 1, `${tag} direction-independent critter: all eight facings share one effect layout (${facingHashes.size} distinct effect hash)`);

  // ---- crisp integer pixels --------------------------------------------------------------------
  let integerFills = true;
  for (const t of timeList) {
    const frame = host.render(sample, t, { seed: SEED });
    if (nonIntegerFills(frame).length) {
      integerFills = false;
      break;
    }
  }
  h.check(integerFills, `${tag} every fillRect lands on whole design pixels (${timeList.length} frames incl. scene art)`);

  // ---- exact loop seam across two boundaries + never empty -------------------------------------
  const seamTimes = [0.17, 0.63, 1.41, 2.05, config.duration * 0.91];
  let seamOk = true;
  for (const t of seamTimes) {
    const at = effectFrame(host, sample, t, { seed: SEED });
    const d1 = effectFrame(host, sample, t + config.duration, { seed: SEED });
    const d2 = effectFrame(host, sample, t + 2 * config.duration, { seed: SEED });
    if (at.hash !== d1.hash || at.hash !== d2.hash) seamOk = false;
    const atSet = sortedSet(at.pixelSet);
    if (!jsonEq(atSet, sortedSet(d1.pixelSet)) || !jsonEq(atSet, sortedSet(d2.pixelSet))) seamOk = false;
  }
  h.check(seamOk, `[case] ${tag} exact loop seam: hash(t) == hash(t+D) == hash(t+2D) and the effect pixel set is bit-identical across ${seamTimes.length} phases (2 boundaries)`);

  const probes = [-0.5, 0, 1e-9, config.duration / 2, config.duration - 1e-6, config.duration, config.duration + 1.5, config.duration * 7.25];
  let neverEmpty = true;
  for (const t of probes) {
    const frame = effectFrame(host, sample, t, { seed: SEED });
    const direct = sample.frameAt(t, { seed: SEED, facing: { x: 1, y: 0 } });
    if (!Array.isArray(direct) || direct.length === 0) neverEmpty = false;
    if (frame.plan.counts.effectGround + frame.plan.counts.effectWorld === 0 || frame.pixels < 120) neverEmpty = false;
  }
  h.check(neverEmpty, `[case] ${tag} frameAt is never empty at any phase, including 0, duration-ε, duration, negative and 7.25× period (${probes.length} probes)`);

  // ---- boundary-adjacent continuity (same metric family as the rain mist seam) ------------------
  const pixelSetAt = (t) => effectFrame(host, sample, t, { seed: SEED }).pixelSet;
  const baselines = [];
  for (let i = 0; i < 16; i += 1) baselines.push(((i + 0.5) / 16) * config.duration);
  const ordinary = baselines.map((t) => jaccardDist(pixelSetAt(t), pixelSetAt(t + 0.004)));
  const boundary = jaccardDist(pixelSetAt(config.duration - 1e-6), pixelSetAt(config.duration + 1e-6));
  const limit = Math.max(medianOf(ordinary) * 1.5, Math.max(...ordinary) * 1.2, 1e-12);
  h.check(
    boundary <= limit,
    `[case] ${tag} boundary frames change no more than ordinary ±4ms frames (boundary ${boundary.toFixed(3)} <= limit ${limit.toFixed(3)}; ordinary median ${medianOf(ordinary).toFixed(3)})`,
  );
}

// ---- per-sample case evidence --------------------------------------------------------------------
function birdCaseChecks(h, host, config) {
  const project = projectOf(host);
  const tag = "[bird]";
  const D = config.duration;

  // [case 1] real flight height above the ground shadow
  const height = heightEvidence(host, config);
  h.check(height.ok && height.sameGroundPoint, `${tag} [case] body and its ground shadow share one world (x, y) every frame (shadow is not a screen-space offset)`);
  h.check(
    height.ok && height.imageYMatchesHeight,
    `${tag} [case] floating bird: projected body Y is exactly z*heightZ above the projected ground shadow Y for all ${height.rows.length} sampled phases`,
  );
  h.check(height.ok && height.minGap >= config.minGap, `${tag} [case] the body is ${height.minGap.toFixed(1)}-${height.maxGap.toFixed(1)} px above its shadow (>= ${config.minGap} px, real height evidence)`);
  h.check(height.ok && height.sortOnGround, `${tag} body depth slot is sorted by its ground contact point (sortY == project(ground shadow), not by the lifted body Y)`);
  const shadowFills = height.ok ? itemFills(height.rows[0].shadow, project) : [];
  const shadowCenterOk = shadowFills.some((fill) => dist(fillCenter(fill), height.rows[0].groundScreen) <= 2.5);
  const shadowContained = shadowFills.every((fill) => dist(fillCenter(fill), height.rows[0].groundScreen) <= 14);
  h.check(shadowCenterOk && shadowContained, `${tag} the shadow ink is painted at the projected ground point (${shadowFills.length} fills, all within 14 px of project(x,y,0))`);
  const bodyFills = height.ok ? itemFills(height.rows[0].body, project) : [];
  h.check(
    bodyFills.some((fill) => dist(fillCenter(fill), height.rows[0].bodyScreen) <= 18),
    `${tag} [case] the body sprite is drawn at the lifted projection project({x,y,z}), not at the shadow point`,
  );

  // [case 2] closed world route
  const start = bird.pathAt(0);
  const end = bird.pathAt(1);
  const closure = Math.hypot(start.x - end.x, start.y - end.y);
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < 240; i += 1) {
    const point = bird.pathAt(i / 240);
    xMin = Math.min(xMin, point.x);
    xMax = Math.max(xMax, point.x);
    yMin = Math.min(yMin, point.y);
    yMax = Math.max(yMax, point.y);
  }
  h.check(closure < 1e-9, `${tag} [case] flight route is a closed world loop: pathAt(0) == pathAt(1) (residual ${closure.toExponential(2)})`);
  h.check(xMax - xMin > 80 && yMax - yMin > 50, `${tag} [case] the route is genuinely 2-D: world span ${(xMax - xMin).toFixed(0)} x ${(yMax - yMin).toFixed(0)} units`);
  const body0 = entryOf(host.plan(bird, 0, { seed: SEED }), config.bodyId);
  const bodyD = entryOf(host.plan(bird, D, { seed: SEED }), config.bodyId);
  h.check(jsonEq(body0?.item.bodyWorld, bodyD?.item.bodyWorld), `${tag} the world body point at t=0 equals the one at t=duration (route returns to the start)`);

  // [case 3] whole-number wingbeats per loop, none in the glide
  const step = 1 / 1000;
  const beats = new Set();
  let downstrokeOnsets = 0;
  let previousDown = false;
  let downInGlide = 0;
  let glideSamples = 0;
  for (let i = 0; i < Math.round(D * 1000); i += 1) {
    const t = i * step;
    const beat = bird.flapBeatAt(t);
    if (beat.gliding) {
      glideSamples += 1;
      if (beat.down) downInGlide += 1;
    } else {
      beats.add(beat.beat);
      if (beat.down && !previousDown) downstrokeOnsets += 1;
    }
    previousDown = beat.down;
  }
  h.check(bird.debug.timeline.flaps === 4 && beats.size === 4, `${tag} [case] exactly ${bird.debug.timeline.flaps} wingbeats per loop, each in its own discrete beat index (${beats.size} indices seen: ${[...beats].sort((a, b) => a - b).join(",")})`);
  h.check(downstrokeOnsets === 4, `${tag} [case] exactly 4 downstroke onsets inside the flapping section (${downstrokeOnsets}), tracking the original's lift on every downbeat`);
  h.check(glideSamples > 800 && downInGlide === 0, `${tag} the glide section (${glideSamples} ms) has no wingbeat at all (open-wing glide stays open)`);
  h.check(jsonEq(bird.wingAt(0).pts, bird.wingAt(D).pts), `${tag} the wing pose closes the loop seamlessly (wingAt(0) == wingAt(duration))`);
  h.check(bird.debug.timeline.glide === 1.5 && bird.debug.timeline.duration === D, `${tag} timeline keeps upstream: 1.5 s of flapping + 0.9 s glide inside the 2.4 s loop`);

  // [case 4] depth slot really changes along the route
  const sort = sortEvidence(host, config);
  h.check(!!sort && sort.behindPillar > 0 && sort.frontPillar > 0, `${tag} [case] the bird flies behind AND in front of the stone pillar (${sort?.behindPillar ?? 0} behind / ${sort?.frontPillar ?? 0} in front of 240 phases) — real depth sorting`);
  h.check(!!sort && sort.behindCaster > 0 && sort.frontCaster > 0, `${tag} [case] and also behind AND in front of the caster actor (${sort?.behindCaster ?? 0} / ${sort?.frontCaster ?? 0})`);
  h.check(!!sort && sort.combos.length >= 2, `${tag} plan.order takes ${sort?.combos.length ?? 0} distinct depth layouts across the loop: ${sort?.combos.join(" | ")}`);

  // [case 5] the loose feather detaches into world space
  const featherAlive = [];
  const featherGone = [];
  for (let i = 0; i < 240; i += 1) {
    const t = (i / 240) * D;
    const state = bird.stateAt(t);
    if (state.feather) featherAlive.push({ t, feather: state.feather, body: state.bodyWorld });
    else featherGone.push(t);
  }
  h.check(featherAlive.length > 100 && featherGone.length > 0, `${tag} [case] the loose feather exists for most of the loop and is gone for ${featherGone.length}/240 phases (upstream 1.8 s life after the 0.45 s release)`);
  const early = featherAlive.reduce((best, row) => (Math.abs(row.feather.age - 0.25) < Math.abs(best.feather.age - 0.25) ? row : best));
  const late = featherAlive.reduce((best, row) => (Math.abs(row.feather.age - 1.5) < Math.abs(best.feather.age - 1.5) ? row : best));
  const earlyDist = Math.hypot(early.feather.world.x - early.body.x, early.feather.world.y - early.body.y);
  const lateDist = Math.hypot(late.feather.world.x - late.body.x, late.feather.world.y - late.body.y);
  h.check(lateDist > earlyDist && late.feather.world.z < early.feather.world.z, `${tag} [case] the feather drifts away in world space and loses height (distance to bird ${earlyDist.toFixed(1)}→${lateDist.toFixed(1)}, z ${early.feather.world.z.toFixed(1)}→${late.feather.world.z.toFixed(1)})`);
  const featherPlan = host.plan(bird, early.t, { seed: SEED });
  const featherEntry = entryOf(featherPlan, "bird-feather");
  h.check(
    !!featherEntry && near(featherEntry.groundPoint.x, early.feather.world.x) && near(featherEntry.groundPoint.y, early.feather.world.y),
    `${tag} [case] the feather participates in depth sorting at its own world (x,y), not the bird's`,
  );
  const featherFills = featherEntry ? itemFills(featherEntry, project) : [];
  h.check(featherFills.length >= 5, `${tag} the drifting feather is really painted (${featherFills.length} fills)`);
  const gonePlan = host.plan(bird, featherGone[0], { seed: SEED });
  h.check(entryOf(gonePlan, "bird-feather") && itemFills(entryOf(gonePlan, "bird-feather"), project).length === 0, `${tag} while it is gone the feather draws no ink (phase-gated, no cross-frame state)`);
  h.check(jsonEq(bird.featherAt(bird.phaseTime(0.95)), bird.featherAt(bird.phaseTime(0.95 + 2 * D))), `${tag} feather state is exactly periodic through the sample quantiser (phaseTime(t) == phaseTime(t+2D))`);

  // [case 6] real height varies over the loop
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < 240; i += 1) {
    const z = bird.stateAt((i / 240) * D).z;
    zMin = Math.min(zMin, z);
    zMax = Math.max(zMax, z);
  }
  h.check(zMin >= config.zMin && zMax <= config.zMax && zMax - zMin > 4, `${tag} flight height z stays in [${zMin.toFixed(1)}, ${zMax.toFixed(1)}] world units (downstroke lift + glide sink + bob, >4 units of real vertical motion)`);
}

function butterflyCaseChecks(h, host, config) {
  const project = projectOf(host);
  const tag = "[butterfly]";
  const D = config.duration;

  // [case 1] real flight height above the ground shadow + floor light
  const height = heightEvidence(host, config);
  h.check(height.ok && height.sameGroundPoint, `${tag} [case] body, ground shadow and floor light share one world (x, y)`);
  h.check(
    height.ok && height.imageYMatchesHeight,
    `${tag} [case] the butterfly floats: projected body Y is exactly z*heightZ above the projected shadow Y for ${height.rows.length} phases`,
  );
  h.check(height.ok && height.minGap >= config.minGap, `${tag} [case] body is ${height.minGap.toFixed(1)}-${height.maxGap.toFixed(1)} px above its shadow (>= ${config.minGap} px)`);
  h.check(height.ok && height.sortOnGround, `${tag} depth slot sorted by the projected ground contact point`);
  const poolEntry = height.ok ? groundEntryOf(host.plan(butterfly, height.rows[0].t, { seed: SEED }), "butterfly-light-pool") : null;
  const poolFills = poolEntry ? itemFills(poolEntry, project) : [];
  h.check(
    !!poolEntry && poolFills.length > 0 && poolFills.every((fill) => dist(fillCenter(fill), height.rows[0].groundScreen) <= 30) && poolFills.some((fill) => dist(fillCenter(fill), height.rows[0].groundScreen) <= 3),
    `${tag} [case] the blue wing-light pool is anchored at the projected ground point under the butterfly (${poolFills.length} fills)`,
  );

  // [case 2] closed world route (2-D lopsided figure-eight)
  const start = butterfly.pathAt(0);
  const end = butterfly.pathAt(1);
  const closure = Math.hypot(start.x - end.x, start.y - end.y);
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < 240; i += 1) {
    const point = butterfly.pathAt(i / 240);
    xMin = Math.min(xMin, point.x);
    xMax = Math.max(xMax, point.x);
    yMin = Math.min(yMin, point.y);
    yMax = Math.max(yMax, point.y);
  }
  h.check(closure < 1e-9, `${tag} [case] wandering route is a closed world loop: pathAt(0) == pathAt(1) (residual ${closure.toExponential(2)})`);
  h.check(xMax - xMin > 70 && yMax - yMin > 40, `${tag} [case] the route is genuinely 2-D: world span ${(xMax - xMin).toFixed(0)} x ${(yMax - yMin).toFixed(0)} units`);
  const body0 = entryOf(host.plan(butterfly, 0, { seed: SEED }), config.bodyId);
  const bodyD = entryOf(host.plan(butterfly, D, { seed: SEED }), config.bodyId);
  h.check(jsonEq(body0?.item.bodyWorld, bodyD?.item.bodyWorld), `${tag} world body point at t=0 equals the one at t=duration`);

  // [case 3] whole-number wingbursts, open-wing glides
  const bursts = butterfly.debug.timeline.bursts;
  const beatsPerBurst = bursts.map(([a, b]) => butterfly.burstBeats(a, b));
  h.check(
    bursts.length === 2 && beatsPerBurst.every((n) => Number.isInteger(n) && n > 0) && beatsPerBurst.reduce((sum, n) => sum + n, 0) === 13,
    `${tag} [case] two upstream bursts with whole wingbeats each (${beatsPerBurst.join(" + ")} = 13 per loop, all integers)`,
  );
  const beatIndices = new Set();
  let cycleMonotonic = true;
  let previousCycle = -Infinity;
  for (let i = 0; i < Math.round(D * 1000); i += 1) {
    const flap = butterfly.flapAt(i / 1000);
    if (flap.bursting) {
      beatIndices.add(Math.floor(flap.cycle));
      if (flap.cycle < previousCycle - 1e-9) cycleMonotonic = false;
      previousCycle = flap.cycle;
    } else if (flap.fold !== 1) cycleMonotonic = false;
  }
  h.check(beatIndices.size === 13, `${tag} [case] the sampled frame really walks through all 13 whole wingbeats (${beatIndices.size} beat indices)`);
  h.check(cycleMonotonic, `${tag} the beat cycle advances monotonically and is exactly 1 (open) during the glide sections`);
  let glideOpen = true;
  for (const [a, b] of [[0.96, 1.49], [2.56, D - 0.01]]) {
    for (let t = a; t <= b; t += 0.01) if (butterfly.foldAt(t) !== 1) glideOpen = false;
  }
  h.check(glideOpen, `${tag} [case] open-wing glides hold fold = 1 between the bursts (wings are spread, not buzzing)`);
  const foldRange = { min: Infinity, max: -Infinity };
  for (let i = 0; i < Math.round(D * 1000); i += 1) {
    const fold = butterfly.foldAt(i / 1000);
    foldRange.min = Math.min(foldRange.min, fold);
    foldRange.max = Math.max(foldRange.max, fold);
  }
  h.check(foldRange.min <= 0.2 && foldRange.max === 1, `${tag} the wing fold sweeps the full ${foldRange.min.toFixed(2)}..1 range (edge-on beats + flat glide)`);

  // [case 4] depth slot changes along the route
  const sort = sortEvidence(host, config);
  h.check(!!sort && sort.behindPillar > 0 && sort.frontPillar > 0, `${tag} [case] the butterfly passes behind AND in front of the stone pillar (${sort?.behindPillar ?? 0} / ${sort?.frontPillar ?? 0} of 240 phases)`);
  h.check(!!sort && sort.behindCaster > 0 && sort.frontCaster > 0, `${tag} [case] and also behind AND in front of the caster (${sort?.behindCaster ?? 0} / ${sort?.frontCaster ?? 0})`);
  h.check(!!sort && sort.combos.length >= 2, `${tag} plan.order takes ${sort?.combos.length ?? 0} distinct depth layouts across the loop`);

  // [case 5] dust motes are born on the historical route and fall behind
  let minAlive = Infinity;
  let maxAlive = 0;
  for (let i = 0; i < 320; i += 1) {
    const alive = butterfly.dustAt((i / 320) * D, SEED).length;
    minAlive = Math.min(minAlive, alive);
    maxAlive = Math.max(maxAlive, alive);
  }
  h.check(minAlive >= 1 && maxAlive < butterfly.debug.timeline.dustCount, `${tag} [case] dust motes are born and twinkle out at their own phases (${minAlive}..${maxAlive} of ${butterfly.debug.timeline.dustCount} alive per sampled frame)`);
  const dustAtPeak = butterfly.dustAt(D * 0.6, SEED);
  let bornOk = true;
  let fallsOk = true;
  const uniqueX = new Set();
  for (const mote of dustAtPeak) {
    const historical = butterfly.pathAt(mote.bornPhase);
    if (!near(historical.x, mote.born.x) || !near(historical.y, mote.born.y)) bornOk = false;
    if (!(mote.world.z < mote.born.z)) fallsOk = false;
    uniqueX.add(mote.world.x.toFixed(3));
  }
  h.check(dustAtPeak.length >= 4, `${tag} [case] the glowing dust trail is active at t=0.6 (${dustAtPeak.length} motes)`);
  h.check(bornOk, `${tag} [case] every dust mote is born exactly on the butterfly's historical route point pathAt(bornPhase) (closed-form trail, no particle state)`);
  h.check(fallsOk, `${tag} [case] every mote drifts below the height it was shed at (world z decreases while it twinkles)`);
  h.check(uniqueX.size === dustAtPeak.length, `${tag} every mote has its own world position (independent seeded offsets, not one shared point)`);
  const dustPlan = host.plan(butterfly, D * 0.6, { seed: SEED });
  const dustEntry = entryOf(dustPlan, "butterfly-dust");
  const bodyEntry = entryOf(dustPlan, config.bodyId);
  h.check(!!dustEntry && near(dustEntry.groundPoint.x, bodyEntry.groundPoint.x) && near(dustEntry.groundPoint.y, bodyEntry.groundPoint.y), `${tag} the dust trailing item is sorted at the butterfly's own ground point`);
  h.check(itemFills(dustEntry, project).length > 0, `${tag} the dust item really paints ink through the world projection`);
  h.check(jsonEq(butterfly.dustAt(butterfly.phaseTime(1.1), SEED), butterfly.dustAt(butterfly.phaseTime(1.1 + 2 * D), SEED)), `${tag} dust state is exactly periodic through the sample's own quantiser (phaseTime(t) == phaseTime(t+2D) -> identical dust)`);

  // [case 6] real height changes with the burst lift
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < 320; i += 1) {
    const z = butterfly.stateAt((i / 320) * D).z;
    zMin = Math.min(zMin, z);
    zMax = Math.max(zMax, z);
  }
  h.check(zMin >= config.zMin && zMax <= config.zMax && zMax - zMin > 3, `${tag} flight height z stays in [${zMin.toFixed(1)}, ${zMax.toFixed(1)}] world units (bursts lift it, glides let it sink)`);
}

function eyeballCaseChecks(h, host, config) {
  const project = projectOf(host);
  const tag = "[eyeball]";
  const D = config.duration;

  // [case 1] hover at real height 26..34, shadow + floor light under it
  const height = heightEvidence(host, config);
  h.check(height.ok && height.sameGroundPoint, `${tag} [case] eyeball body, ground shadow and green floor light share one world (x, y)`);
  h.check(
    height.ok && height.imageYMatchesHeight,
    `${tag} [case] the eyeball hovers: projected body Y is exactly z*heightZ above the projected shadow Y for ${height.rows.length} phases`,
  );
  h.check(
    height.ok && height.zMin >= 26 && height.zMax <= 34,
    `${tag} [case] upstream hover 48 mapped to real height z in [${height.zMin.toFixed(1)}, ${height.zMax.toFixed(1)}] world units (26..34 band)`,
  );
  h.check(height.ok && height.minGap >= config.minGap, `${tag} [case] the eye floats ${height.minGap.toFixed(1)}-${height.maxGap.toFixed(1)} px above its shadow (>= ${config.minGap} px)`);
  h.check(height.ok && height.sortOnGround, `${tag} depth slot sorted by its ground contact point`);
  const glowEntry = height.ok ? groundEntryOf(host.plan(eyeball, height.rows[0].t, { seed: SEED }), "eyeball-floor-glow") : null;
  const glowFills = glowEntry ? itemFills(glowEntry, project) : [];
  h.check(
    !!glowEntry && glowFills.length > 0 && glowFills.some((fill) => dist(fillCenter(fill), height.rows[0].groundScreen) <= 2),
    `${tag} [case] the green iris light pools on the floor at the projected ground point under the eye (${glowFills.length} fills)`,
  );

  // [case 2] gaze snaps to >= 2 directions per loop, holds, overshoots
  const switches = [];
  const segments = [];
  let previous = null;
  for (let i = 0; i < Math.round(D * 1000); i += 1) {
    const look = eyeball.lookAt(i / 1000);
    if (previous !== look.segment) {
      segments.push(look.segment);
      if (previous !== null) switches.push(i / 1000);
      previous = look.segment;
    }
  }
  const targets = eyeball.debug.timeline.looks.map(([, x, y]) => [x, y]);
  h.check(switches.length >= 2 && segments.length >= 3, `${tag} [case] the glowing iris snaps to a new gaze direction ${switches.length} times per loop (>= 2 required; segments ${segments.join("→")})`);
  h.check(new Set(targets.map(([x, y]) => `${x},${y}`)).size >= 4, `${tag} [case] there are ${new Set(targets.map(([x, y]) => `${x},${y}`)).size} distinct look targets in the upstream table`);
  let lxMin = Infinity;
  let lxMax = -Infinity;
  for (let i = 0; i < Math.round(D * 1000); i += 1) {
    const look = eyeball.lookAt(i / 1000);
    lxMin = Math.min(lxMin, look.lx);
    lxMax = Math.max(lxMax, look.lx);
  }
  const targetMaxLx = Math.max(...targets.map(([x]) => x));
  h.check(lxMax > targetMaxLx + 0.2 && lxMax - lxMin > 6, `${tag} [case] the snap overshoots its target (max gaze x ${lxMax.toFixed(2)} > target ${targetMaxLx.toFixed(1)}) and covers ${(lxMax - lxMin).toFixed(1)} px of travel`);
  const holdA = eyeball.lookAt(0.25);
  const holdB = eyeball.lookAt(0.45);
  const held = eyeball.lookAt(0.9);
  h.check(near(holdA.lx, 0, 1e-9) && near(holdA.ly, 0, 1e-9) && near(holdB.lx, holdA.lx, 1e-9), `${tag} the gaze holds still on its target between snaps (holds are not continuous drift)`);
  h.check(near(held.lx, 4.2, 1e-9) && near(held.ly, -1.2, 1e-9), `${tag} after the snap the gaze sits exactly on the next upstream target (${held.lx.toFixed(2)}, ${held.ly.toFixed(2)})`);
  h.check(lookNear(eyeball.lookAt(eyeball.phaseTime(1.3)), eyeball.lookAt(eyeball.phaseTime(1.3 + 2 * D))), `${tag} gaze state is exactly periodic through the sample quantiser`);

  // [case 3] exactly one blink per loop
  let blinkRuns = 0;
  let inBlink = false;
  let lidMax = 0;
  for (let i = 0; i < Math.round(D * 1000); i += 1) {
    const lid = eyeball.lidAt(i / 1000);
    lidMax = Math.max(lidMax, lid);
    if (lid > 0 && !inBlink) {
      blinkRuns += 1;
      inBlink = true;
    }
    if (lid === 0) inBlink = false;
  }
  h.check(blinkRuns === 1, `${tag} [case] exactly one blink per loop (${blinkRuns} lid run, upstream 1.74..1.92 s)`);
  h.check(lidMax >= 0.999 && eyeball.lidAt(1.7) === 0 && eyeball.lidAt(2.0) === 0, `${tag} the blink fully shuts the lids (lid peak ${lidMax.toFixed(3)}) and leaves them open at rest`);
  h.check(near(eyeball.lidAt(eyeball.phaseTime(1.83)), eyeball.lidAt(eyeball.phaseTime(1.83 + 2 * D)), 1e-9), `${tag} blink state is exactly periodic through the sample quantiser`);

  // [case 4] depth slot changes while it bobs over the fixed world spot
  const sort = sortEvidence(host, config);
  h.check(!!sort && sort.behindPillar > 0 && sort.frontPillar > 0, `${tag} [case] the bobbing eyeball sorts behind AND in front of the stone pillar (${sort?.behindPillar ?? 0} / ${sort?.frontPillar ?? 0} of 240 phases)`);
  h.check(!!sort && sort.combos.length >= 2, `${tag} [case] plan.order takes ${sort?.combos.length ?? 0} distinct depth layouts across the loop: ${sort?.combos.join(" | ")}`);
  h.check(sort?.behindCaster === 240, `${tag} the eye is beyond the caster's depth plane on every phase (only its own bob crosses the pillar's sort line)`);

  // [case 5] the optic nerve trails behind/below in 3-D and closes the loop
  const state0 = eyeball.stateAt(0);
  const nerve = state0.nerve;
  const body = state0.bodyWorld;
  const first = nerve[0];
  const last = nerve[nerve.length - 1];
  const firstDist = Math.hypot(first.x - body.x, first.y - body.y, first.z - body.z);
  const lastDist = Math.hypot(last.x - body.x, last.y - body.y, last.z - body.z);
  h.check(nerve.length === 21 && firstDist < 4 && lastDist > 8, `${tag} [case] the optic nerve starts at the back of the eye (${firstDist.toFixed(1)} units) and trails ${lastDist.toFixed(1)} world units behind/below it`);
  h.check(last.z < body.z - 10 && last.y > body.y + 5, `${tag} [case] the nerve hangs down and into the depth direction (tip z ${last.z.toFixed(1)} < body z ${body.z.toFixed(1)}, tip y ${last.y.toFixed(1)} > body y ${body.y.toFixed(1)})`);
  const nerveQuarter = eyeball.stateAt(D * 0.25).nerve;
  h.check(jsonEq(nerveQuarter, nerve) === false, `${tag} [case] the nerve sways over time (its world samples change between the start and a quarter loop)`);
  h.check(pointsNear(eyeball.nerveAt(0, eyeball.bodyPointAt(0)), eyeball.nerveAt(1, eyeball.bodyPointAt(1)), 1e-9), `${tag} at phase 0 and phase 1 the nerve is identical (sway is a whole number of cycles per loop)`);
  const nervePlan = host.plan(eyeball, 0, { seed: SEED });
  const nerveEntry = entryOf(nervePlan, "eyeball-nerve");
  const bodyEntry = entryOf(nervePlan, config.bodyId);
  h.check(!!nerveEntry && !!bodyEntry && nervePlan.order.indexOf("eyeball-nerve") < nervePlan.order.indexOf(config.bodyId), `${tag} the nerve is its own world item drawn in the eye's depth slot directly behind the eyeball`);
  h.check(itemFills(nerveEntry, project).length > 10, `${tag} the nerve is really painted through the world projection`);
  const bodyFills = itemFills(bodyEntry, project);
  const bodyScreen = project(body);
  h.check(bodyFills.some((fill) => dist(fillCenter(fill), bodyScreen) <= 16), `${tag} [case] the eye sprite is drawn at project({x,y,z}) (its lifted position), not flattened onto the floor`);

  // [case 6] light motes wheel round it in whole turns per loop
  let motesOk = true;
  for (let i = 0; i < eyeball.debug.timeline.motes; i += 1) {
    const spin = eyeball.moteAt(i, 0).spin;
    if (!Number.isInteger(spin)) motesOk = false;
    const start = eyeball.moteAt(i, 0).offset;
    const end = eyeball.moteAt(i, 1).offset;
    if (Math.abs(start.x - end.x) > 1e-9 || Math.abs(start.y - end.y) > 1e-9 || Math.abs(start.z - end.z) > 1e-9) motesOk = false;
  }
  const motePositions = new Set();
  for (let i = 0; i < eyeball.debug.timeline.motes; i += 1) {
    const offset = eyeball.moteAt(i, 0.37).offset;
    motePositions.add(`${offset.x.toFixed(2)},${offset.y.toFixed(2)},${offset.z.toFixed(2)}`);
  }
  h.check(motesOk, `${tag} [case] all ${eyeball.debug.timeline.motes} green light motes complete a whole number of orbit turns per loop`);
  h.check(motePositions.size === eyeball.debug.timeline.motes, `${tag} every mote has its own 3-D orbit position at a given phase`);

  // [case 7] height bob
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < 240; i += 1) {
    const z = eyeball.stateAt((i / 240) * D).z;
    zMin = Math.min(zMin, z);
    zMax = Math.max(zMax, z);
  }
  h.check(zMax - zMin > 4, `${tag} the eye slowly floats up and down ${(zMax - zMin).toFixed(1)} world units per loop (upstream bob)`);
}

// ---- side-view original reference players (dom-stub smoke) ---------------------------------------
async function referencePlayerChecks(h) {
  const dom = installDomStub();
  try {
    for (const config of CONFIGS) {
      const tag = `[${config.id}]`;
      const canvas = createFakeCanvas();
      let ref;
      try {
        ref = config.sample.createReferencePlayer({ canvas, seed: SEED, scale: 1 });
        await ref.ready;
      } catch (error) {
        h.fail(`${tag} side-view original player failed to boot: ${error.message}`);
        continue;
      }
      h.check(!!ref.player && !!ref.meta, `${tag} side-view original player is ready (${ref.meta?.name})`);
      h.check(
        ref.meta?.name === config.upstreamName && ref.meta?.duration === config.duration && ref.meta?.loop === true && ref.meta?.bg === config.bg,
        `${tag} original meta matches upstream (name ${ref.meta?.name}, ${ref.meta?.duration}s loop, bg ${ref.meta?.bg})`,
      );
      h.check(
        canvas.width === ref.meta.size[0] && canvas.height === ref.meta.size[1],
        `${tag} original renders at its own frame size ${ref.meta.size[0]}x${ref.meta.size[1]} (canvas ${canvas.width}x${canvas.height})`,
      );
      const at = ref.meta.duration * 0.6;
      ref.render(at);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === canvas.width && image.height === canvas.height, `${tag} original composited a full frame at t=${at.toFixed(2)}s`);
      const pixels = effectPixels(image);
      h.check(pixels > 40, `${tag} original frame has visible critter pixels (${pixels} px differ from the bg)`);
      ref.render(at);
      const again = lastCompositedImage(canvas);
      h.check(effectPixels(again) === pixels && again.data[1337] === image.data[1337], `${tag} original seek is deterministic for the same (t, seed)`);
      ref.dispose();
      h.check(ref.player === null, `${tag} original player disposes cleanly`);
    }
  } finally {
    dom.restore();
  }
}

// ---- performance ----------------------------------------------------------------------------------
function performanceChecks(h, host) {
  for (const config of CONFIGS) {
    const tag = `[${config.id}]`;
    for (let i = 0; i < 10; i += 1) host.render(config.sample, (i / 10) * config.duration, { seed: SEED }); // warm up
    const measured = [];
    let lastFrame = null;
    for (let i = 0; i < 5; i += 1) {
      const startedAt = nowMs();
      lastFrame = host.render(config.sample, config.duration * (0.15 + i * 0.17), { seed: SEED });
      measured.push(nowMs() - startedAt);
    }
    const worst = Math.max(...measured);
    h.check(
      worst < 40,
      `${tag} frameAt + full scene host render at 320x180 stays under the 40 ms budget (worst ${worst.toFixed(2)} ms of 5, avg ${(measured.reduce((a, b) => a + b, 0) / measured.length).toFixed(2)} ms; ${lastFrame.fills.length} fills)`,
    );
  }
}

export async function run(h) {
  const host = createSceneHost();
  for (const config of CONFIGS) {
    h.section(`generic contract: ${config.id} (pixelfx ${config.referenceEffectId.replace("pixelfx:", "")})`);
    await genericChecks(h, host, config);
  }
  h.section("bird: real height, closed world route, whole-number wingbeats, live depth slots, drifting feather");
  birdCaseChecks(h, host, CONFIGS[0]);
  h.section("butterfly: real height, closed route, whole-number wingbursts, live depth slots, route-anchored dust");
  butterflyCaseChecks(h, host, CONFIGS[1]);
  h.section("eyeball: hover z 26..34, snapping gaze, single blink, live depth slot, 3-D trailing nerve + motes");
  eyeballCaseChecks(h, host, CONFIGS[2]);
  h.section("side-view original reference players (vendored pixelfx + runtime/player.js under the DOM stub)");
  await referencePlayerChecks(h);
  h.section("performance budget");
  performanceChecks(h, host);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-critters-fly-a.test.mjs`
// (exports title/run so the batch suite can import it later).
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