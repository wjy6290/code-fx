// Batch-1 oblique samples — generic delivery contract checks shared by all 20 spatial adaptations.
//
// Per sample: interface fields, loop marker, keyframe table, deterministic frames, jump/shuffle-to-time equality,
// 8-direction renderability, integer design pixels, one-shot tail / loop seam (>= 2 periods), scene-host integration,
// and a side-view original reference-player smoke test through runtime/player.js under the DOM stub.
//
// Case-specific assertions live in the per-group suites (batch1-*.test.mjs); this file is the common floor.

import { samplesById } from "../index.mjs";
import { createSceneHost, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";

export const title = "batch-1 oblique samples: shared delivery contract";

const LEGACY_SAMPLES = new Set(["heal-aoe", "fireball-throw", "afterimage-recall"]);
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

export async function run(h) {
  const batch1 = batch1Samples();
  h.check(batch1.length === 20, `首批空间改编样板数量 ${batch1.length} (期望 20)`);
  const host = createSceneHost();

  for (const sample of batch1) {
    const id = sample.id;
    // --- interface -------------------------------------------------------------------------------
    h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
    h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
    h.check(sample.loop === BATCH1_LOOP.has(id), `[${id}] loop=${sample.loop} 与首批循环清单一致`);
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