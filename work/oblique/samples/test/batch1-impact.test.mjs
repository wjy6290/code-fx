#!/usr/bin/env node
// Batch-1 impact group acceptance suite (standalone): big-explosion / ice-spikes / heavy-landing.
//
//   node work/oblique/samples/test/batch1-impact.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) through ./scene-support.mjs: every frame below is a
// real buildPlan + renderPlan, so depth sorting, actor-relative layers, the scene actors/props, the sample's
// `export const scene` motion and the integer pixel contract are all exercised exactly as the gallery plays them.
//
// Generic checks (BATCH1 contract §10) for all three samples: interface fields, determinism, jump-to-time,
// eight facings, integer pixels, one-shot tail/end, tolerance fallbacks, and the horizontal side-view reference
// player (runtime/player.js under the DOM stub). Then each sample's case-specific assertions:
//   * big-explosion: full 7.2 s timeline with content early/mid/late, debris heights reach exactly 0 at their own
//     landing time, the fireball/smoke column stays above the floor and keeps rising, and the epicentre follows
//     the target-foot anchor;
//   * ice-spikes: spike clusters rise in strictly increasing ground-distance/time order (frame-level spawn order
//     is readable), every standing blade is a ground-anchored spike with a real height, shatter fragments start
//     above the floor and come back to z = 0 at the end, one-shot tail empty;
//   * heavy-landing: the scene exports a real jump (z arc + forward displacement), the landing is the actual
//     landing foot anchor (`resolveAnchor("caster","feet",landT)`), the dust wave/shockwave draw from that point
//     (< 1 px), debris starts airborne and lands, and the effect is anchored in world coordinates (translation of
//     the anchor translates every item — camera independent).
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, PROJECTION, createFakeCtx, hashCalls, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as bigExplosion from "../fx/big-explosion.mjs";
import * as iceSpikes from "../fx/ice-spikes.mjs";
import * as heavyLanding from "../fx/heavy-landing.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const EAST = { x: 1, y: 0 };

/** The scene projection documented in BATCH1 contract §5 / work/oblique/scene/layout.mjs. */
const project = ({ x = 0, y = 0, z = 0 }) => ({
  x: PROJECTION.originX + x,
  y: PROJECTION.originY + y * PROJECTION.depthY - z * PROJECTION.heightZ,
});

const idsOf = (items) => items.map((item) => item.id);
const hasItem = (items, id) => items.some((item) => item.id === id);
const duplicateIds = (items) => {
  const seen = new Set();
  const dupes = [];
  for (const id of idsOf(items)) {
    if (seen.has(id)) dupes.push(id);
    seen.add(id);
  }
  return dupes;
};

/** Draw the sample's own items into the recording context (effect-only fill count / pixel positions). */
function drawItems(items) {
  const ctx = createFakeCtx();
  for (const item of items) item.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

const effectFills = (items) => drawItems(items).length;

/** Per-sample source of anchor resolvers for direct frameAt() calls (mirrors the scene the sample declares). */
const resolvers = {
  "big-explosion": (actor, hook, time) => (actor === "target" && hook === "feet" ? { x: 82, y: -30, z: 0 } : { x: 0, y: 0, z: 0 }),
  "ice-spikes": (actor, hook, time) => (actor === "caster" && hook === "feet" ? { x: -70, y: 34, z: 0 } : { x: 0, y: 0, z: 0 }),
  "heavy-landing": (actor, hook, time) => (actor === "caster" && hook === "feet" ? { ...heavyLanding.debug.moveAt(time) } : { x: 0, y: 0, z: 0 }),
};

// ---- generic contract checks (BATCH1 contract §10) ---------------------------------------------

function contentTimes(sample) {
  if (sample.id === "big-explosion") return [0.02, 0.13, 0.25, 0.5, 1.2, 2.2, 3.6, 5.4, 6.8];
  if (sample.id === "ice-spikes") return [0.1, 0.3, 0.6, 0.9, 1.2, 1.4, 1.45, 1.8, 2.4, 2.9];
  return [0.55, 0.65, 0.8, 1.0, 1.2, 1.5];
}

function checkGeneric(sample, expectedReferenceId) {
  const tag = `[${sample.id}]`;
  h.section(`${sample.id} — generic contract`);
  h.check(typeof sample.id === "string" && sample.id.length > 0, `${tag} exports a string id`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `${tag} has a display name (${sample.name})`);
  h.check(sample.referenceEffectId === expectedReferenceId, `${tag} referenceEffectId = ${expectedReferenceId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `${tag} duration is a positive number (${sample.duration}s)`);
  h.check(sample.loop === false || sample.loop === true, `${tag} loop is a boolean (${sample.loop})`);
  h.check(typeof sample.frameAt === "function", `${tag} frameAt is a function`);
  h.check(typeof sample.createReferencePlayer === "function", `${tag} createReferencePlayer is a function`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `${tag} documents >= 4 keyframes (${sample.keyframes?.length})`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `${tag} has a description`);

  const times = contentTimes(sample);
  const mid = times[Math.floor(times.length / 2)];

  // determinism: same (t, seed, facing) => identical draw trace through the real host
  const a = host.render(sample, mid, { seed: 7, facing: EAST });
  const b = host.render(sample, mid, { seed: 7, facing: EAST });
  h.check(a.hash === b.hash, `${tag} same seed@${mid.toFixed(2)}s reproduces the identical frame (hash ${a.hash.toString(16)})`);
  h.check(nonIntegerFills(a).length === 0, `${tag} every fillRect lands on whole design pixels`);
  h.check(duplicateIds(a.plan.items.all).length === 0, `${tag} item ids are unique within a frame`);

  // seed sensitivity
  let seedChanges = 0;
  for (const t of times) {
    if (host.render(sample, t, { seed: 1, facing: EAST }).hash !== host.render(sample, t, { seed: 2, facing: EAST }).hash) seedChanges += 1;
  }
  h.check(seedChanges > 0, `${tag} a different seed changes at least one content frame (${seedChanges}/${times.length})`);

  // jump-to-time: direct frameAt(t) == frame reached after evaluating keyframes in ascending / reverse / shuffled order
  host.setFacing(EAST);
  const direct = new Map(times.map((t) => [t, host.render(sample, t, { seed: 3, facing: EAST }).hash]));
  let stateless = true;
  for (let i = times.length - 1; i >= 0; i -= 1) {
    if (host.render(sample, times[i], { seed: 3, facing: EAST }).hash !== direct.get(times[i])) stateless = false;
  }
  const shuffled = [...times].sort((x, y) => (x * 7919) % 11 - (y * 7919) % 11);
  for (const t of shuffled) {
    if (host.render(sample, t, { seed: 3, facing: EAST }).hash !== direct.get(t)) stateless = false;
  }
  h.check(stateless, `${tag} keyframes evaluated in reverse/shuffled order match a linear pass (${times.length} times)`);

  // eight facings: valid + non-empty, and (direction sensitive) >= 6 distinct frame hashes
  const facingHashes = new Set();
  let facingsOk = true;
  for (const { facing } of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, mid, { seed: 5, facing });
    if (frame.plan.items.all.length === 0) facingsOk = false;
    if (duplicateIds(frame.plan.items.all).length) facingsOk = false;
    facingHashes.add(frame.hash);
  }
  h.check(facingsOk, `${tag} all eight facings render a non-empty, contract-valid frame`);
  h.check(facingHashes.size >= 6, `${tag} facing rotates direction-sensitive content (${facingHashes.size}/8 distinct frame hashes)`);

  // one-shot end contract: content at duration - 0.01, empty at/after duration
  const tailItems = sample.frameAt(sample.duration - 0.01, { seed: 3, facing: EAST, resolveAnchor: resolvers[sample.id] });
  h.check(tailItems.length > 0 && effectFills(tailItems) > 0, `${tag} frameAt(duration - 0.01) still draws content (${tailItems.length} items, ${effectFills(tailItems)} fills)`);
  h.check(sample.frameAt(sample.duration, { seed: 3, facing: EAST, resolveAnchor: resolvers[sample.id] }).length === 0, `${tag} frameAt(duration) returns []`);
  h.check(sample.frameAt(sample.duration + 1.5, { seed: 3, facing: EAST, resolveAnchor: resolvers[sample.id] }).length === 0, `${tag} frameAt(duration + 1.5) returns []`);

  // tolerance: no resolver / no facing / zero facing / NaN time still returns an array
  let tolerant = true;
  try {
    tolerant = Array.isArray(sample.frameAt(mid)) && Array.isArray(sample.frameAt(NaN)) && Array.isArray(sample.frameAt(mid, { facing: { x: 0, y: 0 } }));
  } catch {
    tolerant = false;
  }
  h.check(tolerant, `${tag} works without resolveAnchor/facing (fallbacks) and with a zero facing / NaN time`);

  // performance: one full frame through the real host stays under ~40 ms
  const perfT = sample.id === "big-explosion" ? 1.5 : sample.id === "ice-spikes" ? 0.9 : 0.7;
  host.render(sample, perfT, { seed: 1, facing: EAST }); // warm-up
  const t0 = nowMs();
  host.render(sample, perfT, { seed: 1, facing: EAST });
  const ms = nowMs() - t0;
  h.check(ms < 40, `${tag} single frame through the real host < 40 ms (${ms.toFixed(2)} ms at t=${perfT}s)`);
}

// ---- generic ASCII-only check to satisfy strict mode (unused) ----------------------------------

async function checkReferencePlayers() {
  h.section("horizontal side-view originals (runtime/player.js under the DOM stub)");
  const dom = installDomStub();
  const effectPixels = (image) => {
    if (!image) return 0;
    const counts = new Map();
    for (let i = 0; i < image.data.length; i += 4) {
      const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let mode = 0;
    for (const n of counts.values()) mode = Math.max(mode, n);
    return image.width * image.height - mode;
  };
  try {
    const cases = [
      [bigExplosion, 1.2],
      [iceSpikes, 1.0],
      [heavyLanding, 0.8],
    ];
    for (const [sample, t] of cases) {
      const tag = `[${sample.id}]`;
      const canvas = createFakeCanvas();
      const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 2 });
      await ref.ready;
      h.check(!!ref.player && ref.meta?.duration > 0, `${tag} vendored original reference player created (${ref.meta?.size?.join("x")} @ ${ref.meta?.duration}s)`);
      ref.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && effectPixels(image) > 30, `${tag} original frame at ${t}s has visible effect pixels (${effectPixels(image)} px)`);
      const first = hashBuffer(image.data);
      ref.render(t);
      h.check(first === hashBuffer(lastCompositedImage(canvas).data), `${tag} original seek is deterministic (hash ${first.toString(16)})`);
      ref.dispose();
    }
  } finally {
    dom.restore();
  }
}

// ---- big-explosion case-specific checks --------------------------------------------------------

function checkBigExplosion() {
  const tag = "[big-explosion]";
  h.section("big-explosion — long timeline, debris landing, smoke column, world epicentre");
  h.check(bigExplosion.duration === 7.2, `${tag} keeps the upstream one-shot duration (7.2 s)`);
  h.check(bigExplosion.keyframes.some((key) => key.t > 5), `${tag} documents the long tail (keyframe beyond 5 s)`);

  const resolver = resolvers["big-explosion"];
  const epicenter = bigExplosion.debug.epicenterOf(resolver);
  h.check(h.approx(epicenter.x, 82) && h.approx(epicenter.y, -30), `${tag} epicentre = target feet anchor at t=0 (${epicenter.x},${epicenter.y})`);

  // early / mid / late frames all have their own content — the timeline is actually used
  const early = bigExplosion.frameAt(0.02, { seed: 11, facing: EAST, resolveAnchor: resolver });
  const mid = bigExplosion.frameAt(1.5, { seed: 11, facing: EAST, resolveAnchor: resolver });
  const late = bigExplosion.frameAt(6.6, { seed: 11, facing: EAST, resolveAnchor: resolver });
  h.check(hasItem(early, "big-explosion-dome") && hasItem(early, "big-explosion-ground-flash"), `${tag} early frame 0.02 s: white hero dome + ground flash item`);
  h.check(early.filter((item) => item.id === "big-explosion-dome").length === 1 && effectFills(early.filter((item) => item.id === "big-explosion-dome")) > 800, `${tag} early dome is a solid world-space dome (> 800 px)`);
  h.check(hasItem(mid, "big-explosion-fireball") && hasItem(mid, "big-explosion-rock-0"), `${tag} mid frame 1.5 s: fireball + debris items`);
  h.check(effectFills(late) > 10, `${tag} late frame 6.6 s still draws embers/smoulder (${effectFills(late)} px)`);
  h.check(late.some((item) => item.id === "big-explosion-scorch"), `${tag} late frame keeps the scorch/smoulder item`);
  h.check(bigExplosion.frameAt(7.2, { seed: 11, facing: EAST, resolveAnchor: resolver }).length === 0, `${tag} frameAt(7.2) is empty`);

  // debris: real height, each piece lands exactly on the floor at its own landing time, then stays at z = 0
  const rocks = bigExplosion.debug.rocksOf(resolver, EAST, 11);
  h.check(rocks.length === 20, `${tag} 20 rock debris pieces (8 heavy) thrown out by the main blast (${rocks.length})`);
  let debrisOk = true;
  let airborneOk = true;
  let threwOutOk = true;
  let landedOk = true;
  for (const rock of rocks) {
    if (!(rock.zAt(rock.spawnT) > 0 && rock.zAt(rock.spawnT + 0.05) > 0)) airborneOk = false;
    if (!(rock.peakZ > 10 && rock.peakZ > rock.zAt(rock.spawnT))) airborneOk = false;
    if (Math.abs(rock.zAt(rock.landT)) > 1e-9) debrisOk = false;
    if (rock.zAt(rock.landT + 0.5) !== 0 || rock.zAt(7.19) !== 0) debrisOk = false;
    const start = rock.groundAt(rock.spawnT);
    const flight = rock.groundAt(Math.min(rock.landT, rock.spawnT + 0.3));
    const rest = rock.groundAt(rock.landT + 1);
    if (Math.hypot(flight.x - start.x, flight.y - start.y) < 3) threwOutOk = false;
    if (Math.hypot(rest.x - flight.x, rest.y - flight.y) < 1) threwOutOk = false;
    if (!(rock.landT > rock.spawnT && rock.landT < 7.1)) landedOk = false;
  }
  h.check(airborneOk, `${tag} every debris piece is thrown out with a real height z > 0 before landing`);
  h.check(debrisOk, `${tag} every debris piece has z == 0 exactly at its own landing time and stays grounded afterwards`);
  h.check(threwOutOk, `${tag} debris pieces travel out along the ground and freeze at their landing point`);
  h.check(landedOk, `${tag} every debris landing time is inside the 7.2 s timeline`);

  // frame-level: a landed rock's item groundPoint is its final resting point
  const sampleRock = rocks[0];
  const landedFrame = bigExplosion.frameAt(sampleRock.landT + 0.2, { seed: 11, facing: EAST, resolveAnchor: resolver });
  const rockItem = landedFrame.find((item) => item.id === `big-explosion-rock-${sampleRock.i}`);
  h.check(!!rockItem && h.approx(rockItem.groundPoint.x, sampleRock.rest.x) && h.approx(rockItem.groundPoint.y, sampleRock.rest.y), `${tag} a landed rock's item anchor is its final ground point`);

  // fireball / smoke column stays above the ground and climbs over time
  const fb = (t) => bigExplosion.debug.fireballAt(epicenter, EAST, 11, t);
  const fbEarly = fb(0.3);
  const fbMid = fb(1.5);
  const fbSmoke = fb(3.0);
  h.check(fbEarly.count >= 15 && fbEarly.hot > 0 && fbEarly.minZ > 0, `${tag} 0.3 s: fire puffs above the floor (${fbEarly.count} puffs, minZ ${fbEarly.minZ.toFixed(1)})`);
  h.check(fbMid.count >= 25 && fbMid.minZ > 0 && fbMid.centerZ > fbEarly.centerZ + 15, `${tag} 1.5 s: fireball rises (centerZ ${fbEarly.centerZ.toFixed(1)} -> ${fbMid.centerZ.toFixed(1)})`);
  h.check(fbMid.maxZ > 55, `${tag} 1.5 s: the plume climbs high above the ground (max z ${fbMid.maxZ.toFixed(1)})`);
  h.check(fbSmoke.count > 10 && fbSmoke.minZ > 0 && fbSmoke.hot === 0, `${tag} 3.0 s: fire has cooled into a smoke column above the floor (${fbSmoke.count} puffs, minZ ${fbSmoke.minZ.toFixed(1)})`);

  // frame-level: the fireball item paints above the projected ground line of the epicentre
  const fireballItem = mid.find((item) => item.id === "big-explosion-fireball");
  const fireballFills = drawItems([fireballItem]);
  const groundY = project(epicenter).y;
  const minY = Math.min(...fireballFills.map((fill) => fill.y));
  h.check(minY < groundY - 30, `${tag} fireball item paints well above the ground line (top y ${minY} vs ground ${groundY.toFixed(1)})`);

  // world-coordinate epicentre: the ground flash covers the projected anchor (< 1 px)
  const flashItem = early.find((item) => item.id === "big-explosion-ground-flash");
  const anchorPx = project(epicenter);
  const near = drawItems([flashItem]).some(
    (fill) => Math.abs(fill.x + (fill.w - 1) / 2 - anchorPx.x) <= 1.5 && Math.abs(fill.y + (fill.h - 1) / 2 - anchorPx.y) <= 1.5,
  );
  h.check(near, `${tag} ground flash is drawn at the projected epicentre (< 1.5 px)`);
  const shifted = (actor, hook, time) => {
    const p = resolver(actor, hook, time);
    return { x: p.x + 40, y: p.y - 25, z: p.z };
  };
  const shiftedItems = bigExplosion.frameAt(1.5, { seed: 11, facing: EAST, resolveAnchor: shifted });
  const baseItems = bigExplosion.frameAt(1.5, { seed: 11, facing: EAST, resolveAnchor: resolver });
  let anchored = shiftedItems.length === baseItems.length && baseItems.length > 0;
  for (let i = 0; i < baseItems.length && anchored; i += 1) {
    const a = baseItems[i].groundPoint;
    const b = shiftedItems[i].groundPoint;
    if (!(h.approx(b.x, a.x + 40) && h.approx(b.y, a.y - 25))) anchored = false;
  }
  h.check(anchored, `${tag} translating the epicentre anchor translates every item (camera independent world positions)`);

  // framing: the three main detonation beats must paint their primary blast/flash geometry inside the 320x180
  // stage. The gallery target foot anchor sits right of stage centre (design x = 242), so the upstream 116-unit
  // rolling ground ring used to roll off the right edge: the pre-fix build painted the t=0.25 s ground flash at
  // x=348 (and clipped t=0.13 s at x=325). The samples now clamp each primary effect to the room the stage leaves
  // around the epicentre, so the assertions below fail on that old geometry.
  h.section("big-explosion — main detonation framing inside the 320x180 stage");
  h.check(bigExplosion.keyframes.slice(0, 3).map((key) => key.t).join(",") === "0.02,0.13,0.25", `${tag} the three main detonation beats keep their stage timing (0.02/0.13/0.25 s)`);
  const PRIMARY_BLAST_IDS = Object.freeze([
    "big-explosion-dome",
    "big-explosion-flare",
    "big-explosion-bursts",
    "big-explosion-ground-flash",
    "big-explosion-fireball",
  ]);
  const DETONATION_TIMES = Object.freeze([0.02, 0.13, 0.25]);
  const FRAME_MARGIN = 4;
  const LEFT_LIMIT = FRAME_MARGIN;
  const RIGHT_LIMIT = 320 - 1 - FRAME_MARGIN; // 315: last design column the blast may paint
  const TOP_LIMIT = FRAME_MARGIN;
  const BOTTOM_LIMIT = 180 - 1 - FRAME_MARGIN; // 175
  /** Every fill the primary blast/flash items paint at t: dome, hero flare, air bursts, ground flash, fireball. */
  const primaryBlastFills = (t, seed, facing = EAST) => {
    const items = bigExplosion.frameAt(t, { seed, facing, resolveAnchor: resolver }).filter((item) => PRIMARY_BLAST_IDS.includes(item.id));
    return drawItems(items);
  };
  const SEEDS = [1, bigExplosion.defaultSeed, 2, 5, 7, 13];
  let framingOk = true;
  let framingFrames = 0;
  let framingFills = 0;
  let worstRight = -Infinity;
  let worstWhere = "";
  for (const seed of SEEDS) {
    for (const t of DETONATION_TIMES) {
      const fills = primaryBlastFills(t, seed);
      framingFrames += 1;
      framingFills += fills.length;
      if (!fills.length) framingOk = false;
      for (const fill of fills) {
        const right = fill.x + fill.w - 1;
        const bottom = fill.y + fill.h - 1;
        if (right > worstRight) {
          worstRight = right;
          worstWhere = `seed ${seed} @ t=${t}s`;
        }
        // strict canvas bounds AND the small composition margin
        if (fill.x < 0 || fill.y < 0 || right >= 320 || bottom >= 180) framingOk = false;
        if (fill.x < LEFT_LIMIT || fill.y < TOP_LIMIT || right > RIGHT_LIMIT || bottom > BOTTOM_LIMIT) framingOk = false;
      }
    }
  }
  h.check(
    framingOk,
    `${tag} all ${framingFrames} main detonation frames (3 beats x ${SEEDS.length} seeds) keep every primary blast/flash pixel inside [${LEFT_LIMIT},${RIGHT_LIMIT}]x[${TOP_LIMIT},${BOTTOM_LIMIT}] (${framingFills} fills, worst right x=${worstRight} ${worstWhere})`,
  );
  h.check(worstRight >= 300 && worstRight <= RIGHT_LIMIT, `${tag} the ground shock ring still uses the stage width up to the margin instead of shrinking away (rightmost primary pixel ${worstRight} in [300,${RIGHT_LIMIT}])`);
  const t025Fills = primaryBlastFills(0.25, 1);
  const t025Right = Math.max(...t025Fills.map((fill) => fill.x + fill.w - 1));
  h.check(t025Right <= RIGHT_LIMIT, `${tag} t=0.25 s seed 1 no longer paints the pre-fix off-stage ground flash at x=348 (rightmost primary pixel ${t025Right})`);
  const room = bigExplosion.debug.blastRoomOf(epicenter, project);
  h.check(
    room.ringRadius > 0 && room.ringRadius <= 116 && room.center.x + room.ringRadius <= RIGHT_LIMIT && room.center.x - room.ringRadius >= LEFT_LIMIT,
    `${tag} the composition clamps the shock ring to the stage room around the epicentre (ring radius ${room.ringRadius.toFixed(1)} of the upstream 116, projected x ${room.center.x - room.ringRadius}..${room.center.x + room.ringRadius})`,
  );
  let facingFramingOk = true;
  let facingFrames = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    for (const t of DETONATION_TIMES) {
      facingFrames += 1;
      for (const fill of primaryBlastFills(t, 1, direction.facing)) {
        const right = fill.x + fill.w - 1;
        const bottom = fill.y + fill.h - 1;
        if (fill.x < LEFT_LIMIT || fill.y < TOP_LIMIT || right > RIGHT_LIMIT || bottom > BOTTOM_LIMIT) facingFramingOk = false;
      }
    }
  }
  h.check(facingFramingOk, `${tag} the three main detonation frames stay framed at all 8 facings (${facingFrames} frames)`);

  // three detonations climb along the facing basis
  const eastBlasts = bigExplosion.debug.blastCentersOf(epicenter, EAST);
  const northBlasts = bigExplosion.debug.blastCentersOf(epicenter, { x: 0, y: -1 });
  h.check(eastBlasts.length === 3 && eastBlasts[1].world.z > 0 && eastBlasts[2].world.z > eastBlasts[1].world.z, `${tag} three detonations climb upwards (z ${eastBlasts.map((b) => b.world.z).join("/")})`);
  h.check(h.approx(eastBlasts[1].world.x, northBlasts[1].world.x - 0, 1e-9) === false, `${tag} detonation offsets rotate with the facing`);

  // renders through the real host at early/mid/late times
  for (const t of [0.02, 1.5, 6.6]) {
    const frame = host.render(bigExplosion, t, { seed: 11, facing: EAST });
    h.check(frame.plan.items.all.length > 0, `${tag} real host renders t=${t}s with content (${frame.plan.items.all.length} items)`);
  }
}

// ---- ice-spikes case-specific checks -----------------------------------------------------------

function checkIceSpikes() {
  const tag = "[ice-spikes]";
  h.section("ice-spikes — ordered ground clusters, ground spikes, shatter fragments return to the floor");
  h.check(iceSpikes.duration === 3, `${tag} keeps the upstream one-shot duration (3 s)`);
  const resolver = resolvers["ice-spikes"];
  const origin = iceSpikes.debug.originOf(resolver);
  h.check(h.approx(origin.x, -70) && h.approx(origin.y, 34), `${tag} frost line starts at the caster feet anchor (${origin.x},${origin.y})`);

  const clusters = iceSpikes.debug.clustersOf(resolver, EAST, 3);
  h.check(clusters.length >= 6, `${tag} a wave of spike clusters along the ground (${clusters.length})`);
  let distanceOrder = true;
  let timeOrder = true;
  let lineOk = true;
  for (let i = 0; i < clusters.length; i += 1) {
    if (i > 0 && !(clusters[i].d > clusters[i - 1].d)) distanceOrder = false;
    if (i > 0 && !(clusters[i].t0 > clusters[i - 1].t0)) timeOrder = false;
    // the cluster sits on the facing line, d world units from the caster feet
    if (!(h.approx(clusters[i].origin.x, origin.x + clusters[i].d, 1e-9) && h.approx(clusters[i].origin.y, origin.y, 1e-9))) lineOk = false;
  }
  h.check(distanceOrder, `${tag} cluster ground distances strictly increase along the line (readable spawn order)`);
  h.check(timeOrder, `${tag} cluster spawn times strictly increase with ground distance (${clusters.map((c) => c.t0.toFixed(3)).join(" < ")})`);
  h.check(lineOk, `${tag} every cluster base is a world point on the facing line`);

  // every blade is a ground spike: base on the floor, tip at a real positive height
  let spikeOk = true;
  for (const cluster of clusters) {
    for (const blade of cluster.blades) {
      const pose = iceSpikes.debug.bladePose(cluster, blade, 1);
      if (!(h.approx(pose.base.z, 0, 1e-12) && pose.tip.z > 4)) spikeOk = false;
      if (!(h.approx(pose.tip.x, pose.base.x + blade.lean, 1e-9))) spikeOk = false;
    }
  }
  h.check(spikeOk, `${tag} every ice blade is grounded (base z=0) with a real world height and forward lean`);

  // frame-level spawn order: the present clusters are exactly the ones whose time has come (prefix order)
  host.setFacing(EAST);
  let spawnOk = true;
  for (const t of [0.06, 0.12, 0.2, 0.3, 0.45, 0.6, 0.9, 1.2, 1.4]) {
    const items = host.plan(iceSpikes, t, { seed: 3 }).items.all;
    const present = idsOf(items).filter((id) => /^ice-spikes-cluster-\d+$/.test(id));
    const expected = clusters.filter((cluster) => t >= cluster.t0).map((cluster) => `ice-spikes-cluster-${cluster.i}`);
    if (present.length !== expected.length || present.some((id, i) => id !== expected[i])) spawnOk = false;
  }
  h.check(spawnOk, `${tag} at any frame the standing clusters are exactly the prefix whose spawn time has passed`);
  let spawnReadable = true;
  for (const cluster of clusters) {
    const before = host.plan(iceSpikes, cluster.t0 - 0.004, { seed: 3 }).items.all;
    const after = host.plan(iceSpikes, Math.min(1.4, cluster.t0 + 0.1), { seed: 3 }).items.all;
    if (hasItem(before, `ice-spikes-cluster-${cluster.i}`) || !hasItem(after, `ice-spikes-cluster-${cluster.i}`)) spawnReadable = false;
  }
  h.check(spawnReadable, `${tag} each cluster appears exactly at its own spawn time (absent one frame earlier, present 0.1 s later)`);

  // the shatter: blades vanish, fragments start above the floor and land back at z = 0
  const fragments = iceSpikes.debug.fragmentsOf(resolver, EAST, 3);
  h.check(fragments.length > 30, `${tag} shatter produces many falling ice fragments (${fragments.length})`);
  let fragStartOk = true;
  let fragLandOk = true;
  for (const fragment of fragments) {
    if (!(fragment.start.z > 0 && fragment.peakZ > fragment.start.z)) fragStartOk = false;
    if (Math.abs(fragment.zAt(fragment.landT)) > 1e-9) fragLandOk = false;
    if (fragment.zAt(2.99) !== 0) fragLandOk = false;
    if (!(fragment.landT < 2.9)) fragLandOk = false;
    const rest = fragment.groundAt(fragment.landT + 0.5);
    if (!h.approx(rest.x, fragment.rest.x, 1e-9) || !h.approx(rest.y, fragment.rest.y, 1e-9)) fragLandOk = false;
  }
  h.check(fragStartOk, `${tag} every shard starts on the blade above the floor (start z > 0) and arcs upwards`);
  h.check(fragLandOk, `${tag} every shard falls back to the ground: z == 0 at its landing time and at the end, then stays there`);
  h.check(fragments.some((fragment) => fragment.zAt(1.7) > 1), `${tag} shards are still in the air after the shatter beat`);
  const preShatter = iceSpikes.frameAt(1.41, { seed: 3, facing: EAST, resolveAnchor: resolver });
  const postShatter = iceSpikes.frameAt(1.45, { seed: 3, facing: EAST, resolveAnchor: resolver });
  h.check(hasItem(preShatter, "ice-spikes-cluster-0") && !hasItem(postShatter, "ice-spikes-cluster-0"), `${tag} the blades stand until SHATTER and are gone right after it`);
  h.check(hasItem(postShatter, "ice-spikes-fragments") && effectFills(postShatter) > 100, `${tag} the shatter frame draws falling fragments + ice dust`);

  // frame-level: at the tail all fragments are resting on the ground and the one-shot is empty at 3 s
  const tail = iceSpikes.frameAt(2.99, { seed: 3, facing: EAST, resolveAnchor: resolver });
  h.check(tail.length > 0 && effectFills(tail) > 0, `${tag} t=2.99 s still shows the settled ice (${effectFills(tail)} px)`);
  h.check(iceSpikes.frameAt(3, { seed: 3, facing: EAST, resolveAnchor: resolver }).length === 0, `${tag} frameAt(3) is empty`);

  // real host renders at three beats
  for (const t of [0.3, 0.9, 1.45]) {
    const frame = host.render(iceSpikes, t, { seed: 3, facing: EAST });
    h.check(frame.plan.items.all.length > 0 && nonIntegerFills(frame).length === 0, `${tag} real host frame t=${t}s is valid (${frame.plan.items.all.length} items)`);
  }
}

// ---- heavy-landing case-specific checks --------------------------------------------------------

function checkHeavyLanding() {
  const tag = "[heavy-landing]";
  h.section("heavy-landing — real jump, actual landing foot anchor, dust/shockwave origin, airborne debris");
  h.check(heavyLanding.duration === 1.6, `${tag} keeps the upstream one-shot duration (1.6 s)`);
  h.check(!!heavyLanding.scene && typeof heavyLanding.scene.caster?.moveAt === "function", `${tag} exports scene.caster.moveAt for the host-driven jump`);
  const tl = heavyLanding.debug.timeline;
  h.check(tl.launchT < tl.landT && tl.landT < tl.duration, `${tag} takeoff ${tl.launchT}s -> landing ${tl.landT}s inside the 1.6 s clip`);

  // the jump: real z arc + forward displacement (moveAt is what the scene host applies)
  const moveAt = heavyLanding.debug.moveAt;
  const start = moveAt(0);
  const apex = moveAt((tl.launchT + tl.landT) / 2);
  const landing = moveAt(tl.landT);
  h.check(Math.abs(start.z) < 1e-12 && Math.abs(moveAt(tl.launchT).z) < 1e-12 && Math.abs(landing.z) < 1e-12, `${tag} jump starts/leaves/lands with z exactly 0`);
  h.check(apex.z > 30, `${tag} real z parabola (apex z ${apex.z.toFixed(1)})`);
  h.check(landing.x - start.x === tl.jumpDist && Math.abs(landing.y - start.y) < 1e-12, `${tag} real forward displacement ${tl.jumpDist} world units (x ${start.x} -> ${landing.x})`);
  h.check(moveAt(0.2).x > start.x && moveAt(0.2).x < landing.x, `${tag} the foot position moves continuously through the jump`);

  // through the real host: plan anchors show the jump, then the landing point
  const apexPlan = host.plan(heavyLanding, 0.29);
  const landPlan = host.plan(heavyLanding, tl.landT);
  const feetOf = (plan) => plan.anchors.find((anchor) => anchor.actor === "caster" && anchor.hook === "feet").world;
  const apexFeet = feetOf(apexPlan);
  const landFeet = feetOf(landPlan);
  h.check(apexFeet.z > 30 && apexFeet.x > start.x, `${tag} the scene host puts the caster in the air mid-jump (feet z ${apexFeet.z.toFixed(1)})`);
  h.check(h.approx(landFeet.x, landing.x) && h.approx(landFeet.z, 0), `${tag} the host landing foot anchor is (${landFeet.x},${landFeet.y},${landFeet.z})`);

  // the impact commits to the actual landing foot anchor
  const resolver = resolvers["heavy-landing"];
  const impact = heavyLanding.debug.impactCenter(resolver);
  h.check(h.approx(impact.x, landing.x) && h.approx(impact.y, landing.y) && h.approx(impact.z, 0), `${tag} impactCenter = resolveAnchor("caster","feet",landT)`);

  const frame = heavyLanding.frameAt(tl.landT + 0.05, { seed: 14, facing: EAST, resolveAnchor: resolver });
  const groundIds = ["heavy-landing-scar", "heavy-landing-flash", "heavy-landing-dust-wave", "heavy-landing-dust", "heavy-landing-dust-back", "heavy-landing-grit"];
  const groundItems = frame.filter((item) => groundIds.includes(item.id));
  h.check(groundItems.length >= 4, `${tag} landing FX items are present right after touchdown (${groundItems.length})`);
  let originOk = true;
  for (const item of groundItems) {
    if (!h.approx(item.groundPoint.x, impact.x, 1e-9) || !h.approx(item.groundPoint.y, impact.y, 1e-9)) originOk = false;
  }
  h.check(originOk, `${tag} dust wave / shockwave / dent all sort from the actual landing foot point`);

  // the shockwave/flash paints on the projected landing anchor (< 1 px)
  const flashFrame = heavyLanding.frameAt(tl.landT, { seed: 14, facing: EAST, resolveAnchor: resolver });
  const flashItem = flashFrame.find((item) => item.id === "heavy-landing-flash");
  const anchorPx = project(impact);
  const flashFills = drawItems([flashItem]);
  const nearest = Math.min(...flashFills.map((fill) => Math.hypot(fill.x + (fill.w - 1) / 2 - anchorPx.x, fill.y + (fill.h - 1) / 2 - anchorPx.y)));
  h.check(nearest <= 1, `${tag} the landing flash/shockwave paints on the projected foot anchor (< 1 px, nearest ${nearest.toFixed(2)})`);

  // the landing position really is world-anchored: translating the anchor translates every item (camera independent)
  const shift = { x: 37, y: -21 };
  const shiftedResolver = (actor, hook, time) => {
    const p = resolver(actor, hook, time);
    return { x: p.x + shift.x, y: p.y + shift.y, z: p.z };
  };
  const baseItems = heavyLanding.frameAt(tl.landT + 0.1, { seed: 14, facing: EAST, resolveAnchor: resolver });
  const shiftedItems = heavyLanding.frameAt(tl.landT + 0.1, { seed: 14, facing: EAST, resolveAnchor: shiftedResolver });
  let translated = baseItems.length === shiftedItems.length && baseItems.length > 0;
  for (let i = 0; i < baseItems.length && translated; i += 1) {
    const a = baseItems[i].groundPoint;
    const b = shiftedItems[i].groundPoint;
    if (!(h.approx(b.x, a.x + shift.x) && h.approx(b.y, a.y + shift.y))) translated = false;
  }
  h.check(translated, `${tag} moving the landing anchor moves every dust/debris item with it (no fixed screen coordinates)`);
  const baseHash = hashCalls(drawItems(baseItems));
  const shiftedHash = hashCalls(drawItems(shiftedItems));
  h.check(baseHash !== shiftedHash, `${tag} the translated frame is a different draw trace (camera independent anchoring)`);

  // debris: starts airborne, has a real height and lands back on the floor
  const debris = heavyLanding.debug.pebblesOf(resolver, EAST, 14);
  h.check(debris.length >= 10, `${tag} pebble debris pieces kicked up by the landing (${debris.length})`);
  let debrisAirborne = true;
  let debrisLanded = true;
  for (const piece of debris) {
    if (!(piece.zAt(piece.spawnT) > 0 && piece.zAt(piece.spawnT + 0.08) > 0)) debrisAirborne = false;
    if (!(piece.peakZ > piece.zAt(piece.spawnT))) debrisAirborne = false;
    if (Math.abs(piece.zAt(piece.landT)) > 1e-9) debrisLanded = false;
    if (piece.zAt(1.59) !== 0) debrisLanded = false;
    const startPos = piece.groundAt(piece.spawnT);
    const landingPos = piece.groundAt(piece.landT);
    if (!(Math.hypot(landingPos.x - startPos.x, landingPos.y - startPos.y) > 1)) debrisLanded = false;
  }
  h.check(debrisAirborne, `${tag} every debris piece starts airborne (z > 0) and arcs up`);
  h.check(debrisLanded, `${tag} every debris piece lands back on the ground (z == 0) and travels outwards`);

  // frame-level: debris items sit at their rest positions at the end, and the effect is empty before the landing
  const endFrame = heavyLanding.frameAt(1.59, { seed: 14, facing: EAST, resolveAnchor: resolver });
  const endPebbles = endFrame.filter((item) => item.id.startsWith("heavy-landing-pebble-"));
  h.check(endPebbles.length > 0 && effectFills(endFrame) > 0, `${tag} last frame still shows settled debris (${effectFills(endFrame)} px)`);
  let settledOk = true;
  for (const item of endPebbles) {
    const index = Number(item.id.split("-").at(-1));
    const rest = debris[index].rest;
    if (!h.approx(item.groundPoint.x, rest.x, 1e-9) || !h.approx(item.groundPoint.y, rest.y, 1e-9)) settledOk = false;
  }
  h.check(settledOk, `${tag} settled debris items are anchored at their final ground points`);
  h.check(heavyLanding.frameAt(tl.landT - 0.1, { seed: 14, facing: EAST, resolveAnchor: resolver }).length === 0, `${tag} before touchdown the sample returns no impact items (the host plays the jump)`);
  h.check(heavyLanding.frameAt(1.6, { seed: 14, facing: EAST, resolveAnchor: resolver }).length === 0, `${tag} frameAt(1.6) is empty`);

  // dust rings: the fast ring goes first, the slower lumpier one follows
  const rings = tl.dustRings;
  h.check(rings[1].t0 > rings[0].t0 && rings[1].dur > rings[0].dur, `${tag} two dust rings roll out one after the other (t0 ${rings[0].t0}/${rings[1].t0}, dur ${rings[0].dur}/${rings[1].dur})`);

  // real host renders at the landing and during the jump
  for (const t of [0.29, tl.landT, 0.7, 1.2]) {
    const realFrame = host.render(heavyLanding, t, { seed: 14, facing: EAST });
    const items = realFrame.plan.items.all;
    h.check(t < tl.landT ? items.length === 0 : items.length > 0, `${tag} real host t=${t}s: ${t < tl.landT ? "no effect items (jump only)" : `${items.length} impact items`}`);
  }
}

// ---- run ---------------------------------------------------------------------------------------

for (const [sample, expectedReferenceId] of [
  [bigExplosion, "pixelfx:explosions/big-explosion"],
  [iceSpikes, "pixelfx:ice/ice-spikes"],
  [heavyLanding, "pixelfx:impacts/heavy-landing"],
]) {
  try {
    checkGeneric(sample, expectedReferenceId);
  } catch (error) {
    h.fail(`[${sample.id}] generic checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

try {
  checkBigExplosion();
} catch (error) {
  h.fail(`[big-explosion] case checks threw: ${error && error.stack ? error.stack : error}`);
}
try {
  checkIceSpikes();
} catch (error) {
  h.fail(`[ice-spikes] case checks threw: ${error && error.stack ? error.stack : error}`);
}
try {
  checkHeavyLanding();
} catch (error) {
  h.fail(`[heavy-landing] case checks threw: ${error && error.stack ? error.stack : error}`);
}
try {
  await checkReferencePlayers();
} catch (error) {
  h.fail(`reference players threw: ${error && error.stack ? error.stack : error}`);
}

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  process.exitCode = 1;
} else {
  console.log(`\nok ${okCount} checks, 0 failures (${elapsed}s)`);
}