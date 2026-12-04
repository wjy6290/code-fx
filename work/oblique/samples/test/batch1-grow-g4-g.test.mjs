// GROW-C / G4-G acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-g.test.mjs
//
// Covers the four G4 samples of this part through the *real* gallery scene host (work/oblique/scene):
//   * muzzle-pistol  (pixelfx projectiles/muzzle-pistol):  one pistol shot — a two-frame white-cored spiky flash
//     anchored to the CURRENT hand (projected aim rotation), forward sparks, the up/back smoke curl, and a brass
//     casing with real world z that rises, falls, bounces once and settles; the upstream 1.8 s one-shot is kept;
//   * muzzle-shotgun (pixelfx projectiles/muzzle-shotgun): a wide ragged fan (forward cone spread > 0.6 rad around
//     the projected facing), ten pellet streaks inside ±0.13 rad of the aim, a heavy rolling smoke cloud, and the
//     red pump shell at 0.42 s with world z / bounce / rest; upstream 3.2 s compressed to 2.4 s (tail only);
//   * muzzle-smg     (pixelfx projectiles/muzzle-smg, 1 s loop): twelve rounds a second with the exact 1/12 s phase
//     (ms-quantised loop), every shot its own spiky flash (white core), sparks, three piling smoke wisps per shot
//     (wrap copies included, exactly like the upstream `shots()` loop), brass casings that bounce and settle inside
//     the cycle; seam bit-identical on the effect-only trace;
//   * rocket         (pixelfx projectiles/rocket, 1.2 s loop): two instances exactly half a cycle apart fill the loop,
//     fixed-time captured launch hand / target hit anchors, the body rotated to the projected flight direction (it
//     visibly pitches up then noses down), jet + shock diamonds + white-hot nozzle, world-fixed smoke trail / sparks,
//     and ignition/impact flashes masking the wrap.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 / GROW-C §7: interface, keyframes 4–7, determinism,
// jump-to-time, eight directions (non-empty, integer pixels, ≥6 distinct frames), seed sensitivity, one-shot tail
// cleanup / loop seams on the effect-only trace, negative-time normalisation, reference player under the DOM stub,
// and the per-frame performance budget (< 40 ms).

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createFakeCtx, createSceneHost, EIGHT_DIRECTIONS, hashAt, hashCalls, nonIntegerFills, paintMap, sampleTimes } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as pistol from "../fx/muzzle-pistol.mjs";
import * as shotgun from "../fx/muzzle-shotgun.mjs";
import * as smg from "../fx/muzzle-smg.mjs";
import * as rocket from "../fx/rocket.mjs";

export const title = "GROW-C G4-G: muzzle-pistol + muzzle-shotgun (one-shot) + muzzle-smg + rocket (loops)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Effect-only draw-trace hash: builds the real scene plan (so world/actor geometry uses the production projection)
 * but draws only the sample's own items. The full host frame also includes the breathing actor sprites evaluated at
 * absolute time t, which is intentionally not periodic — loop seams are compared on the effect trace only
 * (same口径 as batch1-generic.test.mjs `effectHash`).
 */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

/** Same as effectHash but also reports how many fills the sample's own items paint (non-empty check). */
function effectTrace(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { hash: hashCalls(ctx.calls), fills: fills.length, hashOnly: hashCalls(ctx.calls) };
}

function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
/** The fixed world anchor from a plan snapshot (what the scene host evaluated for that plan). */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
/** Paint the "white flash" signature: opaque pure-white design pixels inside a screen-space disc. */
function whitePixelCount(frame, center, radius, minAlpha = 0.5) {
  const map = paintMap(frame.fills);
  let count = 0;
  const cx = Math.round(center.x);
  const cy = Math.round(center.y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${cx + dx},${cy + dy}`);
      if (entry && entry.color === "#ffffff" && (entry.alpha ?? 1) > minAlpha) count += 1;
    }
  }
  return count;
}
/** World-space drift of a closed-form body over [t0, t1] (casing "settled" assertions). */
function restDrift(body, t0, t1) {
  return dist2(body.groundAt(t0), body.groundAt(t1));
}

// ---- generic delivery floor: one-shot -----------------------------------------------------------
async function checkGenericOnce(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract (one-shot)`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === false, `[${id}] loop 标记是布尔且本条为一次性 (loop=false)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 个 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug 遥测钩子`);
  h.check(Number.isFinite(sample.debug?.timeline?.duration) && Math.abs(sample.debug.timeline.duration - sample.duration) < EPS, `[${id}] debug.timeline.duration == duration`);

  // deterministic frames + jump-to-time (evaluate a late frame first, then early frames again)
  const probeTimes = [...new Set([sample.duration * 0.12, sample.duration * 0.4, sample.duration * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, hashAt(host, sample, t, { seed: sample.defaultSeed })]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty, direction-sensitive frames, crisp pixels
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.pixels) renderedAll = false;
    if (nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // every sampled frame uses whole design pixels
  let badFills = 0;
  for (const t of sampleTimes(sample.duration, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // one-shot lifecycle: content right before the end, [] at/after the duration, negative time clamps to t=0
  const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
  const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
  h.check(lastCount > 0, `[${id}] 结束前一帧仍有内容 (${lastCount} 个绘制项)`);
  const lastTrace = effectTrace(host, sample, sample.duration - 1e-3);
  h.check(lastTrace.fills > 0, `[${id}] 结束前一帧仍有实体绘制 (${lastTrace.fills} fills)`);
  const fallback = resolverFor(sample);
  h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
  h.check(sample.frameAt(sample.duration + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 0, y: 0 }, resolveAnchor: fallback })), `[${id}] NaN 时间容错`);
  h.check(effectHash(host, sample, -sample.duration * 0.25, { seed: sample.defaultSeed }) === effectHash(host, sample, 0, { seed: sample.defaultSeed }), `[${id}] 负时间夹到第 0 帧（effect-only 哈希一致）`);

  // seed sensitivity
  const seedChanged = probeTimes.some((t) => hashAt(host, sample, t, { seed: sample.defaultSeed + 13 }) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // side-view original reference player (vendor source + runtime/player.js under the DOM stub)
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
    await ref.ready;
    h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")})`);
    ref.render(Math.min(sample.duration * 0.6, ref.meta.duration * 0.6));
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width > 0 && image.height > 0, `[${id}] 横版原版渲染出整帧`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(Math.min(sample.duration * 0.6, ref.meta.duration * 0.6));
    const again = lastCompositedImage(canvas);
    h.check(first === (again ? hashBuffer(again.data) : 0), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }

  // performance: frameAt + host render well under 40ms in Node at 320x180
  const started = nowMs();
  const times = sampleTimes(sample.duration, 8);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- generic delivery floor: loop -----------------------------------------------------------------
async function checkGenericLoop(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract (loop)`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === true, `[${id}] loop 标记是布尔且本条为循环 (loop=true)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 个 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug 遥测钩子`);
  h.check(Number.isFinite(sample.debug?.timeline?.duration) && Math.abs(sample.debug.timeline.duration - sample.duration) < EPS, `[${id}] debug.timeline.duration == duration`);

  // deterministic frames + jump-to-time
  const probeTimes = [...new Set([sample.duration * 0.07, sample.duration * 0.36, sample.duration * 0.81])];
  const forward = new Map(probeTimes.map((t) => [t, hashAt(host, sample, t, { seed: sample.defaultSeed })]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty, direction-sensitive frames, crisp pixels
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, sample.duration * 0.37, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.pixels) renderedAll = false;
    if (nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // every sampled frame uses whole design pixels
  let badFills = 0;
  for (const t of sampleTimes(sample.duration, 9)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // loop seam: effect-only hash identical across two period boundaries (5 phase groups)
  const phases = [0.07, 0.23, 0.41, 0.66, 0.88];
  const seamMisses = [];
  for (const phase of phases) {
    const t = sample.duration * phase;
    const a = effectHash(host, sample, t);
    const b = effectHash(host, sample, t + sample.duration);
    const c = effectHash(host, sample, t + 2 * sample.duration);
    if (a !== b || a !== c || b !== c) seamMisses.push(phase);
  }
  h.check(seamMisses.length === 0, `[${id}] effect-only 接缝 5 组相位 hash 严格相等（t / t+D / t+2D）${seamMisses.length ? `；不匹配 ${seamMisses.join(", ")}` : ""}`);

  // any time paints content (no blank frame anywhere in the cycle)
  const emptySamples = [];
  for (let i = 0; i < 24; i += 1) {
    const t = (sample.duration * i) / 24;
    const trace = effectTrace(host, sample, t);
    if (trace.fills <= 0) emptySamples.push(t.toFixed(3));
  }
  const wrapTrace = effectTrace(host, sample, sample.duration - 1e-6);
  if (wrapTrace.fills <= 0) emptySamples.push("D-1e-6");
  const zeroTrace = effectTrace(host, sample, 0);
  if (zeroTrace.fills <= 0) emptySamples.push("0");
  h.check(emptySamples.length === 0, `[${id}] 任意相位（含 0 与 D-1e-6）都有实体绘制（空帧 ${emptySamples.join(", ") || "无"}）`);

  // negative time is normalised modulo the cycle (effect-only hash)
  let negativeOk = true;
  for (const ratio of [0.25, 0.5, 0.75]) {
    const negative = effectHash(host, sample, -sample.duration * ratio);
    const mapped = effectHash(host, sample, sample.duration * (1 - ratio));
    if (negative !== mapped) negativeOk = false;
  }
  h.check(negativeOk, `[${id}] 负时间归一（-0.25/0.5/0.75 D 的 effect-only hash == 对应正相位）`);

  // seed sensitivity
  const seedChanged = probeTimes.some((t) => hashAt(host, sample, t, { seed: sample.defaultSeed + 13 }) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // side-view original reference player (vendor source + runtime/player.js under the DOM stub)
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
    await ref.ready;
    h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")})`);
    ref.render(Math.min(sample.duration * 0.6, ref.meta.duration * 0.6));
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width > 0 && image.height > 0, `[${id}] 横版原版渲染出整帧`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(Math.min(sample.duration * 0.6, ref.meta.duration * 0.6));
    const again = lastCompositedImage(canvas);
    h.check(first === (again ? hashBuffer(again.data) : 0), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }

  // performance
  const started = nowMs();
  const times = sampleTimes(sample.duration, 10);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- muzzle-pistol: current-hand flash + world-space casing / smoke -------------------------------
function checkPistol(h, host) {
  const id = pistol.id;
  const { timeline } = pistol.debug;
  const seed = pistol.defaultSeed;
  h.section(`[${id}] acceptance: current-hand flash + world-space casing / smoke`);

  h.check(pistol.duration === 1.8 && pistol.loop === false, `[${id}] 上游 1.8s 一次性时长保留`);
  h.check(timeline.fireT === 0 && Math.abs(timeline.flashLife - 0.09) < EPS, `[${id}] 0s 开火；枪口焰窗口 ${timeline.flashLife}s（上游两帧 1/30 + 冷却）`);

  // (1) the muzzle anchor is the CURRENT hand at every frame of the flash (follows caster + facing)
  const query = resolverFor(pistol);
  let muzzleOk = true;
  let snapshotOk = true;
  const muzzleTimes = [0, 0.02, 0.05, 0.08];
  for (const t of muzzleTimes) {
    const expected = query("caster", "hand", t);
    const live = pistol.debug.muzzleAt(query, DEFAULT_FACING, t);
    if (dist3(live.muzzle, expected) > EPS) muzzleOk = false;
    const plan = host.plan(pistol, t, { seed });
    const item = itemById(plan, "pistol-muzzle");
    if (!item || dist3(item.muzzleWorld, expected) > EPS) muzzleOk = false;
    if (!item || item.actor !== "caster" || item.relativeOrder !== 1) snapshotOk = false;
  }
  h.check(muzzleOk, `[${id}] 枪口瞄准 == resolveAnchor("caster","hand",t)，对准当前手部（0/0.02/0.05/0.08s，1e-9）`);
  h.check(snapshotOk, `[${id}] 枪口绘制项为 caster +1 贴身层（覆盖角色前层）`);

  // (2) the flash only exists inside the fire window
  const flashAt = (t) => itemById(host.plan(pistol, t, { seed }), "pistol-muzzle");
  h.check(!!flashAt(0.001) && !!flashAt(0.05) && !flashAt(0.12) && !flashAt(0.4) && !flashAt(pistol.duration - 0.01), `[${id}] 枪口焰只在开火窗口 [0,${timeline.flashLife}) 内出现`);
  const heroPlan = host.plan(pistol, 0.004, { seed });
  const heroItem = itemById(heroPlan, "pistol-muzzle");
  const muzzlePx = host.api.project(heroItem.muzzleWorld);
  const heroFrame = host.render(pistol, 0.004, { seed });
  const heroWhite = whitePixelCount(heroFrame, muzzlePx, 8);
  h.check(heroWhite > 5, `[${id}] 白芯尖闪：开火首帧枪口半径 8px 内纯白像素 ${heroWhite} > 5`);
  const lateFrame = host.render(pistol, 0.4, { seed });
  h.check(whitePixelCount(lateFrame, muzzlePx, 8) === 0, `[${id}] 0.4s 后枪口区域无残留白闪`);

  // (3) casing: world z rises, falls to the floor, bounces once, settles
  const anchors = pistol.debug.castAnchors(query);
  const casing = pistol.debug.casingOf(seed, anchors, DEFAULT_FACING);
  h.check(casing.z0 > 10 && casing.zAt(casing.tg1) < 1e-2, `[${id}] 弹壳世界 z：从手部高度 ${casing.z0.toFixed(1)} 抛起后落回地面 z=0（t=${casing.tg1.toFixed(2)}s）`);
  h.check(casing.tg2 > 0 && casing.zAt(casing.tg1 + casing.tg2 * 0.5) > 1, `[${id}] 弹壳落地反弹：第一次触地后再次弹起 z=${casing.zAt(casing.tg1 + casing.tg2 * 0.5).toFixed(2)} > 1`);
  h.check(casing.zAt(casing.restT) < EPS && casing.zAt(casing.restT + 0.2) === 0 && casing.zAt(pistol.duration - 1e-3) === 0, `[${id}] 弹壳反弹后停在地面（restT=${casing.restT.toFixed(2)}s 起 z==0）`);
  h.check(casing.restT < pistol.duration - 0.5, `[${id}] 弹壳在结束前 ${(pistol.duration - 1e-3 - casing.restT).toFixed(2)}s 已停住`);
  h.check(restDrift(casing, casing.restT + 0.5, pistol.duration - 1e-3) < 0.15, `[${id}] 停住后弹壳位置不再移动（0.5s 后漂移 ${restDrift(casing, casing.restT + 0.5, pistol.duration - 1e-3).toFixed(3)} 世界单位 < 0.15）`);
  // the casing lives in world space and is thrown back along -facing
  const back = { x: casing.rest.x - anchors.muzzle.x, y: casing.rest.y - anchors.muzzle.y };
  h.check(back.x * DEFAULT_FACING.x + back.y * DEFAULT_FACING.y < 0, `[${id}] 弹壳沿 -facing 向后抛出（世界位移 ${Math.hypot(back.x, back.y).toFixed(1)} 单位）`);
  const casingPlan = host.plan(pistol, casing.restT + 0.1, { seed });
  h.check(!!itemById(casingPlan, "pistol-casing"), `[${id}] 停住后的帧仍有弹壳绘制项`);

  // (4) smoke: world z only rises, and the residual smoke lasts into the tail
  const puffs = pistol.debug.smokePuffs(seed);
  let smokeRises = true;
  for (const puff of puffs) {
    const emitter = { muzzle: anchors.muzzle, aim: DEFAULT_FACING };
    const ages = [0.2, 0.5, 0.9, 1.2].map((a) => pistol.debug.smokeAt(emitter, puff, a));
    const active = ages.filter((state) => state.active);
    for (let i = 1; i < active.length; i += 1) if (!(active[i].world.z > active[i - 1].world.z - 1e-12)) smokeRises = false;
  }
  h.check(smokeRises, `[${id}] 烟上飘：每条烟的世界 z 随年龄单调上升（${puffs.length} 条上游烟）`);
  h.check(pistol.debug.smokeStates(1.6, seed, anchors, DEFAULT_FACING).length > 0, `[${id}] 1.6s 仍有余烟（上游最后一条烟 ~1.76s）`);
  h.check(itemById(host.plan(pistol, 1.6, { seed }), "pistol-smoke") !== null, `[${id}] 1.6s 帧含 pistol-smoke 绘制项`);

  // (5) eight directions: the muzzle anchor rotates with the resolver, sparks fly along +facing
  let facingOk = true;
  let sparkOk = true;
  const sparksAt = pistol.debug.sparkAt(anchors, DEFAULT_FACING, 0.03, seed);
  if (!sparksAt.length) sparkOk = false;
  for (const spark of sparksAt) {
    const d = { x: spark.world.x - anchors.muzzle.x, y: spark.world.y - anchors.muzzle.y };
    if (!(d.x * DEFAULT_FACING.x + d.y * DEFAULT_FACING.y > 0)) sparkOk = false;
  }
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(pistol, f);
    const expected = facingQuery("caster", "hand", 0.02);
    const plan = host.plan(pistol, 0.02, { seed, facing: f });
    const item = itemById(plan, "pistol-muzzle");
    if (!item || dist3(item.muzzleWorld, expected) > EPS) facingOk = false;
    const frame = host.render(pistol, 0.02, { seed, facing: f });
    facingHashes.add(frame.hash);
    const facingAnchors = pistol.debug.castAnchors(facingQuery);
    const facingCasing = pistol.debug.casingOf(seed, facingAnchors, f);
    const fb = { x: facingCasing.rest.x - facingAnchors.muzzle.x, y: facingCasing.rest.y - facingAnchors.muzzle.y };
    if (!(fb.x * f.x + fb.y * f.y < 0)) facingOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向枪口锚点 == 该方向 resolveAnchor("caster","hand")，弹壳都朝 -facing 抛出 (1e-9)`);
  h.check(sparkOk, `[${id}] 火星沿 +facing 前抛（每颗火星世界位移与 facing 点积 > 0）`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向开火帧方向敏感 (${facingHashes.size} 个不同帧)`);
}

// ---- muzzle-shotgun: wide fan + pellet cone + heavy smoke + pump shell ---------------------------
function checkShotgun(h, host) {
  const id = shotgun.id;
  const { timeline } = shotgun.debug;
  const seed = shotgun.defaultSeed;
  h.section(`[${id}] acceptance: wide facing-aligned fan + pellet cone + pump shell`);

  h.check(shotgun.duration === 2.4 && shotgun.loop === false, `[${id}] 压缩后一次性 2.4s`);
  h.check(timeline.upstreamDuration === 3.2 && /3\.2/.test(shotgun.description), `[${id}] 上游 3.2s → 2.4s 压缩尾段已注明（description + timeline）`);
  h.check(timeline.pumpT === 0.42, `[${id}] 上游泵动拍 0.42s 保留`);

  const query = resolverFor(shotgun);
  const anchors = shotgun.debug.castAnchors(query);

  // (1) fan is anchored to the CURRENT hand and only exists in the fire window
  let muzzleOk = true;
  for (const t of [0, 0.02, 0.06]) {
    const expected = query("caster", "hand", t);
    const plan = host.plan(shotgun, t, { seed });
    const item = itemById(plan, "shotgun-fan");
    if (!item || dist3(item.muzzleWorld, expected) > EPS) muzzleOk = false;
  }
  h.check(muzzleOk, `[${id}] 扇焰锚定当前手部 resolveAnchor("caster","hand",t)（0/0.02/0.06s，1e-9）`);
  const fanAt = (t) => itemById(host.plan(shotgun, t, { seed }), "shotgun-fan");
  h.check(!!fanAt(0.001) && !!fanAt(0.05) && !!fanAt(0.09) && !fanAt(0.2) && !fanAt(0.5), `[${id}] 扇焰只在开火窗口 [0,${timeline.flashLife}) 内出现`);

  // (2) the fan is a WIDE cone aligned with the projected facing, for all eight directions
  let axisOk = true;
  let spreadOk = true;
  let coneOk = true;
  const fanDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const expectedAxis = Math.atan2(f.y * 0.55, f.x);
    const fan = shotgun.debug.fanAt(host.api.project, f, anchors.muzzle, 1, seed);
    if (Math.abs(fan.axis - expectedAxis) > 1e-9) axisOk = false;
    if (!(fan.forwardSpread > 0.6 && fan.forwardSpread < 2.0)) spreadOk = false;
    for (const a of fan.forwardAngles) if (Math.abs(a) > 0.7) coneOk = false;
    // the projected lobe direction must sit inside ±0.7 rad of the projected facing
    for (const screenAngle of fan.forwardAngles.map((a) => fan.axis + a)) {
      const delta = Math.atan2(Math.sin(screenAngle - expectedAxis), Math.cos(screenAngle - expectedAxis));
      if (Math.abs(delta) > 0.7) coneOk = false;
    }
    fanDetails.push(`${direction.id}=${fan.forwardSpread.toFixed(2)}`);
  }
  h.check(axisOk, `[${id}] 八方向扇形轴线 == 投影 facing 方向 atan2(fy*0.55, fx) (1e-9)`);
  h.check(spreadOk, `[${id}] 前向扇形张角 > 0.6 rad（八方向 ${fanDetails.join(", ")}）`);
  h.check(coneOk, `[${id}] 所有前向火舌都落在 facing 轴 ±0.7 rad 内（扇形沿 facing 张开）`);
  const fanFramePlan = host.plan(shotgun, 0.004, { seed });
  const fanItem = itemById(fanFramePlan, "shotgun-fan");
  const fanPx = host.api.project(fanItem.muzzleWorld);
  const fanHero = host.render(shotgun, 0.004, { seed });
  const fanWhite = whitePixelCount(fanHero, fanPx, 9);
  h.check(fanWhite > 8, `[${id}] 扇焰白热芯：开火首帧枪口半径 9px 内纯白像素 ${fanWhite} > 8`);

  // (3) pellets: ten streaks inside ±0.13 rad of the aim, flying forward and cooling
  const pellets = shotgun.debug.pelletSpecs(seed);
  h.check(pellets.length === 10, `[${id}] 10 道弹丸流线（上游 pellets）`);
  let pelletConeOk = pellets.every((pellet) => Math.abs(pellet.a) <= 0.13 + 1e-12);
  let pelletForwardOk = true;
  let pelletStreakOk = true;
  for (const spec of pellets) {
    const early = shotgun.debug.pelletAt(spec, anchors, DEFAULT_FACING, 0.02);
    const late = shotgun.debug.pelletAt(spec, anchors, DEFAULT_FACING, 0.18);
    if (!early || !late) {
      pelletForwardOk = false;
      continue;
    }
    if (!(late.dist > early.dist + 20)) pelletForwardOk = false;
    const groundDir = { x: late.head.x - anchors.muzzle.x, y: late.head.y - anchors.muzzle.y };
    const len = Math.hypot(groundDir.x, groundDir.y) || 1;
    const dot = (groundDir.x * DEFAULT_FACING.x + groundDir.y * DEFAULT_FACING.y) / len;
    if (!(dot > 0.985)) pelletConeOk = false;
    const tailGap = Math.hypot(late.head.x - late.tail.x, late.head.y - late.tail.y);
    if (!(tailGap > 10)) pelletStreakOk = false;
  }
  h.check(pelletConeOk, `[${id}] 弹丸都在 facing 轴 ±0.13 rad 的锥内（世界方向夹角）`);
  h.check(pelletForwardOk && pelletStreakOk, `[${id}] 弹丸沿 facing 前进（0.18s 距离增加 > 20）且带 >10 世界单位的流线尾迹`);
  h.check(shotgun.debug.pelletAt(pellets[0], anchors, DEFAULT_FACING, timeline.pelletLife + 0.01) === null, `[${id}] 弹丸窗口外（>${timeline.pelletLife}s）不再绘制`);

  // (4) pump shell: appears exactly on the 0.42s pump, world z fall + bounce + rest before the end
  const shell = shotgun.debug.shellOf(seed, anchors, DEFAULT_FACING);
  h.check(Math.abs(shell.spawnT - 0.42) < EPS && !itemById(host.plan(shotgun, 0.4, { seed }), "shotgun-shell") && !!itemById(host.plan(shotgun, 0.43, { seed }), "shotgun-shell"), `[${id}] 泵动弹壳在 0.42s 精确出现（0.40s 无、0.43s 有）`);
  h.check(shell.z0 > 10 && shell.zAt(shell.tg1) < 1e-2 && shell.zAt(shell.tg1 + shell.tg2 * 0.5) > 1, `[${id}] 弹壳世界 z 抛起 → 落地（${shell.tg1.toFixed(2)}s）→ 反弹 z=${shell.zAt(shell.tg1 + shell.tg2 * 0.5).toFixed(2)}`);
  h.check(shell.restT < shotgun.duration - 0.5 && shell.zAt(shell.restT + 0.1) === 0 && shell.zAt(shotgun.duration - 1e-3 - shell.spawnT) === 0, `[${id}] 弹壳在 ${shell.restT.toFixed(2)}s 停稳并保持到结束前（z==0）`);
  h.check(restDrift(shell, shell.restT + 0.5, shotgun.duration - 1e-3) < 0.2, `[${id}] 停稳后弹壳不再移动（漂移 ${restDrift(shell, shell.restT + 0.5, shotgun.duration - 1e-3).toFixed(3)} < 0.2）`);

  // (5) heavy rolling smoke: big radii, many puffs, gone before the compressed end
  const smokeMid = shotgun.debug.smokeStates(0.9, seed, anchors, DEFAULT_FACING);
  const maxRadius = smokeMid.length ? Math.max(...smokeMid.map((entry) => entry.state.r)) : 0;
  h.check(smokeMid.length >= 20 && maxRadius >= 8, `[${id}] 厚重滚烟：0.9s 有 ${smokeMid.length} 团烟、最大半径 ${maxRadius.toFixed(1)}px（≥8）`);
  const smokeEarly = shotgun.debug.smokeStates(0.06, seed, anchors, DEFAULT_FACING);
  h.check(smokeEarly.length >= 20, `[${id}] 开火瞬间就是一团浓烟（${smokeEarly.length} 团）`);
  h.check(shotgun.debug.smokeStates(2.36, seed, anchors, DEFAULT_FACING).length === 0, `[${id}] 压缩尾段：烟在 2.36s 前干净收尾`);
  const smokePlan = host.plan(shotgun, 1.2, { seed });
  const smokeItem = itemById(smokePlan, "shotgun-smoke");
  h.check(!!smokeItem, `[${id}] 1.2s 烟层仍在（滚烟阶段）`);

  // (6) eight directions: pump shell is thrown backwards along -facing; frames are direction-sensitive
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(shotgun, f);
    const facingAnchors = shotgun.debug.castAnchors(facingQuery);
    const facingShell = shotgun.debug.shellOf(seed, facingAnchors, f);
    const back = { x: facingShell.rest.x - facingAnchors.muzzle.x, y: facingShell.rest.y - facingAnchors.muzzle.y };
    if (!(back.x * f.x + back.y * f.y < 0)) facingOk = false;
    const fan = shotgun.debug.fanAt(host.api.project, f, facingAnchors.muzzle, 1, seed);
    if (Math.abs(fan.axis - Math.atan2(f.y * 0.55, f.x)) > 1e-9) facingOk = false;
    const frame = host.render(shotgun, 0.02, { seed, facing: f });
    facingHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向：扇焰轴随 facing 旋转、泵动弹壳朝 -facing 抛出`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向开火帧方向敏感 (${facingHashes.size} 个不同帧)`);
}

// ---- muzzle-smg: 12 rounds/s loop, exact phase, always-seamless -----------------------------------
function checkSmg(h, host) {
  const id = smg.id;
  const { timeline } = smg.debug;
  const seed = smg.defaultSeed;
  h.section(`[${id}] acceptance: 12 rounds/s loop with exact 1/12 s phase`);

  h.check(smg.duration === 1.0 && smg.loop === true, `[${id}] 上游 1.0s 循环保留`);
  h.check(timeline.shots === 12 && timeline.shotsPerSecond === 12, `[${id}] 12 发/秒（SHOTS=12）`);
  h.check(timeline.shotPeriod === 1 / 12, `[${id}] 发周期 == duration/12 == 1/12 s（精确相等）`);
  const fireTimes = Array.from({ length: 12 }, (_, s) => smg.debug.fireTimeOf(s));
  h.check(fireTimes.every((t, i) => Math.abs(t - i / 12) < 1e-15), `[${id}] 发火时刻严格为 s/12 s（0 .. 11/12）`);
  h.check(fireTimes.every((t, i) => i === 0 || Math.abs(t - fireTimes[i - 1] - 1 / 12) < 1e-12), `[${id}] 相邻两发间隔严格 1/12 s（无缝、无抖动）`);

  // (1) the shot phases are exact and wrap modulo the cycle
  const query = resolverFor(smg);
  let phaseOk = true;
  let wrapOk = true;
  for (const t of [0, 0.013, 0.21, 0.37, 0.5, 0.66, 0.83, 0.999]) {
    const shots = smg.debug.shotsAt(t);
    if (shots.length !== 12) phaseOk = false;
    for (const slot of shots) {
      const expectedAge = ((t - slot.fireT) % 1 + 1) % 1;
      if (Math.abs(slot.age - expectedAge) > 1e-12) phaseOk = false;
      if (!(slot.age >= 0 && slot.age < 1)) phaseOk = false;
      // exactly one shot fired within the last 1/12 s at any moment
    }
    const youngest = Math.min(...shots.map((slot) => slot.age));
    if (!(youngest < 1 / 12 + 1e-12)) phaseOk = false;
    const wrapShots = smg.debug.shotsAt(t + 1);
    if (wrapShots.some((slot, i) => slot.age !== shots[i].age || slot.fireT !== shots[i].fireT)) wrapOk = false;
  }
  h.check(phaseOk, `[${id}] 任意时刻 12 发相位严格 = ((t - s/12) mod 1)，总有一发在最近 1/12s 内出膛（1e-12）`);
  h.check(wrapOk, `[${id}] 发相位跨周期严格一致：shotsAt(t) 与 shotsAt(t+1s) 每个年龄逐位相等`);

  // (2) per-shot flash: white-cored hero frame, every shot a different shape, current-hand anchor
  const shapes = new Set();
  let whiteOk = true;
  let coolOk = true;
  for (let s = 0; s < 12; s += 1) {
    const hero = smg.debug.flashPixelsFor(s, seed, 1);
    const cool = smg.debug.flashPixelsFor(s, seed, 2);
    shapes.add(hero.map((pixel) => `${pixel[0]},${pixel[1]},${pixel[2]}`).join("|"));
    if (!hero.some((pixel) => pixel[2] === "#ffffff")) whiteOk = false;
    if (!(cool.length < hero.length)) coolOk = false;
  }
  h.check(shapes.size === 12, `[${id}] 每发尖闪形状都不同（12 个不同 flash 像素集）`);
  h.check(whiteOk && coolOk, `[${id}] 每发白芯闪：hero 帧含纯白像素、冷却帧更小`);
  let flashMuzzleOk = true;
  const anchors = smg.debug.shotAnchors(query, DEFAULT_FACING);
  for (const t of [0.001, 0.0835, 0.417, 0.751]) {
    const expected = query("caster", "hand", smg.debug.loopTime(t).time);
    const plan = host.plan(smg, t, { seed });
    const item = itemById(plan, "smg-muzzle-flash");
    if (item && dist3(item.muzzleWorld, expected) > EPS) flashMuzzleOk = false;
    if (!item) flashMuzzleOk = false;
  }
  h.check(flashMuzzleOk, `[${id}] 每发枪口焰都锚定当前手部 resolveAnchor("caster","hand",t)（1e-9）`);
  const flashPlan = host.plan(smg, 0.001, { seed });
  const flashItem = itemById(flashPlan, "smg-muzzle-flash");
  const flashPx = host.api.project(flashItem.muzzleWorld);
  const flashFrame = host.render(smg, 0.001, { seed });
  h.check(whitePixelCount(flashFrame, flashPx, 7) > 3, `[${id}] 开火首帧枪口白芯像素 ${whitePixelCount(flashFrame, flashPx, 7)} > 3`);
  h.check(!itemById(host.plan(smg, 0.07, { seed }), "smg-muzzle-flash"), `[${id}] 发间空档（0.07s）没有枪口焰绘制项`);

  // (3) casings: every slot falls, bounces and settles INSIDE the 1 s cycle
  let casingOk = true;
  let casingBounceOk = true;
  let casingDriftOk = true;
  const casingDetails = [];
  for (let s = 0; s < 12; s += 1) {
    const casing = smg.debug.casingOf(s, seed, anchors, DEFAULT_FACING);
    if (!(casing.tg1 > 0.2 && casing.tg1 < 0.7)) casingOk = false;
    if (!(casing.zAt(casing.tg1) < EPS)) casingOk = false;
    if (!(casing.zAt(casing.tg1 + casing.tg2 * 0.5) > 1)) casingBounceOk = false;
    if (!(casing.restT < smg.duration - 0.1)) casingOk = false;
    if (!(casing.zAt(casing.restT + 0.05) === 0 && casing.zAt(0.999) === 0)) casingOk = false;
    const drift = restDrift(casing, casing.restT + 0.05, 0.999);
    if (!(drift < 0.6)) casingDriftOk = false;
    casingDetails.push(`${s}:${casing.restT.toFixed(2)}s/${drift.toFixed(2)}`);
  }
  h.check(casingOk, `[${id}] 12 个弹壳都在周期内落地并停住（restT < 1s，z 归零）`);
  h.check(casingBounceOk, `[${id}] 12 个弹壳都有落地反弹（第一次触地后 z>1）`);
  h.check(casingDriftOk, `[${id}] 停住后弹壳位移衰减到 <0.6 世界单位（${casingDetails.slice(0, 3).join(", ")} …）`);

  // (4) smoke wisps pile up and never leave a blank frame; casings are always visible too
  let smokeOk = true;
  const counts = [];
  for (let i = 0; i < 12; i += 1) {
    const t = (i / 12) * smg.duration;
    const wisps = smg.debug.smokeStates(t, seed, anchors, DEFAULT_FACING);
    counts.push(wisps.length);
    if (wisps.length < 20) smokeOk = false;
  }
  h.check(smokeOk, `[${id}] 烟缕堆积：任意相位至少 20 条活烟（实测 ${Math.min(...counts)}–${Math.max(...counts)} 条）`);
  let casingsAlways = true;
  for (const t of [0, 0.25, 0.5, 0.75, 0.999]) {
    if (smg.debug.casingsAt(t, seed, anchors, DEFAULT_FACING).length !== 12) casingsAlways = false;
  }
  h.check(casingsAlways, `[${id}] 任意相位都有 12 个弹壳在飞/在地（接缝无空白）`);

  // (5) seam: the wrap frame still paints and the loop hash matches (generic covers the 5 phase groups)
  const beforeWrap = effectTrace(host, smg, smg.duration - 1e-6);
  const atZero = effectTrace(host, smg, 0);
  h.check(beforeWrap.fills > 0 && atZero.fills > 0, `[${id}] 接缝两侧（0 与 1s-ε）都非空（${atZero.fills}/${beforeWrap.fills} fills）`);
  h.check(effectHash(host, smg, 0) === effectHash(host, smg, 1) && effectHash(host, smg, 0) === effectHash(host, smg, 2), `[${id}] 1s 周期接缝 effect-only hash 逐位相等`);

  // (6) eight directions: the flash follows the rotated hand and frames are direction-sensitive
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(smg, f);
    const plan = host.plan(smg, 0.001, { seed, facing: f });
    const item = itemById(plan, "smg-muzzle-flash");
    const expected = facingQuery("caster", "hand", smg.debug.loopTime(0.001).time);
    if (!item || dist3(item.muzzleWorld, expected) > EPS) facingOk = false;
    facingHashes.add(host.render(smg, 0.001, { seed, facing: f }).hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向枪口焰锚点 == 该方向 resolveAnchor("caster","hand") (1e-9)`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向开火帧方向敏感 (${facingHashes.size} 个不同帧)`);
}

// ---- rocket: two-instance flight loop -------------------------------------------------------------
function checkRocket(h, host) {
  const id = rocket.id;
  const { timeline } = rocket.debug;
  const seed = rocket.defaultSeed;
  h.section(`[${id}] acceptance: N=2 staggered flight loop, projected heading, jet + trail`);

  h.check(rocket.duration === 1.2 && rocket.loop === true, `[${id}] 上游 1.2s 循环保留`);
  h.check(timeline.instances === 2 && timeline.phaseStep === 0.5, `[${id}] N=2 错相实例，相位步长 1/2 周期`);

  const query = resolverFor(rocket);
  const anchors = rocket.debug.captureAnchors(query);
  h.check(dist3(anchors.launch, query("caster", "hand", 0)) < EPS, `[${id}] launch == resolveAnchor("caster","hand",0)（固定时刻捕获，1e-9）`);
  h.check(dist3(anchors.hit, query("target", "hit", rocket.duration)) < EPS, `[${id}] hit == resolveAnchor("target","hit",duration)（固定时刻捕获，1e-9）`);

  // (1) instance phase: exactly half a cycle apart, periodic modulo duration, analytic
  let phaseOk = true;
  let analyticOk = true;
  let periodicOk = true;
  for (const t of [0, 0.05, 0.31, 0.6, 0.77, 0.98, 1.19]) {
    const instances = rocket.debug.instancesAt(t, { anchors, facing: DEFAULT_FACING });
    if (instances.length !== 2) phaseOk = false;
    const gap = (((instances[1].local - instances[0].local) % 1.2) + 1.2) % 1.2;
    if (Math.abs(gap - 0.6) > 1e-12) phaseOk = false;
    const { phase } = rocket.debug.phaseAt(t);
    for (const instance of instances) {
      const expected = ((phase + instance.k / 2) % 1) * rocket.duration;
      if (Math.abs(instance.local - expected) > 1e-12) analyticOk = false;
    }
    const later = rocket.debug.instancesAt(t + rocket.duration, { anchors, facing: DEFAULT_FACING });
    if (later.some((instance, i) => instance.local !== instances[i].local || instance.localMs !== instances[i].localMs)) periodicOk = false;
    if (rocket.debug.phaseAt(t + rocket.duration).phase !== rocket.debug.phaseAt(t).phase) periodicOk = false;
  }
  h.check(phaseOk, `[${id}] 实例相位严格错开半周期（local1 - local0 == 0.6s，1e-12）`);
  h.check(analyticOk, `[${id}] local == ((phase + k/N) mod 1) × duration（解析式逐实例相等）`);
  h.check(periodicOk, `[${id}] 相位严格模周期：instancesAt(t+D) 的 local/localMs 与 t 逐位相等，phaseAt 相等`);

  // (2) body heading == projected flight direction, and it visibly pitches over the arc
  let headingOk = true;
  let headingMismatch = 0;
  for (const t of [0.07, 0.33, 0.61, 0.88]) {
    const instances = rocket.debug.instancesAt(t, { anchors, facing: DEFAULT_FACING, project: host.api.project });
    const plan = host.plan(rocket, t, { seed });
    for (const instance of instances) {
      const expected = rocket.debug.headingAt(host.api.project, anchors, instance.progress);
      if (Math.abs(instance.heading - expected) > EPS) headingMismatch += 1;
      const item = itemById(plan, `rocket-body-${instance.k}`);
      if (!item || Math.abs(item.heading - expected) > EPS || item.progress !== instance.progress) headingMismatch += 1;
      // manual screen derivative: the projected direction of the path at the instance
      const p0 = Math.max(0, instance.progress - 0.012);
      const p1 = Math.min(1, instance.progress + 0.012);
      const a = host.api.project(rocket.debug.pathAt(anchors, p0));
      const b = host.api.project(rocket.debug.pathAt(anchors, p1));
      const manual = Math.atan2(b.y - a.y, b.x - a.x);
      if (Math.abs(manual - expected) > EPS) headingOk = false;
    }
  }
  h.check(headingOk && headingMismatch === 0, `[${id}] 本体朝向 == 投影飞行方向（由投影路径导数重算，1e-9；逐实例帧内一致）`);
  const headingStart = rocket.debug.headingAt(host.api.project, anchors, 0.02);
  const headingEnd = rocket.debug.headingAt(host.api.project, anchors, 0.98);
  h.check(headingEnd - headingStart > 0.2 && headingStart < 0, `[${id}] 飞行弧让本体先仰后俯：首 ${headingStart.toFixed(2)}rad → 末 ${headingEnd.toFixed(2)}rad（Δ=${(headingEnd - headingStart).toFixed(2)} > 0.2）`);
  let facingHeadingOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(rocket, f);
    const facingAnchors = rocket.debug.captureAnchors(facingQuery);
    const instances = rocket.debug.instancesAt(0.33, { anchors: facingAnchors, facing: f, project: host.api.project });
    for (const instance of instances) {
      const expected = rocket.debug.headingAt(host.api.project, facingAnchors, instance.progress);
      if (Math.abs(instance.heading - expected) > EPS) facingHeadingOk = false;
      const plan = host.plan(rocket, 0.33, { seed, facing: f });
      const item = itemById(plan, `rocket-body-${instance.k}`);
      if (!item || Math.abs(item.heading - expected) > EPS) facingHeadingOk = false;
    }
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingHeadingOk, `[${id}] 八方向本体朝向都等于该方向投影飞行方向 (1e-9)`);

  // (3) jet: shock diamonds, flickering length, white-hot nozzle pixel present in the frame
  const jet = rocket.debug.jetAt(0.5, seed);
  h.check(jet.diamonds.length >= 3, `[${id}] 激波菱形链 ≥3 个（实测 ${jet.diamonds.length} 个，间距 ${jet.diamonds.map((d) => d.d.toFixed(1)).join("/")}）`);
  h.check(jet.length > 10 && jet.length < 19, `[${id}] 喷焰长度 ${jet.length.toFixed(1)}px 落在 [10,19]`);
  h.check(jet.diamonds.every((diamond, i) => i === 0 || diamond.d > jet.diamonds[i - 1].d), `[${id}] 激波菱形沿喷焰向后依次排开（间距递增）`);
  h.check(jet.nozzle.x === rocket.debug.nozzleX && jet.nozzle.white, `[${id}] 白热喷口位于喷口 bell 出口 x=${jet.nozzle.x}`);
  const nozzleWhite = jet.pixels.filter((pixel) => pixel[2] === "#ffffff" && pixel[0] > rocket.debug.nozzleX - 3 && pixel[0] <= rocket.debug.nozzleX + 1).length;
  h.check(nozzleWhite >= 2 && jet.pixels.some((pixel) => pixel[2] === "#ffffff"), `[${id}] 喷口 3px 内纯白喷口像素 ${nozzleWhite} ≥2`);
  const jetFlicker = new Set([0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map((local) => rocket.debug.jetAt(local, seed).length.toFixed(3)));
  h.check(jetFlicker.size >= 3, `[${id}] 喷焰逐帧闪烁：6 个 local 得到 ${jetFlicker.size} 种不同长度`);
  h.check(rocket.debug.jetAt(0.5, seed).length === rocket.debug.jetAt(1.7, seed).length, `[${id}] 喷焰闪烁对周期确定（local 与 local+1.2 长度相等）`);
  const bodyPlan = host.plan(rocket, 0.3, { seed });
  const body0 = itemById(bodyPlan, "rocket-body-0");
  const body0Px = host.api.project(body0.modelWorld);
  const bodyHeading = rocket.debug.headingAt(host.api.project, anchors, body0.progress);
  const nozzlePx = { x: body0Px.x + Math.cos(bodyHeading) * rocket.debug.nozzleX, y: body0Px.y + Math.sin(bodyHeading) * rocket.debug.nozzleX };
  const bodyFrame = host.render(rocket, 0.3, { seed });
  h.check(whitePixelCount(bodyFrame, nozzlePx, 4) > 0, `[${id}] 帧内喷口位置有白热像素（半径 4px 内 ${whitePixelCount(bodyFrame, nozzlePx, 4)} 个纯白）`);

  // (4) world-fixed exhaust: smoke hangs along the whole path, trail is exactly periodic
  let trailOk = true;
  const smokeCounts = [];
  for (let i = 0; i < 10; i += 1) {
    const t = (i / 10) * rocket.duration;
    const trail = rocket.debug.trailAt(anchors, t, seed);
    const smoke = trail.filter((part) => part.smoke).length;
    smokeCounts.push(smoke);
    if (trail.length !== timeline.trailSlots || smoke < 18) trailOk = false;
  }
  h.check(trailOk, `[${id}] 浓烟拖尾铺满整条飞行路径（26 个世界固定槽位，任意相位 ≥18 团烟，实测 ${Math.min(...smokeCounts)}–${Math.max(...smokeCounts)}）`);
  const trailA = JSON.stringify(rocket.debug.trailAt(anchors, 0.37, seed));
  const trailB = JSON.stringify(rocket.debug.trailAt(anchors, 0.37 + rocket.duration, seed));
  h.check(trailA === trailB, `[${id}] 拖尾世界坐标严格周期：trailAt(t+D) 与 trailAt(t) 逐位相同`);
  const trailEarly = rocket.debug.trailAt(anchors, 0.37, seed);
  const mid = trailEarly[Math.floor(trailEarly.length / 2)];
  h.check(mid.smoke && mid.smokeWorld !== undefined && mid.age < timeline.smokeLife, `[${id}] 拖尾粒子固定在世界坐标（smokeWorld 只依赖路径分数与年龄）`);
  const trailAfter = rocket.debug.trailAt(anchors, 0.37 + 0.05, seed);
  let anchorsStable = true;
  for (let i = 0; i < trailEarly.length; i += 1) if (dist3(trailEarly[i].anchor, trailAfter[i].anchor) > EPS) anchorsStable = false;
  h.check(anchorsStable, `[${id}] 后一帧已喷出的烟锚点不移动（shed anchor 逐点相等，1e-9）`);

  // (5) ignition / impact flashes mask the wrap; both exist at their windows and not mid-flight
  const planAt = (t) => host.plan(rocket, t, { seed });
  const spawnPlan = planAt(0.03);
  const impactPlan = planAt(1.15);
  const midPlan = planAt(0.2); // locals 0.2 / 0.8: both comfortably inside the flight, no seam flash
  h.check(!!itemById(spawnPlan, "rocket-launch-flash"), `[${id}] local≈0 时有发射闪光（出生掩盖）`);
  h.check(!!itemById(impactPlan, "rocket-impact-flash") && !!itemById(midPlan, "rocket-body-0"), `[${id}] local≈D 时有命中闪光，且中段飞行始终有一个实例在绘制`);
  h.check(!itemById(midPlan, "rocket-launch-flash") && !itemById(midPlan, "rocket-impact-flash"), `[${id}] 中段（locals 0.2/0.8）没有闪光（只在接缝两端掩盖）`);
  const impactItem = itemById(impactPlan, "rocket-impact-flash");
  h.check(dist3(impactItem.hitWorld, anchors.hit) < EPS, `[${id}] 命中闪光 hitWorld == 固定捕获的 target.hit@D (1e-9)`);
  const impactPx = host.api.project(anchors.hit);
  const impactFrame = host.render(rocket, 1.104, { seed });
  const impactWhite = whitePixelCount(impactFrame, impactPx, 10);
  h.check(impactWhite > 20, `[${id}] 命中帧受击点半径 10px 内有 ${impactWhite} 个纯白像素（爆点闪白）`);
  const spawnItem = itemById(spawnPlan, "rocket-launch-flash");
  h.check(spawnItem && spawnItem.actor === "caster" && spawnItem.relativeOrder === 1, `[${id}] 发射闪光为 caster +1 贴身层`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  await checkGenericOnce(h, host, pistol);
  await checkGenericOnce(h, host, shotgun);
  await checkGenericLoop(h, host, smg);
  await checkGenericLoop(h, host, rocket);
  checkPistol(h, host);
  checkShotgun(h, host);
  checkSmg(h, host);
  checkRocket(h, host);
  return h;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const h = createHarness();
  const startedAt = nowMs();
  try {
    await run(h);
  } catch (error) {
    h.fail(`suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}