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
//                      Acceptance bug 2 (pillar occlusion, facing east seed 3 t=0.334s): the first bolt crosses the
//                      scene pillar's depth plane, so its ink is emitted as contiguous depth runs — runs behind the
//                      pillar (world y < -6) are drawn before the pillar sprite and stay stone, front runs are drawn
//                      after it and stay visible. Repro pixel (171,87) used to be "#ffffff" bolt core over the stone.
//   arcane-beam      — the beam origin tracks the live caster hand anchor (<= 1 px), it moves when the hand moves,
//                      pulses travel along the beam, sparks appear at the fixed far end (the target's hit anchor),
//                      and the loop is seam-equal across two period boundaries and continuous at the seam.
//                      Acceptance bug 1 (casting direction): the sample stages the dummy target in front along the
//                      selected facing (`scene.target.moveAt`), so for all eight facings the far end =
//                      resolveAnchor('target','hit',0) lies on the casting ray (hand->end ground cosine >= 0.999),
//                      inside the 320x180 frame. Facing west @0.45s used to aim at the fixed side-view target
//                      (hand x=-76, far end x=+81, cosine -0.932).

import { createHarness, nowMs } from "./harness.mjs";
import {
  createFakeCtx,
  createSceneHost,
  DESIGN,
  EIGHT_DIRECTIONS,
  entryOf,
  hashCalls,
  nonIntegerFills,
  pixelAt,
} from "./scene-support.mjs";
import { ACTORS, CHARACTER_PALETTES, PILLAR, SCENE_COLORS, createActorRegistry, recordCharacterPixels, resolveAnchor } from "../../scene/index.mjs";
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
 * shared geometry helpers for the two acceptance bugs
 * ============================================================================================== */

/** World ground bounds documented by the batch-1 contract (§5); the staged target must stay inside them. */
const WORLD_GROUND = Object.freeze({ minX: -150, maxX: 150, minY: -120, maxY: 120 });

/** Largest distance along `facing` before the caster's feet leave the world ground bounds. */
function maxStagedDistance(facing, feet = ACTORS.caster.world, bounds = WORLD_GROUND) {
  let max = Infinity;
  if (facing.x > 1e-9) max = Math.min(max, (bounds.maxX - feet.x) / facing.x);
  else if (facing.x < -1e-9) max = Math.min(max, (bounds.minX - feet.x) / facing.x);
  if (facing.y > 1e-9) max = Math.min(max, (bounds.maxY - feet.y) / facing.y);
  else if (facing.y < -1e-9) max = Math.min(max, (bounds.minY - feet.y) / facing.y);
  return Math.max(0, max);
}

/** The scene pillar's screen-space column body (the rectangle every interior pixel is stone-coloured in). */
function pillarColumn(project) {
  const base = project({ x: PILLAR.world.x, y: PILLAR.world.y, z: 0 });
  const top = project({ x: PILLAR.world.x, y: PILLAR.world.y, z: PILLAR.height });
  const centreX = Math.round(base.x);
  const half = PILLAR.halfWidth;
  return {
    x0: centreX - half + 2, // columnLeft from scene/art.mjs drawPillarScreen
    x1: centreX + half - 3,
    y0: Math.round(top.y) + 4,
    y1: Math.round(base.y) - 4,
  };
}

const STONE_COLORS = new Set([SCENE_COLORS.stone, SCENE_COLORS.stoneLight, SCENE_COLORS.stoneDark, SCENE_COLORS.stoneLine, SCENE_COLORS.moss]);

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
 * chain-lightning acceptance bug 2: pillar depth occlusion
 * ============================================================================================== */

/**
 * Repro: facing east, seed 3, t=0.334 s. Link 0 (hand -> target) crosses the scene pillar's depth plane; before the
 * fix its single world item used the link midpoint (world y ~ +3.4, in front of the pillar's world y=-6), so the
 * whole jagged trunk was drawn after the pillar and its behind-pillar ink painted over the stone at (171,87).
 * After the fix the trunk is cut into contiguous depth runs: back runs (ground y < -6) sort before the pillar sprite
 * and are occluded, front runs (ground y > -6) sort after it and stay visible.
 */
function runChainOcclusionCase() {
  const REPRO_SEED = 3;
  const REPRO_T = 0.334;
  const facing = EAST;
  const frame = host.render(chain, REPRO_T, { seed: REPRO_SEED, facing });
  const plan = frame.plan;
  const pillarIndex = plan.entries.findIndex((entry) => entry.label === "pillar");
  const column = pillarColumn(project);

  h.section("chain-lightning: bolt depth runs vs the scene pillar (facing east, seed 3, t=0.334s)");

  // ---- the sample's depth constant matches the real scene pillar ---------------------------------
  h.check(chain.debug.pillarDepth === PILLAR.world.y, `chain: bolt depth plane is the scene pillar ground depth (world y=${chain.debug.pillarDepth}, PILLAR.world.y=${PILLAR.world.y})`);

  // ---- repro pixel: pillar stone, not bolt ink ---------------------------------------------------
  const reproPixel = pixelAt(frame, 171, 87);
  const reproIsStone = !!reproPixel && STONE_COLORS.has(reproPixel.color);
  h.note(`probe (171,87) @ seed ${REPRO_SEED} facing east t=${REPRO_T}s: BEFORE fix = "#ffffff" (bolt core, alpha 0.997, painted by "chain-link-0" over the stone) -> AFTER fix = ${reproPixel ? `"${reproPixel.color}" alpha ${reproPixel.alpha}` : "unpainted"}`);
  h.check(reproIsStone, `chain: the behind-pillar bolt ink no longer paints the pillar interior: pixel (171,87) = ${reproPixel ? `"${reproPixel.color}"` : "unpainted"} is a stone colour (not bolt ink)`);

  // ---- plan order: every back run before the pillar, every front run after it ---------------------
  const runEntries = plan.entries.filter((entry) => /^chain-link-\d+-(back|front)-\d+$/.test(entry.label));
  const backRuns = runEntries.filter((entry) => entry.item.depthSide === "back");
  const frontRuns = runEntries.filter((entry) => entry.item.depthSide === "front");
  const indexOf = new Map(plan.entries.map((entry, index) => [entry, index]));
  h.check(pillarIndex >= 0, "chain: the scene pillar is in the depth-sorted plan");
  h.check(backRuns.length > 0 && frontRuns.length > 0, `chain: the repro frame carries both behind-pillar and front-of-pillar bolt runs (${backRuns.length} back, ${frontRuns.length} front)`);
  h.check(backRuns.every((entry) => indexOf.get(entry) < pillarIndex), `chain: every behind-pillar bolt run draws BEFORE the pillar sprite (${backRuns.map((entry) => entry.label).join(", ")})`);
  h.check(frontRuns.every((entry) => indexOf.get(entry) > pillarIndex), `chain: every front-of-pillar bolt run draws AFTER the pillar sprite (${frontRuns.map((entry) => entry.label).join(", ")})`);
  const depth = chain.debug.pillarDepth;
  h.check(
    backRuns.every((entry) => entry.item.groundPoint.y < depth) && frontRuns.every((entry) => entry.item.groundPoint.y > depth),
    "chain: each run's world sort anchor is on the correct side of the pillar depth plane (back y < -6 < front y)",
  );
  h.check(
    backRuns.some((entry) => entry.label.startsWith("chain-link-0-")) && frontRuns.some((entry) => entry.label.startsWith("chain-link-0-")),
    "chain: the crossing repro link (link 0, hand -> target) is split into both a behind and a front run",
  );
  h.note(`plan order @ t=${REPRO_T}s: ${plan.order.join(" | ")}`);
  h.note(`back runs (before pillar): ${backRuns.map((entry) => entry.label).join(", ")}`);
  h.note(`front runs (after pillar): ${frontRuns.map((entry) => entry.label).join(", ")}`);

  // ---- the split is contiguous and one-sided (what makes the host sort correct) -------------------
  const anchors = chain.castAnchors(resolverFor(chain, facing), facing);
  const link0 = chain.linksOf(anchors)[0];
  const flick = Math.floor(REPRO_T * chain.debug.timeline.flickHz);
  const trunkRuns = chain.debug.splitDepthRuns(chain.boltPathOf(link0, REPRO_SEED, flick));
  const oneSided = trunkRuns.every((run) => run.points.every((point) => (run.side === "back" ? point.y <= depth + 1e-9 : point.y >= depth - 1e-9)));
  h.check(trunkRuns.filter((run) => run.side === "back").length >= 1 && trunkRuns.filter((run) => run.side === "front").length >= 1, `chain: splitDepthRuns cuts the repro trunk into contiguous runs (${trunkRuns.map((run) => `${run.side}:${run.points.length}`).join(", ")})`);
  h.check(oneSided, "chain: every depth run is contiguous and stays on one side of the pillar depth plane");
  h.check(chain.debug.pillarDepth === -6, "chain: the documented pillar ground depth (world y=-6) is what the runs are cut at");

  // ---- at least one front-of-pillar bolt pixel is visible over the stone --------------------------
  const boltColors = new Set([...chain.debug.ramp, "#ffffff"]);
  const frontCandidates = [];
  for (const run of trunkRuns.filter((candidate) => candidate.side === "front")) {
    for (let i = 0; i < run.points.length - 1; i += 1) {
      const a = project(run.points[i]);
      const b = project(run.points[i + 1]);
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
      for (let s = 0; s <= steps; s += 1) {
        const x = Math.round(a.x + ((b.x - a.x) * s) / steps);
        const y = Math.round(a.y + ((b.y - a.y) * s) / steps);
        if (x < column.x0 || x > column.x1 || y < column.y0 || y > column.y1) continue;
        const painted = pixelAt(frame, x, y);
        if (!painted || !boltColors.has(painted.color)) continue;
        // prefer the candidate furthest from the pillar-column borders: the strongest "covers the stone" probe
        const margin = Math.min(x - column.x0, column.x1 - x, y - column.y0, column.y1 - y);
        frontCandidates.push({ x, y, color: painted.color, margin });
      }
    }
  }
  frontCandidates.sort((a, b) => b.margin - a.margin || a.y - b.y || a.x - b.x);
  const frontProbe = frontCandidates[0] ?? null;
  h.check(frontProbe !== null, `chain: at least one front-of-pillar bolt pixel stays visible over the stone${frontProbe ? ` — (${frontProbe.x},${frontProbe.y}) = "${frontProbe.color}"` : " (none found)"}`);
  if (frontProbe) h.note(`probe (${frontProbe.x},${frontProbe.y}) @ t=${REPRO_T}s = "${frontProbe.color}" (bolt ink on top of the pillar: the run is in front, so the pillar must NOT occlude it; ${frontCandidates.length} front-run pixels inside the pillar column are bolt-coloured)`);

  // ---- the same depth ordering holds for every facing and across the timeline --------------------
  let orderOk = true;
  let sideOk = true;
  const probeTimes = [0.14, 0.2, REPRO_T, 0.45, 0.7, 1.0, 1.2];
  for (const time of probeTimes) {
    for (const direction of EIGHT_DIRECTIONS) {
      const testPlan = host.plan(chain, time, { seed: REPRO_SEED, facing: direction.facing });
      const pillarAt = testPlan.entries.findIndex((entry) => entry.label === "pillar");
      const position = new Map(testPlan.entries.map((entry, index) => [entry, index]));
      for (const entry of testPlan.entries) {
        if (!entry.label.startsWith("chain-link-")) continue;
        const runSide = entry.item.depthSide;
        if (runSide !== "back" && runSide !== "front") {
          sideOk = false;
          continue;
        }
        const back = runSide === "back";
        if ((back && !(entry.item.groundPoint.y < depth)) || (!back && !(entry.item.groundPoint.y > depth))) sideOk = false;
        if (back !== position.get(entry) < pillarAt) orderOk = false;
      }
    }
  }
  h.check(sideOk, "chain: every bolt world item is a depth run anchored on the correct side of the pillar for 8 facings x 7 times");
  h.check(orderOk, "chain: behind-pillar runs sort before and front runs sort after the pillar sprite for 8 facings x 7 times");

  // ---- preserved: hit order, 1e-9 hit anchors over 8 facings, one-shot tail cleanup ---------------
  const impacts = chain.impactsOf(resolverFor(chain, facing), facing);
  h.check(impacts.map((impact) => impact.targetId).join(" -> ") === "target -> target2 -> target3", "chain: hit order target -> target2 -> target3 preserved after the depth split");
  let hitAnchorWorst = 0;
  for (let index = 0; index < 3; index += 1) {
    for (const direction of EIGHT_DIRECTIONS) {
      const impactTime = chain.debug.timeline.impactTimes[index];
      const targetId = chain.debug.targetIds[index];
      const impactPlan = host.plan(chain, impactTime, { seed: REPRO_SEED, facing: direction.facing });
      const hostHit = anchorIn(impactPlan, targetId, "hit");
      const path = chain.chainPathAt(resolverFor(chain, direction.facing), direction.facing, impactTime, REPRO_SEED);
      hitAnchorWorst = Math.max(hitAnchorWorst, maxAxisError(path[path.length - 1], hostHit));
    }
  }
  h.check(hitAnchorWorst <= 1e-9, `chain: bolt tip still lands on the target hit anchor within 1e-9 over 8 facings x 3 impacts after the depth split (max err ${hitAnchorWorst.toExponential(1)})`);
  h.check(chain.frameAt(chain.duration, { seed: REPRO_SEED, facing, resolveAnchor: resolverFor(chain, facing) }).length === 0, "chain: 1.8s one-shot tail cleanup kept (frameAt(duration) returns [])");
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

  // ---- ACCEPTANCE BUG 1: the dummy target is staged in front along the selected facing -----------
  // Before the fix the far end was the fixed side-view target (82,-30) whatever the facing: facing west @0.45s the
  // hand was at x=-76.279 while the far end was at x=+80.894 (ground cosine -0.932), so the beam pointed east. The
  // sample now exports `scene.target.moveAt`, staging the dummy at caster feet + facing * d (d clamped into the world
  // ground bounds) and the far end stays resolveAnchor("target","hit",0), i.e. always on the casting ray.
  const casterFeet = ACTORS.caster.world;
  const reproT = 0.45;
  h.check(!!beam.scene && !!beam.scene.target && typeof beam.scene.target.moveAt === "function", "beam: the sample exports a scene descriptor that re-stages the dummy target (scene.target.moveAt)");

  let stagedOk = true;
  let stagedDetail = "";
  let farEndOk = true;
  const groundLightOk = [];
  let dotWorst = 1;
  let dotWorstAt = "";
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const plan45 = host.plan(beam, reproT, { seed, facing });
    const plan0 = host.plan(beam, 0, { seed, facing });
    // staged target: caster feet + facing * d, with d clamped so the target stays inside the world ground bounds
    const expectedDistance = Math.min(timeline.targetDistance, maxStagedDistance(facing, casterFeet));
    const expectedFeet = { x: casterFeet.x + facing.x * expectedDistance, y: casterFeet.y + facing.y * expectedDistance, z: 0 };
    const feet = anchorIn(plan45, "target", "feet");
    const feetErr = maxAxisError(feet, expectedFeet);
    const insideBounds = feet.x >= WORLD_GROUND.minX - 1e-9 && feet.x <= WORLD_GROUND.maxX + 1e-9 && feet.y >= WORLD_GROUND.minY - 1e-9 && feet.y <= WORLD_GROUND.maxY + 1e-9;
    if (!(feetErr <= 1e-9) || !(expectedDistance > 0) || !insideBounds) {
      stagedOk = false;
      stagedDetail = `${dirName(direction)} feetErr=${feetErr} d=${expectedDistance.toFixed(2)} insideBounds=${insideBounds}`;
    }
    const hand = anchorIn(plan45, "caster", "hand");
    const item = plan45.items.all.find((entry) => entry.id === "arcane-beam");
    const farEndAnchor = anchorIn(plan0, "target", "hit");
    if (!item || maxAxisError(item.endWorld, farEndAnchor) > 1e-9) farEndOk = false;
    const gdx = (item?.endWorld.x ?? 0) - hand.x;
    const gdy = (item?.endWorld.y ?? 0) - hand.y;
    const cosine = (gdx * facing.x + gdy * facing.y) / Math.hypot(gdx, gdy);
    if (cosine < dotWorst) {
      dotWorst = cosine;
      dotWorstAt = dirName(direction);
    }
    const groundItem = plan0.ground.find((entry) => entry.id === "arcane-beam-floor");
    groundLightOk.push(!!groundItem && h.approx(groundItem.groundPoint.x, farEndAnchor.x, 1e-9) && h.approx(groundItem.groundPoint.y, farEndAnchor.y, 1e-9));
  }
  h.check(stagedOk, `beam: for all 8 facings the target feet = caster feet + facing * ${timeline.targetDistance}, clamped inside the world ground bounds${stagedOk ? "" : ` (${stagedDetail})`}`);
  h.check(farEndOk, "beam: far end = resolveAnchor('target','hit',0) on the staged target for all 8 facings (max err 0)");
  h.check(dotWorst >= 0.999, `beam: hand -> far end world ground direction follows the selected facing for all 8 facings (worst cosine ${dotWorst.toFixed(6)} at ${dotWorstAt} @${reproT}s >= 0.999)`);
  h.check(groundLightOk.every(Boolean), "beam: the ground-light item is anchored under the staged far end for all 8 facings");
  // same alignment for every phase of the loop, not only at the repro time
  const dotTimes = [0, 0.0937, 0.23, 0.45, 0.6, 0.84, 1.05, 1.16];
  let allPhaseDotWorst = 1;
  let allPhaseDotAt = "";
  for (const direction of EIGHT_DIRECTIONS) {
    for (const t of dotTimes) {
      const plan = host.plan(beam, t, { seed, facing: direction.facing });
      const hand = anchorIn(plan, "caster", "hand");
      const item = plan.items.all.find((entry) => entry.id === "arcane-beam");
      const gdx = item.endWorld.x - hand.x;
      const gdy = item.endWorld.y - hand.y;
      const cosine = (gdx * direction.facing.x + gdy * direction.facing.y) / Math.hypot(gdx, gdy);
      if (cosine < allPhaseDotWorst) {
        allPhaseDotWorst = cosine;
        allPhaseDotAt = `${dirName(direction)} @${t.toFixed(3)}s`;
      }
    }
  }
  h.check(allPhaseDotWorst >= 0.999, `beam: the beam points along the facing across the whole loop (8 facings x ${dotTimes.length} phases, worst cosine ${allPhaseDotWorst.toFixed(6)} at ${allPhaseDotAt})`);
  // the residual z offset of the target's chest is upstream scene geometry, not aiming error: the full 3D cosine
  // stays well above 0.99 (a 3D-normalised >= 0.999 is impossible because the hand sits ~5 world units above the
  // hit anchor and the facing only spans the ground plane).
  const westPlan = host.plan(beam, reproT, { seed, facing: { x: -1, y: 0 } });
  const westItem = westPlan.items.all.find((entry) => entry.id === "arcane-beam");
  const westHand = anchorIn(westPlan, "caster", "hand");
  const westGdx = westItem.endWorld.x - westHand.x;
  const westGdy = westItem.endWorld.y - westHand.y;
  const westGdz = westItem.endWorld.z - westHand.z;
  const west3D = (westGdx * -1) / Math.hypot(westGdx, westGdy, westGdz);
  h.check(west3D >= 0.99, `beam: full 3D hand->end cosine (incl. the chest's z offset) is ${west3D.toFixed(6)} >= 0.99 for the west repro`);
  h.note(`facing west @${reproT}s: BEFORE fix hand=(-76.279, 31.600, 19.450) far end=(80.894, -29.534, 14.092) ground cosine -0.932 (beam aimed east, opposite the facing)`);
  h.note(`facing west @${reproT}s: AFTER fix hand=${fmtCoord(westHand)} far end=${fmtCoord(westItem.endWorld)} ground cosine ${((westGdx * -1) / Math.hypot(westGdx, westGdy)).toFixed(6)}`);

  // ---- far end / end flare / spark fountain stay inside the 320x180 design frame -------------------
  // The staged distance is chosen so the far end and its flare sit inside the frame with a margin for every facing;
  // the spark fountain is contained too, apart from a few end-of-life particles on the southern facings (see note).
  const FLARE_RADIUS = 19; // shock rings reach 3 + 15 px, rays 16 px; 19 is a conservative bound
  let endInsideOk = true;
  let flareInsideOk = true;
  const insideDetail = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const end = anchorIn(host.plan(beam, 0, { seed, facing }), "target", "hit");
    const screen = project(end);
    const endInside = screen.x >= 4 && screen.x <= DESIGN.width - 5 && screen.y >= 4 && screen.y <= DESIGN.height - 5;
    const flareInside = screen.x - FLARE_RADIUS >= 2 && screen.x + FLARE_RADIUS <= DESIGN.width - 3 && screen.y - FLARE_RADIUS >= 2 && screen.y + FLARE_RADIUS <= DESIGN.height - 3;
    if (!endInside) endInsideOk = false;
    if (!flareInside) flareInsideOk = false;
    insideDetail.push(`${dirName(direction)}(${screen.x.toFixed(0)},${screen.y.toFixed(0)})`);
  }
  h.check(endInsideOk, `beam: the far end stays inside the 320x180 design frame with a small margin for all 8 facings (${insideDetail.join(" ")})`);
  h.check(flareInsideOk, `beam: the far-end flare (shock rings / rays, radius <= ${FLARE_RADIUS}px) stays inside the design frame for all 8 facings`);
  let sparkTotal = 0;
  let sparkOutside = 0;
  let sparkWorst = 0;
  let sparkPhaseCount = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const end = anchorIn(host.plan(beam, 0, { seed, facing }), "target", "hit");
    for (let step = 0; step < timeline.loopFrames; step += 1) {
      const phase = step / timeline.loopFrames;
      const geometry = beam.debug.beamAt(resolverFor(beam, facing), phase * beam.duration, facing, seed);
      sparkPhaseCount += 1;
      for (const spark of beam.debug.sparksAt(geometry.origin, end, phase, seed)) {
        const q = project(spark.pos);
        sparkTotal += 1;
        const overflow = Math.max(-q.x, q.x - (DESIGN.width - 1), -q.y, q.y - (DESIGN.height - 1), 0);
        if (overflow > 0) {
          sparkOutside += 1;
          sparkWorst = Math.max(sparkWorst, overflow);
        }
      }
    }
  }
  const sparkInsideRatio = (sparkTotal - sparkOutside) / sparkTotal;
  h.check(sparkInsideRatio >= 0.995 && sparkWorst <= 4, `beam: the far-end spark fountain stays inside the design frame (${(sparkInsideRatio * 100).toFixed(2)}% of ${sparkTotal} sampled sparks inside, ${sparkOutside} end-of-life particles dip at most ${sparkWorst.toFixed(2)}px past the bottom edge, ${sparkPhaseCount} phases)`);
  h.note(`spark containment residual: ${sparkOutside}/${sparkTotal} sampled spark positions cross the frame edge by <= ${sparkWorst.toFixed(2)}px (only the s/se facings, particles at the end of the gravity arc; the far end itself is fully inside)`);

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

  // ---- continuous motion through the seam (equality alone could also mean a hard freeze) ----------
  const delta = 1 / timeline.loopFps;
  let seamEndOk = true;
  let seamJumpWorst = 0;
  let seamJumpAt = "";
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const before = host.plan(beam, beam.duration - delta, { seed, facing });
    const after = host.plan(beam, 0, { seed, facing });
    const itemBefore = before.items.all.find((entry) => entry.id === "arcane-beam");
    const itemAfter = after.items.all.find((entry) => entry.id === "arcane-beam");
    if (!itemBefore || !itemAfter || maxAxisError(itemBefore.endWorld, itemAfter.endWorld) > 1e-9) seamEndOk = false;
    const a = project(itemBefore.originWorld);
    const b = project(itemAfter.originWorld);
    const jump = Math.hypot(a.x - b.x, a.y - b.y);
    if (jump > seamJumpWorst) {
      seamJumpWorst = jump;
      seamJumpAt = dirName(direction);
    }
  }
  h.check(seamEndOk, "beam: the far end is continuous across the loop seam (the staged target's hit anchor is the same fixed world point on both sides of the boundary)");
  h.check(seamJumpWorst <= 1.5, `beam: the live-hand origin keeps moving continuously through the seam for all 8 facings (worst ${seamJumpWorst.toFixed(2)}px < 1.5px between the last and the first 1/60s phase, ${seamJumpAt})`);
  const phaseBefore = beam.debug.phaseOf(beam.duration - delta).phase;
  const phaseAfter = beam.debug.phaseOf(0).phase;
  const pulseStep = timeline.pulseCount * (delta / beam.duration);
  const carried = beam.debug.pulsesAt(phaseBefore).map((u) => (((u + pulseStep) % 1) + 1) % 1).sort((a, b) => a - b);
  const landed = beam.debug.pulsesAt(phaseAfter).sort((a, b) => a - b);
  h.check(carried.length === landed.length && carried.every((u, i) => Math.abs(u - landed[i]) <= 1e-12), `beam: the ${timeline.pulseCount} traveling pulses advance by exactly one phase step through the seam (${(pulseStep * 100).toFixed(2)}% of the beam), so the energy keeps moving`);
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

// Real target pixels vs hit anchors for arcane-beam, 8 directions at the acceptance beat 0.45s.
// The staged dummy target is moved along the casting facing; its sprite faces the caster, so the
// project must use the scene facing for moveAt and the sprite facing only for the drawing orientation.
function runBeamPixelAlignment() {
  const host = createSceneHost();
  const t = 0.45;
  const registry = createActorRegistry(beam.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let east = null;
  let snapshotOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveAnchor("target", "hit", t, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(beam, t, { seed: beam.defaultSeed, facing });
    let best = Infinity;
    for (const fill of frame.fills) {
      if (fill.color !== CHARACTER_PALETTES.target.chest) continue;
      const d = Math.hypot(fill.x + fill.w / 2 - hitPx.x, fill.y + fill.h / 2 - hitPx.y);
      if (d < best) best = d;
    }
    if (!Number.isFinite(best)) best = 999;
    if (best > worst) { worst = best; worstDir = direction.id; }
    if (direction.id === "e") east = best;
    const caster = resolveAnchor("caster", "feet", t, { facing, registry });
    const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: { x: dir.x / len, y: dir.y / len },
      sceneFacing: facing,
      time: t,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing({ x: 1, y: 0 });
  h.check(worst <= 1.5, `[arc-beam] 八方向真实目标胸口像素与 resolveAnchor(target,hit,0.45s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px）`);
  h.check(snapshotOk, `[arc-beam] 八方向 characterPixels 像素快照与同一帧精灵/命中挂点一致（允许 ≤2.5px 像素中心误差）`);
  h.check(east !== null && east <= 1.5, `[arc-beam] 复跑朝东 0.45s：目标胸口像素距命中挂点 ${east === null ? "∞" : east.toFixed(2)}px（修复前 125.80px）`);
}

h.section("generic delivery contract (interface / determinism / 8 directions / lifecycle / perf)");
runGenericContract();
runChainCase();
runChainOcclusionCase();
runBeamCase();
runBeamPixelAlignment();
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