// Batch-1 group suite: hand-anchor / beam samples (chain-lightning + arcane-beam).
//
//   node work/oblique/samples/test/batch1-chain.test.mjs
//
// Uses the real gallery scene host (`./scene-support.mjs` → `../../scene/index.mjs`), so projection, depth sorting,
// the `export const scene` extra-actor descriptor, actor sprites with their palettes and the host draw validation are
// all exercised exactly as the gallery plays them.
//
// Generic floor (contract §10): interface fields, loop marker, keyframe table, determinism, jump/shuffle-to-time,
// eight directions, integer design pixels, one-shot tail cleanup / loop seam across two periods, performance and the
// side-view original reference players (runtime/player.js under the DOM stub).
//
// Case-specific:
//   chain-lightning  — scene registers target2/target3 with distinct palettes; the bolt leaves the caster hand
//                      captured at castTime; impacts are target -> target2 -> target3 strictly increasing; at each
//                      impact time the bolt's last endpoint equals that target's resolveAnchor(<id>,"hit",impactTime)
//                      within 1e-9 across all eight facings; the three hit items are distinguishable (distinct ids,
//                      accents and palettes); each target grounds itself with a scorch on its feet anchor.
//   arcane-beam      — the beam origin tracks the live caster hand anchor (<= 1 px), it moves when the hand moves,
//                      pulses travel along the beam, sparks appear at the fixed far end (the target's hit anchor),
//                      and the loop is seam-equal across two period boundaries and never empty.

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
import { CHARACTER_PALETTES, createActorRegistry, resolveAnchor } from "../../scene/index.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as chain from "../fx/chain-lightning.mjs";
import * as beam from "../fx/arcane-beam.mjs";

export const title = "batch-1 hand-anchor group: chain-lightning + arcane-beam";

const host = createSceneHost();
const project = host.api.project;
const started = nowMs();
const h = createHarness();
const EAST = Object.freeze({ x: 1, y: 0 });
const dirName = (direction) => direction.id;

/** Independent anchor resolver for a sample's own scene descriptor (same module the host uses). */
function resolverFor(sample, facing) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actorId, hook, time) => resolveAnchor(actorId, hook, time, { facing, registry });
}

function anchorIn(plan, actorId, hook) {
  const found = plan.anchors.find((anchor) => anchor.actor === actorId && anchor.hook === hook);
  if (!found) throw new Error(`no anchor ${actorId}/${hook} in plan (anchors: ${plan.anchors.map((a) => `${a.actor}/${a.hook}`).join(", ")})`);
  return found.world;
}

/** Ground-layer entry by id/label (`.ground` is sorted separately from the world `.entries`). */
function groundEntryOf(plan, idOrLabel) {
  return plan.ground.find((entry) => entry.label === idOrLabel || entry.id === idOrLabel) ?? null;
}

const worldDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const maxAxisError = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs((a.z ?? 0) - (b.z ?? 0)));
const fmtCoord = (point) => `(${point.x.toFixed(3)}, ${point.y.toFixed(3)}, ${(point.z ?? 0).toFixed(3)})`;

/** Draw only the sample's own items through the host projection: the effect-only frame fingerprint. */
function effectFrame(sample, t, { facing = EAST, seed = sample.defaultSeed } = {}) {
  const plan = host.plan(sample, t, { seed, facing });
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const item of plan.items.all) item.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, ctx, fills, hash: hashCalls(ctx.calls) };
}

/** Any painted design pixel within `radius` of a projected point (rendered-output probe). */
function hasPixelNear(frame, screenPoint, radius = 1) {
  const cx = Math.round(screenPoint.x);
  const cy = Math.round(screenPoint.y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (pixelAt(frame, cx + dx, cy + dy)) return true;
    }
  }
  return false;
}

/* ================================================================================================
 * Generic contract floor (both samples)
 * ============================================================================================== */

const EXPECTED = [
  { sample: chain, duration: 1.8, loop: false, referenceSize: [248, 104], refDuration: 1.8 },
  { sample: beam, duration: 1.2, loop: true, referenceSize: [264, 100], refDuration: 1.2 },
];

function keyTimesOf(sample) {
  return sample.keyframes.map((key) => key.t);
}

function runGenericContract() {
  for (const { sample, duration: expectedDuration, loop: expectedLoop } of EXPECTED) {
    const where = `[${sample.id}]`;
    const facing = EAST;
    const resolve = resolverFor(sample, facing);
    const seed = sample.defaultSeed;

    // ---- interface ------------------------------------------------------------------------------
    h.check(typeof sample.id === "string" && sample.id.length > 0, `${where} declares an id (${sample.id})`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `${where} has a Chinese display name (${sample.name})`);
    h.check(typeof sample.referenceEffectId === "string" && /^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId), `${where} referenceEffectId is a pixelfx UID (${sample.referenceEffectId})`);
    h.check(sample.referenceEffectId === (sample === chain ? "pixelfx:lightning/chain-lightning" : "pixelfx:arcane/arcane-beam"), `${where} upstream UID preserved`);
    h.check(h.approx(sample.duration, expectedDuration), `${where} upstream duration kept (${sample.duration}s)`);
    h.check(typeof sample.loop === "boolean" && sample.loop === expectedLoop, `${where} loop marker matches upstream (loop=${sample.loop})`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `${where} frameAt/createReferencePlayer are functions`);
    h.check(typeof sample.description === "string" && sample.description.length > 8, `${where} has a one-line description`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `${where} documents >= 4 keyframes (${sample.keyframes.length})`);
    const keyTimes = keyTimesOf(sample);
    h.check(keyTimes.every((t, index) => t >= 0 && t <= sample.duration && (index === 0 || t > keyTimes[index - 1])), `${where} keyframe times strictly increase inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `${where} exposes a debug telemetry hook`);

    // ---- determinism & jump-to-time --------------------------------------------------------------
    const probes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const forward = new Map(probes.map((t) => [t, host.render(sample, t, { seed, facing }).hash]));
    let reproducible = true;
    for (const t of probes) if (host.render(sample, t, { seed, facing }).hash !== forward.get(t)) reproducible = false;
    h.check(reproducible, `${where} same (t, seed, facing) reproduces the identical frame (${probes.length} probes)`);
    let jumpStable = true;
    for (const t of [...probes].reverse()) if (host.render(sample, t, { seed, facing }).hash !== forward.get(t)) jumpStable = false;
    const shuffled = [...probes].sort((a, b) => ((a * 7919) % 11) - ((b * 7919) % 11));
    for (const t of shuffled) if (host.render(sample, t, { seed, facing }).hash !== forward.get(t)) jumpStable = false;
    h.check(jumpStable, `${where} reverse + shuffled seeks match a linear pass (stateless frameAt)`);
    const seedChanges = probes.some((t) => host.render(sample, t, { seed: seed + 13, facing }).hash !== forward.get(t));
    h.check(seedChanges, `${where} a different seed changes at least one probe frame`);

    // ---- eight directions ------------------------------------------------------------------------
    const directionHashes = new Set();
    let allRender = true;
    for (const direction of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, sample.duration * 0.4, { seed, facing: direction.facing });
      if (!(frame.pixels > 0)) allRender = false;
      directionHashes.add(frame.hash);
    }
    h.check(allRender, `${where} all eight facings render a non-empty frame`);
    h.check(directionHashes.size >= 6, `${where} eight facings produce direction-sensitive frames (${directionHashes.size} distinct hashes)`);

    // ---- crisp integer design pixels --------------------------------------------------------------
    let badFills = 0;
    for (const t of [0.12, sample.duration * 0.33, sample.duration * 0.62, sample.duration - 1e-3]) {
      badFills += nonIntegerFills(host.render(sample, t, { seed, facing })).length;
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
        seamDetail.push(`${base}s:${a === b && b === c ? "ok" : `FAIL(${a}|${b}|${c})`}`);
      }
      h.check(seamOk, `${where} loop seam is identical across two period boundaries (${seamDetail.join(", ")})`);
      // effect-only renderer note: the full scene frame also contains the breathing actor sprites (time-dependent
      // by design), so the seam equality is asserted on the effect's own draw trace, not on the actor art.
      const neverEmpty = [0, 1e-6, sample.duration * 0.17, sample.duration * 0.5, sample.duration * 0.83, sample.duration - 1e-6].every(
        (t) => sample.frameAt(t, { seed, facing, resolveAnchor: resolve }).length > 0,
      );
      h.check(neverEmpty, `${where} loop never returns an empty frame (incl. t=0 and duration-1e-6)`);
      h.check(sample.frameAt(sample.duration, { seed, facing, resolveAnchor: resolve }).length > 0, `${where} frameAt(duration) still returns content (periodic loop)`);
    } else {
      const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed, facing });
      const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
      h.check(lastCount > 0, `${where} the frame just before duration still has content (${lastCount} items)`);
      h.check(sample.frameAt(sample.duration, { seed, facing, resolveAnchor: resolve }).length === 0, `${where} frameAt(duration) returns [] by contract`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed, facing, resolveAnchor: resolve }).length === 0, `${where} frameAt(duration + 1.5) stays empty`);
      h.check(sample.frameAt(-1, { seed, facing, resolveAnchor: resolve }).length > 0, `${where} negative time clamps to the first frame`);
    }

    // ---- representative effect content ------------------------------------------------------------
    const midT = sample.loop ? 0.62 : 0.3;
    const mid = effectFrame(sample, midT);
    h.check(mid.fills.length > 150, `${where} representative frame t=${midT}s draws a real effect (${mid.fills.length} fills)`);
    h.check(mid.plan.entries.length > 0, `${where} host plan orders the effect with the scene (${mid.plan.order.length} entries)`);

    // ---- performance ------------------------------------------------------------------------------
    const perfStart = performance.now();
    const perfTimes = [0.15, 0.35, 0.55, 0.75, 0.95].map((p) => sample.duration * p);
    for (const t of perfTimes) host.render(sample, t, { seed, facing });
    const perFrame = (performance.now() - perfStart) / perfTimes.length;
    h.check(perFrame < 40, `${where} host render + frameAt averages ${perFrame.toFixed(1)}ms/frame (< 40ms)`);
  }
}

/* ================================================================================================
 * chain-lightning case-specific
 * ============================================================================================== */

function runChainCase() {
  const seed = chain.defaultSeed;
  const timeline = chain.debug.timeline;

  h.section("chain-lightning: extra targets, impact order, exact hit anchors, distinguishable trios");

  // ---- scene descriptor registers the extra targets ---------------------------------------------
  const extraIds = (chain.scene && chain.scene.actors ? chain.scene.actors : []).map((actor) => actor.id);
  h.check(extraIds.join(",") === "target2,target3", `chain: scene descriptor declares extra actors target2,target3 (${extraIds.join(",")})`);
  const extraPalettes = (chain.scene.actors || []).map((actor) => actor.palette);
  h.check(extraPalettes.join(",") === "target2,target3", `chain: extra actors use distinct scene palettes (${extraPalettes.join(",")})`);
  const hostPlan = host.plan(chain, 0.5, { seed, facing: EAST });
  h.check(hostPlan.actorIds.join(",") === "caster,target,target2,target3", `chain: gallery scene host builds the four-actor registry (${hostPlan.actorIds.join(",")})`);
  h.check(planHasAllThreeTargets(hostPlan), "chain: all three targets are in the depth-sorted plan order");

  // ---- impact order ------------------------------------------------------------------------------
  const impacts = chain.impactsOf(resolverFor(chain, EAST), EAST);
  const impactTimes = impacts.map((impact) => impact.t);
  h.check(impactTimes.every((t, i) => h.approx(t, timeline.impactTimes[i], 1e-12)), `chain: impact times are the documented fixed beats (${impactTimes.map((t) => t.toFixed(2)).join(" < ")})`);
  h.check(impacts.map((impact) => impact.targetId).join(" -> ") === "target -> target2 -> target3", `chain: impact order is target -> target2 -> target3`);
  h.check(impactTimes.every((t, i) => i === 0 || t > impactTimes[i - 1] + 0.05), `chain: impact times strictly increase`);
  const earliest = chain.castAnchors(resolverFor(chain, EAST), EAST);
  h.check(worldDistance(earliest.hand, impacts[0].hit) > 80, "chain: the first bolt has a real reach (hand -> first target)");

  // ---- the bolt leaves the captured cast-time hand ----------------------------------------------
  let handOk = true;
  let handDetail = "";
  for (const direction of EIGHT_DIRECTIONS) {
    const plan = host.plan(chain, timeline.castTime, { seed, facing: direction.facing });
    const anchor = anchorIn(plan, "caster", "hand");
    const captured = chain.castAnchors(resolverFor(chain, direction.facing), direction.facing).hand;
    const err = maxAxisError(anchor, captured);
    if (!(err <= 1e-9)) {
      handOk = false;
      handDetail = `${dirName(direction)} err ${err}`;
    }
  }
  h.check(handOk, `chain: bolt origin = resolveAnchor('caster','hand',${timeline.castTime}s) for all 8 facings${handOk ? "" : ` (${handDetail})`}`);
  const liveAtLate = chain.chargeHand(resolverFor(chain, EAST), 0.6, EAST);
  h.check(worldDistance(earliest.hand, liveAtLate) > 0.1, "chain: the bolt origin is the cast-time capture, not the live hand at later t");

  // ---- 8 facings x 3 impacts: the bolt tip lands exactly on the target hit anchor ----------------
  for (let index = 0; index < 3; index += 1) {
    const impactTime = timeline.impactTimes[index];
    const targetId = chain.debug.targetIds[index];
    let worst = 0;
    let wrongOrder = null;
    for (const direction of EIGHT_DIRECTIONS) {
      const facing = direction.facing;
      const plan = host.plan(chain, impactTime, { seed, facing });
      const anchor = anchorIn(plan, targetId, "hit");
      const path = chain.chainPathAt(resolverFor(chain, facing), facing, impactTime, seed);
      const tip = path[path.length - 1];
      const err = maxAxisError(tip, anchor);
      if (err > worst) worst = err;
      // the chain must end on *this* target, not on a later one
      if (index < 2) {
        const nextAnchor = anchorIn(plan, chain.debug.targetIds[index + 1], "hit");
        if (!(worldDistance(tip, nextAnchor) > 10)) wrongOrder = `${dirName(direction)} ended on ${chain.debug.targetIds[index + 1]}`;
      }
    }
    h.check(worst <= 1e-9, `chain: @${impactTime.toFixed(2)}s bolt tip == resolveAnchor('${targetId}','hit',${impactTime.toFixed(2)}) for all 8 facings (max err ${worst.toExponential(1)})`);
    h.check(wrongOrder === null, `chain: @${impactTime.toFixed(2)}s the chain ends on '${targetId}' and not on a later target${wrongOrder ? ` (${wrongOrder})` : ""}`);
    // the chain contains exactly index + 1 landed links at that moment
    const landed = chain.linksOf(chain.castAnchors(resolverFor(chain, EAST), EAST)).filter((link) => impactTime >= link.land).length;
    h.check(landed === index + 1, `chain: @${impactTime.toFixed(2)}s exactly ${index + 1} link(s) have landed`);
  }

  // ---- each impact item is pinned to its target's hit anchor (rendered item metadata) ----------
  let hitItemOk = true;
  let hitItemDetail = "";
  for (let index = 0; index < 3; index += 1) {
    const impactTime = timeline.impactTimes[index];
    const targetId = chain.debug.targetIds[index];
    for (const direction of EIGHT_DIRECTIONS) {
      const facing = direction.facing;
      const framePlan = host.plan(chain, impactTime, { seed, facing });
      const entry = entryOf(framePlan, `chain-hit-${targetId}`);
      if (!entry || !entry.item || !entry.item.hitWorld) {
        hitItemOk = false;
        hitItemDetail = `missing chain-hit-${targetId} item`;
        continue;
      }
      const hostHit = anchorIn(framePlan, targetId, "hit");
      const hostFeet = anchorIn(framePlan, targetId, "feet");
      const err = maxAxisError(entry.item.hitWorld, hostHit);
      const groundErr = maxAxisError({ x: entry.item.groundPoint.x, y: entry.item.groundPoint.y, z: 0 }, hostFeet);
      if (!(err <= 1e-9) || !(groundErr <= 1e-9)) {
        hitItemOk = false;
        hitItemDetail = `${dirName(direction)} ${targetId} hitErr=${err} groundErr=${groundErr}`;
      }
    }
  }
  h.check(hitItemOk, `chain: every per-target hit item is pinned to that target's resolveAnchor(<id>,'hit',impactTime)${hitItemOk ? "" : ` (${hitItemDetail})`}`);

  // ---- the three targets are distinguishable ----------------------------------------------------
  const lastTime = timeline.impactTimes[2];
  const lastFrame = host.render(chain, lastTime, { seed, facing: EAST });
  const hitIds = lastFrame.plan.items.all.filter((item) => typeof item.id === "string" && item.id.startsWith("chain-hit-")).map((item) => item.id);
  h.check(hitIds.length === 3 && new Set(hitIds).size === 3, `chain: final impact frame carries three distinct per-target hit items (${hitIds.join(", ")})`);
  const accents = chain.debug.accents;
  const accentColors = accents.map((ramp) => ramp[3]);
  h.check(new Set(accentColors).size === 3, `chain: three distinct per-target accent palettes (${accentColors.join(", ")})`);
  const frameColors = new Set(lastFrame.fills.map((call) => call.color));
  h.check(accentColors.every((color) => frameColors.has(color)), "chain: the final impact frame paints all three accent colours");
  const cloths = ["target", "target2", "target3"].map((actorId) => CHARACTER_PALETTES[actorId].cloth);
  h.check(new Set(cloths).size === 3 && cloths.every((color) => frameColors.has(color)), `chain: the frame contains the three distinguishable target palettes (${cloths.join(", ")})`);

  // ---- each target grounds itself with a scorch on its feet anchor ------------------------------
  let scorchOk = true;
  let scorchDetail = "";
  for (let index = 0; index < 3; index += 1) {
    const targetId = chain.debug.targetIds[index];
    const impactTime = timeline.impactTimes[index];
    const afterHit = Math.min(impactTime + 0.2, chain.duration - 1e-3);
    const framePlan = host.plan(chain, afterHit, { seed, facing: EAST });
    const entry = groundEntryOf(framePlan, `chain-scorch-${targetId}`);
    const impactPlan = host.plan(chain, impactTime, { seed, facing: EAST });
    const feet = anchorIn(impactPlan, targetId, "feet");
    if (!entry) {
      scorchOk = false;
      scorchDetail = `missing chain-scorch-${targetId}`;
    } else if (maxAxisError({ x: entry.groundPoint.x, y: entry.groundPoint.y, z: 0 }, feet) > 1e-9) {
      scorchOk = false;
      scorchDetail = `${targetId} scorch not on the impact-time feet anchor`;
    }
  }
  h.check(scorchOk, `chain: each hit target leaves a ground scorch on its feet anchor${scorchOk ? "" : ` (${scorchDetail})`}`);
}

function planHasAllThreeTargets(plan) {
  return ["target", "target2", "target3"].every((id) => plan.order.includes(id));
}

/* ================================================================================================
 * arcane-beam case-specific
 * ============================================================================================== */

function runBeamCase() {
  const seed = beam.defaultSeed;
  const timeline = beam.debug.timeline;

  h.section("arcane-beam: live-hand origin, traveling pulses, far-end sparks, loop seam");

  // ---- the beam origin tracks the live caster hand anchor (<= 1 px) ------------------------------
  // the sample quantizes the loop phase to a 1/60 s grid, so probe at off-grid times: the rendered origin must
  // still sit within 1 px of the *unquantized* host hand anchor at t.
  let worst = 0;
  let worstAt = "";
  let attachedOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    for (const t of [0.0937, 0.3513, 0.6007, 0.9053, 1.0479]) {
      const facing = direction.facing;
      const framePlan = host.plan(beam, t, { seed, facing });
      const anchor = anchorIn(framePlan, "caster", "hand");
      const item = framePlan.items.all.find((entry) => entry.id === "arcane-beam");
      if (!item || !item.originWorld) {
        attachedOk = false;
        continue;
      }
      if (item.actor !== "caster" || item.relativeOrder !== 1) attachedOk = false;
      const expected = project(anchor);
      const actual = project(item.originWorld);
      const err = Math.hypot(expected.x - actual.x, expected.y - actual.y);
      if (err > worst) {
        worst = err;
        worstAt = `${dirName(direction)} @${t.toFixed(2)}s`;
      }
    }
  }
  h.check(worst <= 1, `beam: rendered beam origin stays at project(resolveAnchor('caster','hand',t)) within 1px for 8 facings x 5 times (max ${worst.toFixed(3)}px at ${worstAt})`);
  h.check(attachedOk, "beam: the beam is pinned in front of the caster sprite (actor caster, relativeOrder +1)");

  // ---- the origin really moves when the hand anchor moves, and the pixels follow -----------------
  const t1 = 0.1;
  const t2 = 0.6;
  const plan1 = host.plan(beam, t1, { seed, facing: EAST });
  const plan2 = host.plan(beam, t2, { seed, facing: EAST });
  const origin1 = plan1.items.all.find((entry) => entry.id === "arcane-beam").originWorld;
  const origin2 = plan2.items.all.find((entry) => entry.id === "arcane-beam").originWorld;
  const hand1 = anchorIn(plan1, "caster", "hand");
  const hand2 = anchorIn(plan2, "caster", "hand");
  const worldShift = worldDistance(origin1, origin2);
  const screenShift = Math.hypot(project(origin1).x - project(origin2).x, project(origin1).y - project(origin2).y);
  h.check(worldDistance(hand1, hand2) > 0.1, `beam: the caster hand anchor itself moves between t=${t1}s and t=${t2}s (${worldDistance(hand1, hand2).toFixed(3)} world units)`);
  h.check(worldShift > 0.5 && screenShift > 0.5, `beam: the rendered beam origin follows it (${worldShift.toFixed(2)} world / ${screenShift.toFixed(2)} px shift)`);
  const frame1 = host.render(beam, t1, { seed, facing: EAST });
  const frame2 = host.render(beam, t2, { seed, facing: EAST });
  h.check(hasPixelNear(frame1, project(origin1), 1), "beam: the source flare paints at project(origin) in the t=0.1s frame (within 1px)");
  h.check(hasPixelNear(frame2, project(origin2), 1), "beam: the source flare paints at project(origin) in the t=0.6s frame (within 1px)");

  // ---- pulses travel along the beam --------------------------------------------------------------
  const geo1 = beam.debug.beamAt(resolverFor(beam, EAST), t1, EAST, seed);
  const geo2 = beam.debug.beamAt(resolverFor(beam, EAST), t2, EAST, seed);
  h.check(geo1.pulses.length === timeline.pulseCount && geo1.pulses.every((u) => u >= 0 && u < 1), `beam: ${timeline.pulseCount} traveling pulses, each at a valid beam fraction`);
  const shift = (((geo2.phase - geo1.phase) * timeline.pulseCount) % 1 + 1) % 1;
  const expectedPulses = geo1.pulses.map((u) => (u + shift) % 1).sort((a, b) => a - b);
  const actualPulses = [...geo2.pulses].sort((a, b) => a - b);
  const pulseTravelled = expectedPulses.every((u, i) => h.approx(u, actualPulses[i], 1e-9));
  const minimumMove = Math.min(...geo1.pulses.map((u) => Math.min(...geo2.pulses.map((v) => Math.min(Math.abs(u - v), 1 - Math.abs(u - v))))));
  h.check(pulseTravelled && minimumMove > 0.05, `beam: pulses travel along the beam (all shifted by phase*${timeline.pulseCount}, min move ${minimumMove.toFixed(3)})`);

  // ---- sparks appear at the far end -------------------------------------------------------------
  const end = beam.debug.endPoint(resolverFor(beam, EAST), EAST);
  const sparkChecks = [0.05, 0.2, 0.4, 0.6, 0.8, 1.0].map((t) => {
    const geometry = beam.debug.beamAt(resolverFor(beam, EAST), t, EAST, seed);
    return { t, geometry };
  });
  const phasesWithSparks = sparkChecks.filter(({ geometry }) => geometry.sparks.length > 0).length;
  const allSparks = sparkChecks.flatMap(({ geometry }) => geometry.sparks);
  const farthest = allSparks.reduce((max, spark) => Math.max(max, worldDistance(spark.pos, end)), 0);
  const farthestScreen = allSparks.reduce((max, spark) => {
    const a = project(spark.pos);
    const b = project(end);
    return Math.max(max, Math.hypot(a.x - b.x, a.y - b.y));
  }, 0);
  h.check(phasesWithSparks >= 4, `beam: sparks are alive at the far end across the loop (${phasesWithSparks}/6 sampled phases)`);
  h.check(allSparks.length > 20 && farthest < 100 && farthestScreen < 120, `beam: every spark stays in the far-end fountain (${allSparks.length} sparks, max ${farthest.toFixed(1)} world / ${farthestScreen.toFixed(1)} px from the end)`);
  const sparkFrame = host.render(beam, 0.4, { seed, facing: EAST });
  h.check(hasPixelNear(sparkFrame, project(end), 2), "beam: the end flare + sparks paint at the fixed far end (within 2px)");

  // ---- the far end is one fixed world point = the target's hit anchor at t=0 --------------------
  const planAtZero = host.plan(beam, 0, { seed, facing: EAST });
  const hostEnd = anchorIn(planAtZero, "target", "hit");
  let endOk = true;
  let endAllEqual = true;
  let reference = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const framePlan = host.plan(beam, 0.4, { seed, facing: direction.facing });
    const item = framePlan.items.all.find((entry) => entry.id === "arcane-beam");
    if (!item || maxAxisError(item.endWorld, hostEnd) > 1e-9) endOk = false;
    if (!reference) reference = item ? item.endWorld : null;
    else if (item && maxAxisError(item.endWorld, reference) > 1e-9) endAllEqual = false;
  }
  h.check(endOk, `beam: far end = resolveAnchor('target','hit',0) = ${fmtCoord(hostEnd)} for all 8 facings`);
  h.check(endAllEqual, "beam: the far end is a single fixed world point (identical across facings)");
  const groundItem = planAtZero.ground.find((entry) => entry.id === "arcane-beam-floor");
  h.check(!!groundItem && h.approx(groundItem.groundPoint.x, hostEnd.x, 1e-9) && h.approx(groundItem.groundPoint.y, hostEnd.y, 1e-9), "beam: the ground-light item is anchored under the far end");

  // ---- loop seam through the effect's own draw trace, across three boundary pairs ---------------
  const seamBases = [0.13, 0.47, 0.91];
  let seamOk = true;
  const seamDetail = [];
  for (const base of seamBases) {
    const a = effectFrame(beam, base).hash;
    const b = effectFrame(beam, base + beam.duration).hash;
    const c = effectFrame(beam, base + 2 * beam.duration).hash;
    if (!(a === b && b === c)) seamOk = false;
    seamDetail.push(`${base}s:${a === b && b === c ? "ok" : `FAIL`}`);
  }
  h.check(seamOk, `beam: loop seam equal across two period boundaries at three phases (${seamDetail.join(", ")})`);
  h.check(beam.frameAt(beam.duration, { seed, facing: EAST, resolveAnchor: resolverFor(beam, EAST) }).length > 0, "beam: frameAt(duration) is the wrapped first frame and still non-empty");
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
runChainCase();
runBeamCase();
await runReferencePlayers();

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - started) / 1000).toFixed(2);
const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  for (const failure of h.failures) console.log(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`\nok 3 suites, ${okCount} checks, 0 failures (${elapsed}s)`);
}