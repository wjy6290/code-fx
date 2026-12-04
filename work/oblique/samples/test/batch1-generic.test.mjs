// Batch-1 oblique samples — generic delivery contract checks shared by all 20 spatial adaptations.
//
// Per sample: interface fields, loop marker, keyframe table, deterministic frames, jump/shuffle-to-time equality,
// 8-direction renderability, integer design pixels, one-shot tail / loop seam (>= 2 periods), scene-host integration,
// and a side-view original reference-player smoke test through runtime/player.js under the DOM stub.
//
// Loop acceptance is DATA-DRIVEN (continuous driving section at the end): every sample whose `loop === true` is
// stepped through the real scene host across two full periods at dt ~= 1/30 s and validated for: non-empty frames,
// motion across both period boundaries, boundary-adjacent appearance continuity and exact same-phase effect hashes.
// The read-only expansion fixture test/fixtures/loop-fixture.mjs is appended to that data-driven list, which proves
// a NEW loop sample is accepted without editing any fixed name list; the first-batch fixed 10-loop-name list is
// kept as a SEPARATE regression assertion only.
//
// Case-specific assertions live in the per-group suites (batch1-*.test.mjs); this file is the common floor.
//
// Standalone: node work/oblique/samples/test/batch1-generic.test.mjs

import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { createHarness, nowMs } from "./harness.mjs";

// Node has no import map, so the one sandbox-layout import used by `fx/melee/afterimage-recall.js`
// ("../../core/index.js") is resolved to runtime/core with module hooks — the same thing preview.html declares
// with an import map (mirrors work/oblique/samples/test.mjs).
const RUNTIME_CORE_URL = new URL("../../../../runtime/core/index.js", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

// Imported after the resolve hook is installed (a static import would resolve fx/melee/afterimage-recall.js first).
const { samplesById } = await import("../index.mjs");
const { createSceneHost, nonIntegerFills } = await import("./scene-support.mjs");
const { createFakeCtx, hashCalls } = await import("./fake-ctx.mjs");
const { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } = await import("./dom-stub.mjs");
const loopFixture = await import("./fixtures/loop-fixture.mjs");

export const title = "batch-1 oblique samples: shared delivery contract";

const LEGACY_SAMPLES = new Set(["heal-aoe", "fireball-throw", "afterimage-recall"]);
// 首批固定回归名单（历史）：只作为「这些首批交付必须仍在」的子集断言。完整 batch-1 集合由注册表推导，
// 未来批次/扩容夹具只要注册进 samples 数组就会自动进入同一套通用契约检查，不需要改这里。
const FIRST_BATCH_NEW_SAMPLES = Object.freeze([
  "arcane-beam",
  "bat",
  "big-explosion",
  "campfire",
  "divine-shield",
  "ice-spikes",
  "heavy-landing",
  "chain-lightning",
  "uppercut",
  "sword-combo",
  "root-snare",
  "loot-beam",
  "homing-missile",
  "laser-grid",
  "black-hole",
  "disintegrate",
  "stunned",
  "damage-number",
  "waterfall",
  "rain",
]);
// 首批循环样板的 loop 标记必须为 true（与画廊 loop 标记贯通）；其余为一次性。
const BATCH1_LOOP = new Set([
  "arcane-beam",
  "bat",
  "campfire",
  "divine-shield",
  "loot-beam",
  "laser-grid",
  "black-hole",
  "stunned",
  "waterfall",
  "rain",
]);

function batch1Samples() {
  return [...samplesById.values()].filter((sample) => !LEGACY_SAMPLES.has(sample.id)).sort((a, b) => a.id.localeCompare(b.id));
}

function frameHash(host, sample, t, options = {}) {
  return host.render(sample, t, { seed: sample.defaultSeed ?? 1, ...options }).hash;
}

/**
 * Effect-only draw-trace hash: builds the real scene plan (so world/item geometry uses the production
 * projection) but draws only the sample's own items. The full host frame includes the breathing actor sprites
 * evaluated at absolute time `t`, which is intentionally not periodic — so loop seams must be compared on the
 * effect trace, exactly as the gallery player's periodic render behaves.
 */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = host.api.project;
  for (const item of plan.items.all) item.draw(ctx, project);
  return hashCalls(ctx.calls);
}

/** Effect-only draw trace of one loop frame: hash, fill count, painted pixels and a colour-aware ink signature. */
function effectTrace(host, sample, t) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1 });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = host.api.project;
  for (const item of plan.items.all) item.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    pixels += w * h;
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { fills: fills.length, pixels, signature, hash: hashCalls(ctx.calls) };
}

/** 0 = identical appearance, 1 = nothing in common (Jaccard distance of the ink signatures). */
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/**
 * Data-driven loop acceptance for ONE `loop === true` sample (no id is hardcoded here).
 *
 * Steps the real scene host / player at dt = duration / round(duration * 30) ~= 1/30 s across TWO full periods
 * plus one step past the second boundary, and asserts:
 *   1. every driven frame renders non-empty content;
 *   2. same-phase effect-only hashes are exactly equal — evaluated as trace(t) vs trace(t + duration) so both terms
 *      sit on the same loop phase (an i*dt grid would drift by a few float ULPs on samples without time
 *      quantisation, e.g. the expansion fixture);
 *   3. the frames adjacent to each of the two period boundaries differ (motion continues, not frozen);
 *   4. those boundary-adjacent frames are as close in appearance as the sample's own ordinary adjacent frames
 *      (the seam is a normal step of motion, not a jump) and agree with their wrapped-phase neighbours one period
 *      earlier.
 */
function loopDrivingChecks(h, host, sample) {
  const id = sample.id;
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30)); // ~30 driven frames per period
  const dt = duration / steps;
  const frames = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) frames.push(effectTrace(host, sample, i * dt));

  const emptyFrames = frames.filter((frame) => frame.fills === 0 || frame.pixels === 0).length;
  h.check(emptyFrames === 0, `[${id}] 连续驱动 ${frames.length} 帧（dt=${dt.toFixed(4)}s≈1/30，跨 2 个完整周期）每帧都渲染出内容（空帧 ${emptyFrames}）`);

  const samePhaseMisses = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i * dt;
    const ahead = effectHash(host, sample, t + duration); // hash-only trace is enough here (cheaper)
    if (frames[i].hash !== ahead) samePhaseMisses.push(t.toFixed(3));
  }
  h.check(
    samePhaseMisses.length === 0,
    `[${id}] 同相位效果轨迹哈希严格相等 (${steps + 1} 个相位，t 与 t+duration)${samePhaseMisses.length ? `；不匹配 ${samePhaseMisses.slice(0, 4).join(", ")}` : ""}`,
  );

  const boundaryIndexes = [steps, 2 * steps]; // grid frames whose time is ~duration / ~2*duration
  const frozen = boundaryIndexes.filter((index) => frames[index - 1].hash === frames[index].hash);
  h.check(
    frozen.length === 0,
    `[${id}] 两个周期边界两侧的相邻帧仍在运动（未冻结帧${frozen.length ? `；冻结于索引 ${frozen.join("/")}` : "，2/2 边界都有运动"}）`,
  );

  const adjacent = [];
  for (let i = 1; i < frames.length; i += 1) adjacent.push(inkDistance(frames[i - 1].signature, frames[i].signature));
  const sortedAdjacent = [...adjacent].sort((a, b) => a - b);
  const medianAdjacent = sortedAdjacent[Math.floor(sortedAdjacent.length / 2)];
  const boundaryDistance = boundaryIndexes.map((index) => inkDistance(frames[index - 1].signature, frames[index].signature));
  const boundaryLimit = Math.min(0.99, Math.max(0.35, medianAdjacent * 2.5));
  h.check(
    boundaryDistance.every((value) => value <= boundaryLimit),
    `[${id}] 周期边界相邻帧与普通相邻帧外观差异相当（边界 ${boundaryDistance.map((value) => `${(value * 100).toFixed(1)}%`).join("/")} vs 中位 ${(medianAdjacent * 100).toFixed(1)}%，上限 ${(boundaryLimit * 100).toFixed(1)}%）`,
  );

  const wrappedMismatches = boundaryIndexes.filter((index) => inkDistance(frames[index].signature, frames[index - steps].signature) !== 0);
  h.check(
    wrappedMismatches.length === 0,
    `[${id}] 边界帧与一个周期前的同相位回绕邻居外观一致（${boundaryIndexes.length - wrappedMismatches.length}/${boundaryIndexes.length}）`,
  );
}

export async function run(h) {
  const batch1 = batch1Samples();
  h.check(batch1.length >= FIRST_BATCH_NEW_SAMPLES.length, `首批空间改编样板数量 ${batch1.length} >= 首批回归 ${FIRST_BATCH_NEW_SAMPLES.length}（额外注册样板允许）`);
  for (const sampleId of FIRST_BATCH_NEW_SAMPLES) {
    h.check(batch1.some((sample) => sample.id === sampleId), `首批固定回归样板仍在注册表：${sampleId}`);
  }
  const host = createSceneHost();

  for (const sample of batch1) {
    const id = sample.id;
    // --- interface -------------------------------------------------------------------------------
    h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
    h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
    if (FIRST_BATCH_NEW_SAMPLES.includes(id)) h.check(sample.loop === BATCH1_LOOP.has(id), `[${id}] loop=${sample.loop} 与首批循环清单一致`);
    else h.check(typeof sample.loop === "boolean", `[${id}] 额外注册样板 loop 标记为布尔（${sample.loop}）`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `[${id}] keyframes >= 4 (${sample.keyframes && sample.keyframes.length})`);
    const keyTimes = (sample.keyframes || []).map((key) => key.t);
    const ascending = keyTimes.every((t, index) => t >= 0 && t <= sample.duration && (index === 0 || t > keyTimes[index - 1]));
    h.check(ascending, `[${id}] keyframes 时间递增且在 [0,duration] 内`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug 遥测钩子存在`);

    // --- determinism / jump-to-time ---------------------------------------------------------------
    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, Math.max(0, sample.duration - 1e-3)])];
    const hashes = new Map();
    for (const t of probeTimes) hashes.set(t, frameHash(host, sample, t));
    for (const t of probeTimes) h.check(frameHash(host, sample, t) === hashes.get(t), `[${id}] t=${t.toFixed(3)} 同 seed 复现`);
    // shuffled/reverse evaluation must land on the same frame as the forward pass
    let shuffleOk = true;
    for (const t of [...probeTimes].reverse()) if (frameHash(host, sample, t) !== hashes.get(t)) shuffleOk = false;
    h.check(shuffleOk, `[${id}] 倒序跳帧与顺序播放逐帧一致`);
    // seed changes randomised details on at least one probe frame (all batch-1 samples use seeded noise)
    const seedChanged = probeTimes.some((t) => frameHash(host, sample, t, { seed: (sample.defaultSeed ?? 1) + 13 }) !== hashes.get(t));
    h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

    // --- eight directions -------------------------------------------------------------------------
    const directionHashes = new Set();
    let allRender = true;
    for (const direction of ["e", "se", "s", "sw", "w", "nw", "n", "ne"]) {
      try {
        const frame = host.render(sample, Math.max(0.05, sample.duration * 0.4), { seed: sample.defaultSeed ?? 1, facing: { ...dirVector(direction) } });
        if (!frame.pixels || frame.pixels === 0) allRender = false;
        directionHashes.add(frame.hash);
      } catch (error) {
        allRender = false;
        h.fail(`[${id}] facing ${direction} 渲染抛错: ${error.message}`);
      }
    }
    h.check(allRender, `[${id}] 八方向全部可渲染且非空`);
    h.check(directionHashes.size >= 1, `[${id}] 八方向帧哈希可比较（${directionHashes.size} 种）`);

    // --- crisp integer pixels ---------------------------------------------------------------------
    const frame = host.render(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed ?? 1 });
    const badFills = nonIntegerFills(frame);
    h.check(badFills.length === 0, `[${id}] 全部 fillRect 落在整数设计像素（${badFills.length} 个小数填充）`);

    // --- lifecycle: one-shot tail cleanup / loop seam across two periods ---------------------------
    if (sample.loop) {
      const base = sample.duration * 0.31;
      // Effect-only trace: the host also draws breathing actors at absolute t, so only the sample's own items
      // are guaranteed to be periodic across the loop period.
      const a = effectHash(host, sample, base);
      const b = effectHash(host, sample, base + sample.duration);
      const c = effectHash(host, sample, base + 2 * sample.duration);
      h.check(a === b && b === c, `[${id}] 循环跨两次周期边界接缝一致（效果绘制轨迹）`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length > 0, `[${id}] 循环在周期边界仍返回内容`);
    } else {
      const last = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed ?? 1 });
      h.check(last.counts.effectGround + last.counts.effectWorld + last.counts.effectScreen > 0, `[${id}] 结束前一帧仍有内容`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[${id}] duration 时刻返回空数组`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[${id}] 结束后 1.5s 仍为空（清理）`);
    }

    // --- scene-host integration: plan/order/anchors, no contract violation ------------------------
    let plan = null;
    try {
      plan = host.plan(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed ?? 1 });
      for (const item of plan.items.all) {
        if (item.layer === "screen") {
          h.check(item.groundPoint === undefined && item.actor === undefined, `[${id}] screen 项不参与地面排序`);
        }
      }
      h.check(plan.screen.every((entry) => typeof entry.draw === "function"), `[${id}] screen 层条目可绘制`);
      h.check(plan.counts.ordered > 0, `[${id}] 场景 plan 排序非空`);
    } catch (error) {
      h.fail(`[${id}] 场景宿主 buildPlan 抛错: ${error.message}`);
    }

    // --- performance ------------------------------------------------------------------------------
    const started = performance.now();
    const perfTimes = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => Math.max(0.001, sample.duration * p));
    for (const t of perfTimes) host.render(sample, t, { seed: sample.defaultSeed ?? 1 });
    const perFrame = (performance.now() - started) / perfTimes.length;
    h.check(perFrame < 50, `[${id}] 单帧渲染 ${perFrame.toFixed(1)}ms < 50ms`);
  }

  // --- data-driven loop acceptance: continuous driving across two full periods ---------------------
  // Every loop sample delivered by batch-1 plus the read-only expansion fixture is validated by the same
  // `sample.loop === true` data-driven list — no delivered id or count is hardcoded in this section, so a future
  // batch's loop samples (and the fixture) are accepted without touching a fixed name list.
  h.section("batch-1 loop acceptance: data-driven continuous driving + seam continuity (expansion fixture)");
  const fixedLoopIds = batch1.filter((sample) => sample.loop && FIRST_BATCH_NEW_SAMPLES.includes(sample.id)).map((sample) => sample.id).sort();
  const deliveredLoopIds = batch1.filter((sample) => sample.loop).map((sample) => sample.id).sort();
  // SEPARATE regression assertion: the first batch's fixed 10-loop-name delivery contract is still a subset.
  h.check(fixedLoopIds.length === 10 && fixedLoopIds.every((id) => BATCH1_LOOP.has(id)), `回归：首批固定 10 个循环样板名清单仍在（${fixedLoopIds.join(", ")}）`);
  h.check(deliveredLoopIds.length >= fixedLoopIds.length, `数据推导循环列表 ${deliveredLoopIds.length} >= 首批回归 ${fixedLoopIds.length}（额外循环样板允许）`);
  const loopSamples = [...batch1, loopFixture].filter((sample) => sample.loop === true);
  h.check(
    loopSamples.length === deliveredLoopIds.length + 1 && loopSamples.some((sample) => sample.id === loopFixture.id),
    `扩容：循环校验列表由 sample.loop 数据驱动并自动纳入夹具（${loopSamples.length} 个 = 注册循环 ${deliveredLoopIds.length} + 夹具 1，未改固定名单）`,
  );
  h.check(
    !batch1.some((sample) => sample.id === loopFixture.id) && !BATCH1_LOOP.has(loopFixture.id),
    "扩容：夹具 loop-fixture 既不在已交付样板里也不在固定循环清单里——它只靠 loop 标记就被同一套连续驱动/接缝校验接受",
  );
  for (const sample of loopSamples) {
    try {
      loopDrivingChecks(h, host, sample);
    } catch (error) {
      h.fail(`[${sample.id}] 连续驱动循环校验抛错: ${error && error.stack ? error.stack : error}`);
    }
  }

  // --- side-view original reference players -------------------------------------------------------
  const dom = installDomStub();
  try {
    for (const sample of batch1) {
      const id = sample.id;
      const canvas = createFakeCanvas();
      let ref;
      try {
        ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
        await ref.ready;
      } catch (error) {
        h.fail(`[${id}] 横版原版播放器创建失败: ${error.message}`);
        continue;
      }
      h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪（${ref.meta && ref.meta.name}）`);
      const t = Math.min(ref.meta.duration * 0.6, sample.duration * 0.6);
      ref.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width > 0 && image.height > 0, `[${id}] 横版原版渲染出整帧 (${t.toFixed(2)}s)`);
      const first = image ? hashBuffer(image.data) : 0;
      ref.render(t);
      const second = lastCompositedImage(canvas) ? hashBuffer(lastCompositedImage(canvas).data) : 0;
      h.check(first === second, `[${id}] 横版原版 seek 可复现`);
      ref.dispose();
      h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
    }
  } finally {
    dom.restore();
  }
}

function dirVector(id) {
  const S = Math.SQRT1_2;
  return {
    e: { x: 1, y: 0 },
    se: { x: S, y: S },
    s: { x: 0, y: 1 },
    sw: { x: -S, y: S },
    w: { x: -1, y: 0 },
    nw: { x: -S, y: -S },
    n: { x: 0, y: -1 },
    ne: { x: S, y: -S },
  }[id];
}

/** Neutral anchor resolver used only for direct frameAt calls outside the scene host. */
function makeFallbackAnchor() {
  return (actorId, hook, time = 0) => {
    const base = actorId === "caster" ? { x: -30, y: 10 } : { x: 30, y: -10 };
    const z = hook === "feet" ? 0 : hook === "hand" ? 16 : 13;
    return { x: base.x, y: base.y, z };
  };
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/batch1-generic.test.mjs`
// (The same title/run pair is also imported by work/oblique/samples/test.mjs.)
// ------------------------------------------------------------------------------------------------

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