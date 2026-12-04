// Line-E slice S7 / weather-B acceptance suite: fireflies, fog, snow (pixelfx:weather/*, 320x180, 12 s loops).
//
//   node work/oblique/samples/test/grow-weather-b.test.mjs
//
// Drives the REAL gallery scene host (work/oblique/scene) through test/scene-support.mjs, so every frame is what
// the gallery actually plays: projection, ground/world/screen layers, the actor/pillar painter sort and the
// screen layer drawn after all world entries.
//
// Per sample this file covers the whole COMMON.md §4 generic floor:
//   interface / provenance fields, real-host integration at 12+ times (fixed layer counts + screen order),
//   determinism and stateless jump-to-time, seed sensitivity, eight facings (direction-independent effects),
//   integer design pixels, the loop seam across two period boundaries (bit-identical), never-empty frames at
//   awkward times, same-phase pixel-set identity, boundary-frame continuity measured as a colour-aware pixel-set
//   Jaccard distance against ordinary 4 ms steps, the side-view original reference player under the DOM stub,
//   and the < 40 ms per-frame budget.
//
// Plus the S7 case-specific assertions, each marked [case] (and each area has >= 3 of them):
//   fireflies: lit and dark fireflies in the same frame; every firefly owns its rhythm/pulses; its closed orbit;
//              grass tips lit UNDER the corresponding world firefly point, near that fly's world ground point;
//              trail dots on the fly's own past WORLD path; the z depth is real (screen/ground separation);
//              far/mid world batches behind the actors, near batch in front.
//   fog:       three banks sort by real world depth (far < mid < near, disjoint world bands); the three bands are
//              measurably distinguishable (fills, brightness, top row, drift speeds); the lit crest of every foggy
//              column sits exactly on project({x, yBack, zTop(x)}); the noise scrolls whole tiles per loop; the
//              banks drift 160/240/320 world px per loop; boundary frames stay continuous; near bank/streaks in
//              front of the actors.
//   snow:      near crystals are >= 3x the far specks (and mid in between); the drift is anchored to real world
//              points (its groundPoint + every crest pixel re-derived from world); drift glints at world points;
//              the drift accumulates and melts WITHIN the loop phase and closes; resting flakes fade/melt; real
//              world landing points (screen x === project(world).x); far/mid sheets behind the actors.
//
// Standalone; exports title/run for the batch runner.

import * as fireflies from "../fx/fireflies.mjs";
import * as fog from "../fx/fog.mjs";
import * as snow from "../fx/snow.mjs";
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { luma } from "../lib/math.mjs";

export const title = "grow weather-B: fireflies (world z points) + fog (three world banks) + snow (three depths + drift)";

const SAMPLES = Object.freeze([fireflies, fog, snow]);
const SEED = (sample) => sample.defaultSeed;

// ------------------------------------------------------------------------------------------------
// tiny shared helpers
// ------------------------------------------------------------------------------------------------

/** Draw the sample's own items (the host plan, but without the scene art) -> deterministic effect trace. */
function effectTrace(host, sample, t, options = {}) {
  const seed = Number.isFinite(options.seed) ? options.seed : SEED(sample);
  const plan = host.plan(sample, t, { seed });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = host.api.project;
  for (const item of plan.items.all) item.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** Colour/alpha-aware ink signature of a fill list (integer pixels only) -> loop/seam comparisons. */
function inkSet(fills) {
  const out = new Set();
  for (const fill of fills) out.add(`${fill.x},${fill.y}|${fill.color}|${Math.round(fill.alpha * 1000)}`);
  return out;
}

function inkOf(host, sample, t, seed = SEED(sample)) {
  return inkSet(effectTrace(host, sample, t, { seed }).fills);
}

function jaccardDist(a, b) {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const key of small) if (big.has(key)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

function medianOf(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const meanOf = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

/** Draw one named item of a plan alone (used to measure per-layer ink). */
function drawItem(host, plan, id) {
  const item = plan.items.all.find((entry) => entry.id === id);
  if (!item) throw new Error(`missing item ${id}`);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Topmost fill in one design column (later fills win, i.e. what the frame really shows). */
function topFillInColumn(fills, x) {
  let top = null;
  for (const fill of fills) {
    if (fill.x !== x) continue;
    if (!top || fill.y < top.y) top = fill;
    else if (fill.y === top.y) top = fill; // later paint wins the colour
  }
  return top;
}

/** Marker evidence that the screen layer is really painted after every world entry (the actors included). */
function screenOrderEvidence(host, sample, t, seed) {
  const plan = host.plan(sample, t, { seed });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const entry of plan.screen) {
    const original = entry.draw;
    entry.draw = (fillCtx, projectFn) => {
      fillCtx.calls.push({ op: "screen-marker", label: entry.label });
      original(fillCtx, projectFn);
    };
  }
  host.api.renderPlan(ctx, plan);
  const calls = ctx.calls;
  const markerIndexes = [];
  calls.forEach((call, index) => {
    if (call.op === "screen-marker") markerIndexes.push(index);
  });
  const firstMarker = markerIndexes.length ? markerIndexes[0] : -1;
  const clothIndex = calls.findIndex((call) => call.op === "fillRect" && call.color === "#3d7fb8"); // caster cloth
  const fillsAfter = calls.slice(firstMarker + 1).filter((call) => call.op === "fillRect").length;
  return { plan, markerIndexes, firstMarker, clothIndex, fillsAfter, screenLabels: plan.screenOrder };
}

/** Boundary/same-phase continuity metrics for a loop sample (the S7 "pixel set identical + Jaccard" rule). */
function loopContinuity(h, host, sample, label) {
  const duration = sample.duration;
  // --- same-phase pixel sets are BIT identical across two period boundaries (3 phases x 3 seeds) ------
  const phases = [1.7, 5.4, 9.25];
  const seeds = [SEED(sample), SEED(sample) + 1, SEED(sample) + 4];
  let identical = true;
  let identicalPairs = 0;
  for (const seed of seeds) {
    for (const t of phases) {
      const a = inkOf(host, sample, t, seed);
      const b = inkOf(host, sample, t + duration, seed);
      const c = inkOf(host, sample, t + 2 * duration, seed);
      const key = (set) => [...set].sort().join(";");
      if (key(a) === key(b) && key(a) === key(c)) identicalPairs += 1;
      else identical = false;
    }
  }
  h.check(
    identical,
    `[case][${label}] 同相位像素集逐位一致：${phases.length} 个相位 × ${seeds.length} 个 seed 的 (t, t+D, t+2D) 墨迹集合完全相同（${identicalPairs}/${phases.length * seeds.length} 组）`,
  );
  // --- boundary frames change like ordinary adjacent frames (Jaccard distance) ------------------------
  const baselines = [0.45, 0.9, 1.35, 1.8, 2.25, 2.7, 3.15, 3.6, 4.05, 4.5, 4.95, 5.4, 5.85, 6.3, 6.75, 7.2, 7.65, 8.1, 8.55, 9.0];
  let boundaryOk = true;
  const evidence = [];
  for (const seed of seeds) {
    const ordinary = baselines.map((t) => jaccardDist(inkOf(host, sample, t, seed), inkOf(host, sample, t + 0.004, seed)));
    const ordinaryMedian = medianOf(ordinary);
    const ordinaryMax = Math.max(...ordinary);
    const boundary1 = jaccardDist(inkOf(host, sample, duration - 0.002, seed), inkOf(host, sample, duration + 0.002, seed));
    const boundary2 = jaccardDist(inkOf(host, sample, 2 * duration - 0.002, seed), inkOf(host, sample, 2 * duration + 0.002, seed));
    const limit = Math.max(ordinaryMedian * 1.5, ordinaryMax * 1.2);
    if (boundary1 > limit || boundary2 > limit) boundaryOk = false;
    evidence.push({ seed, ordinaryMedian, ordinaryMax, boundary1, boundary2, limit });
  }
  const worstBoundary = Math.max(...evidence.map((row) => Math.max(row.boundary1, row.boundary2)));
  const tightestLimit = Math.min(...evidence.map((row) => row.limit));
  h.check(
    boundaryOk,
    `[case][${label}] 循环边界帧与普通相邻帧变化同量级（Jaccard：最差边界 ${worstBoundary.toFixed(3)} ≤ 最小上限 ${tightestLimit.toFixed(3)}；普通 4ms 中位 ${medianOf(evidence.map((row) => row.ordinaryMedian)).toFixed(3)}，${seeds.length} seeds）`,
  );
}

// ------------------------------------------------------------------------------------------------
// generic delivery contract, per sample
// ------------------------------------------------------------------------------------------------

function genericChecks(h, host, sample, expect) {
  const id = sample.id;
  const project = host.api.project;

  // ---- interface / provenance ----------------------------------------------------------------
  h.check(sample.id === expect.id, `[${id}] sample id is "${expect.id}" (got ${sample.id})`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `[${id}] display name present ("${sample.name}")`);
  h.check(sample.referenceEffectId === expect.referenceEffectId, `[${id}] referenceEffectId = ${expect.referenceEffectId} (got ${sample.referenceEffectId})`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration is a positive number (${sample.duration}s)`);
  h.check(sample.loop === true, `[${id}] loop = true (upstream ${expect.referenceEffectId} is a loop)`);
  h.check(sample.duration === 12, `[${id}] upstream 12 s period is kept (no timeline compression)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt + createReferencePlayer are functions`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `[${id}] at least four documented keyframes (${sample.keyframes.length})`);
  h.check(sample.keyframes.every((key) => Number.isFinite(key.t) && key.t >= 0 && key.t < sample.duration && typeof key.label === "string"), `[${id}] all keyframes inside the loop period with labels`);
  h.check(sample.keyframes.every((key, index) => index === 0 || key.t > sample.keyframes[index - 1].t), `[${id}] keyframes are ordered in time`);
  h.check(typeof sample.description === "string" && sample.description.length > 16, `[${id}] one-line description present`);
  h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug/telemetry hooks exist`);

  // ---- real scene host integration -----------------------------------------------------------
  const timeList = [0.4, 0.9, 1.4, 1.9, 2.6, 3.2, 3.9, 4.6, 5.3, 6.1, 6.8, 7.4, 8.3, 9.7, 10.6, 11.5];
  let contractOk = true;
  let countsOk = true;
  for (const t of [...timeList, 0, sample.duration - 1e-6]) {
    try {
      const plan = host.plan(sample, t, { seed: SEED(sample) });
      if (plan.counts.effectGround !== expect.ground || plan.counts.effectWorld !== expect.world || plan.counts.effectScreen !== expect.screen) countsOk = false;
      if (JSON.stringify(plan.screenOrder) !== JSON.stringify(expect.screenOrder)) countsOk = false;
    } catch (error) {
      contractOk = false;
      h.fail(`[${id}] scene host rejected frameAt(${t}): ${error.message}`);
      break;
    }
  }
  h.check(contractOk, `[${id}] frameAt output passes the real scene host's item validation at ${timeList.length + 2} times`);
  h.check(countsOk, `[${id}] every frame carries ${expect.ground} ground / ${expect.world} world / ${expect.screen} screen entries; screen order = ${expect.screenOrder.join(", ")}`);
  const screenItems = host.plan(sample, 2.1, { seed: SEED(sample) }).items.all.filter((item) => item.layer === "screen");
  h.check(
    screenItems.every((item) => item.groundPoint === undefined && item.actor === undefined && item.relativeOrder === undefined),
    `[${id}] screen-layer entries carry no groundPoint/actor/relativeOrder (pure screen content)`,
  );

  // ---- determinism / stateless jump-to-time / seed sensitivity --------------------------------
  const a1 = effectTrace(host, sample, 3.2, { seed: 7 });
  const a2 = effectTrace(host, sample, 3.2, { seed: 7 });
  h.check(a1.hash === a2.hash && a1.pixels === a2.pixels, `[${id}] same (t, seed) reproduces the identical effect frame (hash ${a1.hash.toString(16)}, ${a1.pixels} px)`);
  const otherSeed = effectTrace(host, sample, 3.2, { seed: 8 });
  h.check(otherSeed.hash !== a1.hash, `[${id}] a different seed produces a different frame`);
  const jumpTimes = [2.2, 6.4, 0.35, 5.1, 7.7];
  const forward = jumpTimes.map((t) => effectTrace(host, sample, t, { seed: SEED(sample) }).hash);
  const backward = [...jumpTimes].reverse().map((t) => effectTrace(host, sample, t, { seed: SEED(sample) }).hash).reverse();
  h.check(forward.every((hash, i) => hash === backward[i]), `[${id}] frames evaluated backwards match a forward pass (${jumpTimes.length} jumps)`);

  // ---- every facing renders; all three effects are direction-independent ---------------------
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    try {
      const frame = host.render(sample, 2.1, { seed: SEED(sample), facing: direction.facing });
      if (!frame || frame.pixels < 100 || frame.fills.length === 0) facingOk = false;
      facingHashes.add(effectTrace(host, sample, 2.1, { seed: SEED(sample), facing: direction.facing }).hash);
    } catch (error) {
      facingOk = false;
      h.fail(`[${id}] facing ${direction.id} failed: ${error.message}`);
    }
  }
  h.check(facingOk, `[${id}] all eight facings render a valid non-empty frame`);
  h.check(facingHashes.size === 1, `[${id}] direction-independent: all eight facings share one effect layout (${facingHashes.size} distinct effect hash)`);

  // ---- crisp integer pixels ------------------------------------------------------------------
  let integerFills = true;
  for (const t of timeList) {
    const frame = host.render(sample, t, { seed: SEED(sample) });
    if (nonIntegerFills(frame).length) {
      integerFills = false;
      break;
    }
  }
  h.check(integerFills, `[${id}] every fillRect lands on whole design pixels (${timeList.length} frames incl. scene art)`);

  // ---- [case] screen near-layer really painted after every world entry / the actor ------------
  const order = screenOrderEvidence(host, sample, 2.6, SEED(sample));
  h.check(
    order.markerIndexes.length === expect.screen && order.firstMarker > 0,
    `[case][${id}] all ${expect.screen} screen items are drawn last (markers at call indexes ${order.markerIndexes.join("/")})`,
  );
  h.check(
    order.clothIndex >= 0 && order.clothIndex < order.firstMarker,
    `[case][${id}] the caster sprite is painted before the screen layer (cloth fill at ${order.clothIndex} < first screen marker ${order.firstMarker})`,
  );
  h.check(order.fillsAfter > 30, `[case][${id}] the screen layer paints real ink after the world entries (${order.fillsAfter} fills after the marker)`);

  // ---- loop seam across two periods + never-empty probes -------------------------------------
  const seamTimes = [0.35, 1.7, 3.1415, 5.0, 7.5, 10.25];
  let seamOk = true;
  let seamPairs = 0;
  for (const t of seamTimes) {
    const base = effectTrace(host, sample, t, { seed: SEED(sample) }).hash;
    if (effectTrace(host, sample, t + sample.duration, { seed: SEED(sample) }).hash === base) seamPairs += 1;
    else seamOk = false;
    if (effectTrace(host, sample, t + 2 * sample.duration, { seed: SEED(sample) }).hash !== base) seamOk = false;
  }
  h.check(seamOk, `[case][${id}] loop seam is exactly periodic: hash(t) == hash(t+12) == hash(t+24) for ${seamTimes.length} phases (${seamPairs}/${seamTimes.length} boundary pairs)`);

  const nonEmpty = [-0.5, 0, 1e-9, 3.3, sample.duration - 1e-6, sample.duration, sample.duration + 1.5, sample.duration * 7.25];
  let neverEmpty = true;
  for (const t of nonEmpty) {
    const items = sample.frameAt(t, { seed: SEED(sample), facing: { x: 1, y: 0 } });
    const trace = effectTrace(host, sample, t, { seed: SEED(sample) });
    if (!Array.isArray(items) || items.length === 0 || trace.plan.counts.effectWorld + trace.plan.counts.effectGround + trace.plan.counts.effectScreen === 0 || trace.pixels < 120) neverEmpty = false;
  }
  h.check(neverEmpty, `[case][${id}] frameAt is never empty at any time, incl. 0, duration-ε, duration, negative times and 7.25 periods (${nonEmpty.length} probes)`);

  loopContinuity(h, host, sample, id);

  // ---- performance ----------------------------------------------------------------------------
  for (let i = 0; i < 6; i += 1) host.render(sample, 2.0, { seed: SEED(sample) }); // warm up
  const startedAt = nowMs();
  const perfFrame = host.render(sample, 3.2, { seed: SEED(sample) });
  const ms = nowMs() - startedAt;
  h.check(ms < 40, `[${id}] frameAt + full scene host render at 320x180 takes ${ms.toFixed(2)} ms (< 40 ms budget; ${perfFrame.fills.length} fills, ${perfFrame.pixels} px)`);

  h.check(typeof project === "function", `[${id}] host projection available`);
}

// ------------------------------------------------------------------------------------------------
// fireflies — world z points, own rhythms, lit grass tips, real light trails
// ------------------------------------------------------------------------------------------------

function firefliesCases(h, host) {
  const sample = fireflies;
  const project = host.api.project;
  const seed = SEED(sample);

  // ---- [case] lit and dark fireflies coexist in the same frame --------------------------------
  const litFrames = [];
  for (const t of [0.6, 4.2, 8.35, 11.4]) {
    const flies = sample.debug.fliesAt(t, { seed, project });
    const lit = flies.filter((fly) => fly.glow > 0.25).length;
    const dark = flies.filter((fly) => fly.glow < 0.15).length;
    litFrames.push({ t, lit, dark, total: flies.length });
  }
  h.check(
    litFrames.every((frame) => frame.lit > 0 && frame.dark > 0),
    `[case][fireflies] 同一帧里亮起(>0.25)与熄灭(<0.15)的萤火虫都 > 0（${litFrames.map((frame) => `t=${frame.t}: ${frame.lit}亮/${frame.dark}暗`).join("，")}）`,
  );
  h.check(litFrames.every((frame) => frame.total === 32), `[case][fireflies] 三档深度共 32 只萤火虫（与上游 14/12/6 一致），每帧都在场（${litFrames.map((frame) => frame.total).join("/")}）`);
  const glowSpread = Math.max(
    ...litFrames.map((frame) => {
      const flies = sample.debug.fliesAt(frame.t, { seed, project });
      return Math.max(...flies.map((fly) => fly.glow)) - Math.min(...flies.map((fly) => fly.glow));
    }),
  );
  h.check(glowSpread > 0.6, `[case][fireflies] 同一帧内各萤火虫发光强度差 > 0.6（实际 ${glowSpread.toFixed(2)}），证明亮灭相位彼此独立`);

  // ---- [case] each firefly owns its rhythm and a CLOSED orbit --------------------------------
  const flies = sample.debug.fliesAt(2.4, { seed, project });
  const pulseCounts = new Set(flies.map((fly) => fly.pulses));
  h.check(pulseCounts.size >= 3, `[case][fireflies] 每只萤火虫的闪动周期数（3-6 次/循环）覆盖 ${pulseCounts.size} 种取值：${[...pulseCounts].sort().join("/")}`);
  let closedOk = true;
  let radiusOk = true;
  for (const fly of flies) {
    const at0 = sample.debug.pathAt(0, fly.i, { seed });
    const atD = sample.debug.pathAt(sample.duration, fly.i, { seed });
    if (Math.hypot(at0.x - atD.x, at0.y - atD.y, at0.z - atD.z) > 1e-9) closedOk = false;
    if (!(fly.world.z > 4)) radiusOk = false;
  }
  h.check(closedOk, `[case][fireflies] 每只萤火虫的航线严格闭合：pathAt(0) 与 pathAt(12) 的世界点相同（${flies.length} 只，误差 < 1e-9）`);
  h.check(radiusOk, `[case][fireflies] 萤火虫是世界 z 点：投影屏幕基点比其地面投影高 z×heightZ（最小 z ${Math.min(...flies.map((fly) => fly.world.z)).toFixed(2)} 世界单位）`);
  let zDepthOk = true;
  for (const fly of flies) {
    const separation = fly.groundScreen.y - fly.screen.y;
    if (Math.abs(separation - fly.world.z * host.projection.heightZ) > 1e-9) zDepthOk = false;
    if (!(separation > 4)) zDepthOk = false;
  }
  h.check(zDepthOk, `[case][fireflies] 每只萤火虫的屏幕高度差 == z×${host.projection.heightZ}（真实离地高度，不是贴在地面的屏幕精灵）`);

  // ---- [case] the light trail is the fly's own past WORLD path ------------------------------
  let trailOnPath = true;
  let trailOk = 0;
  let trailChecked = 0;
  for (const t of [4.2, 6.8]) {
    const states = sample.debug.fliesAt(t, { seed, project });
    for (const fly of states) {
      if (fly.depth === 0 || fly.glow <= 0.3) continue;
      const trail = sample.debug.trailAt(t, fly.i, { seed });
      if (trail.length !== sample.debug.trailLength) trailOnPath = false;
      trailChecked += 1;
      for (let j = 0; j < trail.length; j += 1) {
        const expected = sample.debug.pathAt(t - (j + 1) * sample.debug.trailStep, fly.i, { seed });
        if (Math.hypot(trail[j].x - expected.x, trail[j].y - expected.y, trail[j].z - expected.z) > 0.3) trailOnPath = false;
        if (!(trail[j].z > 4)) trailOnPath = false;
      }
      trailOk += trail.length > 0 ? 1 : 0;
    }
  }
  h.check(
    trailChecked > 0 && trailOk === trailChecked && trailOnPath,
    `[case][fireflies] 每个亮起的 mid/near 萤火虫拖出 ${sample.debug.trailLength} 个光尾点，且严格落在它自己过去的闭合世界航线上（z 高度真实；检查 ${trailChecked} 只）`,
  );

  // ---- [case] lit grass tips are UNDER the firefly's world point and inside its light radius --
  let tipUnderFly = true;
  let tipSourcesOk = true;
  let litTips = 0;
  let bladesChecked = 0;
  for (const t of [4.2, 6.1, 9.4]) {
    const states = sample.debug.fliesAt(t, { seed, project });
    const blades = sample.debug.bladesAt(t, { seed, project });
    bladesChecked += blades.length;
    for (const blade of blades) {
      if (blade.tipLight <= 0.18) continue;
      litTips += 1;
      const source = states[blade.litSource];
      if (!source || !(source.glow > 0.25) || !(source.depth > 0)) {
        tipSourcesOk = false;
        continue;
      }
      const d = Math.hypot(blade.tipScreen.x - source.screen.x, blade.tipScreen.y - source.screen.y);
      if (d > sample.debug.lightRadius + 0.5) tipSourcesOk = false;
      // the tip must sit BELOW the firefly it is lit by (light comes down from a real z height)
      if (!(blade.tipScreen.y > source.screen.y)) tipUnderFly = false;
      // and the blade stands on the meadow ground near that firefly's own world ground point
      if (!(Math.hypot(blade.world.x - source.ground.x, blade.world.y - source.ground.y) <= 55)) tipSourcesOk = false;
    }
  }
  h.check(litTips > 0 && tipUnderFly, `[case][fireflies] 草尖受光点全部位于对应世界萤火虫投影的下方（${litTips} 个受光草尖，检查 ${bladesChecked} 根草；否则说明它们是屏幕贴图而不是被世界 z 点照亮）`);
  h.check(tipSourcesOk && litTips > 0, `[case][fireflies] 每个受光草尖的光源都是真实的 mid/near 世界萤火虫（z>0、发光 >0.25、屏幕距离 ≤ ${sample.debug.lightRadius}px，且草根落在该世界地面点附近 ≤55 世界单位）`);

  // ---- [case] real depth: far/mid batches behind every actor, near batch in front -------------
  const plan = host.plan(sample, 3.2, { seed });
  const sceneSort = plan.entries.filter((entry) => entry.kind === "actor" || entry.kind === "pillar").map((entry) => entry.sortY);
  const minSceneSort = Math.min(...sceneSort);
  const casterSort = plan.entries.find((entry) => entry.label === "caster").sortY;
  const far = plan.entries.find((entry) => entry.label === "fireflies-far");
  const mid = plan.entries.find((entry) => entry.label === "fireflies-mid");
  const near = plan.entries.find((entry) => entry.label === "fireflies-near");
  h.check(!!far && !!mid && !!near, `[case][fireflies] 三档深度各有一个 world 层批次（${[far, mid, near].map((entry) => entry && entry.label).join("/")}）`);
  h.check(
    far.sortY < minSceneSort && mid.sortY < minSceneSort,
    `[case][fireflies] 远/中景批次排在所有角色与石柱之前（far ${far.sortY.toFixed(1)} / mid ${mid.sortY.toFixed(1)} < min scene ${minSceneSort.toFixed(1)}）`,
  );
  h.check(near.sortY > casterSort, `[case][fireflies] 近景批次排在施法者之后（near ${near.sortY.toFixed(1)} > caster ${casterSort.toFixed(1)}）——真实深度参与画家排序`);

  // ---- [case] the ground light pools sit exactly under their firefly's world ground point -----
  const pools = sample.debug.poolsAt(4.2, { seed, project });
  const states = sample.debug.fliesAt(4.2, { seed, project });
  let poolsOk = pools.length > 0;
  for (const pool of pools) {
    const fly = states[pool.i];
    if (Math.hypot(pool.world.x - fly.ground.x, pool.world.y - fly.ground.y) > 1e-9) poolsOk = false;
    if (pool.screen && Math.hypot(pool.screen.x - fly.groundScreen.x, pool.screen.y - fly.groundScreen.y) > 1e-9) poolsOk = false;
  }
  h.check(poolsOk, `[case][fireflies] 萤火虫投在地面的光池中心 == 它当前的世界地面点 (x,y)（${pools.length} 个光池）`);
}

// ------------------------------------------------------------------------------------------------
// fog — three world banks, lit world-anchored crests, whole-tile drift
// ------------------------------------------------------------------------------------------------

function fogCases(h, host) {
  const sample = fog;
  const project = host.api.project;
  const seed = SEED(sample);

  // ---- [case] the three banks sort by real world depth ---------------------------------------
  const stateFrames = [1.3, 4.6, 8.9].map((t) => ({ t, plan: host.plan(sample, t, { seed }), states: sample.debug.bankStates(t, { seed, project }) }));
  let sortOk = true;
  let depthOk = true;
  const gaps = [];
  for (const frame of stateFrames) {
    const [far, mid, near] = frame.states;
    if (!(far.sortY < mid.sortY && mid.sortY < near.sortY)) sortOk = false;
    gaps.push([mid.sortY - far.sortY, near.sortY - mid.sortY]);
    if (!(far.yRange[1] < mid.yRange[0] && mid.yRange[1] < near.yRange[0])) depthOk = false;
    const entries = frame.plan.entries.filter((entry) => entry.label.startsWith("fog-bank"));
    if (entries.length !== 3 || entries[0].label !== "fog-bank-far" || entries[1].label !== "fog-bank-mid" || entries[2].label !== "fog-bank-near") sortOk = false;
    for (const state of frame.states) {
      if (!Number.isFinite(state.groundPoint.x) || !Number.isFinite(state.groundPoint.y)) sortOk = false;
    }
  }
  const minGap = Math.min(...gaps.flat());
  h.check(sortOk, `[case][fog] 三团雾堤按真实世界深度排序：sortY(far) < sortY(mid) < sortY(near)，最窄间隔 ${minGap.toFixed(1)} px，且 plan.order 顺序一致`);
  h.check(minGap >= 20, `[case][fog] 三团雾堤的深度间隔足够（≥ 20 px，实际最窄 ${minGap.toFixed(1)}），是三个不同场景深度而不是同一屏条`);
  h.check(depthOk, `[case][fog] 三团雾堤的世界深度带互不重叠：far y∈${JSON.stringify(stateFrames[0].states[0].yRange)} < mid y∈${JSON.stringify(stateFrames[0].states[1].yRange)} < near y∈${JSON.stringify(stateFrames[0].states[2].yRange)}`);

  // ---- [case] the three bands are measurably distinguishable ---------------------------------
  const stats = [];
  for (let index = 0; index < 3; index += 1) {
    const id = sample.debug.banks[index].id;
    const fills = drawItem(host, host.plan(sample, 4.6, { seed }), id);
    stats.push({
      id,
      fills: fills.length,
      brightness: meanOf(fills.map((fill) => luma(fill.color))),
      topRow: Math.min(...fills.map((fill) => fill.y)),
      bottomRow: Math.max(...fills.map((fill) => fill.y)),
      colors: new Set(fills.map((fill) => fill.color)).size,
    });
  }
  h.check(
    stats[0].fills < stats[1].fills && stats[1].fills < stats[2].fills,
    `[case][fog] 三带墨量按深度递增（far ${stats[0].fills} < mid ${stats[1].fills} < near ${stats[2].fills} fills）`,
  );
  h.check(
    stats[2].brightness > stats[0].brightness + 0.1,
    `[case][fog] 近带比远带更亮（平均 luma ${stats[2].brightness.toFixed(2)} vs ${stats[0].brightness.toFixed(2)}，月光散射更明显）`,
  );
  h.check(
    stats[0].topRow < stats[1].topRow && stats[1].topRow < stats[2].topRow,
    `[case][fog] 三带的屏幕行带按深度自上而下排列（顶行 ${stats.map((row) => row.topRow).join(" < ")}）`,
  );
  h.check(
    stats[0].colors >= 3 && stats[1].colors >= 3 && stats[2].colors >= 3,
    `[case][fog] 每个雾堤都由多层色调 + 受光棱线组成（色彩数 ${stats.map((row) => row.colors).join("/")}）`,
  );

  // ---- [case] lit crest anchored on the projected world top of every foggy column ------------
  let crestRowsOk = 0;
  let crestChecks = 0;
  let crestColorOk = 0;
  const probeXs = [-140, -100, -60, -20, 20, 60, 100, 140];
  const crestStates = sample.debug.bankStates(4.6, { seed, project });
  for (let index = 0; index < 3; index += 1) {
    const bank = sample.debug.banks[index];
    const fills = drawItem(host, host.plan(sample, 4.6, { seed }), bank.id);
    for (const x of probeXs) {
      const anchor = sample.debug.bankTopAt(index, x, 4.6, { seed, project });
      const expectedX = Math.round(anchor.screen.x);
      const expectedY = Math.round(anchor.screen.y);
      const top = topFillInColumn(fills, expectedX);
      crestChecks += 1;
      if (!top) continue;
      if (Math.abs(top.y - expectedY) <= 1) crestRowsOk += 1;
      if (top.color === crestStates[index].crestColor) crestColorOk += 1;
    }
  }
  h.check(crestRowsOk >= crestChecks - 2, `[case][fog] 每个雾堤的棱线顶端像素 == project({x, yBack, zTop(x)})（${crestRowsOk}/${crestChecks} 个采样列在 ±1px 内，世界点锚定）`);
  h.check(crestColorOk >= crestChecks - 4, `[case][fog] 这些顶端像素就是受光棱线色（${crestColorOk}/${crestChecks} 列），证明棱线确实受月光照亮`);

  // ---- [case] the noise scrolls a WHOLE tile per loop; banks drift 160/240/320 px ------------
  const u = 0.371;
  const v = 0.219;
  const tileOk = [sample.debug.noiseAt(seed, u, v), sample.debug.noiseAt(seed, u + 0.5, v), sample.debug.noiseAt(seed, u, v + 0.5)];
  h.check(
    Math.abs(tileOk[0] - sample.debug.noiseAt(seed, u + 1, v)) < 1e-12 &&
      Math.abs(tileOk[0] - sample.debug.noiseAt(seed, u, v + 1)) < 1e-12 &&
      Math.abs(tileOk[1] - sample.debug.noiseAt(seed, u + 1.5, v)) < 1e-12,
    `[case][fog] 噪声场严格整 tile 平铺：noiseAt(u+1, v) === noiseAt(u, v) === noiseAt(u, v+1)（实测差 < 1e-12）`,
  );
  const banks = sample.debug.banks;
  const drifts = banks.map((bank) => bank.period * bank.cycles);
  h.check(
    Math.abs(drifts[0] - 160) < 1e-6 && Math.abs(drifts[1] - 240) < 1e-6 && Math.abs(drifts[2] - 320) < 1e-6,
    `[case][fog] 三团雾堤每 12s 分别平移 160/240/320 世界单位（= 整 tile 数，实测 ${drifts.map((value) => value.toFixed(2)).join("/")}）——相互错位漂移且接缝精确`,
  );
  let driftPeriodOk = true;
  for (const bank of banks) {
    const cycles = bank.cycles;
    if (!Number.isInteger(cycles) || cycles < 1) driftPeriodOk = false;
  }
  h.check(driftPeriodOk, `[case][fog] 每个雾堤每循环平移整数个 tile（cycles = ${banks.map((bank) => bank.cycles).join("/")}），t 与 t+12 同相位严格一致`);

  // ---- [case] foreground mist streaks are screen-layer content in front of the actors --------
  const orderPlan = host.plan(sample, 2.6, { seed });
  const streakEntry = orderPlan.screen.find((entry) => entry.label === "fog-front-streaks");
  h.check(!!streakEntry && orderPlan.screen.length === 1, `[case][fog] 前景细薄雾丝是 screen 层条目（${orderPlan.screenOrder.join(",")}），画在全部世界项之后`);
  const streakFills = drawItem(host, orderPlan, "fog-front-streaks");
  h.check(streakFills.length > 80, `[case][fog] 前景雾丝确实绘制出实质内容（${streakFills.length} 个填充），不是空层`);
  const farEntries = orderPlan.entries.filter((entry) => entry.label.startsWith("fog-bank"));
  const sceneEntries = orderPlan.entries.filter((entry) => entry.kind === "actor" || entry.kind === "pillar");
  const sceneMinSort = Math.min(...sceneEntries.map((entry) => entry.sortY));
  const sceneMaxSort = Math.max(...sceneEntries.map((entry) => entry.sortY));
  h.check(
    farEntries[0].sortY < sceneMinSort && farEntries[2].sortY > sceneMaxSort,
    `[case][fog] 远/中堤排在所有角色之前、近堤排在所有角色之后（${farEntries.map((entry) => `${entry.label}@${entry.sortY.toFixed(1)}`).join(" ")} vs scene ${sceneMinSort.toFixed(1)}..${sceneMaxSort.toFixed(1)}）`,
  );

  // ---- [case] per-bank boundary continuity (bank ink alone) ---------------------------------
  const bankInk = (index, t, bankSeed) => {
    const plan = host.plan(sample, t, { seed: bankSeed });
    return inkSet(drawItem(host, plan, sample.debug.banks[index].id));
  };
  let bankBoundaryOk = true;
  const bankEvidence = [];
  for (const bankSeed of [seed, seed + 2]) {
    for (let index = 0; index < 3; index += 1) {
      const ordinary = [0.7, 1.9, 3.1, 4.3, 5.5, 6.7, 7.9, 9.1, 10.3, 11.1].map((t) => jaccardDist(bankInk(index, t, bankSeed), bankInk(index, t + 0.004, bankSeed)));
      const median = medianOf(ordinary);
      const max = Math.max(...ordinary);
      const boundary = jaccardDist(bankInk(index, 11.998, bankSeed), bankInk(index, 12.002, bankSeed));
      const limit = Math.max(median * 1.5, max * 1.2);
      if (boundary > limit) bankBoundaryOk = false;
      bankEvidence.push(boundary / (limit || 1));
    }
  }
  h.check(bankBoundaryOk, `[case][fog] 每个雾堤自身在 12s 边界的像素集变化 ≤ 普通相邻帧上限（最差占用 ${Math.max(...bankEvidence).toFixed(2)}，2 seeds × 3 带）`);

  // ---- [case] same world band repeats after one whole-tile drift, not just "similar" ---------
  const farTop1 = sample.debug.bankTopAt(0, -70, 0.5, { seed, project });
  const farTop2 = sample.debug.bankTopAt(0, -70 + 160, 0.5, { seed, project });
  const midTop1 = sample.debug.bankTopAt(1, -70, 0.5, { seed, project });
  const midTop2 = sample.debug.bankTopAt(1, -70 + 240, 0.5, { seed, project });
  h.check(
    Math.abs(farTop1.z - farTop2.z) < 1e-9 && Math.abs(midTop1.z - midTop2.z) < 1e-9,
    `[case][fog] 每个雾堤的噪声图案在世界中平移 1 个循环 tile 后完全相同（far 160 / mid 240 世界单位：zTop 差 < 1e-9）——真实世界场，不是屏幕条纹`,
  );
}

// ------------------------------------------------------------------------------------------------
// snow — three depths, real landing points, a real accumulating/melting drift
// ------------------------------------------------------------------------------------------------

function snowCases(h, host) {
  const sample = snow;
  const project = host.api.project;
  const seed = SEED(sample);
  const t = 4.8;

  // ---- [case] the near crystals are >= 3x the far specks; mid in between ---------------------
  const flakes = sample.debug.flakesAt(t, { seed, project });
  const crystals = sample.debug.crystalsAt(t, { seed, project });
  const farSizes = flakes.far.map((flake) => flake.sizePx);
  const midSizes = flakes.mid.map((flake) => flake.sizePx);
  const nearSizes = crystals.map((crystal) => crystal.bboxPx);
  const farMean = meanOf(farSizes);
  const nearMean = meanOf(nearSizes);
  const maxFar = Math.max(...farSizes);
  const minNear = Math.min(...nearSizes);
  h.check(
    nearMean >= farMean * 3 && minNear >= maxFar * 3,
    `[case][snow] 近景大晶体 ≥ 远景雪点 3 倍：均值 ${nearMean.toFixed(1)}px vs ${farMean.toFixed(2)}px (${(nearMean / farMean).toFixed(1)}x)，逐条最小 ${minNear}px vs 最大 ${maxFar}px`,
  );
  h.check(
    meanOf(midSizes) > farMean && meanOf(midSizes) < nearMean,
    `[case][snow] 中景雪片尺寸介于远/近之间（${farMean.toFixed(2)} < ${meanOf(midSizes).toFixed(2)} < ${nearMean.toFixed(1)} px），三层深度可量化区分`,
  );
  h.check(
    meanOf(flakes.mid.map((flake) => flake.fallsPerLoop)) > meanOf(flakes.far.map((flake) => flake.fallsPerLoop)),
    `[case][snow] 中景雪的下落频率高于远景（${meanOf(flakes.mid.map((flake) => flake.fallsPerLoop)).toFixed(2)} vs ${meanOf(flakes.far.map((flake) => flake.fallsPerLoop)).toFixed(2)} 次/循环），速度按深度分层`,
  );

  // ---- [case] the drift is anchored on real world points -------------------------------------
  const drift = sample.debug.driftAt(t, { seed, project });
  const plan = host.plan(sample, t, { seed });
  const driftEntry = plan.items.all.find((item) => item.id === "snow-drift");
  const driftFills = drawItem(host, plan, "snow-drift");
  const groundPointOk =
    Math.abs(driftEntry.groundPoint.x - drift.groundPoint.x) < 1e-9 &&
    Math.abs(driftEntry.groundPoint.y - drift.groundPoint.y) < 1e-9 &&
    Math.abs(drift.groundPoint.y - sample.debug.drift.back(0)) < 1e-9;
  h.check(groundPointOk, `[case][snow] 雪堆的 groundPoint 就是它后缘的真实世界点（{x:0, y:${drift.groundPoint.y.toFixed(2)}} == drift.back(0)）`);
  let crestAligned = 0;
  let crestChecked = 0;
  for (const point of drift.crest) {
    const expectedX = Math.round(point.screen.x);
    const expectedY = Math.round(point.screen.y);
    const top = topFillInColumn(driftFills, expectedX);
    crestChecked += 1;
    if (top && Math.abs(top.y - expectedY) <= 1) crestAligned += 1;
  }
  h.check(crestAligned >= crestChecked - 1, `[case][snow] 雪堆每一列的顶端像素 == project({x, yBack(x), zSurf(x,t)})（${crestAligned}/${crestChecked} 列在 ±1px 内），是真实世界地上的雪面而不是屏幕贴图`);
  h.check(
    drift.minCrestZ > 0.5,
    `[case][snow] 雪堆有真实高度 z（min ${drift.minCrestZ.toFixed(2)} / mean ${drift.meanCrestZ.toFixed(2)} 世界单位 > 0.5），所以它在 world 层参与深度排序`,
  );
  let glintsOk = drift.glints.length > 0;
  for (const glint of drift.glints) {
    const expectedX = Math.round(glint.screen.x);
    const expectedY = Math.round(glint.screen.y);
    const hit = driftFills.some((fill) => Math.abs(fill.x - expectedX) <= 1 && Math.abs(fill.y - expectedY) <= 1);
    if (!hit) glintsOk = false;
  }
  h.check(glintsOk, `[case][snow] 雪堆闪光点是真实世界点：每个 glint 的像素都画在 project(world glint) 上（${drift.glints.length} 个闪光点）`);

  // ---- [case] the drift accumulates and melts WITHIN the loop phase --------------------------
  const early = sample.debug.driftAt(3.0, { seed, project }); // p = 0.25
  const late = sample.debug.driftAt(9.0, { seed, project }); // p = 0.75
  const closedA = sample.debug.driftAt(5.3, { seed, project });
  const closedB = sample.debug.driftAt(5.3 + sample.duration, { seed, project });
  h.check(
    Math.abs(early.meanCrestZ - late.meanCrestZ) >= 1.5,
    `[case][snow] 雪堆在循环相位内先累积后融化：p=0.25 平均雪面高 ${early.meanCrestZ.toFixed(2)} vs p=0.75 ${late.meanCrestZ.toFixed(2)}（差 ${Math.abs(early.meanCrestZ - late.meanCrestZ).toFixed(2)} 世界单位 ≥ 1.5）`,
  );
  h.check(
    Math.abs(closedA.meanCrestZ - closedB.meanCrestZ) < 1e-9 && Math.abs(closedA.groundPoint.y - closedB.groundPoint.y) < 1e-9,
    `[case][snow] 雪堆相位严格闭合：t=5.3 与 t=17.3 的平均雪面高/锚点完全一致（循环内累积再融化回起点）`,
  );
  // resting flakes melt: their fade decreases while they lie on the drift
  let meltPairs = 0;
  let meltOk = 0;
  for (const start of [2.0, 3.2, 4.4, 5.6, 6.8, 8.0, 9.2, 10.4]) {
    const before = sample.debug.flakesAt(start, { seed, project }).mid;
    const after = sample.debug.flakesAt(start + 0.25, { seed, project }).mid;
    for (let slot = 0; slot < before.length; slot += 1) {
      const a = before[slot];
      const b = after[slot];
      if (!a.resting || !b.resting || a.fallIndex !== b.fallIndex) continue;
      meltPairs += 1;
      if (b.restPhase < a.restPhase - 1e-6) meltOk += 1;
    }
  }
  h.check(
    meltPairs >= 6 && meltOk === meltPairs,
    `[case][snow] 落到雪堆上的雪片在停留相位内持续融化淡出（${meltOk}/${meltPairs} 组同一次落雪在 0.25s 后 fade 更小）`,
  );

  // ---- [case] landing points are real world points (not screen space) -----------------------
  let anchoredOk = true;
  let landingOk = true;
  let checked = 0;
  const driftSurface = drift.surfaceZ;
  for (const flake of [...flakes.far, ...flakes.mid]) {
    if (Math.abs(flake.screen.x - (160 + flake.world.x)) > 1e-9) anchoredOk = false;
    if (flake.resting) {
      checked += 1;
      // a settled flake lies exactly at its own landing world point, at the drift surface
      if (Math.abs(flake.world.x - flake.landing.x) > 1e-9 || Math.abs(flake.world.y - flake.landing.y) > 1e-9) landingOk = false;
      const back = sample.debug.drift.back(flake.landing.x);
      if (Math.abs(flake.world.z - driftSurface(flake.landing.x, flake.landing.y - back)) > 1e-9) landingOk = false;
    }
  }
  h.check(anchoredOk, "[case][snow] 每片雪花的屏幕 x == project(world 落点).x：雪是真实世界点沿 z 落下，不是屏幕坐标雪幕");
  h.check(checked > 0 && landingOk, `[case][snow] 已落定的雪片精确坐在自己的世界落点上、贴着雪堆表面（${checked} 片 resting）`);

  // ---- [case] real depth: far/mid world sheets behind every actor, near crystals in front ----
  const sceneSortY = plan.entries.filter((entry) => entry.kind === "actor" || entry.kind === "pillar").map((entry) => entry.sortY);
  const minSceneSort = Math.min(...sceneSortY);
  const farEntry = plan.entries.find((entry) => entry.label === "snow-far");
  const midEntry = plan.entries.find((entry) => entry.label === "snow-mid");
  const driftSortEntry = plan.entries.find((entry) => entry.label === "snow-drift");
  h.check(
    farEntry.sortY < minSceneSort && midEntry.sortY < minSceneSort,
    `[case][snow] 远景/中景雪幕 world 项排在所有角色与石柱之前（far ${farEntry.sortY.toFixed(1)} / mid ${midEntry.sortY.toFixed(1)} < ${minSceneSort.toFixed(1)}）`,
  );
  const casterSort = plan.entries.find((entry) => entry.label === "caster").sortY;
  const targetSort = plan.entries.find((entry) => entry.label === "target").sortY;
  h.check(
    driftSortEntry.sortY > targetSort && driftSortEntry.sortY < casterSort,
    `[case][snow] 雪堆在真实深度上位于 target 之前、caster 之后（${driftSortEntry.sortY.toFixed(1)} ∈ (${targetSort.toFixed(1)}, ${casterSort.toFixed(1)})），角色踩在雪堆排序槽里`,
  );
  h.check(plan.screenOrder.includes("snow-near-crystal"), `[case][snow] 近景晶体是 screen 层条目，最后绘制（screen order = ${plan.screenOrder.join(",")}）`);
}

// ------------------------------------------------------------------------------------------------
// side-view original reference players (one DOM stub around all three)
// ------------------------------------------------------------------------------------------------

function effectPixels(image) {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const count of counts.values()) mode = Math.max(mode, count);
  return image.width * image.height - mode;
}

async function referencePlayerChecks(h, expectations) {
  const dom = installDomStub();
  try {
    for (const sample of SAMPLES) {
      const expected = expectations[sample.id];
      const canvas = createFakeCanvas();
      const ref = sample.createReferencePlayer({ canvas, seed: SEED(sample), scale: 1 });
      await ref.ready;
      h.check(!!ref.player, `[${sample.id}] createReferencePlayer() created the runtime player for the vendored original`);
      h.check(
        ref.meta && ref.meta.name === expected.originalName && ref.meta.duration === 12 && ref.meta.loop === true && ref.meta.bg === "sky",
        `[${sample.id}] original ${sample.referenceEffectId} loaded (${ref.meta?.name}, ${ref.meta?.duration}s, loop ${ref.meta?.loop}, bg ${ref.meta?.bg})`,
      );
      h.check(canvas.width === 320 && canvas.height === 180, `[${sample.id}] original renders at 320x180 (canvas ${canvas.width}x${canvas.height})`);
      ref.render(2.4);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === 320 && image.height === 180, `[${sample.id}] original composited a full 320x180 frame`);
      const lit = effectPixels(image);
      h.check(lit > 100, `[${sample.id}] original frame has visible effect pixels (${lit} px differ from the backdrop)`);
      ref.render(2.4);
      const again = lastCompositedImage(canvas);
      h.check(effectPixels(again) === lit && again.data[1337] === image.data[1337], `[${sample.id}] original seek is deterministic for the same t/seed`);
      ref.dispose();
      h.check(ref.player === null, `[${sample.id}] original player disposes cleanly`);
    }
  } finally {
    dom.restore();
  }
}

// ------------------------------------------------------------------------------------------------
// run
// ------------------------------------------------------------------------------------------------

export async function run(h) {
  const host = createSceneHost();
  const expectations = {
    fireflies: {
      id: "fireflies",
      referenceEffectId: "pixelfx:weather/fireflies",
      originalName: "Fireflies",
      ground: 2,
      world: 3,
      screen: 1,
      screenOrder: ["fireflies-night-glow"],
    },
    fog: {
      id: "fog",
      referenceEffectId: "pixelfx:weather/fog",
      originalName: "Fog",
      ground: 0,
      world: 3,
      screen: 1,
      screenOrder: ["fog-front-streaks"],
    },
    snow: {
      id: "snow",
      referenceEffectId: "pixelfx:weather/snow",
      originalName: "Snow",
      ground: 0,
      world: 3,
      screen: 1,
      screenOrder: ["snow-near-crystal"],
    },
  };

  for (const sample of SAMPLES) genericChecks(h, host, sample, expectations[sample.id]);
  firefliesCases(h, host);
  fogCases(h, host);
  snowCases(h, host);
  await referencePlayerChecks(h, expectations);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-weather-b.test.mjs`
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