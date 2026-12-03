// Sample 3 acceptance: the sweep arc is rebuilt from the ground facing, afterimages keep the spatial anchors they
// were born at, they are recalled oldest-first one by one, every bead ends at the *current* hand anchor, the last
// burst lands in the palm, and the near/far parts of the arc are handed to the scene's front/back layers.
import * as afterimageSample from "../fx/afterimage-recall.mjs";
import { FACING_8 } from "../lib/math.mjs";
import { createMockScene } from "../lib/scene.mjs";
import { actorEntries } from "../lib/actors.mjs";
import { createFakeCtx } from "./fake-ctx.mjs";
import { standardScene, trace } from "./support.mjs";

const { frameAt, debug } = afterimageSample;
const { timeline } = debug;

export const title = "afterimage-recall: facing arc, fixed anchors, ordered recall, live hand, live-sweep layering";

const ghostsIn = (items) => items.filter((item) => /^recall-ghost-\d+$/.test(item.id));
const ghostFlashes = (items) => items.filter((item) => /^recall-ghost-\d+-flash$/.test(item.id));
const beadIn = (items, j) => items.find((item) => item.id === `recall-bead-${j}`);

/**
 * Task-22 scene anchors (work/oblique/scene/layout.mjs @ 324b191), replicated here so the sample regression exercises
 * the same hand/feet depth motion that exposed the disappearing tip: caster base (-70, 34), hand = base + facing*reach
 * + right*side with breathing/cast raise, feet fixed. The tip crosses the caster depth line around t=0.215 for NE/SW.
 */
function task22Resolver(facing) {
  const base = { caster: { x: -70, y: 34 }, target: { x: 82, y: -30 } };
  const directions = { caster: facing, target: { x: -facing.x, y: -facing.y } };
  const bump01 = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x));
  return (actor, hook, time = 0) => {
    const b = base[actor];
    const d = directions[actor];
    const right = { x: -d.y, y: d.x };
    const phase = actor === "caster" ? 0 : 1.7;
    if (hook === "feet") return { x: b.x, y: b.y, z: 0 };
    if (hook === "hand") {
      const sway = Math.sin(time * 1.9 + phase);
      const reach = 5.6 + 0.9 * sway;
      const side = 2.4;
      const breathe = 1.0 * Math.sin(time * 2.3 + phase * 1.3);
      const cast = 2.4 * bump01(Math.min(1, Math.max(0, time / 0.85)));
      return { x: b.x + d.x * reach + right.x * side, y: b.y + d.y * reach + right.y * side, z: 16.2 + breathe + cast };
    }
    const breath = 0.9 * Math.sin(time * 1.7 + phase);
    return { x: b.x + d.x * 1.2, y: b.y + d.y * 1.2, z: 13.2 + breath };
  };
}
const task22Project = ({ x, y, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });

export async function run(h) {
  h.check(timeline.sw0 < timeline.sw1 && timeline.sw1 < timeline.hold && timeline.hold <= timeline.r0, `timeline: sweep ${timeline.sw0}-${timeline.sw1}s, hold until ${timeline.hold}s, recall from ${timeline.r0}s`);
  h.check(h.approx(timeline.burst, 1.25, 1e-12) && h.approx(timeline.clear, 1.5, 1e-12), "burst at 1.25s, clear at 1.5s (duration 1.6s)");

  // ---- the arc is rebuilt from the facing: rotating the facing rotates the arc around the hand ------
  const base = { x: 0, y: 0, z: 30 };
  const arcRight = debug.buildArc({ x: 1, y: 0 }, base);
  const arcDown = debug.buildArc({ x: 0, y: 1 }, base);
  h.check(h.approx(arcRight.length, arcDown.length, 1e-9), "arc length is invariant under facing");
  let rotated = true;
  for (const theta of [-70, -40, 0, 35, 70].map((d) => (d * Math.PI) / 180)) {
    const p1 = arcRight.at(theta);
    const p2 = arcDown.at(theta);
    const d1 = { x: p1.x - base.x, y: p1.y - base.y };
    const d2 = { x: p2.x - base.x, y: p2.y - base.y };
    // rotating the ground facing +90° rotates the arc's ground offset by +90°: (x, y) -> (-y, x)
    if (!h.approx(d2.x, -d1.y, 1e-9) || !h.approx(d2.y, d1.x, 1e-9)) rotated = false;
    if (!h.approx(p1.z, p2.z, 1e-9)) rotated = false;
  }
  h.check(rotated, "buildArc: facing +90° rotates every arc point +90° around the hand (z unchanged)");

  // ---- six crescents: spawn order, fixed spatial anchors ------------------------------------------
  const scene = standardScene();
  const ghosts = debug.ghostAnchors(scene.resolveAnchor, { x: 1, y: 0 });
  h.check(ghosts.length === 6, `six crescent afterimages (got ${ghosts.length})`);
  let orderOk = true;
  for (let j = 1; j < ghosts.length; j++) {
    if (!(ghosts[j].ap >= ghosts[j - 1].ap) || !(ghosts[j].r > ghosts[j - 1].r)) orderOk = false;
  }
  h.check(orderOk, "afterimages appear front-to-back in sweep order and recall oldest-first");
  const anchors = ghosts.map((g) => g.mid);
  h.check(anchors.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)), "every afterimage has a finite world-space anchor");

  // the anchors do not move with the caster: freeze the cast, then move the body after 0.3s
  const moving = createMockScene({
    caster: {
      x: -40,
      y: -20,
      facing: { x: 1, y: 0 },
      moveAt: (t) => ({ x: -40 + (t > 0.3 ? 40 * Math.min(1, t - 0.3) : 0), y: -20 }),
    },
    target: { x: 80, y: 10, facing: { x: -1, y: 0 } },
  });
  const feetAt0 = moving.resolveAnchor("caster", "feet", 0);
  const feetAt042 = moving.resolveAnchor("caster", "feet", 0.42);
  h.check(Math.hypot(feetAt042.x - feetAt0.x, feetAt042.y - feetAt0.y) > 1, "the moving scene really moves the caster after 0.3s");
  const staticAnchors = debug.ghostAnchors(scene.resolveAnchor, { x: 1, y: 0 });
  const movingAnchors = debug.ghostAnchors(moving.resolveAnchor, { x: 1, y: 0 });
  h.check(staticAnchors.every((g, i) => h.approx(g.mid.x, movingAnchors[i].mid.x, 1e-9) && h.approx(g.mid.y, movingAnchors[i].mid.y, 1e-9)), "afterimage anchors come from the committed cast, not the moving body");

  const at034 = frameAt(0.34, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: moving.resolveAnchor });
  const at042 = frameAt(0.42, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: moving.resolveAnchor });
  const anchorsAt = (items) => new Map(ghostsIn(items).map((item) => [item.id, `${item.groundPoint.x.toFixed(6)},${item.groundPoint.y.toFixed(6)}`]));
  const a1 = anchorsAt(at034);
  const a2 = anchorsAt(at042);
  let spatialOk = a1.size > 0 && a2.size > 0;
  for (const [id, key] of a1) if (a2.get(id) !== key) spatialOk = false;
  // the ground sort anchors are exactly the world midpoints of the committed arc, not the (moved) caster feet
  for (const [id, key] of a2) {
    const j = Number(id.split("-").at(-1));
    const expected = `${movingAnchors[j].mid.x.toFixed(6)},${movingAnchors[j].mid.y.toFixed(6)}`;
    if (key !== expected) spatialOk = false;
  }
  h.check(spatialOk, `afterimage ground anchors stay at their birth points while the caster walks (${a2.size} ghosts at 0.34s/0.42s)`);

  // ---- movement *during* the sweep: each crescent must lock the hand position queried at its own spawn time,
  // so unlike the old commit-time base these anchors no longer coincide with the static case -------------------
  const swingMove = createMockScene({
    caster: {
      x: -40,
      y: -20,
      facing: { x: 1, y: 0 },
      moveAt: (t) => ({ x: -40 + (t > 0.1 ? 60 * Math.min(1, (t - 0.1) / 0.23) : 0), y: -20 }),
    },
    target: { x: 80, y: 10, facing: { x: -1, y: 0 } },
  });
  const staticGhosts = debug.ghostAnchors(scene.resolveAnchor, { x: 1, y: 0 });
  const swingGhosts = debug.ghostAnchors(swingMove.resolveAnchor, { x: 1, y: 0 });
  let spawnOk = true;
  let swingDiffers = 0;
  for (let j = 0; j < 6; j++) {
    const g = swingGhosts[j];
    const spawnHand = debug.handAt(swingMove.resolveAnchor, g.ap);
    const expected = debug.buildArc({ x: 1, y: 0 }, spawnHand).atS(g.s0 + (g.s1 - g.s0) / 2).p;
    if (!h.approx(g.mid.x, expected.x, 1e-9) || !h.approx(g.mid.y, expected.y, 1e-9) || !h.approx(g.mid.z, expected.z, 1e-9)) spawnOk = false;
    if (Math.hypot(g.mid.x - staticGhosts[j].mid.x, g.mid.y - staticGhosts[j].mid.y) > 1) swingDiffers++;
  }
  h.check(spawnOk, "each crescent queries the caster hand at its own spawn time and locks that world anchor");
  h.check(swingDiffers === 6, `moving the caster 60 units during the sweep changes all six frozen anchors (${swingDiffers}/6)`);
  const swingHold1 = frameAt(0.33, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: swingMove.resolveAnchor });
  const swingHold2 = frameAt(0.42, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: swingMove.resolveAnchor });
  const swingAnchorsAt = (items) => new Map(ghostsIn(items).map((item) => [item.id, `${item.groundPoint.x.toFixed(6)},${item.groundPoint.y.toFixed(6)}`]));
  const sw1 = swingAnchorsAt(swingHold1);
  const sw2 = swingAnchorsAt(swingHold2);
  let swingFrozen = sw1.size === 6;
  for (const [id, key] of sw1) {
    if (sw2.get(id) !== key) swingFrozen = false;
    const j = Number(id.split("-").at(-1));
    const expected = `${swingGhosts[j].mid.x.toFixed(6)},${swingGhosts[j].mid.y.toFixed(6)}`;
    if (key !== expected) swingFrozen = false;
  }
  h.check(swingFrozen, "the moving-sweep crescents stay frozen at those spawn anchors through the hold frame (0.33s / 0.42s)");
  const swingDirect = trace(afterimageSample, 0.33, { scene: swingMove, seed: 3 }).hash;
  for (const tt of [0.1, 0.16, 0.2, 0.26, 0.3]) trace(afterimageSample, tt, { scene: swingMove, seed: 3 }); // "playback"
  const swingReplayed = trace(afterimageSample, 0.33, { scene: swingMove, seed: 3 }).hash;
  h.check(swingDirect === swingReplayed, "jumping straight to the hold frame equals reaching it through sequential frames (moving sweep)");

  // ---- recall: oldest first, one at a time, each flares then vanishes ------------------------------
  const schedule = debug.recallSchedule();
  h.check(schedule.every((s, j) => j === 0 || s.recall > schedule[j - 1].recall), "recall schedule is strictly ordered (0.45s + j*0.1333s)");
  const holdItems = frameAt(timeline.r0 - 1e-4, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
  h.check(ghostsIn(holdItems).length === 6 && ghostFlashes(holdItems).length === 0, "just before the first recall all six crescents are still hanging");
  let recallOk = true;
  for (let j = 0; j < 6; j++) {
    const tGone = schedule[j].flareEnd + 0.005;
    if (tGone >= timeline.clear) continue;
    const items = frameAt(tGone, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
    const gone = !ghostsIn(items).some((item) => item.id === `recall-ghost-${j}`) && !ghostFlashes(items).some((item) => item.id === `recall-ghost-${j}-flash`);
    const earlierStillThere = j + 1 >= 6 || ghostsIn(items).some((item) => item.id === `recall-ghost-${j + 1}`);
    if (!gone || !earlierStillThere) recallOk = false;
  }
  h.check(recallOk, "each crescent vanishes after its own recall beat, while the not-yet-recalled ones stay");
  const flashItems = frameAt(timeline.r0 + 0.01, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
  h.check(ghostFlashes(flashItems).some((item) => item.id === "recall-ghost-0-flash"), "the recalled crescent flares white (hot pass) before it is gone");

  // ---- beads return to the *current* hand anchor -------------------------------------------------
  let beadOk = true;
  for (let j = 0; j < 6; j++) {
    const arrival = schedule[j].arrival;
    const hand = debug.handAt(moving.resolveAnchor, arrival);
    const ghost = movingAnchors[j];
    const end = debug.beadAt(ghost, hand, 1);
    if (Math.hypot(end.x - hand.x, end.y - hand.y, end.z - hand.z) > 1e-9) beadOk = false;
    const items = frameAt(arrival, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: moving.resolveAnchor });
    const bead = beadIn(items, j);
    if (!bead || Math.hypot(bead.groundPoint.x - hand.x, bead.groundPoint.y - hand.y) > 1e-6) beadOk = false;
    if (!bead || bead.actor !== "caster") beadOk = false;
  }
  h.check(beadOk, "every recall bead ends at the live hand anchor at its arrival time (caster moved meanwhile)");

  // ---- the last bead / closing burst align with the current palm ---------------------------------
  const burstHand = debug.handAt(scene.resolveAnchor, timeline.burst);
  const burstItems = frameAt(timeline.burst, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
  const palm = burstItems.find((item) => item.id === "recall-palm");
  h.check(!!palm && h.approx(palm.groundPoint.x, burstHand.x, 1e-9) && h.approx(palm.groundPoint.y, burstHand.y, 1e-9), "the closing burst is aligned with the live palm (recall-palm groundPoint = hand anchor)");
  const lastArrival = schedule[5].arrival;
  const lastHand = debug.handAt(scene.resolveAnchor, lastArrival);
  const lastEnd = debug.beadAt(ghosts[5], lastHand, 1);
  h.check(h.approx(lastEnd.x, lastHand.x, 1e-9) && h.approx(lastEnd.y, lastHand.y, 1e-9) && h.approx(lastEnd.z, lastHand.z, 1e-9), "the last bead lands in the fist before the burst");

  // ---- layer split: near half in front of the actor, far half behind -----------------------------
  const feetHold = scene.resolveAnchor("caster", "feet", 0.33);
  const holdFrame = frameAt(0.33, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
  const ghostItems = ghostsIn(holdFrame);
  const front = ghostItems.filter((item) => item.relativeOrder === 1);
  const back = ghostItems.filter((item) => item.relativeOrder === -1);
  h.check(front.length > 0 && back.length > 0, `the arc is handed to both layers (${front.length} in front / ${back.length} behind at t=0.33s)`);
  let splitOk = true;
  for (const item of ghostItems) {
    const ghost = ghosts.find((g) => item.id === `recall-ghost-${g.j}`);
    const expect = debug.relativeOrderFor(ghost.mid, feetHold);
    if (item.relativeOrder !== expect) splitOk = false;
    if (item.actor !== "caster") splitOk = false;
    if (expect === 1 && !(ghost.mid.y >= feetHold.y)) splitOk = false;
    if (expect === -1 && !(ghost.mid.y < feetHold.y)) splitOk = false;
  }
  h.check(splitOk, "near-camera crescents (+1) are drawn after the caster, far ones (-1) before it");
  let allFacingsConsistent = true;
  for (const facing of FACING_8) {
    const s = createMockScene({ caster: { x: 0, y: 0, facing }, target: { x: 50, y: 0, facing: { x: -1, y: 0 } } });
    const items = frameAt(0.33, { seed: 3, facing, resolveAnchor: s.resolveAnchor });
    const f = s.resolveAnchor("caster", "feet", 0.33);
    for (const item of ghostsIn(items)) {
      const j = Number(item.id.split("-").at(-1));
      const expected = debug.relativeOrderFor(debug.ghostAnchors(s.resolveAnchor, facing)[j].mid, f);
      if (item.relativeOrder !== expected) allFacingsConsistent = false;
    }
  }
  h.check(allFacingsConsistent, "layer assignment follows the depth rule for all eight facings");

  // facing north (screen-up): the whole sweep is on the far side of the actor => every crescent is the back layer
  const north = createMockScene({ caster: { x: 0, y: 0, facing: { x: 0, y: -1 } }, target: { x: 50, y: 0, facing: { x: 0, y: 1 } } });
  const northGhosts = debug.ghostAnchors(north.resolveAnchor, { x: 0, y: -1 });
  const northFeet = north.resolveAnchor("caster", "feet", 0.33);
  const northItems = frameAt(0.33, { seed: 3, facing: { x: 0, y: -1 }, resolveAnchor: north.resolveAnchor });
  const northGhostItems = ghostsIn(northItems);
  h.check(northGhostItems.length === 6 && northGhostItems.every((item) => item.relativeOrder === -1), "facing north: all six crescents are handed to the -1 (behind-actor) layer");
  h.check(northGhosts.every((g) => g.mid.y < northFeet.y), "facing north: every crescent anchor is on the far side of the actor in ground depth");

  // facing east: the arc crosses the actor's depth => both layers, split exactly by the depth rule
  const east = createMockScene({ caster: { x: 0, y: 0, facing: { x: 1, y: 0 } }, target: { x: 60, y: 0, facing: { x: -1, y: 0 } } });
  const eastFeet = east.resolveAnchor("caster", "feet", 0.33);
  const eastItems = frameAt(0.33, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: east.resolveAnchor });
  const eastGhostItems = ghostsIn(eastItems);
  const eastFront = eastGhostItems.filter((item) => item.relativeOrder === 1);
  const eastBack = eastGhostItems.filter((item) => item.relativeOrder === -1);
  h.check(eastFront.length > 0 && eastBack.length > 0, `facing east: the arc crosses the actor depth and uses both layers (${eastFront.length} front / ${eastBack.length} behind)`);
  const eastGhosts = debug.ghostAnchors(east.resolveAnchor, { x: 1, y: 0 });
  h.check(eastGhostItems.every((item) => {
    const j = Number(item.id.split("-").at(-1));
    return item.relativeOrder === debug.relativeOrderFor(eastGhosts[j].mid, eastFeet);
  }), "facing east: each crescent's layer equals its ground-depth comparison with the actor's current feet");

  // ---- LIVE blade layering: the currently-swinging arc, wakes and sparks must be split by depth as well --------
  const sweepIn = (items) => items.filter((item) => item.id.startsWith("recall-sweep"));
  const northLiveScene = createMockScene({ caster: { x: 0, y: 0, facing: { x: 0, y: -1 } }, target: { x: 50, y: 0, facing: { x: 0, y: 1 } } });
  const northLiveFacing = { x: 0, y: -1 };
  const northLiveItems = frameAt(0.205, { seed: afterimageSample.defaultSeed, facing: northLiveFacing, resolveAnchor: northLiveScene.resolveAnchor });
  const northLiveSweep = sweepIn(northLiveItems);
  const northLiveActors = actorEntries(northLiveScene, 0.205, { facing: northLiveFacing });
  const northLiveTrace = trace(afterimageSample, 0.205, { scene: northLiveScene, facing: northLiveFacing, seed: afterimageSample.defaultSeed, actors: northLiveActors });
  h.check(northLiveSweep.length === 1 && northLiveSweep.every((item) => item.relativeOrder === -1), "facing north at 0.205s: the whole live blade is behind the actor (-1)");
  const northSweepIdx = northLiveTrace.plan.order.indexOf(northLiveSweep[0]?.id);
  const northActorIdx = northLiveTrace.plan.order.indexOf("actor:caster");
  h.check(northSweepIdx >= 0 && northActorIdx >= 0 && northSweepIdx < northActorIdx, `facing north 0.205s: the back live blade is drawn BEFORE the caster sprite (order ${northLiveTrace.plan.order.join(" > ")})`);
  const northSplit = debug.sweepSplit(northLiveScene.resolveAnchor, northLiveFacing, 0.205);
  h.check(northSplit && northSplit.layers.length === 1 && northSplit.layers[0].order === -1 && northSplit.layers[0].spans.length > 0, "sweepSplit: north 0.205s is a single back-layer run with real edge spans");
  h.check(northSplit.layers[0].tip === true, "sweepSplit: the blade tip is in the back layer for the north swing");

  const eastLiveScene = createMockScene({ caster: { x: 0, y: 0, facing: { x: 1, y: 0 } }, target: { x: 60, y: 0, facing: { x: -1, y: 0 } } });
  const eastLiveFacing = { x: 1, y: 0 };
  const eastLiveItems = frameAt(0.2, { seed: afterimageSample.defaultSeed, facing: eastLiveFacing, resolveAnchor: eastLiveScene.resolveAnchor });
  const eastLiveSweep = sweepIn(eastLiveItems);
  const eastSplit = debug.sweepSplit(eastLiveScene.resolveAnchor, eastLiveFacing, 0.2);
  h.check(eastLiveSweep.length === 2 && eastLiveSweep.some((i) => i.relativeOrder === -1) && eastLiveSweep.some((i) => i.relativeOrder === 1), `facing east ~0.20s: the live arc crosses the actor depth and has both layers (${eastLiveSweep.map((i) => `${i.id}:${i.relativeOrder}`).join(", ")})`);
  h.check(eastSplit && eastSplit.layers.length === 2 && eastSplit.layers.every((layer) => layer.spans.length > 0), "sweepSplit: east 0.20s splits the edge span at the actor-depth crossing (spans in both layers)");
  const boundaryOk = eastSplit && eastSplit.layers.length === 2 && Math.abs(eastSplit.layers[0].spans.at(-1).s1 - eastSplit.layers[1].spans[0].s0) < 1e-6;
  h.check(boundaryOk, "sweepSplit: the two layers share an exact split boundary (no gap/overlap in arc length)");
  const eastLiveActors = actorEntries(eastLiveScene, 0.2, { facing: eastLiveFacing });
  const eastLiveTrace = trace(afterimageSample, 0.2, { scene: eastLiveScene, facing: eastLiveFacing, seed: afterimageSample.defaultSeed, actors: eastLiveActors });
  const backId = eastLiveSweep.find((i) => i.relativeOrder === -1)?.id;
  const frontId = eastLiveSweep.find((i) => i.relativeOrder === 1)?.id;
  const eastActorIdx = eastLiveTrace.plan.order.indexOf("actor:caster");
  h.check(eastLiveTrace.plan.order.indexOf(backId) < eastActorIdx && eastLiveTrace.plan.order.indexOf(frontId) > eastActorIdx, "facing east 0.20s: back blade segments draw before the actor, front segments after it");
  // the live sweep draw itself paints on both layers (not just an empty item)
  for (const item of eastLiveSweep) {
    const probe = createFakeCtx();
    item.draw(probe, eastLiveScene.project);
    h.check(probe.calls.some((call) => call.op === "fillRect"), `live sweep layer ${item.id} actually draws blade pixels`);
  }

  // the actor slot moves with the body: a walking caster must re-sort the (fixed-anchor) crescents around itself
  const walking = createMockScene({
    caster: {
      x: -40,
      y: -20,
      facing: { x: 1, y: 0 },
      moveAt: (t) => ({ x: -40, y: -20 + (t > 0.3 ? Math.min(1, (t - 0.3) * 0.85) * 58 : 0) }),
    },
    target: { x: 80, y: 10, facing: { x: -1, y: 0 } },
  });
  const walkFeet0 = walking.resolveAnchor("caster", "feet", 0);
  const walkFeet = walking.resolveAnchor("caster", "feet", 0.6);
  const walkItems = frameAt(0.6, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: walking.resolveAnchor });
  const walkGhosts = debug.ghostAnchors(walking.resolveAnchor, { x: 1, y: 0 });
  let walkLayersOk = ghostsIn(walkItems).length > 0;
  let crossed = 0;
  for (const item of ghostsIn(walkItems)) {
    const j = Number(item.id.split("-").at(-1));
    const expected = debug.relativeOrderFor(walkGhosts[j].mid, walkFeet);
    if (item.relativeOrder !== expected) walkLayersOk = false;
    if (debug.relativeOrderFor(walkGhosts[j].mid, walkFeet0) !== expected) crossed++;
  }
  h.check(walkLayersOk && crossed > 0, `layer split follows the actor's current feet slot while it walks (${crossed} crescents crossed the depth line at 0.6s)`);

  // ---- blade tip around the depth crossing (task-22 joint frames): NE/SW at 0.214/0.215/0.216 ---------------
  // Bug: buildSweepLayers derived the tip from the last retained split run; when that run was shorter than the split
  // threshold the tip vanished from BOTH layers exactly while it crossed the feet depth (NE/SW @ 0.215 with task-22
  // anchors). The tip must be layered independently from arc.atS(sHead).p and drawn exactly once per valid frame.
  const tipFrames = [
    { id: "ne", facing: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } },
    { id: "sw", facing: { x: -Math.SQRT1_2, y: Math.SQRT1_2 } },
  ];
  let tipOk = true;
  let tipDrawOk = true;
  const tipOrders = {};
  for (const { id, facing } of tipFrames) {
    const resolve = task22Resolver(facing);
    tipOrders[id] = [];
    for (const t of [0.214, 0.215, 0.216]) {
      const split = debug.sweepSplit(resolve, facing, t);
      if (!split) {
        tipOk = false;
        continue;
      }
      const tipLayers = split.layers.filter((layer) => layer.tip);
      const expectedOrder = split.tip.world.y >= split.feet.y ? 1 : -1;
      if (tipLayers.length !== 1) tipOk = false;
      if (split.tip.order !== expectedOrder) tipOk = false;
      if (tipLayers[0]?.order !== expectedOrder) tipOk = false;
      tipOrders[id].push(split.tip.order);
      const items = frameAt(t, { seed: afterimageSample.defaultSeed, facing, resolveAnchor: resolve });
      const sweep = items.filter((item) => item.id.startsWith("recall-sweep"));
      const tipItems = sweep.filter((item) => item.tip === true);
      if (tipItems.length !== 1) tipOk = false;
      if (tipItems[0]?.relativeOrder !== expectedOrder) tipOk = false;
      // the one tip owner really paints the tip sparkle/glow at the projected tip anchor
      const tipItem = tipItems[0];
      if (!tipItem) {
        tipDrawOk = false;
        continue;
      }
      const probe = createFakeCtx();
      tipItem.draw(probe, task22Project);
      const tipPx = task22Project(split.tip.world);
      const nearTip = probe.calls.some((call) => call.op === "fillRect" && Math.abs(call.x + (call.w - 1) / 2 - tipPx.x) <= 2.5 && Math.abs(call.y + (call.h - 1) / 2 - tipPx.y) <= 2.5);
      if (!nearTip) tipDrawOk = false;
    }
  }
  h.check(tipOk, `NE/SW 0.214/0.215/0.216: exactly one tip layer per frame, correctly layered by arc.atS(sHead).p (NE ${JSON.stringify(tipOrders.ne)}, SW ${JSON.stringify(tipOrders.sw)})`);
  h.check(tipDrawOk, "the single tip owner actually draws the tip flash/glow at the projected tip anchor in every frame");
  h.check(tipOrders.ne?.[0] === -1 && tipOrders.ne?.[1] === 1 && tipOrders.ne?.[2] === 1, "NE tip switches from the back layer to the front layer between 0.214s and 0.215s");
  h.check(tipOrders.sw?.[0] === 1 && tipOrders.sw?.[1] === -1 && tipOrders.sw?.[2] === -1, "SW tip switches from the front layer to the back layer between 0.214s and 0.215s");

  // ---- facing switch changes the emitted arc ----------------------------------------------------
  const sceneA = createMockScene({ caster: { x: 0, y: 0, facing: { x: 1, y: 0 } }, target: { x: 50, y: 0, facing: { x: -1, y: 0 } } });
  const sceneB = createMockScene({ caster: { x: 0, y: 0, facing: { x: 0, y: 1 } }, target: { x: 50, y: 0, facing: { x: -1, y: 0 } } });
  const anchorsA = debug.ghostAnchors(sceneA.resolveAnchor, { x: 1, y: 0 }).map((g) => `${g.mid.x.toFixed(3)},${g.mid.y.toFixed(3)}`);
  const anchorsB = debug.ghostAnchors(sceneB.resolveAnchor, { x: 0, y: 1 }).map((g) => `${g.mid.x.toFixed(3)},${g.mid.y.toFixed(3)}`);
  h.check(anchorsA.every((key, i) => key !== anchorsB[i]), "switching the facing rebuilds different spatial anchors for all six crescents");

  // ---- representative frames + clearing ---------------------------------------------------------
  const hold = trace(afterimageSample, 0.33, { scene });
  h.check(hold.pixels > 300, `hold frame draws six crescents + sweep residue (${hold.pixels} px)`);
  const recall = trace(afterimageSample, 0.85, { scene });
  h.check(recall.pixels > 100, `recall frame draws beads + remaining crescents (${recall.pixels} px)`);
  h.check(frameAt(timeline.clear, { resolveAnchor: scene.resolveAnchor }).length === 0, "the sample clears at 1.5s (before its 1.6s duration, like the original)");
  h.check(frameAt(timeline.duration, { resolveAnchor: scene.resolveAnchor }).length === 0, "the sample returns [] at its duration");
}