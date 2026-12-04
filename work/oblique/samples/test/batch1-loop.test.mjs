// Batch-1 loop / vertical group acceptance suite: campfire, waterfall, loot-beam.
//
// Standalone:  node work/oblique/samples/test/batch1-loop.test.mjs
//
// Drives the REAL gallery scene host (work/oblique/scene) through test/scene-support.mjs, so every frame here is
// what the gallery plays (projection, depth sorting, actor-relative layers, prop anchors).
//
// Generic checks (contract Â§10.2) for every sample: interface fields, determinism, jump-to-time, eight facings,
// integer design pixels, loop seam across two period boundaries (bit-identical sample hash), never-empty frames,
// the side-view original reference player (DOM stub + runtime/player.js) and the per-frame cost budget.
//
// Case-specific checks (one or more per sample, each able to catch a bug specific to that sample):
//   campfire   â€?"campfire: loop seam is bit-identical across two period boundaries"
//                "campfire: fire/smoke/spark/ember pixels stay above the fixed ground point"
//                "campfire: smoke and embers only ever gain world height (upward motion)"
//                "campfire: the fire is pinned to a fixed world point, not the live caster"
//   waterfall  â€?"waterfall: outlet z minus pool z is the outcrop's real terrain height difference"
//                "waterfall: falling water paints every intermediate z from outlet to pool, every frame"
//                "waterfall: the curtain runs from the outlet down onto the pool"
//                "waterfall: foam/splash/rings live at the low pool"
//                "waterfall: the sliding curtain texture is continuous across the 1.999s -> 2.001s loop boundary"
//                "waterfall: the dash texture is continuous at every internal flow wrap"
//                "waterfall: every item's groundPoint / ink / pool centre follows the resolved prop anchor each frame"
//                "waterfall: moving the host prop +80 world x moves pool/curtain/foam/mist by +80 screen px"
//   loot-beam  â€?"loot-beam: the light column is exactly vertical (one projected X for every height)"
//                "loot-beam: floor ripple centres equal the fixed drop point at all t"
//                "loot-beam: ripple pixels hug the floor (projected ellipse, not a screen circle)"
//                "loot-beam: drop point is fixed even when the resolver moves with time"
//                "loot-beam: rising motes only gain world height"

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
import * as campfire from "../fx/campfire.mjs";
import * as waterfall from "../fx/waterfall.mjs";
import * as lootBeam from "../fx/loot-beam.mjs";

const h = createHarness();
const host = createSceneHost();
const startedAt = nowMs();

// ---- helpers ------------------------------------------------------------------------------------

const projectOf = (p) => host.api.project(p);
const round = (v) => Math.round(v);
const groundYOf = (p) => projectOf({ x: p.x, y: p.y, z: 0 }).y;

/** Sample times spread over one cycle (plus the exact end point). */
function timesOf(duration, count = 6) {
  return Array.from({ length: count }, (_, i) => (duration * (i + 0.5)) / count);
}

/** Draw only the sample's own items (no scene actors/background) through the host's projection. */
function drawPlan(plan, filter = () => true) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  const project = (p) => host.api.project(p);
  for (const entry of plan.ground) if (filter(entry)) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world" && filter(entry)) entry.draw(ctx, project);
  for (const entry of plan.screen) if (filter(entry)) entry.draw(ctx, project);
  return { fills: ctx.calls.filter((c) => c.op === "fillRect"), hash: hashCalls(ctx.calls) };
}

/** Effect-only trace of a sample frame: plan through the real host + the sample's own draw items only. */
function effectTrace(sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const { fills, hash } = drawPlan(plan);
  return { plan, fills, hash, pixels: fills.reduce((n, f) => n + Math.max(1, f.w) * Math.max(1, f.h), 0) };
}

/** All effect entries with their id/label, in draw order (ground, world, screen). */
function effectEntries(plan) {
  const entries = [];
  for (const entry of plan.ground) entries.push(entry);
  for (const entry of plan.entries) if (entry.kind === "world") entries.push(entry);
  for (const entry of plan.screen) entries.push(entry);
  return entries;
}

/** Fills produced by one item (id or label) of a frame. */
function itemFills(sample, t, id, options = {}) {
  const plan = host.plan(sample, t, options);
  const entry = effectEntries(plan).find((e) => e.id === id || e.label === id);
  if (!entry) throw new Error(`item "${id}" not present at t=${t} of ${sample.id}`);
  const { fills } = drawPlan(plan, (e) => e === entry);
  return fills;
}

/** The plan's anchor snapshot as a resolver (works for sample-declared props too). */
function planResolver(plan) {
  const map = new Map();
  for (const anchor of plan.anchors) map.set(`${anchor.actor}:${anchor.hook}`, anchor.world);
  return (actor, hook) => {
    const world = map.get(`${actor}:${hook}`);
    if (!world) throw new Error(`no anchor ${actor}:${hook} in the frame`);
    return world;
  };
}

const centerX = (fill) => fill.x + (Math.max(1, fill.w) - 1) / 2;

/** Colour-aware ink signature of one frame's fills: one entry per painted (rounded x, y, colour). */
function inkSignature(fills) {
  const signature = new Set();
  for (const fill of fills) signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  return signature;
}

/** 0 = identical appearance, 1 = nothing in common (Jaccard distance of the ink signatures). */
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/** Mean screen x of a fill list (the ink centroid column). */
const meanInkX = (fills) => (fills.length ? fills.reduce((sum, fill) => sum + centerX(fill), 0) / fills.length : Number.NaN);

// ---- generic contract checks --------------------------------------------------------------------

function interfaceChecks(sample) {
  h.check(typeof sample.id === "string" && sample.id.length > 0, `[${sample.id}] id is a non-empty string`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `[${sample.id}] name is a non-empty Chinese display name (${sample.name})`);
  h.check(typeof sample.referenceEffectId === "string" && sample.referenceEffectId.startsWith("pixelfx:"), `[${sample.id}] referenceEffectId keeps the upstream UID (${sample.referenceEffectId})`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${sample.id}] duration is a positive finite cycle (${sample.duration}s)`);
  h.check(sample.loop === true, `[${sample.id}] loop === true`);
  h.check(typeof sample.frameAt === "function", `[${sample.id}] frameAt is a pure function export`);
  h.check(typeof sample.createReferencePlayer === "function", `[${sample.id}] createReferencePlayer is exported`);
  h.check(Number.isFinite(sample.defaultSeed), `[${sample.id}] defaultSeed is a number (${sample.defaultSeed})`);
  h.check(typeof sample.description === "string" && sample.description.length > 10, `[${sample.id}] description documents the rebuild`);
  const keys = Array.isArray(sample.keyframes) ? sample.keyframes : [];
  h.check(keys.length >= 4 && keys.length <= 7, `[${sample.id}] keyframes has 4-7 labelled beats (${keys.length})`);
  h.check(keys.every((k, i) => Number.isFinite(k.t) && k.t >= 0 && k.t < sample.duration && typeof k.label === "string" && k.label.length > 0 && (i === 0 || k.t > keys[i - 1].t)), `[${sample.id}] keyframes are ordered, labelled and inside one cycle`);
}

function determinismChecks(sample) {
  const a = host.render(sample, 0.37, { seed: 5 });
  const b = host.render(sample, 0.37, { seed: 5 });
  h.check(a.hash === b.hash, `[${sample.id}] same (t, seed, facing) renders the same frame hash twice`);

  const jump = [];
  for (const t of [0.2, 1.7, 0.2, sample.duration * 0.55, 0.2]) jump.push(effectTrace(sample, t, { seed: sample.defaultSeed }).hash);
  h.check(jump[0] === jump[2] && jump[2] === jump[4] && jump[0] === jump[2], `[${sample.id}] jump-to-time: revisiting t=0.2 after 1.7 / mid-cycle gives the same hash`);

  const seedA = effectTrace(sample, 0.4, { seed: 3 }).hash;
  const seedB = effectTrace(sample, 0.4, { seed: 3 + 7 }).hash;
  h.check(seedA !== seedB, `[${sample.id}] a different seed changes the (hash-random) particle layout`);
}

function facingChecks(sample) {
  let rendered = 0;
  const hashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, 0.61, { seed: sample.defaultSeed, facing: direction.facing });
    if (frame.fills.length > 0 && !nonIntegerFills(frame).length) rendered += 1;
    hashes.add(effectTrace(sample, 0.61, { seed: sample.defaultSeed, facing: direction.facing }).hash);
  }
  h.check(rendered === 8, `[${sample.id}] all eight facings render non-empty, crisp frames (${rendered}/8)`);
  // These three samples are world-fixed ambient effects: their own content must not depend on the caster facing.
  h.check(hashes.size === 1, `[${sample.id}] world-fixed content is identical across the eight facings (${hashes.size} distinct)`);
  host.setFacing({ x: 1, y: 0 }); // restore the shared scene's default facing for the following checks
}

function pixelChecks(sample) {
  let crisp = true;
  let bad = 0;
  let total = 0;
  for (const t of timesOf(sample.duration, 7)) {
    const frame = host.render(sample, t, { seed: sample.defaultSeed });
    const badFills = nonIntegerFills(frame);
    bad += badFills.length;
    total += frame.fills.length;
    if (badFills.length) crisp = false;
  }
  h.check(crisp, `[${sample.id}] every fill lands on whole design pixels (${bad} fractional of ${total} fills)`);
}

function loopChecks(sample) {
  const d = sample.duration;
  const boundaryTimes = [0, 0.13, 0.37, d * 0.5, d * 0.83, d - 0.001];
  let seams = 0;
  const seamDetail = [];
  for (const t of boundaryTimes) {
    const h0 = effectTrace(sample, t, { seed: 3 }).hash;
    const h1 = effectTrace(sample, t + d, { seed: 3 }).hash;
    const h2 = effectTrace(sample, t + 2 * d, { seed: 3 }).hash;
    if (h0 === h1 && h1 === h2) seams += 1;
    else seamDetail.push(t.toFixed(3));
  }
  h.check(seams === boundaryTimes.length, `[${sample.id}] loop seam: hash(t) === hash(t + duration) === hash(t + 2*duration) at ${boundaryTimes.length} times${seamDetail.length ? ` (mismatch at ${seamDetail.join(", ")})` : ""}`);

  // the sample must never return an empty frame â€?including right before/at the wrap and for negative time
  const probes = [0, d - 1e-6, d, d + 1e-6, -1e-6, -0.37, -d - 0.5, 3.7 * d];
  let nonEmpty = true;
  for (const t of probes) if (!Array.isArray(sample.frameAt(t, { seed: 3, resolveAnchor: host.api.resolveAnchor })) || sample.frameAt(t, { seed: 3, resolveAnchor: host.api.resolveAnchor }).length === 0) nonEmpty = false;
  h.check(nonEmpty, `[${sample.id}] frameAt never returns [] at/around the loop wrap or for negative/rolled-over time`);

  // loop normalisation: negative and multi-period times reduce onto the same phase
  h.check(effectTrace(sample, -0.31, { seed: 3 }).hash === effectTrace(sample, d - 0.31, { seed: 3 }).hash, `[${sample.id}] negative time maps onto the same loop phase`);
  h.check(effectTrace(sample, 4 * d + 0.29, { seed: 3 }).hash === effectTrace(sample, 0.29, { seed: 3 }).hash, `[${sample.id}] t + k*duration is bit-identical to t`);

  // every sampled frame is a real plan (host validation) with content
  let allGood = true;
  let minPixels = Infinity;
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * d + 0.011;
    const trace = effectTrace(sample, t, { seed: sample.defaultSeed });
    minPixels = Math.min(minPixels, trace.pixels);
    if (!trace.pixels || trace.fills.length === 0) allGood = false;
  }
  h.check(allGood && minPixels > 200, `[${sample.id}] every sampled frame paints real content (min ${minPixels} effect px across 24 samples)`);
}

function performanceCheck(sample) {
  host.render(sample, 0.5, { seed: sample.defaultSeed }); // warm-up (ground cache / JIT)
  const started = nowMs();
  const frames = 15;
  for (let i = 0; i < frames; i++) host.render(sample, ((i + 0.5) / frames) * sample.duration, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / frames;
  h.check(perFrame < 40, `[${sample.id}] frameAt + host render stays under the 40 ms budget (${perFrame.toFixed(2)} ms/frame)`);
}

async function referencePlayerCheck(sample, dom) {
  const canvas = createFakeCanvas();
  const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
  await ref.ready;
  h.check(!!ref.player, `[${sample.id}] reference player created a runtime player`);
  h.check(ref.meta && ref.meta.duration > 0 && Array.isArray(ref.meta.size), `[${sample.id}] side-view original loaded (${ref.meta?.name}, ${ref.meta?.size?.join("x")}, ${ref.meta?.duration}s)`);

  const t = Math.min(1.2, ref.meta.duration * 0.5);
  ref.render(t);
  const image = lastCompositedImage(canvas);
  h.check(!!image && image.width === ref.meta.size[0] && image.height === ref.meta.size[1], `[${sample.id}] reference render(${t}s) composited a full original-size frame`);
  const first = image ? hashBuffer(image.data) : 0;
  // count pixels that differ from the backdrop's dominant colour (the effect frame's actual content)
  let lit = 0;
  if (image) {
    const counts = new Map();
    for (let i = 0; i < image.data.length; i += 4) {
      const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let mode = 0;
    for (const n of counts.values()) mode = Math.max(mode, n);
    lit = image.width * image.height - mode;
  }
  h.check(lit > 40, `[${sample.id}] original frame has visible effect pixels (${lit} px differ from the backdrop)`);
  ref.render(t);
  const second = image ? hashBuffer(lastCompositedImage(canvas).data) : 1;
  h.check(first === second, `[${sample.id}] reference seek is deterministic (hash ${first.toString(16)})`);
  ref.dispose();
  h.check(ref.player === null, `[${sample.id}] reference player disposes cleanly`);
  void dom;
}

// ---- case-specific: campfire ---------------------------------------------------------------------

const CAMPFIRE_ABOVE_GROUND = ["campfire-flames", "campfire-smoke", "campfire-sparks", "campfire-embers"];

function campfireChecks(sample) {
  h.section("campfire: ground-fixed fire, upward motion, seamless loop");
  const d = sample.duration;
  h.check(d >= 2.4 && d <= 3.0, `campfire: cycle stays inside the requested 2.4-3.0 s window (${d}s, upstream 3 s)`);

  // ---- the fire is pinned to a fixed world ground point, not the live caster ----
  const site = sample.debug.fireSiteOf(host.api.resolveAnchor);
  const siteGroundY = groundYOf(site);
  let pinned = true;
  for (const t of [0, 0.7, 1.9, 2.6]) {
    for (const item of sample.frameAt(t, { seed: sample.defaultSeed, resolveAnchor: host.api.resolveAnchor })) {
      if (item.groundPoint.x !== site.x || item.groundPoint.y !== site.y) pinned = false;
      if (item.layer !== "ground" && item.layer !== "world") pinned = false;
    }
  }
  h.check(pinned, "campfire: every frame pins all items to the same fixed ground point (and legal layers)");

  // a resolver whose anchors move with time must not drag the fire: the site is queried at t=0 only
  const movingResolver = (actor, hook, time) => ({
    x: 12 + time * 140 + (actor === "target" ? 40 : 0),
    y: -20 + time * 90,
    z: hook === "feet" ? 0 : 13,
  });
  const expectedSite = { x: 12 + sample.debug.timeline.siteOffset.x, y: -20 + sample.debug.timeline.siteOffset.y };
  let fixedAgainstMoving = true;
  for (const t of [0.1, 0.9, 2.2]) {
    const items = sample.frameAt(t, { seed: 1, resolveAnchor: movingResolver });
    for (const item of items) if (item.groundPoint.x !== expectedSite.x || item.groundPoint.y !== expectedSite.y) fixedAgainstMoving = false;
  }
  h.check(fixedAgainstMoving, "campfire: a time-moving resolveAnchor cannot drag the fire (drop point is captured at t=0)");

  // ---- fire/smoke/spark/ember pixels stay above the fixed ground point ----
  let above = true;
  let lowest = -Infinity;
  let px = 0;
  let tallest = Infinity;
  const dropY = round(siteGroundY);
  for (const t of timesOf(d, 8)) {
    const plan = host.plan(sample, t, { seed: sample.defaultSeed });
    for (const id of CAMPFIRE_ABOVE_GROUND) {
      const entry = effectEntries(plan).find((e) => e.id === id);
      if (!entry) {
        above = false;
        continue;
      }
      const { fills } = drawPlan(plan, (e) => e === entry);
      px += fills.length;
      for (const fill of fills) {
        lowest = Math.max(lowest, fill.y);
        tallest = Math.min(tallest, fill.y);
        if (fill.y > dropY) above = false;
      }
    }
  }
  h.check(above, `campfire: fire/smoke/spark/ember pixels never dip below the fixed ground point (lowest row ${lowest} <= ground row ${dropY}; ${px} px checked)`);
  h.check(tallest <= dropY - 18, `campfire: the fire body rises well above the floor (top pixel row ${tallest} vs ground row ${dropY})`);

  // ---- upward motion: smoke and embers only ever gain world height ----
  let emberOk = true;
  let smokeOk = true;
  const embers = sample.debug.embersOf(sample.defaultSeed);
  for (const ember of embers) {
    let prevZ = -Infinity;
    for (let k = 1; k <= 9; k++) {
      const local = (k / 10) * Math.min(1, (ember.life / d) * 0.98);
      const phase = (local - ember.off + 1) % 1;
      const st = sample.debug.emberAt(site, ember, phase);
      if (!st.active) continue;
      if (!(st.world.z > prevZ + 1e-6)) emberOk = false;
      prevZ = st.world.z;
    }
  }
  const smokes = sample.debug.smokeOf(sample.defaultSeed);
  for (const puff of smokes) {
    let prevZ = -Infinity;
    for (let k = 1; k <= 9; k++) {
      const local = (k / 10) * Math.min(1, (puff.life / d) * 0.98);
      const phase = (local - puff.off + 1) % 1;
      const st = sample.debug.smokeAt(site, puff, phase);
      if (!st.active) continue;
      if (!(st.world.z > prevZ + 1e-6)) smokeOk = false;
      prevZ = st.world.z;
    }
  }
  h.check(emberOk, `campfire: every ember's world z increases monotonically over its life (${embers.length} embers sampled)`);
  h.check(smokeOk, `campfire: every smoke puff's world z increases monotonically over its life (${smokes.length} puffs sampled)`);

  // projected screen Y agrees with the world-z rise (up is -y on the design canvas)
  const p0 = projectOf({ x: site.x, y: site.y, z: 6 });
  const p1 = projectOf({ x: site.x, y: site.y, z: 30 });
  h.check(p1.y < p0.y - 15, `campfire: raising world z by 24 units moves the fire ${(p0.y - p1.y).toFixed(1)} design px up the screen`);

  // ---- the explicit seam assertion (also the shared loop check, named for this sample) ----
  const seamTimes = [0, 0.42, 1.26, 2.1, d - 0.001];
  let seams = 0;
  for (const t of seamTimes) {
    const a = effectTrace(sample, t, { seed: sample.defaultSeed }).hash;
    const b = effectTrace(sample, t + d, { seed: sample.defaultSeed }).hash;
    const c = effectTrace(sample, t + 2 * d, { seed: sample.defaultSeed }).hash;
    if (a === b && b === c) seams += 1;
  }
  h.check(seams === seamTimes.length, "campfire: loop seam is bit-identical across two period boundaries (5/5 sampled phases)");
  const loop = sample.debug.loopTime;
  h.check(loop(0).time === loop(d).time && loop(0).phase === loop(d).phase, "campfire: loopTime(duration) normalises back onto phase 0");
  h.check(loop(-0.25).time === loop(d - 0.25).time, "campfire: loopTime(-0.25) === loopTime(duration - 0.25)");
}

// ---- case-specific: waterfall -------------------------------------------------------------------

function waterfallChecks(sample) {
  h.section("waterfall: real terrain height difference, falling curtain, low pool");
  const t = 0.5;
  const plan = host.plan(sample, t, { seed: sample.defaultSeed });
  const resolve = planResolver(plan);
  const outlet = sample.debug.outletOf(resolve);
  const pool = sample.debug.poolOf(resolve);

  // ---- outlet is a real high anchor, pool a real ground anchor: their z difference is the terrain ----
  h.check(outlet.z > 0, `waterfall: the high outlet anchor has z > 0 (z=${outlet.z})`);
  h.check(pool.z === 0, "waterfall: the low pool anchor sits on the floor (z=0)");
  const dz = outlet.z - pool.z;
  h.check(h.approx(sample.debug.terrainHeightOf(resolve), dz, 1e-12), `waterfall: terrainHeightOf() equals outlet.z - pool.z (${dz})`);
  h.check(h.approx(dz, sample.debug.cliff.height, 1e-12) && dz > 40, `waterfall: outlet z minus pool z is the outcrop's real world height (${dz} = cliff.height), not a made-up offset`);
  h.check(outlet.x === pool.x && outlet.y === pool.y, "waterfall: outlet and pool share one world x/y, so the fall drops straight down");
  h.check(plan.propIds.includes(sample.debug.cliff.id), `waterfall: the scene host registers the declared outcrop prop (${sample.debug.cliff.id})`);
  const propTop = plan.anchors.find((a) => a.actor === sample.debug.cliff.id && a.hook === "top");
  h.check(!!propTop && h.approx(propTop.world.z, dz, 1e-12), "waterfall: the host's prop top anchor is the same high outlet point");

  // ---- falling pixels exist at every intermediate z between outlet and pool, each frame ----
  const fractions = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85];
  let allRows = true;
  const missing = [];
  let checkedFrames = 0;
  for (const time of [0.1, 0.45, 0.8, 1.15, 1.55, 1.9]) {
    const framePlan = host.plan(sample, time, { seed: sample.defaultSeed });
    const frameResolve = planResolver(framePlan);
    const o = sample.debug.outletOf(frameResolve);
    const fills = itemFills(sample, time, "waterfall-curtain", { seed: sample.defaultSeed });
    checkedFrames += 1;
    for (const f of fractions) {
      const z = o.z * (1 - f);
      const expected = projectOf({ x: o.x, y: o.y, z });
      const painted = fills.some((fill) => Math.abs(fill.y - expected.y) <= 1.5 && Math.abs(centerX(fill) - expected.x) <= sample.debug.timeline.fallWidth + 6);
      if (!painted) {
        allRows = false;
        missing.push(`t=${time.toFixed(2)} z=${z.toFixed(1)}`);
      }
    }
  }
  h.check(allRows, `waterfall: the curtain paints every intermediate z between outlet and pool (${checkedFrames} frames x ${fractions.length} heights${missing.length ? `; missing ${missing[0]}` : ""})`);

  // ---- the curtain really runs from the outlet down onto the pool ----
  const curtainPlan = host.plan(sample, 0.8, { seed: sample.defaultSeed });
  const curtainEntry = effectEntries(curtainPlan).find((e) => e.id === "waterfall-curtain");
  const curtainFills = drawPlan(curtainPlan, (e) => e === curtainEntry).fills;
  const curtainTop = Math.min(...curtainFills.map((f) => f.y));
  const curtainBottom = Math.max(...curtainFills.map((f) => f.y));
  const outletPx = projectOf(outlet);
  const poolPx = projectOf(pool);
  h.check(curtainTop <= outletPx.y + 3 && curtainBottom >= poolPx.y - 4, `waterfall: falling sheet spans the whole drop (pixel rows ${curtainTop}..${curtainBottom} vs outlet ${outletPx.y.toFixed(1)} -> pool ${poolPx.y.toFixed(1)})`);
  h.check(curtainEntry.groundPoint.x === outlet.x && curtainEntry.groundPoint.y === outlet.y, "waterfall: the curtain is depth-sorted at the fall's own ground point");

  // ---- the low pool carries the splash/foam/rings ----
  const poolCenter = sample.debug.poolCenterOf(resolve);
  const poolCenterPx = projectOf({ x: poolCenter.x, y: poolCenter.y, z: 0 });
  const radii = { x: 34, y: 34 * 0.55 };
  let poolOk = true;
  for (const time of [0.2, 0.7, 1.2, 1.7]) {
    const foam = itemFills(sample, time, "waterfall-foam", { seed: sample.defaultSeed });
    const poolFills = itemFills(sample, time, "waterfall-pool", { seed: sample.defaultSeed });
    const nearPool = foam.filter((f) => Math.abs(f.x - poolCenterPx.x) < radii.x + 8 && Math.abs(f.y - poolCenterPx.y) < radii.y + 10).length;
    if (nearPool < 20 || poolFills.length < 200) poolOk = false;
  }
  h.check(poolOk, `waterfall: foam/splash churn sits at the low pool (>=20 churn px near the pool each sampled frame, pool water >=200 px)`);
  const groundEntry = host.plan(sample, 0.5).ground.find((e) => e.id === "waterfall-pool");
  h.check(!!groundEntry && groundEntry.hasDepth === true && !!groundEntry.groundPoint, "waterfall: the pool water is a projected ground item (groundPoint present, drawn in the floor pass)");

  // ---- loop ----
  let seams = 0;
  for (const time of [0, 0.33, 0.9, 1.5, sample.duration - 0.001]) {
    const a = effectTrace(sample, time, { seed: 2 }).hash;
    const b = effectTrace(sample, time + sample.duration, { seed: 2 }).hash;
    const c = effectTrace(sample, time + 2 * sample.duration, { seed: 2 }).hash;
    if (a === b && b === c) seams += 1;
  }
  h.check(seams === 5, "waterfall: loop seam is bit-identical across two period boundaries (5/5 sampled phases)");

  // ---- [case] continuous loop: no texture jump at the loop seam or at internal flow wraps ----------
  // The sliding-dash pattern used to be indexed by `frac(6 * phase)`, which advances smoothly inside a cycle but
  // jumps when it wraps: ~30 cells at the loop seam and ~30 cells at every phase k/6. Two frames 2 ms apart then
  // looked like a full texture step apart. These assertions compare the 2 ms texture distance AT the seam / the
  // internal wraps against the same distance at ordinary times: a jump shows up as a large ratio.
  const d = sample.duration;
  const curtainSignature = (time) => inkSignature(itemFills(sample, time, "waterfall-curtain", { seed: sample.defaultSeed }));
  const ordinaryFine = [0.13, 0.37, 0.63, 0.87].map((fraction) =>
    inkDistance(curtainSignature(d * fraction - 0.001), curtainSignature(d * fraction + 0.001)),
  );
  const ordinaryFineMedian = [...ordinaryFine].sort((a, b) => a - b)[Math.floor(ordinaryFine.length / 2)];
  const seamLimit = Math.max(0.3, ordinaryFineMedian * 1.5);
  const seamFine = inkDistance(curtainSignature(d - 0.001), curtainSignature(d + 0.001));
  h.check(
    seamFine <= seamLimit,
    `[case] waterfall: the sliding curtain texture is continuous across the 1.999s -> 2.001s loop boundary (2 ms distance ${(seamFine * 100).toFixed(1)}% <= limit ${(seamLimit * 100).toFixed(1)}%)`,
  );
  const flowCycles = sample.debug.timeline.flowCycles;
  const wrapPhases = Array.from({ length: flowCycles - 1 }, (_, index) => (index + 1) / flowCycles);
  const wrapDistances = wrapPhases.map((phase) => inkDistance(curtainSignature(phase * d - 0.001), curtainSignature(phase * d + 0.001)));
  const worstWrap = Math.max(...wrapDistances);
  const worstWrapPhase = wrapPhases[wrapDistances.indexOf(worstWrap)];
  h.check(
    worstWrap <= seamLimit,
    `[case] waterfall: the dash texture is continuous at every internal flow wrap (${wrapPhases.length} wraps, worst ${(worstWrap * 100).toFixed(1)}% at phase ${worstWrapPhase.toFixed(3)})`,
  );
  const seamBefore = effectTrace(sample, d - 0.001, { seed: sample.defaultSeed });
  const seamAfter = effectTrace(sample, d + 0.001, { seed: sample.defaultSeed });
  h.check(seamBefore.hash !== seamAfter.hash, "waterfall: frames either side of the loop boundary differ (the loop keeps moving, it is not frozen)");
  const wholeSeamFine = inkDistance(inkSignature(seamBefore.fills), inkSignature(seamAfter.fills));
  h.check(wholeSeamFine <= 0.35, `[case] waterfall: no other item jumps across the loop seam either (whole-effect 2 ms distance ${(wholeSeamFine * 100).toFixed(1)}% <= 35%)`);

  // ---- [case] the whole waterfall follows the host's outcrop anchor every frame --------------------
  // Moving the scene prop that provides the two anchors must move the sheet, pool, caustics, reflection, churn,
  // mist, splash beads and landing rings together (they used to be drawn around the sample's hardcoded 45 fallback).
  const cliff = sample.debug.cliff;
  const withCliffX = (x) => ({ ...sample, scene: { props: [{ ...cliff, world: { x, y: cliff.world.y } }] } });
  const propA = withCliffX(55);
  const propB = withCliffX(135);
  const shiftPx = projectOf({ x: 135, y: cliff.world.y, z: 0 }).x - projectOf({ x: 55, y: cliff.world.y, z: 0 }).x;
  h.check(shiftPx === 80, `waterfall: the moved prop is 80 design px away in screen space (got ${shiftPx})`);

  const probe = 0.5;
  const itemIds = ["waterfall-pool", "waterfall-curtain", "waterfall-foam", "waterfall-mist", "waterfall-light"];
  const expectedGroundPoint = (geom, id) => (id === "waterfall-pool" ? { x: geom.center.x, y: geom.center.y } : { x: geom.outlet.x, y: geom.outlet.y });
  let anchorPointsOk = true;
  let fallbackLeak = false;
  for (const time of [0.1, 0.5, 0.9, 1.3, 1.9]) {
    const planMoved = host.plan(propB, time, { seed: sample.defaultSeed });
    const geom = sample.debug.geometryAt(time, { resolveAnchor: planResolver(planMoved) });
    for (const id of itemIds) {
      const entry = effectEntries(planMoved).find((candidate) => candidate.id === id);
      const expected = expectedGroundPoint(geom, id);
      if (!entry || entry.groundPoint.x !== expected.x || entry.groundPoint.y !== expected.y) anchorPointsOk = false;
      if (entry && entry.groundPoint.x !== 135) fallbackLeak = true; // 135 comes from the host resolver, not CLIFF.world.x
    }
  }
  h.check(
    anchorPointsOk,
    "[case] waterfall: every effect item's groundPoint is re-derived from the resolved anchors at 5 frame times (pool centre = base + forward, the rest = outlet)",
  );
  h.check(!fallbackLeak, "waterfall: no hardcoded 45 fallback leaks while a resolver is present (all groundPoints sit at the resolved x = 135)");
  const geomB = sample.debug.geometryAt(probe, { resolveAnchor: planResolver(host.plan(propB, probe, { seed: sample.defaultSeed })) });
  h.check(
    geomB.outlet.x === 135 && geomB.pool.x === 135 && geomB.center.x === 135 && h.approx(geomB.terrainHeight, cliff.height, 1e-12),
    "[case] waterfall: debug.geometryAt() derives outlet/base/pool centre/terrain height from resolveAnchor() alone",
  );

  const movedInkItems = ["waterfall-pool", "waterfall-curtain", "waterfall-foam", "waterfall-mist"];
  const inkShifts = movedInkItems.map((id) => {
    const fillsA = itemFills(propA, probe, id, { seed: sample.defaultSeed });
    const fillsB = itemFills(propB, probe, id, { seed: sample.defaultSeed });
    return { id, shift: meanInkX(fillsB) - meanInkX(fillsA) };
  });
  const inkShiftOk = inkShifts.every(({ id, shift }) => Math.abs(shift - shiftPx) <= (id === "waterfall-mist" ? 12 : 6));
  h.check(
    inkShiftOk,
    `[case] waterfall: moving the prop +80 world x moves the pool / curtain / churn / mist ink by ~+80 screen px (${inkShifts
      .map(({ id, shift }) => `${id.replace("waterfall-", "")} ${shift.toFixed(1)}`)
      .join(", ")})`,
  );

  const centreTolerance = { "waterfall-pool": 4, "waterfall-curtain": 3, "waterfall-foam": 8, "waterfall-mist": 30 };
  let centredOk = true;
  for (const variant of [propA, propB]) {
    const planVariant = host.plan(variant, probe, { seed: sample.defaultSeed });
    const geomVariant = sample.debug.geometryAt(probe, { resolveAnchor: planResolver(planVariant) });
    const poolPx = projectOf({ x: geomVariant.center.x, y: geomVariant.center.y, z: 0 });
    for (const [id, tolerance] of Object.entries(centreTolerance)) {
      const fills = itemFills(variant, probe, id, { seed: sample.defaultSeed });
      if (!(Math.abs(meanInkX(fills) - poolPx.x) <= tolerance)) centredOk = false;
    }
    // the pool item also carries the caustics, the reflection stripe, the splash-bead landing rings and the foot
    // glow: all of that ink must stay bounded around the RESOLVED pool centre (not the fallback x)
    const poolFills = itemFills(variant, probe, "waterfall-pool", { seed: sample.defaultSeed });
    const left = Math.min(...poolFills.map((fill) => fill.x));
    const right = Math.max(...poolFills.map((fill) => fill.x + Math.max(1, fill.w) - 1));
    if (left < poolPx.x - 34 || right > poolPx.x + 34) centredOk = false;
  }
  h.check(
    centredOk,
    "[case] waterfall: pool water / caustics / reflection / splash rings and the churn / mist are centred on the resolved pool centre in both prop positions",
  );
  h.check(
    samePhaseEffectHashesEqual(sample),
    "waterfall: same-phase effect hashes stay bit-identical after the continuous-flow fix (10 phases x t / t+duration / t+2*duration)",
  );
}

/** Exact loop periodicity of the effect-only draw trace for the current waterfall implementation. */
function samePhaseEffectHashesEqual(sample) {
  let ok = true;
  for (const phase of [0.03, 0.13, 0.23, 0.33, 0.43, 0.53, 0.63, 0.73, 0.83, 0.93]) {
    const t = phase * sample.duration;
    const a = effectTrace(sample, t, { seed: 3 }).hash;
    const b = effectTrace(sample, t + sample.duration, { seed: 3 }).hash;
    const c = effectTrace(sample, t + 2 * sample.duration, { seed: 3 }).hash;
    if (a !== b || b !== c) ok = false;
  }
  return ok;
}

// ---- case-specific: loot-beam -------------------------------------------------------------------

function lootBeamChecks(sample) {
  h.section("loot-beam: fixed drop point, floor-hugging ripples, vertical beam");
  const resolve = host.api.resolveAnchor;
  const drop = sample.debug.dropPointOf(resolve);
  const dropPx = projectOf({ x: drop.x, y: drop.y, z: 0 });
  const groundY = dropPx.y;

  // ---- the light column is exactly vertical: one projected X for every world height ----
  const xs = [0, 25, 50, 75, sample.debug.timeline.beamHeight].map((z) => projectOf({ x: drop.x, y: drop.y, z }).x);
  const spread = Math.max(...xs) - Math.min(...xs);
  h.check(spread === 0, `loot-beam: the beam axis has the same projected x at every height (spread ${spread})`);

  let vertical = true;
  let coreRows = 0;
  let rowsChecked = 0;
  let beamPx = 0;
  let topRow = Infinity;
  let bottomRow = -Infinity;
  for (const t of [0.15, 0.7, 1.3, 2.1]) {
    const fills = itemFills(sample, t, "loot-beam", { seed: sample.defaultSeed });
    beamPx = Math.max(beamPx, fills.length);
    for (const fill of fills) {
      topRow = Math.min(topRow, fill.y);
      bottomRow = Math.max(bottomRow, fill.y);
      // the column (not the foot flare or glint) must stay inside the billboard width around the fixed axis
      if (fill.y <= groundY - 14) {
        if (Math.abs(centerX(fill) - dropPx.x) > 13) vertical = false;
      }
    }
    // a solid core must exist directly on the axis at lower/middle/upper heights (below the dashed top)
    for (const z of [12, 40, 60]) {
      const y = projectOf({ x: drop.x, y: drop.y, z }).y;
      rowsChecked += 1;
      if (fills.some((fill) => Math.abs(fill.y - y) <= 1 && Math.abs(centerX(fill) - dropPx.x) <= 6)) coreRows += 1;
    }
  }
  h.check(vertical, `loot-beam: every column pixel of the shaft lies inside the billboard around the fixed projected x (${beamPx} px/frame)`);
  h.check(coreRows === rowsChecked, `loot-beam: a solid core is painted on the beam axis at three heights in every sampled frame (${coreRows}/${rowsChecked})`);
  h.check(topRow <= groundY - 70, `loot-beam: the column rises high above the floor (top pixel row ${topRow}, ground row ${groundY.toFixed(1)})`);
  h.check(bottomRow >= groundY - 6, "loot-beam: the column reaches down to the item at the floor");

  // ---- floor ripples: fixed centre over the whole loop ----
  let centreOk = true;
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * sample.duration;
    const framePlan = host.plan(sample, t, { seed: sample.defaultSeed });
    const ringEntry = framePlan.ground.find((e) => e.id === "loot-rings");
    if (!ringEntry || ringEntry.layer !== undefined || !ringEntry.groundPoint) centreOk = false;
    else if (ringEntry.groundPoint.x !== drop.x || ringEntry.groundPoint.y !== drop.y) centreOk = false;
  }
  h.check(centreOk, "loot-beam: every ground ripple item is centred on the fixed drop point at all t (12 samples over the loop)");

  // ---- the drop point is fixed even when the resolver moves with time ----
  const movingResolver = (actor, hook, time) => ({ x: 5 + time * 120, y: -30 + time * 80, z: hook === "feet" ? 0 : 13 });
  const fixedDrop = { x: 5 + sample.debug.timeline.dropOffset.x, y: -30 + sample.debug.timeline.dropOffset.y };
  let fixed = true;
  for (const t of [0.1, 0.8, 1.6, 2.3]) {
    const items = sample.frameAt(t, { seed: 1, resolveAnchor: movingResolver });
    for (const item of items) if (item.groundPoint.x !== fixedDrop.x || item.groundPoint.y !== fixedDrop.y) fixed = false;
  }
  h.check(fixed, "loot-beam: a time-moving resolveAnchor cannot drag the drop point (anchors are sampled at t=0)");

  // ---- ripple pixels hug the floor: they must fit the projected depth ellipse, not a screen circle ----
  // find a moment with a large ring, then bound every ring pixel by the projected world ring radius.
  let ellipseOk = true;
  let maxRingRadius = 0;
  let ringPx = 0;
  const depth = (projectOf({ x: drop.x, y: drop.y + 24, z: 0 }).y - groundY) / 24; // ground y -> screen y factor of the host
  for (const t of [0.05, 0.42, 0.75, 1.05, 1.33, 1.75]) {
    const phase = sample.debug.loopTime(t).phase;
    const maxRadius = Math.max(...sample.debug.ringsAt(phase).map((r) => r.radius));
    maxRingRadius = Math.max(maxRingRadius, maxRadius);
    const fills = itemFills(sample, t, "loot-rings", { seed: sample.defaultSeed });
    ringPx += fills.length;
    for (const fill of fills) {
      const dx = Math.abs(centerX(fill) - dropPx.x);
      const dy = Math.abs(fill.y - dropPx.y);
      // allow the small glow/glint spill around the ring (5 px), but a screen-space circle would blow the y bound
      if (dx > maxRadius + 5 || dy > maxRadius * depth + 5) ellipseOk = false;
    }
  }
  h.check(maxRingRadius > 12 && ringPx > 200, `loot-beam: floor rings really expand across the loop (max radius ${maxRingRadius.toFixed(1)} world units, ${ringPx} px sampled)`);
  h.check(ellipseOk, `loot-beam: ripple pixels hug the floor (inside the projected depth ellipse, depth factor ${depth.toFixed(2)})`);

  // ---- rising motes ----
  const motes = sample.debug.motesOf(sample.defaultSeed);
  let moteOk = true;
  for (const mote of motes) {
    let prevZ = -Infinity;
    for (let k = 1; k <= 8; k++) {
      const local = (k / 9) * Math.min(1, (mote.life / sample.duration) * 0.98);
      const phase = (local - mote.off + 1) % 1;
      const st = sample.debug.moteAt(drop, mote, phase);
      if (!st.active) continue;
      if (!(st.world.z > prevZ + 1e-6)) moteOk = false;
      prevZ = st.world.z;
    }
  }
  h.check(moteOk, `loot-beam: every rising mote only gains world height (${motes.length} motes sampled)`);

  // ---- loop ----
  let seams = 0;
  for (const t of [0, 0.4, 1.0, 1.7, sample.duration - 0.001]) {
    const a = effectTrace(sample, t, { seed: 6 }).hash;
    const b = effectTrace(sample, t + sample.duration, { seed: 6 }).hash;
    const c = effectTrace(sample, t + 2 * sample.duration, { seed: 6 }).hash;
    if (a === b && b === c) seams += 1;
  }
  h.check(seams === 5, "loot-beam: loop seam is bit-identical across two period boundaries (5/5 sampled phases)");
}

// ---- run ----------------------------------------------------------------------------------------

const suites = [
  { sample: campfire, specific: campfireChecks, section: "campfire â€?è¥ç«" },
  { sample: waterfall, specific: waterfallChecks, section: "waterfall â€?ç€‘å¸ƒ" },
  { sample: lootBeam, specific: lootBeamChecks, section: "loot-beam â€?æŽ‰è½å…‰æŸ±" },
];

for (const { sample, specific, section } of suites) {
  h.section(section);
  try {
    interfaceChecks(sample);
    determinismChecks(sample);
    facingChecks(sample);
    pixelChecks(sample);
    loopChecks(sample);
    performanceCheck(sample);
    specific(sample);
  } catch (error) {
    h.fail(`[${sample.id}] suite threw: ${error && error.stack ? error.stack : error}`);
  }
}

// the horizontal side-view originals run through runtime/player.js under the shared DOM stub
const dom = installDomStub();
try {
  h.section("side-view original reference players (campfire / waterfall / loot-beam)");
  for (const { sample } of suites) {
    try {
      await referencePlayerCheck(sample, dom);
    } catch (error) {
      h.fail(`[${sample.id}] reference player threw: ${error && error.stack ? error.stack : error}`);
    }
  }
} finally {
  dom.restore();
}

// a representative frame from each sample must show something through the whole-scene render, too
h.section("scene render smoke (whole host)");
for (const { sample } of suites) {
  const frame = host.render(sample, 0.9, { seed: sample.defaultSeed });
  h.check(frame.fills.length > 300 && frame.pixels > 500, `[${sample.id}] whole-scene frame at t=0.9 has real content (${frame.fills.length} fills, ${frame.pixels} px)`);
  h.check(nonIntegerFills(frame).length === 0, `[${sample.id}] whole-scene frame is crisp (no fractional fills)`);
  h.check(pixelAt(frame, 160, 112) !== null, `[${sample.id}] whole-scene frame paints the design canvas`);
}

// ---- report -------------------------------------------------------------------------------------

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  process.exitCode = 1;
} else {
  console.log(`\nok 3 samples, ${okCount} checks, 0 failures (${elapsed}s)`);
}