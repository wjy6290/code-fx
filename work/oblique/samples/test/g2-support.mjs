// Shared test support for the grow-G2 line (ground-area one-shots + loops).
//
// Every suite in `test/batch2-g2-*.test.mjs` drives the *real* gallery scene host (`work/oblique/scene`) through
// ./scene-support.mjs, so projection, depth sorting, actor-relative layers, the sample's `export const scene`
// motion/extra targets and the integer design-pixel contract are exactly what the gallery plays.
//
// `checkGeneric` is the shared delivery floor for every G2 sample (contract §10):
//   * interface fields, loop marker, keyframe table, debug telemetry;
//   * same (t, seed, facing) -> identical frame, shuffled/reverse jump == linear playback;
//   * eight ground directions render non-empty; direction-sensitive samples get >= 6 distinct frames;
//   * every fillRect lands on integer design pixels;
//   * one-shot: content just before the duration, [] at/after it; loop: effect hash(t) == hash(t + k*D), any time
//     non-empty, continuous driving across two periods, adjacent-boundary frames compare like ordinary frames;
//   * scene-host integration (plan/order, screen-layer rules) and a per-frame performance budget;
//   * the horizontal side-view original player (vendored pixelfx + runtime/player.js under a DOM stub).
// Group suites add the per-effect case assertions on top.

import { createHarness, nowMs, fmt } from "./harness.mjs";
import {
  createSceneHost,
  createFakeCtx,
  hashCalls,
  nonIntegerFills,
  paintMap,
  pixelAt,
  paintedPixels,
  EIGHT_DIRECTIONS,
  PROJECTION,
  DEFAULT_FACING,
  DESIGN,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { FACING_8 } from "../lib/math.mjs";

export { createHarness, nowMs, fmt, createSceneHost };
export { createFakeCtx, hashCalls, nonIntegerFills, paintMap, pixelAt, paintedPixels, EIGHT_DIRECTIONS };
export { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage };
export { PROJECTION, DEFAULT_FACING, DESIGN, FACING_8 };

/** The scene projection documented in BATCH1 contract §5 / work/oblique/scene/layout.mjs. */
export const project = ({ x = 0, y = 0, z = 0 } = {}) => ({
  x: PROJECTION.originX + x,
  y: PROJECTION.originY + y * PROJECTION.depthY - z * PROJECTION.heightZ,
});

/** World ground point of a projected design pixel (inverse of `project`, only meaningful on the z=0 plane). */
export const unprojectGround = (sx, sy) => ({
  x: sx - PROJECTION.originX,
  y: (sy - PROJECTION.originY) / PROJECTION.depthY,
});

/** Eight direction identifiers with their ground facing vectors. */
export const DIRECTIONS = EIGHT_DIRECTIONS;
export const dirVector = (id) => {
  const found = EIGHT_DIRECTIONS.find((d) => d.id === id);
  if (!found) throw new Error(`unknown direction "${id}"`);
  return found.facing;
};

/** A deterministic resolver for extra/unknown actors not present in the scene registry. */
export function fallbackAnchor(actorId, hook, time = 0) {
  let h = 2166136261 >>> 0;
  for (const ch of String(actorId)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const spread = (h % 41) - 20;
  const sway = Math.sin((Number.isFinite(time) ? time : 0) * 2 + (h % 7));
  const base = { x: spread + sway * 2, y: (h % 31) - 15 };
  if (hook === "hand") return { x: base.x + 5, y: base.y + 4, z: 16 };
  if (hook === "hit") return { x: base.x + 1, y: base.y + 1, z: 13 };
  return { x: base.x, y: base.y, z: 0 };
}

/** The real scene-host resolver (includes the sample's own `scene` motion/extra actors). */
export function resolverOf(host) {
  return (actor, hook, time = 0) => {
    try {
      const p = host.api.resolveAnchor(actor, hook, time);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
    } catch {
      /* unknown actor/prop: fall through to the deterministic fallback */
    }
    return fallbackAnchor(actor, hook, time);
  };
}

/** A tolerant resolver (any actor id works) for direct frameAt calls outside the host. */
export function makeResolver(host) {
  const real = resolverOf(host);
  return (actor, hook, time = 0) => {
    const p = real(actor, hook, time);
    return p && Number.isFinite(p.x) ? p : fallbackAnchor(actor, hook, time);
  };
}

/** The anchor value the *real* host resolves for (actor, hook, time) — used to compare effect geometry. */
export function anchorOfHost(host, actor, hook, time = 0) {
  return host.api.resolveAnchor(actor, hook, time);
}

// ---- frame tracing -------------------------------------------------------------------------------------------

/**
 * Build the real scene plan and draw only the sample's own items (effect trace). The host's actor sprites breathe
 * at absolute t, so loop seams must be compared on the effect trace, exactly like batch-1's acceptance suite.
 */
export function effectTrace(host, sample, t, options = {}) {
  const seed = Number.isFinite(options.seed) ? options.seed : (sample.defaultSeed ?? 1);
  if (options.facing) host.setFacing(options.facing);
  const plan = host.api.buildPlan(sample, t, { seed, debug: options.debug === true });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    pixels += w * h;
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { plan, ctx, fills, signature, pixels, hash: hashCalls(ctx.calls) };
}

/** Effect-only frame hash through the real scene plan. */
export function effectHash(host, sample, t, options = {}) {
  return effectTrace(host, sample, t, options).hash;
}

/** Full host frame at time t: returns { plan, ctx, fills, hash, pixels }. */
export function hostFrame(host, sample, t, options = {}) {
  return host.render(sample, t, { seed: Number.isFinite(options.seed) ? options.seed : (sample.defaultSeed ?? 1), ...options });
}

/** Draw one sample's frameAt output without the host (for pure geometry checks): returns recording ctx + fills. */
export function drawSample(sample, t, options = {}) {
  const seed = Number.isFinite(options.seed) ? options.seed : (sample.defaultSeed ?? 1);
  const facing = options.facing ?? DEFAULT_FACING;
  const resolveAnchor = options.resolveAnchor ?? ((id, hook, time = 0) => fallbackAnchor(id, hook, time));
  const items = sample.frameAt(t, { seed, facing, resolveAnchor, characterPixels: options.characterPixels ?? null });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of items) item.draw(ctx, options.project ?? project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { items, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** 0 = identical appearance, 1 = nothing in common (Jaccard distance of the ink signatures). */
export function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/** Add (dx, dy) to every ground point of a frameAt result (to prove anchoring is a pure world translation). */
export function translateItems(items, dx, dy) {
  return items.map((item) => (item.groundPoint ? { ...item, groundPoint: { x: item.groundPoint.x + dx, y: item.groundPoint.y + dy } } : item));
}

/** Draw a list of draw items (e.g. after translating their ground points) and hash the trace. */
export function drawItems(items, projectFn = project) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of items) item.draw(ctx, projectFn);
  return { ctx, fills: ctx.calls.filter((call) => call.op === "fillRect"), hash: hashCalls(ctx.calls) };
}

/** Hash geometry only (no colour/alpha): proves a translation of the anchor moves every painted pixel. */
export function geometryHash(fills) {
  let h = 2166136261 >>> 0;
  for (const call of fills) {
    const s = `${Math.round(call.x)},${Math.round(call.y)},${Math.round(call.w)},${Math.round(call.h)}`;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h >>> 0;
}

// ---- generic delivery contract (BATCH1 contract §10) ---------------------------------------------------------

const DEFAULT_PROBE_FRACS = [0, 0.17, 0.34, 0.5, 0.66, 0.83, 0.999];

/** Data-driven loop acceptance: drive the host across two full periods and check the seam. */
export function loopDrivingChecks(h, host, sample) {
  const id = sample.id;
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30));
  const dt = duration / steps;
  const frames = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) frames.push(effectTrace(host, sample, i * dt));

  const empty = frames.filter((frame) => frame.fills === 0 || frame.pixels === 0).length;
  h.check(empty === 0, `[${id}] 连续驱动 ${frames.length} 帧（dt≈1/30s，跨 2 个周期）每帧都有内容（空帧 ${empty}）`);

  const samePhaseMisses = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i * dt;
    if (effectHash(host, sample, t) !== effectHash(host, sample, t + duration)) samePhaseMisses.push(t.toFixed(3));
  }
  h.check(
    samePhaseMisses.length === 0,
    `[${id}] 同相位效果轨迹哈希严格相等（${steps + 1} 个相位，t 与 t+duration）${samePhaseMisses.length ? `；不匹配 ${samePhaseMisses.slice(0, 4).join(", ")}` : ""}`,
  );

  const boundaryIndexes = [steps, 2 * steps];
  const frozen = boundaryIndexes.filter((index) => frames[index - 1].hash === frames[index].hash);
  h.check(
    frozen.length === 0,
    `[${id}] 两个周期边界两侧的相邻帧仍在运动${frozen.length ? `；冻结于索引 ${frozen.join("/")}` : "（2/2 边界都有运动）"}`,
  );

  const adjacent = [];
  for (let i = 1; i < frames.length; i += 1) adjacent.push(inkDistance(frames[i - 1].signature, frames[i].signature));
  const sorted = [...adjacent].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const boundary = boundaryIndexes.map((index) => inkDistance(frames[index - 1].signature, frames[index].signature));
  const limit = Math.min(0.99, Math.max(0.35, median * 2.5));
  h.check(
    boundary.every((value) => value <= limit),
    `[${id}] 周期边界相邻帧与普通相邻帧外观差异相当（边界 ${boundary.map((v) => `${(v * 100).toFixed(1)}%`).join("/")} vs 中位 ${(median * 100).toFixed(1)}%，上限 ${(limit * 100).toFixed(1)}%）`,
  );

  const wrapped = boundaryIndexes.filter((index) => inkDistance(frames[index].signature, frames[index - steps].signature) !== 0);
  h.check(
    wrapped.length === 0,
    `[${id}] 边界帧与一个周期前的同相位回绕邻居外观一致（${boundaryIndexes.length - wrapped.length}/${boundaryIndexes.length}）`,
  );
}

/**
 * The shared delivery floor for one sample.
 * @param {object} h harness
 * @param {object} host createSceneHost()
 * @param {object} sample
 * @param {object} [options] { directionSensitive=true, minDirectionFrames=6, probeFracs, times, screenLayer }
 */
export function checkGeneric(h, host, sample, options = {}) {
  const id = sample.id;
  const opts = {
    directionSensitive: true,
    minDirectionFrames: 6,
    probeFracs: DEFAULT_PROBE_FRACS,
    times: null,
    ...options,
  };
  h.section(`${id} — generic contract`);
  const tag = `[${id}]`;
  // The scene host keeps `facing` as mutable state; start every generic block from the documented default so a
  // previous sample/facing probe cannot leak into the next assertion.
  host.setFacing(DEFAULT_FACING);

  // --- interface ---------------------------------------------------------------------------------------------
  h.check(typeof sample.id === "string" && sample.id === id, `${tag} id 为非空字符串`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `${tag} name 非空（${sample.name}）`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `${tag} referenceEffectId 指回上游（${sample.referenceEffectId}）`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `${tag} duration 为正（${sample.duration}s）`);
  h.check(typeof sample.loop === "boolean", `${tag} loop 标记是布尔（${sample.loop}）`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `${tag} frameAt/createReferencePlayer 存在`);
  h.check(typeof sample.defaultSeed === "number" && Number.isFinite(sample.defaultSeed), `${tag} defaultSeed 存在（${sample.defaultSeed}）`);
  h.check(typeof sample.description === "string" && sample.description.trim().length > 0, `${tag} description 非空`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 8, `${tag} keyframes 4-8 个（${sample.keyframes ? sample.keyframes.length : "无"}）`);
  const keyTimes = (sample.keyframes || []).map((key) => key.t);
  h.check(
    keyTimes.every((t, index) => t >= 0 && t <= sample.duration && (index === 0 || t > keyTimes[index - 1])),
    `${tag} keyframes 时间递增且在 [0, duration] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null, `${tag} debug 遥测钩子存在`);
  if (sample.scene !== undefined) h.check(sample.scene !== null && typeof sample.scene === "object", `${tag} scene 描述符是对象`);

  // --- lifecycle end contract: direct frameAt, outside the host -----------------------------------------------
  const resolver = makeResolver(host);
  const direct = (t, o = {}) =>
    sample.frameAt(t, { seed: sample.defaultSeed ?? 1, facing: DEFAULT_FACING, resolveAnchor: resolver, ...o });
  const atEnd = direct(sample.duration);
  if (sample.loop) {
    h.check(Array.isArray(atEnd) && atEnd.length > 0, `${tag} 循环在周期边界仍返回内容（${Array.isArray(atEnd) ? atEnd.length : "非数组"} 项）`);
    const after = direct(sample.duration * 2 + 0.05);
    h.check(Array.isArray(after) && after.length > 0, `${tag} 循环第二周期之后仍返回内容`);
  } else {
    h.check(Array.isArray(atEnd) && atEnd.length === 0, `${tag} duration 时刻返回空数组（结束清理）`);
    const after = direct(sample.duration + 1.5);
    h.check(Array.isArray(after) && after.length === 0, `${tag} 结束后 1.5s 仍为空`);
    const before = direct(Math.max(0, sample.duration - 1e-3));
    h.check(Array.isArray(before) && before.length > 0, `${tag} duration-ε 仍有内容（${Array.isArray(before) ? before.length : 0} 项）`);
    // negative time clamps to the first frame instead of throwing
    let negativeOk = false;
    try {
      const frame = direct(-1);
      negativeOk = Array.isArray(frame) && frame.length > 0;
    } catch {
      negativeOk = false;
    }
    h.check(negativeOk, `${tag} 负时间钳到首帧（不抛错且有内容）`);
  }
  // tolerant fallback: no resolveAnchor / no seed must not throw
  let tolerantOk = true;
  try {
    sample.frameAt(Math.max(0.01, sample.duration * 0.4), {});
  } catch {
    tolerantOk = false;
  }
  h.check(tolerantOk, `${tag} 宿主缺 resolveAnchor 时可降级绘制`);

  // --- determinism / jump-to-time through the real scene host ------------------------------------------------
  const probeTimes = (opts.times ?? opts.probeFracs.map((f) => f * sample.duration)).filter((t) => t < sample.duration);
  const hashes = new Map();
  for (const t of probeTimes) hashes.set(t, hostFrame(host, sample, t).hash);
  for (const t of probeTimes) h.check(hostFrame(host, sample, t).hash === hashes.get(t), `${tag} t=${fmt(t)} 同 seed 复现`);
  let reverseOk = true;
  for (const t of [...probeTimes].reverse()) if (hostFrame(host, sample, t).hash !== hashes.get(t)) reverseOk = false;
  h.check(reverseOk, `${tag} 倒序跳帧与顺序播放逐帧一致`);
  const seedChanged = probeTimes.some((t) => hostFrame(host, sample, t, { seed: (sample.defaultSeed ?? 1) + 13 }).hash !== hashes.get(t));
  h.check(seedChanged, `${tag} 换 seed 改变随机细节`);
  // Effect-only facing sensitivity: the host's actor sprites always rotate, so compare the effect trace. Both
// terms pin `facing` explicitly: `effectHash` mutates the scene's facing state, so a no-facing term would
// silently inherit the previous probe's direction and make the comparison constant.
  let facingChanged = false;
  for (const t of probeTimes) {
    const a = effectHash(host, sample, t, { facing: dirVector("s") });
    const b = effectHash(host, sample, t, { facing: DEFAULT_FACING });
    if (a !== b) facingChanged = true;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingChanged === (opts.directionSensitive !== false), `${tag} 朝向参与重建：${facingChanged ? "方向相关" : "方向无关（旋转不变）"}`);

  // --- eight directions --------------------------------------------------------------------------------------
  // The effect trace is compared, not the full host frame: the host's actor sprites always rotate with `facing`,
  // which would mask a direction-invariant effect. `directionSensitive` samples must produce >= N distinct effect
  // frames; direction-invariant ones must produce the same effect frame in every direction (rotation invariance).
  const directionHashes = new Set();
  const directionPixelCounts = [];
  let allRender = true;
  const sampleT = probeTimes[Math.floor(probeTimes.length / 2)] ?? sample.duration * 0.4;
  for (const { id: dir, facing } of EIGHT_DIRECTIONS) {
    try {
      const trace = effectTrace(host, sample, sampleT, { facing });
      if (!trace.pixels || trace.pixels === 0) allRender = false;
      directionPixelCounts.push({ dir, fills: trace.fills.length });
      directionHashes.add(trace.hash);
    } catch (error) {
      allRender = false;
      h.fail(`${tag} facing ${dir} 渲染抛错: ${error.message}`);
    }
  }
  h.check(allRender, `${tag} 八方向全部可渲染且非空（${directionPixelCounts.map((d) => d.fills).join("/")} fills）`);
  if (opts.directionSensitive) {
    h.check(directionHashes.size >= opts.minDirectionFrames, `${tag} 八方向效果帧哈希 >= ${opts.minDirectionFrames} 种不同（实得 ${directionHashes.size}）`);
  } else {
    h.check(directionHashes.size === 1, `${tag} 方向无关效果八方向效果帧一致（${directionHashes.size} 种）`);
  }

  // --- crisp integer pixels ----------------------------------------------------------------------------------
  const midFrame = host.render(sample, Math.max(0.02, sample.duration * 0.5), { seed: sample.defaultSeed ?? 1 });
  const badFills = nonIntegerFills(midFrame);
  h.check(badFills.length === 0, `${tag} 全部 fillRect 落在整数设计像素（${badFills.length} 个小数填充）`);

  // --- lifecycle: one-shot tail / loop seam ------------------------------------------------------------------
  if (sample.loop) {
    const base = sample.duration * 0.31;
    const a = effectTrace(host, sample, base).hash;
    const b = effectTrace(host, sample, base + sample.duration).hash;
    const c = effectTrace(host, sample, base + 2 * sample.duration).hash;
    h.check(a === b && b === c, `${tag} 循环跨两次周期边界接缝一致（效果绘制轨迹）`);
    loopDrivingChecks(h, host, sample);
  } else {
    const last = host.api.buildPlan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed ?? 1 });
    h.check(last.counts.effectGround + last.counts.effectWorld + last.counts.effectScreen > 0, `${tag} 结束前一帧仍有内容`);
  }

  // --- scene-host integration: plan/order/screen-layer rules -------------------------------------------------
  try {
    const plan = host.api.buildPlan(sample, Math.max(0.02, sample.duration * 0.5), { seed: sample.defaultSeed ?? 1 });
    for (const item of plan.items.all) {
      if (item.layer === "screen") {
        h.check(item.groundPoint === undefined && item.actor === undefined, `${tag} screen 项不参与地面排序`);
      }
    }
    h.check(plan.counts.ordered > 0, `${tag} 场景 plan 排序非空`);
    if (opts.screenLayer !== false) h.check(plan.screen.every((entry) => typeof entry.draw === "function"), `${tag} screen 层条目可绘制`);
  } catch (error) {
    h.fail(`${tag} 场景宿主 buildPlan 抛错: ${error.message}`);
  }

  // --- performance -------------------------------------------------------------------------------------------
  const started = performance.now();
  const perfTimes = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => Math.max(0.002, sample.duration * p));
  for (const t of perfTimes) host.render(sample, t, { seed: sample.defaultSeed ?? 1 });
  const perFrame = (performance.now() - started) / perfTimes.length;
  h.check(perFrame < 50, `${tag} 单帧渲染 ${perFrame.toFixed(1)}ms < 50ms`);
}

// ---- horizontal side-view original player smoke test ----------------------------------------------------------

/** Drive the vendored horizontal original through runtime/player.js under the DOM stub. */
export async function checkReferencePlayer(h, sample) {
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    let ref;
    try {
      ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
      await ref.ready;
    } catch (error) {
      h.fail(`[${sample.id}] 横版原版播放器创建失败: ${error.message}`);
      return;
    }
    h.check(!!ref.player && !!ref.meta, `[${sample.id}] 横版原版播放器就绪（${ref.meta && ref.meta.name}）`);
    const t = Math.min((ref.meta?.duration ?? 1) * 0.6, sample.duration * 0.6);
    ref.render(t);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width > 0 && image.height > 0, `[${sample.id}] 横版原版渲染出整帧（${fmt(t)}s）`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(t);
    const again = lastCompositedImage(canvas);
    h.check(first === (again ? hashBuffer(again.data) : 0), `[${sample.id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${sample.id}] 横版原版 dispose 释放播放器`);
  } finally {
    dom.restore();
  }
}

// ---- suite runner ---------------------------------------------------------------------------------------------

/**
 * Run a standalone G2 group suite:
 *   const h = createHarness(); ... ; await runSuite(h, startedAt);
 * Prints `ok N checks, 0 failures (Xs)` and sets the exit code on failure.
 */
export function runSuite(h, startedAt = nowMs()) {
  console.log(h.lines.join("\n"));
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok ${okCount} checks, 0 failures (${elapsed}s)`);
  }
  return { okCount, failures: h.failures.length };
}

/** Assert a value is within `eps` of an expected value. */
export const approx = (a, b, eps = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;

/** Ground world point of a frame's world item / entry (attached items fall back to the actor's feet). */
export function groundPointOf(plan, labelOrId) {
  const entry = plan.entries.find((e) => e.label === labelOrId) ?? plan.entries.find((e) => e.id === labelOrId);
  return entry && entry.groundPoint ? { ...entry.groundPoint } : null;
}

/** All effect-item ids in a plan (debug helper). */
export const idsOf = (items) => items.map((item) => item.id);

/** True if the frame contains an item id. */
export const hasItem = (items, id) => items.some((item) => item.id === id);