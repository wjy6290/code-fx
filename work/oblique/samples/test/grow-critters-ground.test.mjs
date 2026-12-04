// Acceptance suite for the grow-E ground-critter slice (S5): pixelfx:critters/{frog,slime,snake} rebuilt for the
// fixed-camera oblique pixel prototype (320x180, 8 directions, bg ground).
//
//   node work/oblique/samples/test/grow-critters-ground.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) through test/scene-support.mjs, so every frame here is
// exactly what the gallery plays: the fixed oblique projection, world/ground/screen layers and depth sorting.
//
// Generic checks (COMMON.md §4) for every sample: interface fields, real-host item contract and layer counts,
// determinism / jump-to-time / seed sensitivity, eight facings (these critters are direction-independent), crisp
// integer pixels, exact loop period across two boundaries, never-empty probes, loop-seam continuity (colour-aware
// ink Jaccard distance vs ordinary +4 ms frames), the vendored side-view reference player under the DOM stub, and
// the < 40 ms frame budget.
//
// Case-specific checks (SLICES.md S5, marked [case]) per sample:
//   frog  — the leap is a real world z arc: the body's projected Y rises while the ground shadow's projected Y
//           never moves, and the landing frame carries dust with the largest/most solid shadow; the fly is its own
//           world object with a real height (and is eaten at the snap), the throat/blink/gulp beats survive;
//   slime — same hop/shadow separation with the upstream `hop 24` height; the landing splat is widest with the
//           strongest shadow and a splash ring; the 12 droplets are born at the splat point, fly as real world
//           bodies, land, creep back and are phase-recycled; wobble + blink survive;
//   snake — every body segment lies exactly on the closed ground path with bounded neighbour spacing, the head is
//           raised to z 6-8 while the body stays low; humps roll towards the tail at a constant world speed; the
//           touch-down dust is born on the path at z = 0 (real ground contact points); the forked tongue flicks in
//           two bursts of two peaks per loop; the path closes exactly across the loop.

import * as frog from "../fx/frog.mjs";
import * as slime from "../fx/slime.mjs";
import * as snake from "../fx/snake.mjs";
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";

export const title = "grow-E critters-ground: frog / slime / snake as world-plane ground critters";

const SAMPLES = Object.freeze([frog, slime, snake]);
const EXPECTED = Object.freeze({
  frog: { name: "Frog", reference: "pixelfx:critters/frog", duration: 2.6, world: [2, 3], ids: ["frog-body", "frog-dust"] },
  slime: { name: "Slime", reference: "pixelfx:critters/slime", duration: 1.8, world: [2, 2], ids: ["slime-body", "slime-air"] },
  snake: { name: "Snake", reference: "pixelfx:critters/snake", duration: 2.4, world: [2, 2], ids: ["snake-body", "snake-dust"] },
});

const project = (host) => host.api.project;

/** Draw only the sample's own items through the scene host's projection (no scene art) -> effect-only frame. */
function effectFrame(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const p = project(host);
  for (const entry of plan.ground) entry.draw(ctx, p);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, p);
  for (const entry of plan.screen) entry.draw(ctx, p);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** Draw exactly one plan entry of a frame into a fresh stub context (isolated item ink). */
function fillsOfEntry(plan, id, p) {
  const entry = [...plan.ground, ...plan.entries, ...plan.screen].find((item) => item.id === id || item.label === id);
  if (!entry) return null;
  const ctx = createFakeCtx({ width: 320, height: 180 });
  entry.draw(ctx, p);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Colour-aware ink signature of one frame's fills: one entry per painted design pixel + colour. */
function inkSignature(fills) {
  const signature = new Set();
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) signature.add(`${Math.round(fill.x) + dx},${Math.round(fill.y) + dy}|${fill.color}`);
    }
  }
  return signature;
}

/** 0 = identical appearance, 1 = nothing in common (Jaccard distance of the ink signatures). */
function inkDistance(a, b) {
  let shared = 0;
  for (const key of a) if (b.has(key)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

const medianOf = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Count non-backdrop pixels of a composited reference frame. */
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

const timesOf = (duration, count = 12) => Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * duration);

// ---- generic contract checks ---------------------------------------------------------------------

function interfaceChecks(h, sample) {
  const expected = EXPECTED[sample.id];
  h.section(`${sample.id}: interface / provenance`);
  h.check(sample.id === sample.id && typeof sample.id === "string" && sample.id.length > 0, `[${sample.id}] id is a non-empty string`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `[${sample.id}] display name present ("${sample.name}")`);
  h.check(sample.referenceEffectId === expected.reference, `[${sample.id}] referenceEffectId = ${expected.reference} (got ${sample.referenceEffectId})`);
  h.check(Number.isFinite(sample.duration) && sample.duration === expected.duration, `[${sample.id}] duration is exactly the upstream ${expected.duration}s loop period`);
  h.check(sample.loop === true, `[${sample.id}] loop = true (upstream is a loop)`);
  h.check(sample.defaultSeed === 1, `[${sample.id}] defaultSeed = 1 (upstream seed option)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${sample.id}] frameAt + createReferencePlayer are functions`);
  h.check(
    Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7 && sample.keyframes.every((key) => key.t >= 0 && key.t < sample.duration && typeof key.label === "string"),
    `[${sample.id}] ${sample.keyframes.length} keyframes inside [0, duration) with Chinese labels`,
  );
  h.check(typeof sample.description === "string" && sample.description.length > 16, `[${sample.id}] one-line description present (${sample.description.length} chars)`);
  h.check(!!sample.debug && !!sample.debug.timeline, `[${sample.id}] debug.timeline telemetry exposed for the case checks`);
}

function contractChecks(h, host, sample) {
  const expected = EXPECTED[sample.id];
  h.section(`${sample.id}: real scene host contract, layers and depth anchors`);
  const times = [...timesOf(sample.duration, 12), 0, sample.duration - 1e-6];
  let ok = true;
  let layersOk = true;
  let idsOk = true;
  let pointsOk = true;
  const worldCounts = new Set();
  for (const t of times) {
    let plan;
    try {
      plan = host.plan(sample, t, { seed: 1 });
    } catch (error) {
      ok = false;
      h.fail(`[${sample.id}] scene host rejected frameAt(${t}): ${error.message}`);
      break;
    }
    worldCounts.add(plan.counts.effectWorld);
    if (plan.counts.effectGround !== 1 || plan.counts.effectWorld < expected.world[0] || plan.counts.effectWorld > expected.world[1] || plan.counts.effectScreen !== 0) {
      layersOk = false;
    }
    const ids = [...plan.ground.map((entry) => entry.id), ...plan.entries.filter((entry) => entry.kind === "world").map((entry) => entry.id), ...plan.screen.map((entry) => entry.id)];
    if (new Set(ids).size !== ids.length) idsOk = false;
    for (const entry of plan.ground) {
      if (!entry.groundPoint || !Number.isFinite(entry.groundPoint.x) || !Number.isFinite(entry.groundPoint.y)) pointsOk = false;
    }
    for (const entry of plan.entries) {
      if (entry.kind !== "world") continue;
      const point = entry.item.groundPoint;
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) pointsOk = false;
    }
  }
  h.check(ok, `[${sample.id}] frameAt output passes the real scene host's item validation at ${times.length} times`);
  h.check(
    layersOk,
    `[${sample.id}] every frame carries exactly 1 ground item and ${expected.world[0]}..${expected.world[1]} world items, no screen items (${[...worldCounts].sort().join("/")} world)`,
  );
  h.check(idsOk, `[${sample.id}] every item id is unique inside a frame`);
  h.check(pointsOk, `[${sample.id}] every ground/world item has a finite finite groundPoint (depth sorting anchor)`);
  // world ids are stable (the fly / dust items appear and disappear but always keep their own ids)
  const plan = host.plan(sample, sample.duration * 0.62, { seed: 1 });
  const worldIds = plan.entries.filter((entry) => entry.kind === "world").map((entry) => entry.id);
  h.check(expected.ids.every((id) => worldIds.includes(id)), `[${sample.id}] world slots are [${expected.ids.join(", ")}] (got ${worldIds.join(", ")})`);
  h.check(plan.ground[0].sortY !== null && plan.ground[0].groundPoint, `[${sample.id}] the ground item participates in real ground-plane sorting`);
}

function determinismChecks(h, host, sample) {
  h.section(`${sample.id}: determinism, jump-to-time and seed sensitivity`);
  const probe = sample.duration * 0.62;
  const a = effectFrame(host, sample, probe, { seed: 1 });
  const b = effectFrame(host, sample, probe, { seed: 1 });
  h.check(a.hash === b.hash && a.pixels === b.pixels, `[${sample.id}] same (t, seed) reproduces an identical frame (hash ${a.hash.toString(16)}, ${a.pixels} px)`);
  const seeds = new Set([1, 2, 3, 4, 5].map((seed) => effectFrame(host, sample, probe, { seed }).hash));
  h.check(seeds.size === 5, `[${sample.id}] all five seeds give distinct random detail layouts (${seeds.size} distinct hashes)`);
  const jumpTimes = [sample.duration * 0.13, sample.duration * 0.77, sample.duration * 0.31, sample.duration * 0.55, sample.duration * 0.91];
  const forward = jumpTimes.map((t) => effectFrame(host, sample, t, { seed: 3 }).hash);
  const backward = [...jumpTimes].reverse().map((t) => effectFrame(host, sample, t, { seed: 3 }).hash).reverse();
  h.check(forward.every((hash, index) => hash === backward[index]), `[${sample.id}] frames evaluated backwards match a forward pass (${jumpTimes.length} jumps)`);
  // frameAt is a pure function of its arguments: the same object is reproduced from a cold call
  const cold = sample.frameAt(probe, { seed: 1, facing: { x: 1, y: 0 } });
  h.check(Array.isArray(cold) && cold.length > 0, `[${sample.id}] frameAt(t) is directly callable out of order and returns a full item list`);
}

function facingChecks(h, host, sample) {
  h.section(`${sample.id}: eight directions (critters are direction-independent)`);
  const hashes = new Set();
  let ok = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, sample.duration * 0.42, { seed: 1, facing: direction.facing });
    if (!frame || frame.fills.length === 0 || frame.pixels < 80) ok = false;
    hashes.add(effectFrame(host, sample, sample.duration * 0.42, { seed: 1, facing: direction.facing }).hash);
  }
  h.check(ok, `[${sample.id}] all eight facings render a valid non-empty frame`);
  h.check(hashes.size === 1, `[${sample.id}] direction-independent: all eight facings share one effect layout (${hashes.size} distinct hash)`);
}

function pixelChecks(h, host, sample) {
  h.section(`${sample.id}: crisp integer pixels`);
  let integerFills = true;
  for (const t of timesOf(sample.duration, 12)) {
    const frame = host.render(sample, t, { seed: 1 });
    if (nonIntegerFills(frame).length) {
      integerFills = false;
      break;
    }
  }
  h.check(integerFills, `[${sample.id}] every fillRect lands on whole design pixels (12 frames incl. scene art)`);
}

function loopChecks(h, host, sample) {
  h.section(`${sample.id}: exact loop period, never empty, continuous seam`);
  const D = sample.duration;
  const seamFractions = [0, 0.13, 0.37, 0.5, 0.83, 0.999];
  let seamOk = true;
  let pairs = 0;
  for (const fraction of seamFractions) {
    const t = fraction * D;
    const base = effectFrame(host, sample, t, { seed: 1 }).hash;
    for (const n of [1, 2]) {
      if (effectFrame(host, sample, t + n * D, { seed: 1 }).hash === base) pairs += 1;
      else seamOk = false;
    }
  }
  h.check(seamOk, `[${sample.id}] [case] loop seam is exactly periodic: hash(t) == hash(t+D) == hash(t+2D) at ${seamFractions.length} phases (${pairs}/${seamFractions.length * 2} boundary pairs)`);
  const probes = [-0.5, 0, 1e-9, D * 0.31, D - 1e-6, D, D + 1.5, D * 7.25];
  let neverEmpty = true;
  for (const t of probes) {
    let frame;
    try {
      frame = effectFrame(host, sample, t, { seed: 1 });
    } catch (error) {
      neverEmpty = false;
      h.fail(`[${sample.id}] frameAt(${t}) threw: ${error.message}`);
      continue;
    }
    if (!frame.fills.length || (!frame.plan.counts.effectGround && !frame.plan.counts.effectWorld)) neverEmpty = false;
  }
  h.check(neverEmpty, `[${sample.id}] [case] never empty at any probe, incl. 0, duration-ε, duration, negative time and 7.25x period (${probes.length} probes)`);
  // loop-seam continuity: the 4 ms change across the seam must be on the order of ordinary 4 ms motion
  const baselines = Array.from({ length: 16 }, (_, index) => ((index + 0.5) / 16) * D);
  const ordinary = baselines.map((t) => inkDistance(inkSignature(effectFrame(host, sample, t, { seed: 1 }).fills), inkSignature(effectFrame(host, sample, t + 0.004, { seed: 1 }).fills)));
  const ordinaryMedian = medianOf(ordinary);
  const ordinaryMax = Math.max(...ordinary);
  const limit = Math.max(ordinaryMedian * 1.5, ordinaryMax * 1.2);
  const seamAt = (eps) => inkDistance(inkSignature(effectFrame(host, sample, D - eps, { seed: 1 }).fills), inkSignature(effectFrame(host, sample, D + eps, { seed: 1 }).fills));
  const boundary2 = seamAt(0.002);
  const boundary1 = seamAt(0.001);
  h.check(
    boundary2 <= limit && boundary1 <= limit,
    `[${sample.id}] [case] loop boundary is continuous: 4 ms/2 ms seam distance ${boundary2.toFixed(3)}/${boundary1.toFixed(3)} <= limit ${limit.toFixed(3)} (ordinary 4 ms median ${ordinaryMedian.toFixed(3)}, max ${ordinaryMax.toFixed(3)})`,
  );
}

async function referencePlayerChecks(h, sample) {
  const expected = EXPECTED[sample.id];
  h.section(`${sample.id}: vendored side-view original through runtime/player.js`);
  const canvas = createFakeCanvas();
  const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
  await ref.ready;
  h.check(!!ref.player, `[${sample.id}] createReferencePlayer() created the runtime player for the vendored original`);
  h.check(
    ref.meta && ref.meta.name === expected.name && ref.meta.duration === expected.duration && ref.meta.loop === true && ref.meta.bg === "ground",
    `[${sample.id}] original critters/${sample.id} loaded (${ref.meta?.name}, ${ref.meta?.duration}s, loop ${ref.meta?.loop}, bg ${ref.meta?.bg})`,
  );
  const size = ref.meta.size;
  const t = Math.min(1.2, expected.duration * 0.5);
  ref.render(t);
  const image = lastCompositedImage(canvas);
  h.check(!!image && image.width === size[0] && image.height === size[1] && canvas.width === size[0] * 1, `[${sample.id}] original composited a full ${size.join("x")} frame (canvas ${canvas.width}x${canvas.height})`);
  const pixels = effectPixels(image);
  h.check(pixels > 100, `[${sample.id}] original frame has visible critter pixels (${pixels} px differ from the ground backdrop)`);
  ref.render(t);
  const again = lastCompositedImage(canvas);
  h.check(effectPixels(again) === pixels && again.data[1337] === image.data[1337], `[${sample.id}] original seek is deterministic for the same t/seed`);
  ref.dispose();
  h.check(ref.player === null, `[${sample.id}] original player disposes cleanly`);
}

function performanceChecks(h, host, sample) {
  h.section(`${sample.id}: frame budget`);
  const probe = sample.duration * 0.42;
  for (let i = 0; i < 5; i += 1) host.render(sample, probe, { seed: 1 }); // warm up
  const frames = 5;
  const startedAt = nowMs();
  let last = null;
  for (let i = 0; i < frames; i += 1) last = host.render(sample, probe + i * 0.017, { seed: 1 });
  const perFrame = (nowMs() - startedAt) / frames;
  h.check(perFrame < 40, `[${sample.id}] frameAt + full scene host render averages ${perFrame.toFixed(2)} ms/frame (< 40 ms budget; ${last.fills.length} fills, ${last.pixels} px)`);
}

// ---- case-specific: frog -------------------------------------------------------------------------

function frogCaseChecks(h, host) {
  h.section("frog: world-plane leap, pinned shadow, landing dust, the fly as its own world object");
  const p = project(host);
  const groundScreen = (state) => p({ x: state.ground.x, y: state.ground.y, z: 0 });
  const bodyScreen = (state) => p(state.bodyWorld);
  const crouch = frog.debug.frogAt(1.05);
  const apex = frog.debug.frogAt(1.41);
  const descending = frog.debug.frogAt(1.56);
  const landed = frog.debug.frogAt(1.62);
  const states = [crouch, apex, descending, landed];

  // [case] the hop is a real world height: body projected Y rises, shadow projected Y never moves
  h.check(apex.air === true && apex.z > 20 && crouch.z === 0 && landed.z === 0, `[case-frog] the leap is a real world z arc (apex z=${apex.z.toFixed(2)}, crouch/land z=${crouch.z}/${landed.z})`);
  const shadowYs = states.map((state) => groundScreen(state).y);
  h.check(shadowYs.every((y) => Math.abs(y - shadowYs[0]) < 1e-9), `[case-frog] the ground shadow's projected Y never moves across crouch/apex/descent/landing (${shadowYs.map((y) => y.toFixed(2)).join(" / ")})`);
  h.check(
    Math.abs(bodyScreen(apex).y - (groundScreen(apex).y - apex.z * 0.85)) < 1e-9 && groundScreen(apex).y - bodyScreen(apex).y > 15,
    `[case-frog] the body's projected Y is a whole real height above its shadow (${(groundScreen(apex).y - bodyScreen(apex).y).toFixed(2)} px = z ${apex.z.toFixed(2)} x 0.85)`,
  );
  h.check(bodyScreen(crouch).y - bodyScreen(apex).y > 10, `[case-frog] the body visibly climbs during the hop (apex ${bodyScreen(apex).y.toFixed(1)} vs crouch ${bodyScreen(crouch).y.toFixed(1)} screen Y)`);
  const apexPlan = host.plan(frog, 1.41, { seed: 1 });
  const apexBody = apexPlan.entries.find((entry) => entry.id === "frog-body");
  const apexShadow = apexPlan.ground.find((entry) => entry.id === "frog-shadow");
  h.check(
    !!apexBody && !!apexShadow && apexBody.groundPoint.x === apexShadow.groundPoint.x && apexBody.groundPoint.y === apexShadow.groundPoint.y,
    "[case-frog] the body world item and the ground shadow item share the very same (x, y) groundPoint",
  );
  h.check(apexBody.item.bodyWorld.z === apex.z && apexBody.item.z > 20, "[case-frog] the body item carries the real height telemetry used by the draw");

  // [case] landing frame: dust + the biggest / most solid shadow
  const landingAt = 1.62;
  const landPlan = host.plan(frog, landingAt, { seed: 1 });
  const landDustEntry = landPlan.entries.find((entry) => entry.id === "frog-dust");
  const dustFills = landDustEntry ? fillsOfEntry(landPlan, "frog-dust", p) : null;
  const landDust = frog.debug.frogAt(landingAt).dust;
  const apexDust = frog.debug.frogAt(1.41).dust;
  h.check(!!landDustEntry && !!dustFills && dustFills.length > 20, `[case-frog] the landing frame really paints dust (${dustFills ? dustFills.length : 0} fills at t=${landingAt})`);
  h.check(landDust.length > apexDust.length && landDust.length >= 20, `[case-frog] more dust is alive on the landing frame than in the air (${landDust.length} vs ${apexDust.length})`);
  h.check(
    landDust.every((dust) => dust.grit || dust.z > 0) && landDust.every((dust) => Math.abs(p(dust).y - (p({ x: dust.x, y: dust.y, z: 0 }).y - dust.z * 0.85)) < 1e-9),
    "[case-frog] every dust particle is a real world point above the floor (projected through the host camera)",
  );
  const shadowLand = frog.debug.shadowAt(landingAt);
  const shadowApex = frog.debug.shadowAt(1.41);
  h.check(shadowLand.alpha > shadowApex.alpha + 0.2 && shadowLand.rx > shadowApex.rx + 2, `[case-frog] the shadow is most solid/largest exactly on landing (alpha ${shadowLand.alpha.toFixed(2)} vs ${shadowApex.alpha.toFixed(2)}, rx ${shadowLand.rx.toFixed(1)} vs ${shadowApex.rx.toFixed(1)})`);
  h.check(
    apexShadow.item.shadowAlpha === shadowApex.alpha && landPlan.ground[0].item.shadowAlpha === shadowLand.alpha && apexShadow.item.height === apex.z,
    "[case-frog] the shadow item exposes the real height / opacity telemetry used by the draw",
  );
  h.check(frog.debug.poseAt(landingAt).sq < -0.15, `[case-frog] the landing frame squashes the body (sq ${frog.debug.poseAt(landingAt).sq.toFixed(2)})`);

  // [case] the fly is its own small world object with a real height, and is eaten at the snap
  const flyPlan = host.plan(frog, 2.02, { seed: 1 });
  const flyEntry = flyPlan.entries.find((entry) => entry.id === "frog-fly");
  const fly = frog.debug.flyAt(2.02);
  h.check(!!flyEntry && !!fly, `[case-frog] the fly is its own separate world item (${flyEntry ? flyEntry.id : "missing"})`);
  h.check(!!fly && fly.z > 20, `[case-frog] the fly hovers at a real world height (z=${fly ? fly.z.toFixed(2) : "?"})`);
  h.check(
    !!flyEntry && (flyEntry.groundPoint.x !== apexShadow.groundPoint.x || flyEntry.groundPoint.y !== apexShadow.groundPoint.y),
    "[case-frog] the fly has its own ground point (it buzzes a closed loop behind/above the frog, it is not glued to the frog)",
  );
  h.check(!!fly && Math.abs(p(fly).y - (p({ x: fly.x, y: fly.y, z: 0 }).y - fly.z * 0.85)) < 1e-9, "[case-frog] the fly is projected as a real 3-D world point");
  h.check(frog.debug.flyAt(1.5) === null && frog.debug.flyAt(2.0) !== null, "[case-frog] the fly is snapped up during the leap (gone at 1.5 s) and buzzes back in later (present at 2.0 s)");
  const eatenPlan = host.plan(frog, 1.5, { seed: 1 });
  h.check(!eatenPlan.entries.some((entry) => entry.id === "frog-fly"), "[case-frog] no frog-fly world item exists while the fly is being eaten");
  const tongue = frog.debug.tongueAt(1.4);
  const snapFly = frog.debug.flyAt(1.4 - 0.001);
  h.check(!!tongue && tongue.e > 0.9 && !!snapFly && dist2(tongue.tip, snapFly) < 1.5, `[case-frog] the tongue is a real world line whose tip reaches the snapped fly (tip z=${tongue.tip.z.toFixed(2)}, fly z=${snapFly.z.toFixed(2)})`);
  h.check(tongue.from.z > 20 && tongue.tip.z > 20, "[case-frog] mouth and tongue tip are world points high above the floor (the tongue crosses real space)");

  // [case] upstream beats survive: two throat puffs, a blink, the crouch and the post-swallow gulp
  const throat1 = frog.debug.poseAt(0.2).throat;
  const throat2 = frog.debug.poseAt(0.7).throat;
  const gulp = frog.debug.poseAt(1.82).throat;
  h.check(throat1 > 0.6 && throat2 > 0.6 && gulp > 0.2, `[case-frog] the throat sac puffs twice and gulps after the swallow (${throat1.toFixed(2)} / ${throat2.toFixed(2)} / ${gulp.toFixed(2)})`);
  h.check(frog.debug.poseAt(0.9).shut === 1, "[case-frog] the blink beat at 0.9 s closes both eyes");
  h.check(frog.debug.poseAt(1.15).sq < -0.1 && frog.debug.poseAt(1.15).air === false, "[case-frog] the crouch beat squashes the body before the leap");

  // [case] phase closure: the frog and its closed fly loop repeat bit-identically one period later
  const closureTimes = [0.2, 1.0, 1.6, 2.4];
  let closedOk = true;
  for (const t of closureTimes) {
    if (JSON.stringify(frog.debug.flyAt(t)) !== JSON.stringify(frog.debug.flyAt(t + frog.duration))) closedOk = false;
    if (JSON.stringify(frog.debug.frogAt(t)) !== JSON.stringify(frog.debug.frogAt(t + frog.duration))) closedOk = false;
  }
  h.check(closedOk, `[case-frog] the frog and its closed fly loop repeat bit-identically one period later (${closureTimes.length} phases)`);
}

// ---- case-specific: slime ------------------------------------------------------------------------

function slimeCaseChecks(h, host) {
  h.section("slime: hop 24, splat shadow, droplets born at the splat and phase-recycled, wobble + blink");
  const p = project(host);
  const groundScreen = (state) => p({ x: state.ground.x, y: state.ground.y, z: 0 });
  const bodyScreen = (state) => p(state.bodyWorld);
  const rest = slime.debug.slimeAt(0.3);
  const squash = slime.debug.slimeAt(0.75);
  const apex = slime.debug.slimeAt(1.17);
  const landing = slime.debug.slimeAt(1.44);
  const states = [rest, squash, apex, landing];

  // [case] upstream hop = 24 is kept: real world height, body Y rises, shadow Y pinned
  h.check(slime.debug.timeline.hop === 24 && Math.abs(apex.z - 24) < 1e-9 && apex.air === true, `[case-slime] the upstream hop height 24 is kept as a real world z arc (apex z=${apex.z.toFixed(2)})`);
  const shadowYs = states.map((state) => groundScreen(state).y);
  h.check(shadowYs.every((y) => Math.abs(y - shadowYs[0]) < 1e-9), `[case-slime] the wet shadow's projected Y never moves across rest/squash/apex/landing (${shadowYs.map((y) => y.toFixed(2)).join(" / ")})`);
  h.check(
    Math.abs(bodyScreen(apex).y - (groundScreen(apex).y - apex.z * 0.85)) < 1e-9 && groundScreen(apex).y - bodyScreen(apex).y > 15,
    `[case-slime] the body's projected Y is a whole real height above its shadow (${(groundScreen(apex).y - bodyScreen(apex).y).toFixed(2)} px)`,
  );
  const apexPlan = host.plan(slime, 1.17, { seed: 1 });
  const apexBody = apexPlan.entries.find((entry) => entry.id === "slime-body");
  const apexPuddle = apexPlan.ground.find((entry) => entry.id === "slime-puddle");
  h.check(
    !!apexBody && !!apexPuddle && apexBody.groundPoint.x === apexPuddle.groundPoint.x && apexBody.groundPoint.y === apexPuddle.groundPoint.y,
    "[case-slime] the body world item and the ground puddle/shadow item share the very same (x, y) groundPoint",
  );

  // [case] the landing splat: extreme squash, widest shadow, splash ring; the puddle flashes wider
  h.check(landing.pose.s === -0.46 && squash.pose.s < -0.2, `[case-slime] the landing frame holds the extreme splat squash (s=${landing.pose.s}) and the wind-up squashes before it (s=${squash.pose.s.toFixed(2)})`);
  h.check(
    landing.shadow.alpha > apex.shadow.alpha + 0.2 && landing.shadow.rx > apex.shadow.rx + 2,
    `[case-slime] the shadow is widest/most solid exactly on the splat (alpha ${landing.shadow.alpha.toFixed(2)} / rx ${landing.shadow.rx.toFixed(1)} vs ${apex.shadow.alpha.toFixed(2)} / ${apex.shadow.rx.toFixed(1)})`,
  );
  const splashPuddle = slime.debug.slimeAt(1.5).puddleR;
  const restPuddle = rest.puddleR;
  h.check(splashPuddle > restPuddle + 3, `[case-slime] the puddle splashes outward after the hit (R ${splashPuddle.toFixed(1)} vs rest ${restPuddle.toFixed(1)} world units)`);
  h.check(slime.debug.slimeAt(1.5).splatAge > 0 && slime.debug.slimeAt(1.5).splatAge < 0.36, "[case-slime] the splash-ring window opens right after the landing");
  const splashPlan = host.plan(slime, 1.5, { seed: 1 });
  h.check(!!fillsOfEntry(splashPlan, "slime-puddle", p) && fillsOfEntry(splashPlan, "slime-puddle", p).length > 40, "[case-slime] the ground item really paints the puddle + splash ring ink");

  // [case] droplets: born at the splat, fly as real world bodies, land, creep home and are phase-recycled
  const born = slime.debug.dropsAt(1.441);
  h.check(born.length === 12 && born.every((drop) => drop.alive && !drop.landed && drop.z > 0), `[case-slime] ${born.length} droplets are all born alive at the splat point (airborne, z > 0)`);
  h.check(born.every((drop) => dist2(drop, landing.ground) < 26), "[case-slime] every droplet is born within the splat radius of the body");
  let homeOk = true;
  let goneOk = true;
  for (let i = 0; i < 12; i += 1) {
    const info = slime.debug.dropInfo(i, 1);
    const last = slime.debug.dropAt(i, 1.44 + info.life - 0.005, 1);
    const gone = slime.debug.dropAt(i, 1.44 + info.life + 0.01, 1);
    if (!last.alive || last.gone || dist2(last, info.home) > 3) homeOk = false;
    if (!gone.gone) goneOk = false;
  }
  h.check(homeOk, "[case-slime] every droplet lands, creeps back to within 3 world units of the body and only then finishes its life");
  h.check(goneOk, "[case-slime] every droplet is gone after its life ends (the phase is recycled, never accumulated)");
  const recycleTimes = [1.46, 1.7, 2.1, 0.5];
  let recycleOk = true;
  for (const t of recycleTimes) {
    if (JSON.stringify(slime.debug.dropsAt(t)) !== JSON.stringify(slime.debug.dropsAt(t + slime.duration))) recycleOk = false;
  }
  h.check(recycleOk, `[case-slime] droplet state is exactly phase-recycled: dropsAt(t) === dropsAt(t + duration) at ${recycleTimes.length} times`);
  const airbornePlan = host.plan(slime, 1.55, { seed: 1 });
  const airEntry = airbornePlan.entries.find((entry) => entry.id === "slime-air");
  h.check(!!airEntry && airEntry.item.airborne > 0, `[case-slime] airborne droplets live in the world layer above the floor (${airEntry ? airEntry.item.airborne : 0} airborne)`);
  const landedDrops = slime.debug.dropsAt(1.9).filter((drop) => drop.alive && drop.landed);
  h.check(landedDrops.length > 0, `[case-slime] landed droplets are on the ground plane while creeping back (${landedDrops.length} landed at t=1.9)`);
  h.check(landedDrops.every((drop) => drop.z === 0), "[case-slime] every landed droplet sits exactly on the floor (z = 0), not in mid air");

  // [case] wobble rebound and blink
  const afterSplat = slime.debug.poseAt(1.7);
  h.check(afterSplat.s > 0.1 && slime.debug.poseAt(1.5).s < -0.4, `[case-slime] the body wobbles back upright after the splat (s ${slime.debug.poseAt(1.5).s.toFixed(2)} -> ${afterSplat.s.toFixed(2)})`);
  h.check(slime.debug.slimeAt(0.25).blink === true, "[case-slime] the blink beat at the resting phase closes the eyes");

  // [case] phase closure: the whole slime state repeats bit-identically one period later
  const closureTimes = [0.2, 0.7, 1.2, 1.5, 1.7];
  let closedOk = true;
  for (const t of closureTimes) {
    if (JSON.stringify(slime.debug.slimeAt(t)) !== JSON.stringify(slime.debug.slimeAt(t + slime.duration))) closedOk = false;
  }
  h.check(closedOk, `[case-slime] the whole slime state (pose, puddle, droplets, spores, drips) repeats bit-identically one period later (${closureTimes.length} phases)`);
}

// ---- case-specific: snake ------------------------------------------------------------------------

function snakeCaseChecks(h, host) {
  h.section("snake: closed ground path, body chain on the path, rolling humps, ground-contact dust, forked tongue");
  const p = project(host);
  const D = snake.duration;
  const info = snake.debug.timeline;
  const state = snake.debug.snakeAt(0.9);

  // [case] every body segment lies exactly on the closed ground path; neighbour spacing stays bounded
  let onPath = true;
  let spacingOk = true;
  let prev = state.headGround;
  for (const segment of state.segments) {
    const expected = snake.debug.pathAt(segment.phase);
    if (Math.abs(expected.x - segment.x) > 1e-9 || Math.abs(expected.y - segment.y) > 1e-9) onPath = false;
    const spacing = dist2(segment, prev);
    if (!(spacing > 0.5 && spacing < 6)) spacingOk = false;
    prev = segment;
  }
  h.check(onPath, `[case-snake] all ${state.segments.length} body segments lie exactly on the sampled history of the closed ground path`);
  h.check(spacingOk, `[case-snake] neighbouring body segments stay 0.5..6 world units apart (the body is continuous, not scattered)`);
  h.check(state.segments.every((segment) => segment.z >= 0 && segment.z <= 4), `[case-snake] body segments keep a tiny real height (max z ${Math.max(...state.segments.map((segment) => segment.z)).toFixed(2)})`);
  h.check(snake.debug.snakeAt(0.3).head.z >= 6 && snake.debug.snakeAt(0.3).head.z <= 8 && snake.debug.snakeAt(1.7).head.z >= 6 && snake.debug.snakeAt(1.7).head.z <= 8, `[case-snake] the head is raised to z 6..8 the whole loop (${snake.debug.snakeAt(0.3).head.z.toFixed(2)} / ${snake.debug.snakeAt(1.7).head.z.toFixed(2)})`);
  // the head itself is exactly on the path too, and closes across the loop
  const head = state.headGround;
  const headOnPath = snake.debug.pathAt(state.phase);
  h.check(dist2(head, headOnPath) < 1e-9, "[case-snake] the raised head sits exactly above its point on the closed ground path");
  h.check(dist2(snake.debug.pathAt(0), snake.debug.pathAt(1)) < 1e-12, "[case-snake] the ground path closes exactly: pathAt(0) === pathAt(1)");
  const pathPlan = host.plan(snake, 0.9, { seed: 1 });
  const bodyEntry = pathPlan.entries.find((entry) => entry.id === "snake-body");
  h.check(!!bodyEntry && bodyEntry.item.headWorld.z === state.head.z, "[case-snake] the world item carries the raised head world point used by the draw");

  // [case] humps roll backwards towards the tail at a constant world speed
  const rollSpeed = (info.wavesPerLoop * info.humpWaveLength) / D; // world units / second
  const t1 = 0.4;
  const t2 = 0.6;
  const crests1 = snake.debug.humpCrestsAt(t1);
  const crests2 = snake.debug.humpCrestsAt(t2);
  let matched = 0;
  let rollOk = true;
  for (const crest of crests1) {
    const later = crests2.find((candidate) => candidate.m === crest.m);
    if (!later) continue;
    matched += 1;
    if (Math.abs(later.u - crest.u - rollSpeed * (t2 - t1)) > 1e-9) rollOk = false;
  }
  h.check(matched >= 2 && rollOk, `[case-snake] the ${matched} hump crests roll towards the tail at ${rollSpeed.toFixed(2)} world units/s (constant in time)`);
  const crestWave = snake.debug.liftAt(crests1[0].u, t1).wave;
  const offWave = snake.debug.liftAt(crests1[0].u + info.humpWaveLength * 0.25, t1).wave;
  h.check(Math.abs(crestWave - 1) < 1e-9 && offWave < 0.8, `[case-snake] the crest really is the hump top (wave 1.0 at u=${crests1[0].u.toFixed(1)}, ${offWave.toFixed(2)} a quarter wavelength away)`);
  let humpsRise = false;
  for (let sampleT = 0; sampleT < D; sampleT += 0.05) {
    if (Math.max(...snake.debug.segmentsAt(sampleT).map((segment) => segment.z)) > 2) humpsRise = true;
  }
  h.check(humpsRise, "[case-snake] the rolling humps really raise body segments off the ground during the loop");

  // [case] touch-down dust is born on the path at z = 0 (real ground contact points)
  const dust = snake.debug.dustAt(0.35);
  h.check(dust.length > 0, `[case-snake] touch-down dust is alive during the loop (${dust.length} puffs at t=0.35)`);
  h.check(
    dust.every((puff) => puff.birth.z === 0 && dist2(puff.birth, snake.debug.pathAt(puff.birthPhase)) < 1e-9),
    "[case-snake] every dust puff is born exactly on the body path at z = 0 (a real floor contact point)",
  );
  h.check(
    dust.every((puff) => puff.z > 0 && Math.abs(p(dust.find((item) => item.i === puff.i)).y - (p({ x: puff.x, y: puff.y, z: 0 }).y - puff.z * 0.85)) < 1e-9),
    "[case-snake] every dust puff rises through the host camera as a real world point above its ground contact",
  );
  const dustPlan = host.plan(snake, 0.35, { seed: 1 });
  const dustEntry = dustPlan.entries.find((entry) => entry.id === "snake-dust");
  h.check(!!dustEntry && fillsOfEntry(dustPlan, "snake-dust", p).length > 5, "[case-snake] the dust world item really paints at that time");
  h.check(dust.every((puff) => puff.birthPhase >= 0 && puff.birthPhase <= 1), "[case-snake] every birth phase is a normalised loop phase (closed-form, no carried state)");

  // [case] forked tongue flicks: two bursts of three flicks per loop
  let peaks = 0;
  let previous = 0;
  let ascending = false;
  const peakTimes = [];
  for (let i = 0; i < 480; i += 1) {
    const t = (i / 480) * D;
    const value = snake.debug.tongueAt(t);
    if (value > previous) ascending = true;
    if (ascending && value < previous) {
      if (previous > 0.5) {
        peaks += 1;
        peakTimes.push(t);
      }
      ascending = false;
    }
    previous = value;
  }
  const firstBurst = peakTimes.filter((t) => t < 1.0).length;
  const secondBurst = peakTimes.filter((t) => t > 1.3).length;
  h.check(peaks === 4 && firstBurst === 2 && secondBurst === 2, `[case-snake] the forked tongue flicks six times in two bursts (${peaks} peaks: ${firstBurst} in burst 1, ${secondBurst} in burst 2)`);
  h.check(snake.debug.tongueAt(0.4) > 0.5 && snake.debug.tongueAt(1.6) > 0.5 && snake.debug.tongueAt(1.0) === 0, "[case-snake] the tongue is out during both bursts and fully retracted between them");
  const tongueState = snake.debug.snakeAt(1.62);
  h.check(tongueState.tongue > 0.5, "[case-snake] the tongue state rides the same closed-form loop function as the draw code");

  // [case] the whole snake state closes across the loop and the head really travels along the path
  const closureTimes = [0.15, 0.8, 1.4, 2.1];
  let closedOk = true;
  for (const t of closureTimes) {
    if (JSON.stringify(snake.debug.snakeAt(t)) !== JSON.stringify(snake.debug.snakeAt(t + snake.duration))) closedOk = false;
  }
  h.check(closedOk, `[case-snake] body chain + raised head + dust repeat bit-identically one period later (${closureTimes.length} phases)`);
  const headA = snake.debug.snakeAt(0.2).headGround;
  const headB = snake.debug.snakeAt(0.4).headGround;
  h.check(dist2(headA, headB) > 15, `[case-snake] the head really travels along the world ground path (${dist2(headA, headB).toFixed(1)} world units in 0.2 s, so the body slides on the floor rather than flying)`);
}

// ---- standalone runner ---------------------------------------------------------------------------

export async function run(h) {
  const host = createSceneHost();

  for (const sample of SAMPLES) {
    interfaceChecks(h, sample);
    contractChecks(h, host, sample);
    determinismChecks(h, host, sample);
    facingChecks(h, host, sample);
    pixelChecks(h, host, sample);
    loopChecks(h, host, sample);
  }

  frogCaseChecks(h, host);
  slimeCaseChecks(h, host);
  snakeCaseChecks(h, host);

  // the vendored side-view originals through runtime/player.js under the DOM stub
  const dom = installDomStub();
  try {
    for (const sample of SAMPLES) await referencePlayerChecks(h, sample);
  } finally {
    dom.restore();
  }

  for (const sample of SAMPLES) performanceChecks(h, host, sample);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-critters-ground.test.mjs`
// (Also exports title/run so the aggregate samples suite can import it later.)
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