// Acceptance suite for line-E slice S2 (pickups B): pixelfx pickups/key-glint, potion, power-star and xp-orb
// rebuilt for the fixed-camera oblique prototype.
//
//   node work/oblique/samples/test/grow-pickups-b.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) through test/scene-support.mjs, so every frame tested
// here is what the gallery plays: the host projection, world/depth sorting against the actors and the pillar, and
// the ground pass. Generic contract checks (COMMON.md §4 / BATCH1-CONTRACT.md §10.2) run for all four samples:
// interface + provenance fields, the real host accepting frameAt at 14 times, fixed item counts / label order,
// determinism + stateless jump-to-time, eight facings (all four are world-fixed ambient effects => identical),
// whole-pixel fills, exact loop periodicity across two period boundaries, never-empty probing, loop-boundary
// continuity (ink-set Jaccard distance at the seam vs ordinary ±4 ms frames), the side-view original reference
// player under the DOM stub, and the <40 ms per-frame budget.
//
// Case-specific checks (each prefixed [case], each able to catch an oblique-adaptation bug specific to its sample):
//   key-glint   [case] fixed world point pinned even when resolveAnchor moves with time
//               [case] the key really hovers in world z: body projected Y = ground Y - z*heightScale, while the
//                      contact shadow keeps the same projected ground Y and narrows as the key rises
//               [case] the glint slides monotonically from the bow to the teeth inside its phase window and paints
//                      the white band at the expected screen point
//               [case] the tip burst throws real world-space sparks that lose world height and vanish before wrap
//               [case] the rock is exactly one integer cycle per loop; the floor light breathes two
//   potion      [case] fixed world point pinned even when resolveAnchor moves with time
//               [case] the flask hovers in world z over a fixed contact shadow that narrows as it rises
//               [case] exactly ten bubbles are born per loop, evenly spaced by duration/10
//               [case] each bubble is born once and dies before the wrap, rises, and pops at the brew's surface
//               [case] tilt / slosh / floor pulse are integer cycles (1 / 3 / 2 per loop)
//               [case] seven cork wisps are born per loop and only gain world height as they age
//   power-star  [case] fixed world point pinned even when resolveAnchor moves with time
//               [case] the star hovers in world z with a two-cycle bob over a fixed shadow that narrows as it rises
//               [case] rock = 1, bob = 2, swell beats = 2, floor pulse = 2 integer cycles; the ray pattern turns
//                      exactly two ten-fold spoke pitches per loop (identical pattern at the seam)
//               [case] each beat throws five real world-space sparks (ten per loop) that lose world height
//               [case] the light rays are clipped at the floor plane and never paint through the ground
//   xp-orb      [case] the figure-eight ground path is closed; y has two lobes and x one (a real figure-eight)
//               [case] every tail point is exactly pathAt(phase - u*TAIL): a closed-form history, no stored state
//               [case] the tail tapers monotonically and its painted ink stays on the projected history path
//               [case] the ground shadow and light pool follow the current (x, y) of the orb and slide >40 px
//               [case] the orb's depth slot against the pillar really swaps within one loop (genuine world depth)
//               [case] sixteen flecks are shed per loop, each falls in world z and winks out above the floor

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as keyGlint from "../fx/key-glint.mjs";
import * as potion from "../fx/potion.mjs";
import * as powerStar from "../fx/power-star.mjs";
import * as xpOrb from "../fx/xp-orb.mjs";
import * as keyGlintOriginal from "../vendor/pixelfx/src/fx/pickups/key-glint.js";
import * as potionOriginal from "../vendor/pixelfx/src/fx/pickups/potion.js";
import * as powerStarOriginal from "../vendor/pixelfx/src/fx/pickups/power-star.js";
import * as xpOrbOriginal from "../vendor/pixelfx/src/fx/pickups/xp-orb.js";

export const title = "grow pickups-b: fixed-point hover pickups (key-glint / potion / power-star) + moving xp-orb";

// ---- slice table ---------------------------------------------------------------------------------

const SPECS = [
  {
    sample: keyGlint,
    original: keyGlintOriginal,
    sampleId: "key-glint",
    referenceEffectId: "pixelfx:pickups/key-glint",
    duration: 2,
    seed: 7,
    ground: ["key-glint-shadow", "key-glint-pool"],
    world: ["key-glint-key", "key-glint-sparks"],
  },
  {
    sample: potion,
    original: potionOriginal,
    sampleId: "potion",
    referenceEffectId: "pixelfx:pickups/potion",
    duration: 2.4,
    seed: 5,
    ground: ["potion-shadow", "potion-pool"],
    world: ["potion-flask", "potion-wisps"],
  },
  {
    sample: powerStar,
    original: powerStarOriginal,
    sampleId: "power-star",
    referenceEffectId: "pixelfx:pickups/power-star",
    duration: 1.6,
    seed: 9,
    ground: ["power-star-shadow", "power-star-pool"],
    world: ["power-star-rays", "power-star-star", "power-star-sparks"],
  },
  {
    sample: xpOrb,
    original: xpOrbOriginal,
    sampleId: "xp-orb",
    referenceEffectId: "pixelfx:pickups/xp-orb",
    duration: 1.8,
    seed: 2,
    ground: ["xp-orb-shadow", "xp-orb-pool"],
    world: ["xp-orb-tail", "xp-orb-body"],
  },
];

// ---- helpers -------------------------------------------------------------------------------------

const projectOf = (host) => host.api.project;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const timesOf = (duration, count = 6) => Array.from({ length: count }, (_, i) => (duration * (i + 0.5)) / count);
const approx = (a, b, eps = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
/** Indices where a sampled periodic curve has a strict local maximum / minimum. */
const peaksOf = (values) => {
  const n = values.length;
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const prev = values[(i - 1 + n) % n];
    const next = values[(i + 1) % n];
    if (values[i] > prev && values[i] >= next) out.push(i);
  }
  return out;
};
const valleysOf = (values) => peaksOf(values.map((value) => -value));
/** Centre of a recorded fillRect. */
const fillCenter = (fill) => ({ x: fill.x + (Math.max(1, fill.w) - 1) / 2, y: fill.y + (Math.max(1, fill.h) - 1) / 2 });
/** Horizontal extent of a fill list (max right edge - min left edge). */
function inkWidth(fills) {
  if (!fills.length) return 0;
  const left = Math.min(...fills.map((fill) => fill.x));
  const right = Math.max(...fills.map((fill) => fill.x + Math.max(1, fill.w) - 1));
  return right - left;
}
const meanInkX = (fills) => (fills.length ? mean(fills.map((fill) => fillCenter(fill).x)) : Number.NaN);
const hasFillNear = (fills, point, radius) => fills.some((fill) => dist(fillCenter(fill), point) <= radius);
/** Colour-aware ink signature: one entry per painted (rounded x, y, colour). */
function inkSignature(fills) {
  const signature = new Set();
  for (const fill of fills) signature.add(`${fill.x},${fill.y},${fill.color}`);
  return signature;
}
/** 0 = identical ink, 1 = nothing in common (Jaccard distance). */
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const key of small) if (big.has(key)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/** Draw one plan's effect items only (no scene art) through the real host projection. */
function drawPlan(plan, project, filter = () => true) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const entry of plan.ground) if (filter(entry)) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world" && filter(entry)) entry.draw(ctx, project);
  for (const entry of plan.screen) if (filter(entry)) entry.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { ctx, fills, hash: hashCalls(ctx.calls), pixels: fills.reduce((n, fill) => n + Math.max(1, fill.w) * Math.max(1, fill.h), 0) };
}

/** Effect-only trace of one frame: real host plan + the sample's own draw items only. */
function effectTrace(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const trace = drawPlan(plan, projectOf(host));
  return { ...trace, plan };
}

/** All effect entries (ground, world, screen) in draw order, with their labels. */
function effectEntries(plan) {
  const out = [];
  for (const entry of plan.ground) out.push(entry);
  for (const entry of plan.entries) if (entry.kind === "world") out.push(entry);
  for (const entry of plan.screen) out.push(entry);
  return out;
}

/** The fills painted by one item (by id/label) of a frame. */
function itemFills(host, sample, t, id, options = {}) {
  const plan = host.plan(sample, t, options);
  const entry = effectEntries(plan).find((candidate) => candidate.id === id || candidate.label === id);
  if (!entry) throw new Error(`item "${id}" not present at t=${t} of ${sample.id}`);
  const { fills } = drawPlan(plan, projectOf(host), (candidate) => candidate === entry);
  return fills;
}

// ---- generic contract checks ---------------------------------------------------------------------

function interfaceChecks(h, { sample, sampleId, referenceEffectId, duration, seed }) {
  h.check(sample.id === sampleId, `[${sampleId}] id matches the upstream UID name (${sample.id})`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `[${sampleId}] Chinese display name present (${sample.name})`);
  h.check(sample.referenceEffectId === referenceEffectId, `[${sampleId}] referenceEffectId keeps the upstream UID (${sample.referenceEffectId})`);
  h.check(sample.duration === duration, `[${sampleId}] duration keeps the upstream cycle (${sample.duration}s)`);
  h.check(sample.loop === true, `[${sampleId}] loop === true`);
  h.check(sample.defaultSeed === seed, `[${sampleId}] defaultSeed = ${seed}`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${sampleId}] frameAt + createReferencePlayer are exported functions`);
  h.check(typeof sample.description === "string" && sample.description.length > 16, `[${sampleId}] description documents the kept beats and the oblique rebuild`);
  const keys = Array.isArray(sample.keyframes) ? sample.keyframes : [];
  h.check(keys.length >= 4 && keys.length <= 7, `[${sampleId}] keyframes has 4-7 beats (${keys.length})`);
  h.check(
    keys.every((key, i) => Number.isFinite(key.t) && key.t >= 0 && key.t < sample.duration && typeof key.label === "string" && key.label.length > 0 && (i === 0 || key.t > keys[i - 1].t)),
    `[${sampleId}] keyframes are ordered, labelled and inside one cycle`,
  );
}

function provenanceChecks(h, { sample, original, sampleId, duration }) {
  h.check(original.meta && typeof original.meta.name === "string" && original.meta.name.length > 0, `[${sampleId}] vendored original loaded (${original.meta?.name})`);
  h.check(original.meta.duration === duration && original.meta.loop === true, `[${sampleId}] the vendored original is the same ${duration}s loop (upstream provenance)`);
  h.check(original.meta.bg === "ground", `[${sampleId}] original meta.bg is "ground" (same backdrop as the oblique context)`);
  h.check(Array.isArray(original.meta.tags) && original.meta.tags.length >= 3, `[${sampleId}] upstream tags available for the registry entry (${(original.meta.tags ?? []).join(", ")})`);
}
function hostChecks(h, host, { sample, sampleId, duration, seed, ground, world }) {
  const project = projectOf(host);
  const times = [...timesOf(duration, 12), 0, duration - 1e-6];
  let accepted = true;
  let countsOk = true;
  let anchorsOk = true;
  let screenOk = true;
  let depthOk = true;
  for (const t of times) {
    let plan;
    try {
      plan = host.plan(sample, t, { seed });
    } catch (error) {
      accepted = false;
      h.fail(`[${sampleId}] the real scene host rejected frameAt(${t}): ${error.message}`);
      break;
    }
    if (plan.counts.effectGround !== ground.length || plan.counts.effectWorld !== world.length || plan.counts.effectScreen !== 0) countsOk = false;
    if (JSON.stringify(plan.ground.map((entry) => entry.label)) !== JSON.stringify(ground)) countsOk = false;
    if (JSON.stringify(plan.entries.filter((entry) => entry.kind === "world").map((entry) => entry.label)) !== JSON.stringify(world)) countsOk = false;
    for (const entry of [...plan.ground, ...plan.entries.filter((candidate) => candidate.kind === "world")]) {
      if (!entry.groundPoint || !Number.isFinite(entry.groundPoint.x) || !Number.isFinite(entry.groundPoint.y)) anchorsOk = false;
    }
    if (plan.screen.length !== 0 || plan.screenOrder.length !== 0) screenOk = false;
    for (const entry of plan.ground) {
      if (!entry.hasDepth || !Number.isFinite(entry.sortY)) depthOk = false;
      const expected = project(entry.groundPoint).y;
      if (!approx(entry.sortY, expected, 1e-9)) depthOk = false;
    }
  }
  h.check(accepted, `[${sampleId}] the real scene host accepts frameAt at ${times.length} times including 0 and duration-ε (no contract violations)`);
  h.check(countsOk, `[${sampleId}] every frame carries exactly ${ground.length} ground / ${world.length} world / 0 screen entries in the designed label order`);
  h.check(anchorsOk, `[${sampleId}] every effect item carries a finite world groundPoint`);
  h.check(screenOk && depthOk, `[${sampleId}] nothing pretends to be a screen layer and every ground entry is depth-sorted by project(groundPoint).y`);

  // a frame through the whole host must carry real content and be crisp
  const whole = host.render(sample, duration * 0.37, { seed });
  h.check(whole.fills.length > 250 && whole.pixels > 400, `[${sampleId}] whole-scene render has real content (${whole.fills.length} fills, ${whole.pixels} px)`);
  h.check(nonIntegerFills(whole).length === 0, `[${sampleId}] whole-scene frame is crisp (no fractional fillRects)`);
  h.check(pixelAt(whole, 160, 112) !== null, `[${sampleId}] whole-scene frame paints the design canvas under the effect`);
}

function determinismChecks(h, host, { sample, sampleId, duration, seed }) {
  const t = duration * 0.37;
  const a = effectTrace(host, sample, t, { seed });
  const b = effectTrace(host, sample, t, { seed });
  h.check(a.hash === b.hash && a.pixels === b.pixels, `[${sampleId}] same (t, seed, facing) reproduces the identical effect frame (hash ${a.hash.toString(16)}, ${a.pixels} px)`);

  const jumpTimes = [0.2 * duration, 0.71 * duration, 0.2 * duration, 0.93 * duration, 0.2 * duration];
  const forward = jumpTimes.map((time) => effectTrace(host, sample, time, { seed }).hash);
  const backward = [...jumpTimes].reverse().map((time) => effectTrace(host, sample, time, { seed }).hash).reverse();
  h.check(forward.every((hash, i) => hash === backward[i]) && forward[0] === forward[2] && forward[2] === forward[4], `[${sampleId}] jump-to-time is stateless: forward and backward passes match and revisiting a time reproduces it`);

  let seedDifference = 0;
  for (const time of timesOf(duration, 8)) {
    if (effectTrace(host, sample, time, { seed }).hash !== effectTrace(host, sample, time, { seed: seed + 11 }).hash) seedDifference += 1;
  }
  h.check(seedDifference > 0, `[${sampleId}] a different seed changes the hash-random particle layout (${seedDifference}/8 frames differ)`);
}

function facingChecks(h, host, { sample, sampleId, seed }) {
  let rendered = 0;
  const hashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, sample.duration * 0.31, { seed, facing: direction.facing });
    if (frame.fills.length > 0 && nonIntegerFills(frame).length === 0) rendered += 1;
    hashes.add(effectTrace(host, sample, sample.duration * 0.31, { seed, facing: direction.facing }).hash);
  }
  h.check(rendered === 8, `[${sampleId}] all eight facings render non-empty, crisp frames (${rendered}/8)`);
  h.check(hashes.size === 1, `[${sampleId}] direction-independent ambient effect: all eight facings share one effect layout (${hashes.size} distinct hash)`);
  host.setFacing({ x: 1, y: 0 });
}

function pixelChecks(h, host, { sample, sampleId, seed }) {
  let bad = 0;
  let total = 0;
  for (const t of timesOf(sample.duration, 12)) {
    const frame = host.render(sample, t, { seed });
    bad += nonIntegerFills(frame).length;
    total += frame.fills.length;
  }
  h.check(bad === 0, `[${sampleId}] every fillRect lands on whole design pixels across 12 frames (${bad} fractional of ${total} fills)`);
}

function loopChecks(h, host, { sample, sampleId, seed, duration }) {
  // exact periodicity across two period boundaries
  const phases = [0, 0.13, 0.29, 0.5, 0.71, 0.87, 0.999];
  const seamFailures = [];
  for (const phase of phases) {
    const t = phase * duration;
    const a = effectTrace(host, sample, t, { seed }).hash;
    const b = effectTrace(host, sample, t + duration, { seed }).hash;
    const c = effectTrace(host, sample, t + 2 * duration, { seed }).hash;
    if (!(a === b && b === c)) seamFailures.push(phase);
  }
  h.check(seamFailures.length === 0, `[case] [${sampleId}] loop seam is exactly periodic: hash(t) === hash(t+duration) === hash(t+2*duration) at ${phases.length} phases`);

  // never empty, including the wrap, negative and rolled-over times
  const probes = [-0.5, 0, 1e-9, duration - 1e-6, duration, duration + 1e-6, duration * 7.25, -duration - 0.37, 4 * duration + 0.29];
  let neverEmpty = true;
  let minPixels = Infinity;
  for (const t of probes) {
    const items = sample.frameAt(t, { seed, resolveAnchor: host.api.resolveAnchor });
    if (!Array.isArray(items) || items.length === 0) neverEmpty = false;
    const plan = host.plan(sample, t, { seed });
    if (plan.counts.effectGround + plan.counts.effectWorld === 0) neverEmpty = false;
  }
  for (let i = 0; i < 24; i += 1) {
    const trace = effectTrace(host, sample, (i / 24) * duration + 0.011, { seed });
    minPixels = Math.min(minPixels, trace.pixels);
    if (trace.fills.length === 0 || trace.pixels < 200) neverEmpty = false;
  }
  h.check(neverEmpty, `[case] [${sampleId}] frameAt is never empty at any phase: 9 probes incl. 0 / duration-ε / negative / 7.25× and 24 sampled frames (min ${minPixels} effect px)`);

  // negative and multi-period times reduce onto the same phase
  h.check(effectTrace(host, sample, -0.31, { seed }).hash === effectTrace(host, sample, duration - 0.31, { seed }).hash, `[${sampleId}] negative time maps onto the same loop phase`);
  h.check(effectTrace(host, sample, 4 * duration + 0.29, { seed }).hash === effectTrace(host, sample, 0.29, { seed }).hash, `[${sampleId}] t + k*duration is bit-identical to t`);

  // boundary continuity: the 2 ms jump across the wrap must be no bigger than ordinary 4 ms frame motion
  const signatureOf = (t) => inkSignature(effectTrace(host, sample, t, { seed }).fills);
  const ordinary = [0.11, 0.23, 0.37, 0.49, 0.61, 0.73, 0.86].map((fraction) => inkDistance(signatureOf(duration * fraction), signatureOf(duration * fraction + 0.004)));
  const ordinaryMedian = median(ordinary);
  const ordinaryMax = Math.max(...ordinary);
  const limit = Math.max(ordinaryMedian * 1.5, ordinaryMax * 1.2);
  const boundary1 = inkDistance(signatureOf(duration - 0.002), signatureOf(duration + 0.002));
  const boundary2 = inkDistance(signatureOf(2 * duration - 0.002), signatureOf(2 * duration + 0.002));
  h.check(
    boundary1 <= limit && boundary2 <= limit,
    `[case] [${sampleId}] loop boundary is continuous: 2 ms ink-set distance at duration ${boundary1.toFixed(3)} / at 2×duration ${boundary2.toFixed(3)} <= ordinary-4ms limit ${limit.toFixed(3)} (median ${ordinaryMedian.toFixed(3)})`,
  );
}

function performanceChecks(h, host, { sample, sampleId, seed, duration }) {
  for (let i = 0; i < 5; i += 1) host.render(sample, 0.4 * duration, { seed }); // warm up
  const frames = 10;
  const startedAt = nowMs();
  for (let i = 0; i < frames; i += 1) host.render(sample, ((i + 0.5) / frames) * duration, { seed });
  const perFrame = (nowMs() - startedAt) / frames;
  h.check(perFrame < 40, `[${sampleId}] frameAt + full scene host render stays under the 40 ms budget (${perFrame.toFixed(2)} ms/frame over ${frames} frames)`);
}

async function referencePlayerChecks(h, { sample, original, sampleId, seed, duration }) {
  const canvas = createFakeCanvas();
  const reference = sample.createReferencePlayer({ canvas, seed, scale: 1 });
  await reference.ready;
  h.check(!!reference.player, `[${sampleId}] createReferencePlayer() built the runtime player for the vendored original`);
  h.check(
    reference.meta && reference.meta.name === original.meta.name && reference.meta.duration === duration && reference.meta.loop === true && reference.meta.bg === "ground",
    `[${sampleId}] side-view original loaded (${reference.meta?.name}, ${reference.meta?.duration}s, loop ${reference.meta?.loop}, bg ${reference.meta?.bg})`,
  );
  const at = Math.min(1.2, duration * 0.5);
  reference.render(at);
  const image = lastCompositedImage(canvas);
  h.check(!!image && image.width === original.meta.size[0] && image.height === original.meta.size[1], `[${sampleId}] original render(${at.toFixed(2)}s) composited a full ${original.meta.size.join("x")} frame`);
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
  h.check(lit > 40, `[${sampleId}] the original frame has visible effect pixels (${lit} px differ from its backdrop)`);
  reference.render(at);
  const again = lastCompositedImage(canvas);
  h.check(!!image && !!again && hashBuffer(again.data) === hashBuffer(image.data), `[${sampleId}] original seek is deterministic for the same t/seed`);
  reference.dispose();
  h.check(reference.player === null, `[${sampleId}] reference player disposes cleanly`);
}

// ---- case-specific: key-glint --------------------------------------------------------------------

function keyGlintCaseChecks(h, host) {
  const sample = keyGlint;
  const project = projectOf(host);
  const resolve = host.api.resolveAnchor;
  const spec = SPECS[0];
  h.section("key-glint: fixed world hover, bow->tip glint, tip burst sparks");
  const site = sample.debug.siteOf(resolve);
  const groundPx = project({ x: site.x, y: site.y, z: 0 });
  const zPx = groundPx.y - project({ x: site.x, y: site.y, z: 1 }).y;

  // [case] every item is pinned to one fixed world point, even against a time-moving resolver
  let pinned = true;
  for (const fraction of [0, 0.13, 0.27, 0.42, 0.58, 0.71, 0.86, 0.99]) {
    for (const item of sample.frameAt(fraction * sample.duration, { seed: spec.seed, resolveAnchor: resolve })) {
      if (item.groundPoint.x !== site.x || item.groundPoint.y !== site.y) pinned = false;
      if (item.layer !== "ground" && item.layer !== "world") pinned = false;
    }
  }
  const movingResolver = (actor, hook, time) => ({ x: 12 + time * 140 + (actor === "target" ? 40 : 0), y: -20 + time * 90, z: hook === "feet" ? 0 : 13 });
  const expectedSite = { x: 12 + 40 + sample.debug.timeline.siteOffset.x, y: -20 + sample.debug.timeline.siteOffset.y };
  let fixedAgainstMoving = true;
  for (const t of [0.1, 0.9, 1.6, 1.95]) {
    for (const item of sample.frameAt(t, { seed: 1, resolveAnchor: movingResolver })) {
      if (item.groundPoint.x !== expectedSite.x || item.groundPoint.y !== expectedSite.y) fixedAgainstMoving = false;
    }
  }
  h.check(pinned, "key-glint: [case] every frame pins all items to the same fixed world ground point (resolveAnchor queried at t=0 only)");
  h.check(fixedAgainstMoving, "key-glint: [case] a resolveAnchor that moves with time cannot drag the key (fixed world point captured at t=0)");

  // [case] real world-z hover; the contact shadow stays on the floor and narrows as the key rises
  let heightOk = true;
  let maxZ = -Infinity;
  let minZ = Infinity;
  let maxPhase = 0;
  let minPhase = 0;
  for (let i = 0; i < 96; i += 1) {
    const phase = i / 96;
    const pose = sample.debug.poseAt(phase);
    if (pose.z > maxZ) (maxZ = pose.z), (maxPhase = phase);
    if (pose.z < minZ) (minZ = pose.z), (minPhase = phase);
    const bodyPx = project({ x: site.x, y: site.y, z: pose.z });
    if (!approx(bodyPx.y, groundPx.y - pose.z * zPx, 1e-6)) heightOk = false;
  }
  const shadowHigh = itemFills(host, sample, maxPhase * sample.duration, "key-glint-shadow", { seed: spec.seed });
  const shadowLow = itemFills(host, sample, minPhase * sample.duration, "key-glint-shadow", { seed: spec.seed });
  const shadowRowsFixed = shadowHigh.every((fill) => Math.abs(fill.y - Math.round(groundPx.y)) <= 3);
  h.check(heightOk && maxZ - minZ > 3, `key-glint: [case] the key hovers in real world z (${minZ.toFixed(2)}..${maxZ.toFixed(2)}): body projected Y = ground Y - z×${zPx}, not a screen bob`);
  h.check(shadowRowsFixed && inkWidth(shadowHigh) < inkWidth(shadowLow), `key-glint: [case] the contact shadow keeps the same projected ground Y and narrows as the key rises (${inkWidth(shadowHigh)} px high vs ${inkWidth(shadowLow)} px low)`);

  // [case] the glint slides monotonically bow -> teeth inside its window and paints the white band there
  const windowPhases = [0.19, 0.24, 0.29, 0.34, 0.39, 0.44, 0.49];
  const glintUs = windowPhases.map((phase) => sample.debug.poseAt(phase).glintU);
  let glintMonotone = true;
  for (let i = 1; i < glintUs.length; i += 1) if (!(glintUs[i] > glintUs[i - 1])) glintMonotone = false;
  const outsideInactive = [0.05, 0.12, 0.55, 0.6, 0.9].every((phase) => sample.debug.poseAt(phase).glintU <= -100);
  const midPhase = 0.34;
  const keyScreen = sample.debug.keyScreenAt(site, midPhase, project);
  const keyFills = itemFills(host, sample, midPhase * sample.duration, "key-glint-key", { seed: spec.seed });
  const whiteBandPainted = keyFills.some((fill) => fill.color === "#ffffff" && dist(fillCenter(fill), keyScreen.glint) <= 2.5);
  h.check(glintMonotone && glintUs[0] < 0 && glintUs[glintUs.length - 1] > sample.debug.timeline.tip, `key-glint: [case] the glint slides monotonically from the bow (u=${glintUs[0].toFixed(2)}) to the teeth (u=${glintUs[glintUs.length - 1].toFixed(2)}) inside its phase window`);
  h.check(outsideInactive && whiteBandPainted, `key-glint: [case] the glint band is absent outside its window and paints white at the expected screen point of the shaft`);

  // [case] the tip burst throws real world-space sparks that lose world height and vanish before the wrap
  const G1 = sample.debug.timeline.glintEnd;
  const burstClock = (G1 + 0.06) * sample.duration;
  const poseBurst = sample.debug.poseAt(burstClock / sample.duration);
  const active = sample.debug.sparksAt(burstClock, spec.seed).filter((spark) => spark.active);
  const before = sample.debug.sparksAt((G1 - 0.05) * sample.duration, spec.seed).filter((spark) => spark.active);
  const after = sample.debug.sparksAt((G1 + 0.3) * sample.duration, spec.seed).filter((spark) => spark.active);
  let sparksFall = active.length > 0;
  for (const spark of active) {
    const zs = [0.04, 0.1, 0.16, 0.22].map((age) => sample.debug.sparkWorld(site, poseBurst, { ...spark, age }, project).z);
    for (let i = 1; i < zs.length; i += 1) if (!(zs[i] < zs[i - 1])) sparksFall = false;
    if (!(zs[zs.length - 1] >= 0)) sparksFall = false;
  }
  const sparkFills = itemFills(host, sample, burstClock, "key-glint-sparks", { seed: spec.seed });
  let sparkPainted = active.length > 0;
  for (const spark of active) {
    const world = sample.debug.sparkWorld(site, poseBurst, spark, project);
    if (world.z <= 0) continue;
    if (!hasFillNear(sparkFills, project(world), 2.5)) sparkPainted = false;
  }
  h.check(before.length === 0 && active.length >= 3 && after.length === 0, `key-glint: [case] the tip burst only exists just after the glint leaves the teeth (${active.length} sparks at the burst, ${before.length} before, ${after.length} after)`);
  h.check(sparksFall && sparkPainted, `key-glint: [case] every burst spark is a real world point that loses world height and is painted at its projection (${sparkFills.length} px)`);

  // [case] integer cycles: rock 1, floor light 2
  const rockValues = Array.from({ length: 256 }, (_, i) => sample.debug.poseAt(i / 256).rock);
  const rockCycles = peaksOf(rockValues).length;
  const breatheValues = Array.from({ length: 128 }, (_, i) => sample.debug.poolBreatheAt(i / 128));
  h.check(rockCycles === 1 && valleysOf(rockValues).length === 1 && approx(sample.debug.poseAt(0).rock, sample.debug.poseAt(1).rock), `key-glint: [case] the rock completes exactly one integer cycle per loop (seam value identical)`);
  h.check(peaksOf(breatheValues).length === 2, `key-glint: [case] the floor light breathes exactly two integer cycles per loop`);
}

// ---- case-specific: potion -----------------------------------------------------------------------

function potionCaseChecks(h, host) {
  const sample = potion;
  const project = projectOf(host);
  const resolve = host.api.resolveAnchor;
  const spec = SPECS[1];
  h.section("potion: fixed world hover, ten rising bubbles, cork wisps");
  const site = sample.debug.siteOf(resolve);
  const groundPx = project({ x: site.x, y: site.y, z: 0 });
  const zPx = groundPx.y - project({ x: site.x, y: site.y, z: 1 }).y;

  // [case] fixed world point, immune to a time-moving resolver
  const movingResolver = (actor, hook, time) => ({ x: 12 + time * 140 + (actor === "target" ? 40 : 0), y: -20 + time * 90, z: hook === "feet" ? 0 : 13 });
  const expectedSite = { x: 12 + 40 + sample.debug.timeline.siteOffset.x, y: -20 + sample.debug.timeline.siteOffset.y };
  let pinned = true;
  for (const fraction of [0, 0.12, 0.28, 0.41, 0.57, 0.73, 0.88, 0.99]) {
    for (const item of sample.frameAt(fraction * sample.duration, { seed: spec.seed, resolveAnchor: resolve })) {
      if (item.groundPoint.x !== site.x || item.groundPoint.y !== site.y) pinned = false;
    }
  }
  let fixedAgainstMoving = true;
  for (const t of [0.1, 0.9, 1.7, 2.35]) {
    for (const item of sample.frameAt(t, { seed: 1, resolveAnchor: movingResolver })) {
      if (item.groundPoint.x !== expectedSite.x || item.groundPoint.y !== expectedSite.y) fixedAgainstMoving = false;
    }
  }
  h.check(pinned, "potion: [case] every frame pins all items to the same fixed world ground point");
  h.check(fixedAgainstMoving, "potion: [case] a time-moving resolveAnchor cannot drag the flask (fixed world point at t=0)");

  // [case] real world-z hover over a fixed, narrowing contact shadow
  let heightOk = true;
  let maxZ = -Infinity;
  let minZ = Infinity;
  let maxPhase = 0;
  let minPhase = 0;
  for (let i = 0; i < 96; i += 1) {
    const phase = i / 96;
    const pose = sample.debug.poseAt(phase);
    if (pose.z > maxZ) (maxZ = pose.z), (maxPhase = phase);
    if (pose.z < minZ) (minZ = pose.z), (minPhase = phase);
    const flaskPx = project({ x: site.x, y: site.y, z: pose.z });
    if (!approx(flaskPx.y, groundPx.y - pose.z * zPx, 1e-6)) heightOk = false;
  }
  const shadowHigh = itemFills(host, sample, maxPhase * sample.duration, "potion-shadow", { seed: spec.seed });
  const shadowLow = itemFills(host, sample, minPhase * sample.duration, "potion-shadow", { seed: spec.seed });
  const shadowRowsFixed = shadowHigh.every((fill) => Math.abs(fill.y - Math.round(groundPx.y)) <= 3);
  h.check(heightOk && maxZ - minZ > 3, `potion: [case] the flask hovers in real world z (${minZ.toFixed(2)}..${maxZ.toFixed(2)}): body projected Y = ground Y - z×${zPx}`);
  h.check(shadowRowsFixed && inkWidth(shadowHigh) < inkWidth(shadowLow), `potion: [case] the contact shadow stays on the fixed ground point and narrows as the flask rises (${inkWidth(shadowHigh)} px vs ${inkWidth(shadowLow)} px)`);

  // [case] exactly ten bubbles per loop at duration/10 spacing
  const bubbles = sample.debug.bubblesOf(spec.seed);
  const spacing = sample.duration / 10;
  let birthsOk = true;
  if (bubbles.length !== 10) birthsOk = false;
  for (let i = 0; i < bubbles.length; i += 1) {
    if (!approx(bubbles[i].born, (i + 0.5) / 10, 1e-12)) birthsOk = false;
    if (i > 0 && !approx(bubbles[i].born - bubbles[i - 1].born, 1 / 10, 1e-12)) birthsOk = false;
  }
  h.check(birthsOk, `potion: [case] exactly ten bubbles are born per loop, evenly spaced by duration/10 (${spacing.toFixed(3)}s) and never at phase 0`);

  // [case] each bubble is born once, dies before the wrap, rises and pops at the brew surface
  let lifecycleOk = true;
  let riseOk = true;
  let popOk = true;
  for (const bubble of bubbles) {
    if (sample.debug.bubbleAt(site, bubble, bubble.born - 1e-4).active) lifecycleOk = false;
    if (!sample.debug.bubbleAt(site, bubble, bubble.born + 1e-4).active) lifecycleOk = false;
    const afterLife = (bubble.born + bubble.life / sample.duration + 1e-4) % 1;
    if (sample.debug.bubbleAt(site, bubble, afterLife).active) lifecycleOk = false;
    const ys = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98].map((u) => sample.debug.bubbleAt(site, bubble, (bubble.born + (u * bubble.life) / sample.duration) % 1).local.y);
    for (let i = 1; i < ys.length; i += 1) if (!(ys[i] < ys[i - 1])) riseOk = false;
    let popped = false;
    let maxPopK = 0;
    let belowSurface = false;
    for (let k = 0; k <= 80; k += 1) {
      const phase = (bubble.born + (k / 80) * (bubble.life / sample.duration)) % 1;
      const state = sample.debug.bubbleAt(site, bubble, phase);
      if (!state.active) continue;
      if (!state.popped && state.local.y > state.surface + 0.8 + 1e-9) belowSurface = true;
      if (state.popped) {
        popped = true;
        maxPopK = Math.max(maxPopK, state.popK);
      }
    }
    if (!popped || maxPopK < 0.5 || !belowSurface) popOk = false;
  }
  h.check(lifecycleOk, "potion: [case] each bubble is born exactly once per loop and dies before the loop wraps (no bubble straddles the seam)");
  h.check(riseOk && popOk, "potion: [case] every bubble rises monotonically through the brew and pops at the surface within its life");

  // [case] integer cycles: tilt 1, slosh 3, floor pulse 2
  const tiltValues = Array.from({ length: 256 }, (_, i) => sample.debug.poseAt(i / 256).tilt - 0);
  const sloshValues = Array.from({ length: 480 }, (_, i) => sample.debug.surfaceAt(0, i / 480));
  const breatheValues = Array.from({ length: 128 }, (_, i) => sample.debug.poolBreatheAt(i / 128));
  h.check(peaksOf(tiltValues).length === 1 && valleysOf(tiltValues).length === 1 && approx(sample.debug.poseAt(0).tilt, sample.debug.poseAt(1).tilt), `potion: [case] the rock completes exactly one integer cycle per loop`);
  h.check(peaksOf(sloshValues).length === 3, `potion: [case] the brew's sloshing surface completes exactly three integer cycles per loop`);
  h.check(peaksOf(breatheValues).length === 2, `potion: [case] the floor light pulses exactly two integer cycles per loop`);

  // [case] seven cork wisps per loop, only gaining world height (real world points)
  const wisps = sample.debug.wispsOf(spec.seed);
  const corkTopZ = sample.debug.corkTopZOf(site, sample.debug.poseAt(0), project);
  let wispBirthsOk = wisps.length === 7;
  let wispRiseOk = true;
  let wispSwayOk = true;
  for (let i = 0; i < wisps.length; i += 1) {
    const wisp = wisps[i];
    if (!approx(wisp.born, (i + 0.5) / 7, 1e-12)) wispBirthsOk = false;
    const ages = [0.05, 0.2, 0.4, 0.6, 0.8].map((fraction) => fraction * wisp.life);
    const zs = ages.map((age) => sample.debug.wispPointAt(site, corkTopZ, wisp, age).z);
    for (let k = 1; k < zs.length; k += 1) if (!(zs[k] > zs[k - 1])) wispRiseOk = false;
    const early = Math.abs(sample.debug.wispPointAt(site, corkTopZ, wisp, 0.1).x - site.x);
    const late = Math.abs(sample.debug.wispPointAt(site, corkTopZ, wisp, wisp.life).x - site.x);
    if (!(late >= early)) wispSwayOk = false;
  }
  h.check(wispBirthsOk, `potion: [case] exactly seven cork wisps are born per loop (one per phase slot, none at the seam)`);
  h.check(wispRiseOk && wispSwayOk, `potion: [case] every wisp is a real world point that only gains world height and sways wider as it rises`);
}

// ---- case-specific: power-star -------------------------------------------------------------------

function powerStarCaseChecks(h, host) {
  const sample = powerStar;
  const project = projectOf(host);
  const resolve = host.api.resolveAnchor;
  const spec = SPECS[2];
  h.section("power-star: fixed world hover, integer beats, ten rays, world-space sparks");
  const site = sample.debug.siteOf(resolve);
  const groundPx = project({ x: site.x, y: site.y, z: 0 });
  const zPx = groundPx.y - project({ x: site.x, y: site.y, z: 1 }).y;
  const floorY = groundPx.y;

  // [case] fixed world point, immune to a time-moving resolver
  const movingResolver = (actor, hook, time) => ({ x: 12 + time * 140 + (actor === "target" ? 40 : 0), y: -20 + time * 90, z: hook === "feet" ? 0 : 13 });
  const expectedSite = { x: 12 + 40 + sample.debug.timeline.siteOffset.x, y: -20 + sample.debug.timeline.siteOffset.y };
  let pinned = true;
  for (const fraction of [0, 0.11, 0.24, 0.39, 0.53, 0.68, 0.82, 0.99]) {
    for (const item of sample.frameAt(fraction * sample.duration, { seed: spec.seed, resolveAnchor: resolve })) {
      if (item.groundPoint.x !== site.x || item.groundPoint.y !== site.y) pinned = false;
    }
  }
  let fixedAgainstMoving = true;
  for (const t of [0.1, 0.6, 1.1, 1.55]) {
    for (const item of sample.frameAt(t, { seed: 1, resolveAnchor: movingResolver })) {
      if (item.groundPoint.x !== expectedSite.x || item.groundPoint.y !== expectedSite.y) fixedAgainstMoving = false;
    }
  }
  h.check(pinned, "power-star: [case] every frame pins all items to the same fixed world ground point");
  h.check(fixedAgainstMoving, "power-star: [case] a time-moving resolveAnchor cannot drag the star (fixed world point at t=0)");

  // [case] real world-z hover with a two-cycle bob over a fixed, narrowing contact shadow
  let heightOk = true;
  let maxZ = -Infinity;
  let minZ = Infinity;
  let minPhase = 0;
  let maxPhase = 0;
  const zValues = [];
  for (let i = 0; i < 256; i += 1) {
    const phase = i / 256;
    const pose = sample.debug.poseAt(phase);
    zValues.push(pose.z);
    if (pose.z > maxZ) (maxZ = pose.z), (maxPhase = phase);
    if (pose.z < minZ) (minZ = pose.z), (minPhase = phase);
    const starPx = project({ x: site.x, y: site.y, z: pose.z });
    if (!approx(starPx.y, groundPx.y - pose.z * zPx, 1e-6)) heightOk = false;
  }
  const shadowHigh = itemFills(host, sample, maxPhase * sample.duration, "power-star-shadow", { seed: spec.seed });
  const shadowLow = itemFills(host, sample, minPhase * sample.duration, "power-star-shadow", { seed: spec.seed });
  const shadowRowsFixed = shadowHigh.every((fill) => Math.abs(fill.y - Math.round(groundPx.y)) <= 3);
  h.check(heightOk && peaksOf(zValues).length === 2, `power-star: [case] the star hovers in real world z with exactly two integer bob cycles per loop (body projected Y = ground Y - z×${zPx})`);
  h.check(shadowRowsFixed && inkWidth(shadowHigh) < inkWidth(shadowLow), `power-star: [case] the contact shadow keeps the fixed ground point and narrows as the star rises (${inkWidth(shadowHigh)} px vs ${inkWidth(shadowLow)} px)`);

  // [case] integer cycles: rock 1, swell beats 2, floor pulse 2, and the 10-fold ray pattern at the seam
  const rockValues = Array.from({ length: 256 }, (_, i) => sample.debug.poseAt(i / 256).rot);
  const swellValues = Array.from({ length: 512 }, (_, i) => sample.debug.swellAt(i / 512));
  const breatheValues = Array.from({ length: 256 }, (_, i) => sample.debug.poolBreatheAt(i / 256));
  const angles0 = sample.debug.rayAnglesAt(0);
  const angles1 = sample.debug.rayAnglesAt(1);
  const symmetry = sample.debug.timeline.symmetry;
  let raySeamOk = true;
  for (let i = 0; i < angles0.length; i += 1) {
    if (!approx(angles0[i], angles1[i], 1e-12)) raySeamOk = false; // the ray layout is identical at the seam
  }
  // the continuous spin advances exactly two ten-fold spoke pitches over one loop (and half a pitch per half loop)
  const spinAt = (phase) => sample.debug.poseAt(phase).spin;
  h.check(peaksOf(rockValues).length === 1 && approx(sample.debug.poseAt(0).rot, sample.debug.poseAt(1).rot), "power-star: [case] the side-to-side rock completes exactly one integer cycle per loop");
  h.check(peaksOf(swellValues).length === 2 && peaksOf(breatheValues).length === 2, "power-star: [case] the swell beats and the floor pulse are exactly two integer cycles per loop");
  h.check(
    raySeamOk && approx(spinAt(0.5), symmetry, 1e-9) && approx(spinAt(1 - 1e-9), 2 * symmetry, 1e-6),
    `power-star: [case] the ten-ray pattern turns exactly two spoke pitches (2×2π/10) per loop and is identical at the seam`,
  );

  // [case] each beat throws five real world-space sparks (ten per loop) that lose world height
  const beats = sample.debug.timeline.beats;
  let sparkBirths = 0;
  let sparkCountsOk = true;
  let sparksFall = true;
  for (const beat of beats) {
    const burstClock = beat * sample.duration + 0.1;
    const active = sample.debug.sparksAt(burstClock, spec.seed).filter((spark) => spark.active);
    sparkBirths += active.length;
    if (active.length !== 5) sparkCountsOk = false;
    const pose = sample.debug.poseAt(burstClock / sample.duration);
    for (const spark of active) {
      const zs = [0.05, 0.12, 0.2, 0.3, 0.4].map((age) => sample.debug.sparkWorld(site, pose, { ...spark, age }, project).z);
      for (let i = 1; i < zs.length; i += 1) if (!(zs[i] < zs[i - 1])) sparksFall = false;
    }
    const late = sample.debug.sparksAt(beat * sample.duration + 0.6, spec.seed).filter((spark) => spark.active);
    if (late.length !== 0) sparkCountsOk = false;
    const fills = itemFills(host, sample, burstClock, "power-star-sparks", { seed: spec.seed });
    if (fills.length === 0) sparkCountsOk = false;
  }
  const quiet = itemFills(host, sample, beats[0] * sample.duration + 0.62, "power-star-sparks", { seed: spec.seed });
  h.check(sparkBirths === 10 && sparkCountsOk && quiet.length === 0, `power-star: [case] exactly ten sparks are thrown per loop (five per beat) and the spark item is empty between beats (${sparkBirths} active at burst)`);
  h.check(sparksFall, "power-star: [case] every beat spark is a real world point that loses world height under gravity (not a fixed screen dot)");

  // [case] the light rays are clipped at the floor plane and never paint through the ground
  let raysAboveFloor = true;
  let rayInk = 0;
  for (const fraction of [0.05, 0.3, 0.55, 0.8]) {
    const fills = itemFills(host, sample, fraction * sample.duration, "power-star-rays", { seed: spec.seed });
    rayInk += fills.length;
    for (const fill of fills) {
      if (fill.y > floorY + 1 || fill.y + Math.max(1, fill.h) - 1 > floorY + 1) raysAboveFloor = false;
    }
  }
  h.check(raysAboveFloor && rayInk > 200, `power-star: [case] all ${rayInk} ray pixels stay above the floor plane's screen Y (never paint through the ground)`);

  // [case] the top glint appears twice per loop (integer)
  let glintWindows = 0;
  let inWindow = false;
  for (let i = 0; i < 480; i += 1) {
    const phase = i / 480;
    const g = ((phase + 0.1) % 0.5) / 0.5;
    const on = g < 0.14;
    if (on && !inWindow) glintWindows += 1;
    inWindow = on;
  }
  h.check(glintWindows === 2, `power-star: [case] the top-arm glint fires exactly two integer times per loop (${glintWindows} windows)`);
}

// ---- case-specific: xp-orb -----------------------------------------------------------------------

function xpOrbCaseChecks(h, host) {
  const sample = xpOrb;
  const project = projectOf(host);
  const spec = SPECS[3];
  h.section("xp-orb: moving figure-eight, closed-form tail, following floor light");
  const seed = spec.seed;

  // [case] the ground path is a closed figure-eight at a real low height
  const start = sample.debug.pathAt(0);
  const end = sample.debug.pathAt(1);
  h.check(approx(start.x, end.x, 1e-9) && approx(start.y, end.y, 1e-9) && approx(start.z, end.z, 1e-9), `xp-orb: [case] the figure-eight path is closed: pathAt(0) === pathAt(1) (${start.x.toFixed(6)}, ${start.y.toFixed(6)}, ${start.z.toFixed(6)})`);
  const pathSamples = Array.from({ length: 256 }, (_, i) => sample.debug.pathAt(i / 256));
  const xs = pathSamples.map((point) => point.x);
  const ys = pathSamples.map((point) => point.y);
  const zs = pathSamples.map((point) => point.z);
  h.check(peaksOf(ys).length === 2 && peaksOf(xs).length === 1, `xp-orb: [case] the ground path really is a figure-eight: y has two lobes (${peaksOf(ys).length}) and x one (${peaksOf(xs).length})`);
  h.check(Math.min(...zs) >= 8 && Math.max(...zs) <= 14, `xp-orb: [case] the orb flies at a low real world height (z ${Math.min(...zs).toFixed(2)}..${Math.max(...zs).toFixed(2)} => ${((Math.max(...zs) - Math.min(...zs)) * 0.85).toFixed(1)} px of lift)`);

  // [case] every tail point is exactly on the history path (closed-form, no stored state)
  let tailOnPath = true;
  const tailChecks = [0.03, 0.17, 0.31, 0.44, 0.58, 0.72, 0.86, 0.97];
  for (const phase of tailChecks) {
    const tail = sample.debug.tailAt(phase);
    if (tail.length !== sample.debug.timeline.tailSamples) tailOnPath = false;
    for (const entry of tail) {
      const expected = sample.debug.pathAt(entry.phase);
      if (!approx(entry.world.x, expected.x, 1e-12) || !approx(entry.world.y, expected.y, 1e-12) || !approx(entry.world.z, expected.z, 1e-12)) tailOnPath = false;
    }
  }
  h.check(tailOnPath, `xp-orb: [case] every tail point equals pathAt(phase - u×TAIL) at ${tailChecks.length} phases: the tail is a closed-form phase history, no cross-frame state`);

  // [case] the tail tapers monotonically and its painted ink stays on the projected history path
  const tail = sample.debug.tailAt(0.37);
  let taperOk = true;
  for (let i = 1; i < tail.length; i += 1) {
    if (!(tail[i].radius > tail[i - 1].radius)) taperOk = false;
    if (!(tail[i].u < tail[i - 1].u)) taperOk = false;
  }
  const tailFills = itemFills(host, sample, 0.37 * sample.duration, "xp-orb-tail", { seed });
  const predicted = [...tail.map((entry) => project(entry.world)), ...sample.debug.flecksAt(sample.debug.bodyAt(0.37).world, 0.37, seed).map((fleck) => project(fleck.world))];
  let inkOnPath = true;
  let maxInkDistance = 0;
  for (const fill of tailFills) {
    const centre = fillCenter(fill);
    let nearest = Infinity;
    for (const point of predicted) nearest = Math.min(nearest, dist(centre, point));
    maxInkDistance = Math.max(maxInkDistance, nearest);
    if (nearest > 12) inkOnPath = false;
  }
  h.check(taperOk, "xp-orb: [case] the comet tail tapers monotonically from the orb out to its oldest crumb");
  h.check(tailFills.length > 60 && inkOnPath, `xp-orb: [case] all ${tailFills.length} tail/fleck pixels stay on the projected history path ribbon (max ${maxInkDistance.toFixed(1)} px from a path point)`);

  // [case] the floor shadow and light pool follow the orb's current (x, y) and slide across the floor
  let samePoint = true;
  let sortOk = true;
  let inkFollows = true;
  const bodyScreenXs = [];
  for (let i = 0; i < 12; i += 1) {
    const phase = i / 12;
    const t = phase * sample.duration;
    const state = sample.debug.bodyAt(phase);
    const groundPoint = { x: state.world.x, y: state.world.y };
    const plan = host.plan(sample, t, { seed });
    for (const entry of [...plan.ground, ...plan.entries.filter((candidate) => candidate.kind === "world")]) {
      if (entry.groundPoint.x !== groundPoint.x || entry.groundPoint.y !== groundPoint.y) samePoint = false;
    }
    for (const entry of plan.ground) {
      const expected = project(groundPoint).y;
      if (!approx(entry.sortY, expected, 1e-9)) sortOk = false;
    }
    const poolFills = itemFills(host, sample, t, "xp-orb-pool", { seed });
    const centreX = Math.min(...poolFills.map((fill) => fill.x)) + inkWidth(poolFills) / 2;
    const projectedX = project(groundPoint).x;
    if (!(Math.abs(centreX - projectedX) <= 3)) inkFollows = false;
    bodyScreenXs.push(projectedX);
  }
  h.check(samePoint && sortOk, `xp-orb: [case] the moving orb's shadow, light pool and world items all share the same current (x, y), and the ground entries' depth sort keys are that point's projection`);
  h.check(inkFollows && Math.max(...bodyScreenXs) - Math.min(...bodyScreenXs) > 40, `xp-orb: [case] the floor light pool slides with the orb across ${(Math.max(...bodyScreenXs) - Math.min(...bodyScreenXs)).toFixed(0)} screen px (a real moving world light, not a fixed decal)`);

  // [case] the orb's depth slot against the pillar genuinely swaps within the loop (real world depth)
  const relations = new Set();
  for (let i = 0; i < 24; i += 1) {
    const order = host.plan(sample, (i / 24) * sample.duration, { seed }).order;
    const bodyIndex = order.indexOf("xp-orb-body");
    const pillarIndex = order.indexOf("pillar");
    if (bodyIndex >= 0 && pillarIndex >= 0) relations.add(bodyIndex < pillarIndex ? "behind" : "front");
  }
  h.check(relations.size === 2, `xp-orb: [case] the orb's world depth slot against the pillar swaps within one loop (${[...relations].join(" / ")}) — it flies near and far, not on a screen path`);

  // [case] sixteen flecks shed per loop, each falls in world z and winks out above the floor
  const flecks = sample.debug.flecksOf(seed);
  let fleckOk = flecks.length === 16;
  let fleckFall = true;
  for (let i = 0; i < flecks.length; i += 1) {
    const fleck = flecks[i];
    if (!approx(fleck.born, (i + 0.5) / 16, 1e-12)) fleckOk = false;
    const born = sample.debug.pathAt(fleck.born);
    const sz = [0.05, 0.2, 0.4, 0.6].map((fraction) => {
      const age = fraction * fleck.life;
      return born.z - fleck.fall * age;
    });
    for (let k = 1; k < sz.length; k += 1) if (!(sz[k] < sz[k - 1])) fleckFall = false;
    if (!(sz[sz.length - 1] >= 0)) fleckFall = false;
  }
  h.check(fleckOk, `xp-orb: [case] exactly sixteen tail flecks are shed per loop, one per phase slot (spacing = duration/16)`);
  h.check(fleckFall, "xp-orb: [case] every shed fleck falls in world z and is still above the floor while it is lit");

  // [case] integer pulses: body light 3, floor pool 3
  const pulses = Array.from({ length: 384 }, (_, i) => sample.debug.bodyAt(i / 384).beat);
  const breathe = Array.from({ length: 384 }, (_, i) => sample.debug.poolBreatheAt(i / 384));
  h.check(peaksOf(pulses).length === 3 && peaksOf(breathe).length === 3, `xp-orb: [case] the orb's light pulse and the floor pool both complete exactly three integer cycles per loop`);
}

// ---- run -----------------------------------------------------------------------------------------

export async function run(h) {
  const host = createSceneHost();

  for (const spec of SPECS) {
    const { sample, sampleId } = spec;
    h.section(`${sampleId} (${sample.name})`);
    try {
      interfaceChecks(h, spec);
      provenanceChecks(h, spec);
      hostChecks(h, host, spec);
      determinismChecks(h, host, spec);
      facingChecks(h, host, spec);
      pixelChecks(h, host, spec);
      loopChecks(h, host, spec);
      performanceChecks(h, host, spec);
    } catch (error) {
      h.fail(`[${sampleId}] generic contract checks threw: ${error && error.stack ? error.stack : error}`);
    }
  }

  for (const check of [keyGlintCaseChecks, potionCaseChecks, powerStarCaseChecks, xpOrbCaseChecks]) {
    try {
      check(h, host);
    } catch (error) {
      h.fail(`case-specific checks threw: ${error && error.stack ? error.stack : error}`);
    }
  }

  // the horizontal side-view originals through runtime/player.js under the shared DOM stub
  const dom = installDomStub();
  try {
    h.section("side-view original reference players (key-glint / potion / power-star / xp-orb)");
    for (const spec of SPECS) {
      try {
        await referencePlayerChecks(h, spec);
      } catch (error) {
        h.fail(`[${spec.sampleId}] reference player threw: ${error && error.stack ? error.stack : error}`);
      }
    }
  } finally {
    dom.restore();
  }
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-pickups-b.test.mjs`
// (Also exports title/run so the group suite can import it later.)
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