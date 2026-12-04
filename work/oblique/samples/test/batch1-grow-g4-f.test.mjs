// GROW-C / G4-F acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-f.test.mjs
//
// Covers the four G4 projectile samples of this part through the *real* gallery scene host (work/oblique/scene):
//   * cannonball    (pixelfx projectiles/cannonball):    one-shot, upstream 3.8 s compressed to 2.8 s. The muzzle
//     flash/fire tongue + gunsmoke leave the captured hand at t=0, the iron ball flies a world lerp with its own
//     gravity z arc (z rises, peaks and falls) onto the captured impact point at the fixed 0.85 s beat, the smoke
//     trail stays at the world points it was shed at (jump-safe), the impact dust/shock ring/scorch sit on the
//     target feet and the tail keeps painting until the last frame;
//   * flare         (pixelfx projectiles/flare):        one-shot, upstream 5.0 s compressed to 3.2 s. The flare
//     rises from the captured hand with a strictly monotonic world z until the 0.85 s burst, at which the
//     `flare-rocket` item is replaced by `flare-star` (plus a burst flash); the hanging star sinks slowly, drips
//     gravity sparks, its smoke is lit red and cools, the tail survives to duration - 1 ms and clears at duration;
//   * magic-missile (pixelfx projectiles/magic-missile): one-shot 1.9 s unchanged. The charge follows the *current*
//     hand (a walking caster moves it), the flight is an eased chord + weave that leaves the captured hand at 0.2 s
//     and lands exactly on target.hit@0.82 s (path stays between the two captures), the twisting ribbon is frozen at
//     its emission times, and the star burst is centred on the captured hit point (eight-direction chest-pixel
//     alignment included);
//   * plasma-shot   (pixelfx projectiles/plasma-shot):  loop, upstream 0.8 s cycle unchanged. Three staggered
//     instances (whole-ms offsets 0/267/533) are derived by strict modulo of the millisecond-quantised loop time,
//     so the seam is bit-exact; at least one instance is always flying (no empty frame / no seam hole); the local
//     sprite is rotated to the projected flight direction (< 20 degrees), and the churning core / corona / cooling
//     tail droplets are all periodic.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 for both the one-shot and the loop flavour, and the
// real-character-pixels vs fixed-time hit-anchor check (eight directions) for the two impact samples.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import {
  createFakeCtx,
  createSceneHost,
  EIGHT_DIRECTIONS,
  hashAt,
  hashCalls,
  nonIntegerFills,
  paintMap,
  sampleTimes,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import {
  CHARACTER_PALETTES,
  createActorRegistry,
  recordCharacterPixels,
  resolveAnchor as resolveSceneAnchor,
} from "../../scene/index.mjs";
import * as cannon from "../fx/cannonball.mjs";
import * as flare from "../fx/flare.mjs";
import * as magic from "../fx/magic-missile.mjs";
import * as plasma from "../fx/plasma-shot.mjs";

export const title =
  "GROW-C G4-F: cannonball (compressed 3.8->2.8, gravity arc) + flare (compressed 5.0->3.2, rise/burst/star) + magic-missile (charge/flight/burst 1.9) + plasma-shot (0.8 loop, staggered instances)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const lerpN = (a, b, t) => a + (b - a) * t;

/** The fixed world anchor from a plan snapshot: resolveAnchor as the scene host evaluated it for that plan. */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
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
/** Number of fills the host draws for the effect alone: a frame at `duration` is the bare background + actors. */
function backgroundFills(host, sample) {
  return host.render(sample, sample.duration, { seed: sample.defaultSeed }).fills.length;
}
/**
 * Effect-only draw-trace hash: builds the real scene plan but draws only the sample's own items. The full host frame
 * also includes the breathing actor sprites evaluated at absolute time t, which is intentionally not periodic.
 */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}
/** Effect-only fill count (a loop frame must never be empty). */
function effectFills(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect").length;
}
/** The number of effect draw items in a plan. */
function effectItemCount(plan) {
  return plan.counts.effectGround + plan.counts.effectWorld + plan.counts.effectScreen;
}

// ---- real target pixels vs the fixed-time hit anchor (eight directions) --------------------------
function checkTargetPixelAlignment(h, host, sample, hitT, label) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  let missingChest = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", hitT, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sample, hitT, { seed: sample.defaultSeed, facing });
    let best = Infinity;
    for (const fill of frame.fills) {
      if (fill.color !== CHARACTER_PALETTES.target.chest) continue;
      const d = Math.hypot(fill.x + fill.w / 2 - hitPx.x, fill.y + fill.h / 2 - hitPx.y);
      if (d < best) best = d;
    }
    if (!Number.isFinite(best)) {
      best = 999;
      missingChest += 1;
    }
    if (best > worst) {
      worst = best;
      worstDir = direction.id;
    }
    const snapshot = recordCharacterPixels({ actorId: "target", facing: { x: 1, y: 0 }, sceneFacing: facing, time: hitT, registry });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel || Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 2.5, `[${id}] ${label}：八方向真实目标胸口像素 vs resolveAnchor(target,hit,${hitT}s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤2.5px）`);
  h.check(snapshotOk, `[${id}] ${label}：characterPixels 胸口快照与同一帧命中挂点一致（≤2.5px）`);
  h.check(missingChest === 0, `[${id}] ${label}：八方向命中帧都能找到 target.chest 真实像素 (${8 - missingChest}/8)`);
}

// ---- reference player (side-view original) ------------------------------------------------------
async function checkReferencePlayer(h, sample) {
  const id = sample.id;
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
    await ref.ready;
    h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")})`);
    const seekT = Math.min(sample.duration * 0.6, ref.meta.duration * 0.6);
    ref.render(seekT);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width > 0 && image.height > 0, `[${id}] 横版原版渲染出整帧`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(seekT);
    const again = lastCompositedImage(canvas);
    h.check(first === (again ? hashBuffer(again.data) : 0), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }
}

// ---- generic delivery floor: one-shot (BATCH1-CONTRACT.md §10) ---------------------------------
async function checkGenericOnce(h, host, sample, options = {}) {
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
  h.check(
    Number.isFinite(sample.debug?.timeline?.duration) && Math.abs(sample.debug.timeline.duration - sample.duration) < EPS,
    `[${id}] debug.timeline.duration == module.duration (${sample.debug?.timeline?.duration})`,
  );

  // deterministic frames + jump-to-time (evaluate a late frame first, then early frames again)
  const probeTimes = [...new Set([sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, hashAt(host, sample, t, { seed: sample.defaultSeed })]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty, direction-sensitive frames, crisp pixels
  const facingTime = options.facingTime ?? Math.min(sample.duration * 0.5, 0.4);
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, facingTime, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.fills.some((call) => call.op === "fillRect")) renderedAll = false;
    if (nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向 @${facingTime.toFixed(2)}s 都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // every sampled frame uses whole design pixels
  let badFills = 0;
  for (const t of sampleTimes(sample.duration, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // one-shot lifecycle: content right before the end, [] at/after the duration
  const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
  h.check(effectItemCount(lastPlan) > 0, `[${id}] duration-1e-3 仍有绘制项 (${effectItemCount(lastPlan)} 个)`);
  const fallback = resolverFor(sample);
  h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
  h.check(sample.frameAt(sample.duration + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 0, y: 0 }, resolveAnchor: fallback })), `[${id}] NaN 时间容错`);

  // seed sensitivity (the batch gate requires seeded noise to reach the frame)
  const seedChanged = probeTimes.some((t) => hashAt(host, sample, t, { seed: sample.defaultSeed + 13 }) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // side-view original reference player (vendor source + runtime/player.js under the DOM stub)
  await checkReferencePlayer(h, sample);

  // performance: frameAt + host render well under 40ms in Node
  const started = nowMs();
  const times = sampleTimes(sample.duration, 8);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- generic delivery floor: loop (BATCH1-CONTRACT.md §7/§10) ----------------------------------
async function checkGenericLoop(h, host, sample) {
  const id = sample.id;
  const duration = sample.duration;
  h.section(`[${id}] generic contract (loop)`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(duration) && duration > 0, `[${id}] duration ${duration}s`);
  h.check(sample.loop === true, `[${id}] loop 标记是布尔且本条为循环 (loop=true)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 个 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug 遥测钩子`);
  h.check(
    Number.isFinite(sample.debug?.timeline?.duration) && Math.abs(sample.debug.timeline.duration - duration) < EPS,
    `[${id}] debug.timeline.duration == module.duration (${sample.debug?.timeline?.duration})`,
  );

  // determinism + jump-to-time
  const probeTimes = [...new Set([duration * 0.17, duration * 0.45, duration * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, hashAt(host, sample, t, { seed: sample.defaultSeed })]));
  let stateless = true;
  for (const t of [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]]) {
    if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  }
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions at a mid-loop phase
  const facingTime = duration * 0.4;
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, facingTime, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.fills.some((call) => call.op === "fillRect")) renderedAll = false;
    if (nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向 @${facingTime.toFixed(2)}s 都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // every sampled frame uses whole design pixels
  let badFills = 0;
  for (const t of sampleTimes(duration, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // loop seam: effect-only trace hash is identical across two period boundaries (5 phase groups)
  const phases = [0.07, 0.23, 0.41, 0.66, 0.88];
  const seamMisses = [];
  for (const phase of phases) {
    const t = duration * phase;
    const a = effectHash(host, sample, t);
    const b = effectHash(host, sample, t + duration);
    const c = effectHash(host, sample, t + 2 * duration);
    if (a !== b || a !== c) seamMisses.push(phase);
  }
  h.check(seamMisses.length === 0, `[${id}] 循环跨两次周期边界接缝一致（effect-only 5 组哈希，${5 - seamMisses.length}/5）`);

  // any time non-empty (driven grid across two periods + the seam edges)
  let emptyFrames = 0;
  const driven = 97;
  for (let i = 0; i <= driven; i += 1) {
    const t = (i / driven) * 2 * duration;
    if (effectFills(host, sample, t) === 0) emptyFrames += 1;
  }
  h.check(emptyFrames === 0, `[${id}] 连续驱动 ${driven + 1} 帧（跨 2 个周期）每帧渲染出内容（空帧 ${emptyFrames}）`);
  const seamEdges = [-1e-6, 0, duration - 1e-6, duration, duration + 1e-6, 2 * duration - 1e-6];
  let edgeHoles = 0;
  for (const t of seamEdges) if (effectFills(host, sample, t) === 0) edgeHoles += 1;
  h.check(edgeHoles === 0, `[${id}] 接缝前后（-ε/0/边界/边界+ε/两周期-ε）均有内容（空帧 ${edgeHoles}/${seamEdges.length}）`);

  // negative time normalisation: frameAt(-x) === frameAt(duration - x)
  const negTime = duration * 0.31;
  h.check(effectHash(host, sample, -0.25) === effectHash(host, sample, duration - 0.25), `[${id}] 负时间归一：hash(-0.25) == hash(duration-0.25)`);
  h.check(effectHash(host, sample, -negTime) === effectHash(host, sample, duration - negTime), `[${id}] 负时间归一：hash(-${negTime.toFixed(2)}) == hash(${(duration - negTime).toFixed(2)})`);

  // seed sensitivity
  const seedChanged = probeTimes.some((t) => effectHash(host, sample, t, { seed: sample.defaultSeed + 13 }) !== effectHash(host, sample, t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // side-view original reference player (pixelfx plasma-shot has no create(); it exposes draw())
  await checkReferencePlayer(h, sample);

  // performance
  const started = nowMs();
  const times = sampleTimes(duration, 8);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- cannonball: fixed-time capture, gravity z arc, frozen smoke trail, impact ------------------
function checkCannonball(h, host) {
  const id = cannon.id;
  const { timeline } = cannon.debug;
  const seed = cannon.defaultSeed;
  h.section(`[${id}] acceptance: muzzle flash + gravity z arc + fixed-time impact + frozen smoke trail`);

  h.check(cannon.duration === 2.8 && cannon.loop === false, `[${id}] 压缩后一次性 2.8s`);
  h.check(timeline.launchT === 0 && Math.abs(timeline.fly - 0.85) < EPS && Math.abs(timeline.hitT - 0.85) < EPS, `[${id}] 发射 0s / 飞行 0.85s / 命中 0.85s`);
  h.check(timeline.upstreamDuration === 3.8 && /3\.8/.test(cannon.description) && /2\.8/.test(cannon.description), `[${id}] description 注明压缩尾段（上游 3.8s → 2.8s）`);

  const query = resolverFor(cannon);
  const anchors = cannon.debug.castAnchors(query);
  h.check(dist3(anchors.launch, query("caster", "hand", 0)) < EPS, `[${id}] 发射点 == resolveAnchor(caster,hand,0s) (1e-9)`);
  h.check(dist3(anchors.hit, query("target", "hit", 0.85)) < EPS, `[${id}] 命中点 == resolveAnchor(target,hit,0.85s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", 0.85)) < EPS, `[${id}] 焦痕/冲击环中心 == resolveAnchor(target,feet,0.85s) (1e-9)`);
  h.check(dist3(anchors.casterFeet, query("caster", "feet", 0)) < EPS, `[${id}] 炮口后坐扬尘中心 == resolveAnchor(caster,feet,0s)`);

  // gravity z arc: the ball rises from the hand, peaks around the middle, then falls onto the chest point
  const samples = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
  const heights = samples.map((p) => cannon.debug.flightAt(anchors, p * timeline.fly).world.z);
  const peakIndex = heights.indexOf(Math.max(...heights));
  let riseOk = peakIndex > 0 && peakIndex < heights.length - 1;
  for (let i = 1; i <= peakIndex; i += 1) if (!(heights[i] > heights[i - 1] + EPS)) riseOk = false;
  for (let i = peakIndex + 1; i < heights.length; i += 1) if (!(heights[i] < heights[i - 1] - EPS)) riseOk = false;
  h.check(riseOk, `[${id}] 炮弹 z 先升后降（峰值 p=${samples[peakIndex]} z=${heights[peakIndex].toFixed(1)} 世界单位，起点 ${heights[0].toFixed(1)} → 终点 ${heights[heights.length - 1].toFixed(1)}）`);
  const arcMid = cannon.debug.flightAt(anchors, timeline.fly * 0.5);
  const straightMid = { x: lerpN(anchors.launch.x, anchors.hit.x, 0.5), y: lerpN(anchors.launch.y, anchors.hit.y, 0.5), z: lerpN(anchors.launch.z, anchors.hit.z, 0.5) };
  h.check(Math.abs(arcMid.world.x - straightMid.x) < EPS && Math.abs(arcMid.world.y - straightMid.y) < EPS, `[${id}] 世界 x/y 严格沿 launch→hit 插值（水平不弯）`);
  h.check(arcMid.world.z - straightMid.z > 25, `[${id}] 弧顶比世界直连线高 ${(arcMid.world.z - straightMid.z).toFixed(1)} 世界单位（重力弧）`);

  // the landing point IS the fixed capture (one-shot impact beat is sharp)
  const landing = cannon.debug.flightAt(anchors, timeline.hitT);
  h.check(!!landing && dist3(landing.world, anchors.hit) < 1e-6, `[${id}] 落点 == 固定捕获的 target.hit@0.85s (1e-6)`);
  h.check(cannon.debug.flightAt(anchors, 0.849) !== null && cannon.debug.flightAt(anchors, 0.851) === null, `[${id}] 飞行窗口在 0.85s 精确结束`);
  h.check(cannon.debug.flightAt(anchors, timeline.fly).arc < 1e-6, `[${id}] 落点处高度弧归零（不会把命中点抬高/带偏）`);

  // impact frame: flash appears exactly at HIT, centred on the captured hit; scorch is a ground item on the feet
  const hitPlan = host.plan(cannon, 0.85, { seed });
  const flash = itemById(hitPlan, "cannon-impact-flash");
  h.check(!!flash && !!flash.hitWorld && dist3(flash.hitWorld, anchors.hit) < EPS && flash.layer === "world", `[${id}] 命中帧白闪项 hitWorld == target.hit@0.85s 且在 world 层`);
  h.check(!itemById(host.plan(cannon, 0.845, { seed }), "cannon-impact-flash"), `[${id}] 命中前 5ms 没有冲击白闪（命中拍精确）`);
  const scorchPlan = host.plan(cannon, 1.2, { seed });
  const scorchRaw = itemById(scorchPlan, "cannon-scorch");
  const scorchEntry = scorchPlan.ground.find((entry) => entry.id === "cannon-scorch");
  h.check(
    !!scorchRaw &&
      scorchRaw.layer === "ground" &&
      !!scorchEntry &&
      Math.abs(scorchEntry.groundPoint.x - anchors.targetFeet.x) < EPS &&
      Math.abs(scorchEntry.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 焦痕是 ground 层且 groundPoint == target.feet@0.85s (1e-9)`,
  );
  const hitPx = host.api.project(anchors.hit);
  const whiteHit = whitePixelCount(host.render(cannon, 0.85, { seed }), hitPx, 12);
  const whiteBefore = whitePixelCount(host.render(cannon, 0.83, { seed }), hitPx, 12);
  h.check(whiteHit > 20 && whiteHit > whiteBefore + 15, `[${id}] 0.85s 命中白闪：半径 12px 内纯白 ${whiteHit}px（命中前 ${whiteBefore}px）`);

  // smoke trail emitted at fixed times: every puff already shed keeps its world point on a later frame
  const early = cannon.debug.trailAt(0.5, anchors, seed, DEFAULT_FACING);
  const late = cannon.debug.trailAt(0.8, anchors, seed, DEFAULT_FACING);
  let frozen = early.length >= 6 && late.length > early.length;
  for (const puff of early) {
    const twin = late.find((entry) => entry.i === puff.i);
    if (!twin || dist3(twin.world, puff.world) > EPS) frozen = false;
  }
  h.check(frozen, `[${id}] 烟迹按固定发射时刻冻结：0.5s 的 ${early.length} 个烟点在 0.8s 逐点相等（1e-9）`);
  const seekA = host.render(cannon, 0.42, { seed }).hash;
  host.render(cannon, 1.9, { seed });
  const seekB = host.render(cannon, 0.42, { seed }).hash;
  h.check(seekA === seekB, `[${id}] 乱序跳帧：飞行段烟迹帧可复现（跳帧不改变已留烟点空间位置）`);

  // the caster walking *after* the shot cannot bend the ball: the committed anchors are queried at fixed times only
  const variant = {
    ...cannon,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 1.2 ? 46 * Math.min(1, (t - 1.2) / 0.1) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantAnchors = cannon.debug.castAnchors(variantQuery);
  const frozenAnchors = dist3(variantAnchors.launch, anchors.launch) < EPS && dist3(variantAnchors.hit, anchors.hit) < EPS && dist3(variantAnchors.targetFeet, anchors.targetFeet) < EPS;
  const lateMoved = dist3(variantQuery("caster", "hand", 2.0), query("caster", "hand", 2.0)) > 20;
  const baselineBall = itemById(host.plan(cannon, 0.5, { seed }), "cannon-ball");
  const variantBall = itemById(host.plan(variant, 0.5, { seed }), "cannon-ball");
  const ballFrozen =
    !!baselineBall &&
    !!variantBall &&
    !!baselineBall.bodyWorld &&
    !!variantBall.bodyWorld &&
    dist3(baselineBall.bodyWorld, variantBall.bodyWorld) < 1e-6;
  h.check(frozenAnchors && lateMoved, `[${id}] 命中后施法者走动：0.5s 帧的固定捕获锚点（launch/hit/feet）与基线逐点相等，且 2.0s 时施法者确实移动 >20 世界单位（变体有效）`);
  h.check(ballFrozen, `[${id}] 跳帧到 0.5s：已发射炮弹世界点与基线逐点相等（不随后段施法者位置弯折）`);

  // eight facings: launch rotates with facing, the captured impact stays fixed, the mid path is exact
  let dirOk = true;
  let eastBall = null;
  let westBall = null;
  let northBall = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(cannon, f);
    const facingAnchors = cannon.debug.castAnchors(facingQuery);
    if (dist3(facingAnchors.launch, facingQuery("caster", "hand", 0)) > EPS) dirOk = false;
    if (dist3(facingAnchors.hit, facingQuery("target", "hit", 0.85)) > EPS) dirOk = false;
    const mid = cannon.debug.flightAt(facingAnchors, timeline.fly * 0.5);
    const expected = { x: lerpN(facingAnchors.launch.x, facingAnchors.hit.x, 0.5), y: lerpN(facingAnchors.launch.y, facingAnchors.hit.y, 0.5) };
    if (Math.abs(mid.world.x - expected.x) > EPS || Math.abs(mid.world.y - expected.y) > EPS) dirOk = false;
    if (direction.id === "e") eastBall = mid.world;
    if (direction.id === "w") westBall = mid.world;
    if (direction.id === "n") northBall = mid.world;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirOk, `[${id}] 八方向：launch==hand@0、命中点==target.hit@0.85、飞行中点严格落在该方向的两锚点连线上 (1e-9)`);
  const eastWestGap = eastBall && westBall ? Math.hypot(eastBall.x - westBall.x, eastBall.y - westBall.y) : 0;
  h.check(eastWestGap > 4 && !!northBall && Math.abs(northBall.y - eastBall.y) > 4, `[${id}] 东/西弹道中点相距 ${eastWestGap.toFixed(1)} 世界单位 >4、北向中点 y 偏移 >4（发射手部随朝向旋转，34 个世界单位的手部偏移进弹道）`);

  checkTargetPixelAlignment(h, host, cannon, 0.85, "加农炮命中");

  // tail: the cooling scorch/smoke keeps painting one millisecond before the end, and clears at duration
  const bg = backgroundFills(host, cannon);
  const tail = host.render(cannon, cannon.duration - 1e-3, { seed });
  h.check(tail.fills.length > bg + 8, `[${id}] duration-1e-3 仍有可见焦痕/余烬（${tail.fills.length} vs 纯背景 ${bg} fills）`);
  h.check(!!itemById(host.plan(cannon, cannon.duration - 1e-3, { seed }), "cannon-scorch"), `[${id}] duration-1e-3 焦痕 item 仍在（结束才清空）`);
}

// ---- flare: monotonic rise, projectile -> star switch, gravity drips, lit smoke, cleanup --------
function checkFlare(h, host) {
  const id = flare.id;
  const { timeline } = flare.debug;
  const seed = flare.defaultSeed;
  h.section(`[${id}] acceptance: monotonic rise -> burst -> hanging red star + gravity drips + lit smoke`);

  h.check(flare.duration === 3.2 && flare.loop === false, `[${id}] 压缩后一次性 3.2s`);
  h.check(Math.abs(timeline.rise - 0.85) < EPS && Math.abs(timeline.burstT - 0.85) < EPS, `[${id}] 上游上升/爆开节拍 0.85s 保留`);
  h.check(timeline.upstreamDuration === 5.0 && /5\.0/.test(flare.description) && /3\.2/.test(flare.description), `[${id}] description 注明压缩尾段（上游 5.0s → 3.2s）`);

  const query = resolverFor(flare);
  const anchors = flare.debug.captureAnchors(query);
  h.check(dist3(anchors.launch, query("caster", "hand", 0)) < EPS, `[${id}] 发射点 == resolveAnchor(caster,hand,0s) (1e-9)`);
  h.check(dist3(anchors.burst, { x: anchors.launch.x, y: anchors.launch.y, z: anchors.launch.z + timeline.riseHeight }) < EPS, `[${id}] 爆点 = 手部正上方 ${timeline.riseHeight} 世界 z（纯几何，不随走动）`);

  // rise z strictly monotonic, and the flare stays above the captured hand in world x/y (small sway only)
  const riseTimes = Array.from({ length: 10 }, (_, i) => (timeline.rise * i) / 9);
  let monotonic = true;
  let previousZ = -Infinity;
  let maxSway = 0;
  for (const t of riseTimes) {
    const at = flare.debug.rocketAt(anchors, t, DEFAULT_FACING);
    if (!(at.world.z > previousZ + EPS)) monotonic = false;
    previousZ = at.world.z;
    maxSway = Math.max(maxSway, Math.hypot(at.world.x - anchors.launch.x, at.world.y - anchors.launch.y));
  }
  h.check(monotonic, `[${id}] 上升段 z 严格单调递增：${riseTimes[0].toFixed(2)}s ${flare.debug.rocketAt(anchors, 0, DEFAULT_FACING).world.z.toFixed(1)} → ${flare.debug.rocketAt(anchors, timeline.rise, DEFAULT_FACING).world.z.toFixed(1)} 世界单位`);
  h.check(maxSway <= 2.2, `[${id}] 上升段只做上游同款小幅摇曳（最大水平偏移 ${maxSway.toFixed(2)} 世界单位 ≤2.2）`);

  // item switch at 0.85 s: flare-rocket -> flare-star (+ burst flash), no overlap
  const beforePlan = host.plan(flare, 0.845, { seed });
  const afterPlan = host.plan(flare, 0.855, { seed });
  h.check(!!itemById(beforePlan, "flare-rocket") && !itemById(beforePlan, "flare-star"), `[${id}] 0.845s 是上升 projectile 项、尚无星`);
  h.check(!itemById(afterPlan, "flare-rocket") && !!itemById(afterPlan, "flare-star"), `[${id}] 0.855s 已切换成悬挂星项、projectile 消失`);
  const burstItem = itemById(host.plan(flare, 0.86, { seed }), "flare-burst");
  h.check(!!burstItem && !!burstItem.burstWorld && dist3(burstItem.burstWorld, anchors.burst) < EPS, `[${id}] 0.86s 爆开闪光项 burstWorld == 捕获爆点`);

  // the star hangs and sinks slowly: world z strictly decreasing while it burns
  let sinkOk = true;
  let previousStarZ = Infinity;
  for (const t of [0.9, 1.2, 1.6, 2.0, 2.4, 2.8]) {
    const z = flare.debug.starAt(anchors, t, DEFAULT_FACING).world.z;
    if (!(z < previousStarZ - EPS)) sinkOk = false;
    previousStarZ = z;
  }
  h.check(sinkOk, `[${id}] 悬挂星缓慢下沉：0.9~2.8s world z 严格递减（${flare.debug.starAt(anchors, 0.9, DEFAULT_FACING).world.z.toFixed(1)} → ${flare.debug.starAt(anchors, 2.8, DEFAULT_FACING).world.z.toFixed(1)}）`);

  // dripped sparks obey gravity: up first, then an accelerating fall, never below the floor
  const drips = flare.debug.dripsOf(anchors, seed, DEFAULT_FACING);
  let dripOk = drips.length >= 25;
  let riseThenFall = 0;
  for (const drip of drips) {
    if (drip.life < 0.5) continue;
    let peakAge = 0;
    let peakZ = -Infinity;
    for (let k = 0; k <= 20; k += 1) {
      const age = (drip.life * k) / 20;
      const z = drip.zAt(age);
      if (z < -1e-9) dripOk = false;
      if (z > peakZ) {
        peakZ = z;
        peakAge = age;
      }
    }
    if (peakAge > 0.02 && peakAge < drip.life * 0.95) riseThenFall += 1;
    // free fall: the later interval must drop at least as much as the earlier one
    if (!(drip.zAt(drip.life * 0.8) - drip.zAt(drip.life * 0.6) <= drip.zAt(drip.life * 0.4) - drip.zAt(drip.life * 0.2) + 1e-9)) dripOk = false;
  }
  h.check(dripOk && drips.length >= 25, `[${id}] ${drips.length} 颗滴落火星受重力：先升后落、下落加速、z≥0（${riseThenFall} 颗可观测到峰值）`);

  // the star's smoke is lit red while it burns, and fully cooled after the burn window
  const litPuffs = flare.debug.starSmokeAt(1.5, anchors, seed, DEFAULT_FACING);
  const maxLit = litPuffs.reduce((best, puff) => (puff.lit > best.lit ? puff : best), { lit: 0 });
  h.check(litPuffs.length > 0 && maxLit.lit > 0.3, `[${id}] 燃烧期（1.5s）烟被红光点亮：max lit=${maxLit.lit.toFixed(2)} >0.3`);
  const coldPuffs = flare.debug.starSmokeAt(3.0, anchors, seed, DEFAULT_FACING);
  h.check(coldPuffs.length > 0 && coldPuffs.every((puff) => puff.lit === 0), `[${id}] 燃尽后（3.0s）烟的红光因子归零（${coldPuffs.length} 个烟团全部 lit=0）`);
  if (maxLit.lit > 0.3) {
    const expectedColor = flare.debug.litSmokeColor(maxLit);
    const frame = host.render(flare, 1.5, { seed });
    const count = frame.fills.filter((fill) => fill.color === expectedColor).length;
    h.check(count >= 3, `[${id}] 1.5s 帧里确实画出被红光照亮的烟色 ${expectedColor}（${count} 个填充）`);
  }

  // caster hand capture + eight facings rotate the rise sway / burst column
  let dirOk = true;
  let eastBurst = null;
  let westBurst = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(flare, direction.facing);
    const facingAnchors = flare.debug.captureAnchors(facingQuery);
    if (dist3(facingAnchors.launch, facingQuery("caster", "hand", 0)) > EPS) dirOk = false;
    if (dist3(facingAnchors.burst, { x: facingAnchors.launch.x, y: facingAnchors.launch.y, z: facingAnchors.launch.z + timeline.riseHeight }) > EPS) dirOk = false;
    const sway = flare.debug.starAt(facingAnchors, 1.6, direction.facing).world;
    if (!Number.isFinite(sway.x) || !Number.isFinite(sway.z)) dirOk = false;
    if (direction.id === "e") eastBurst = facingAnchors.burst;
    if (direction.id === "w") westBurst = facingAnchors.burst;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirOk, `[${id}] 八方向：发射点都等于该方向 caster.hand@0、爆点 == 该方向手部正上方（1e-9）`);
  h.check(!!eastBurst && !!westBurst && Math.hypot(eastBurst.x - westBurst.x, eastBurst.y - westBurst.y) > 8, `[${id}] 东/西朝向爆点随施法手部平移 >8 世界单位（悬挂星位置随朝向旋转）`);

  // cleanup: guttering tail at duration-1ms, empty at duration and after
  const bg = backgroundFills(host, flare);
  const tail = host.render(flare, flare.duration - 1e-3, { seed });
  h.check(tail.fills.length > bg + 5, `[${id}] duration-1e-3 仍有冷却熄灭的烟/余烬（${tail.fills.length} vs 纯背景 ${bg} fills）`);
  h.check(!!itemById(host.plan(flare, flare.duration - 1e-3, { seed }), "flare-gutter"), `[${id}] duration-1e-3 仍有熄灭（gutter）项`);
  const fallback = resolverFor(flare);
  h.check(flare.frameAt(flare.duration, { seed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组（结尾清理）`);
  h.check(flare.frameAt(flare.duration + 1, { seed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后 1s 仍为空`);
}

// ---- magic-missile: current-hand charge, captured flight, fixed-time star burst ----------------
function checkMagic(h, host) {
  const id = magic.id;
  const { timeline } = magic.debug;
  const seed = magic.defaultSeed;
  h.section(`[${id}] acceptance: current-hand charge + woven flight between captures + star burst at 0.82s`);

  h.check(magic.duration === 1.9 && magic.loop === false, `[${id}] 上游 1.9s 一次性时长保留`);
  h.check(Math.abs(timeline.charge - 0.2) < EPS && Math.abs(timeline.fly - 0.62) < EPS && Math.abs(timeline.hitT - 0.82) < EPS, `[${id}] 上游聚能 0.2s / 飞行 0.62s / 命中 0.82s`);

  const query = resolverFor(magic);
  const anchors = magic.debug.castAnchors(query);
  h.check(dist3(anchors.launch, query("caster", "hand", 0.2)) < EPS, `[${id}] 出手点 == resolveAnchor(caster,hand,0.2s) (1e-9)`);
  h.check(dist3(anchors.hit, query("target", "hit", 0.82)) < EPS, `[${id}] 命中点 == resolveAnchor(target,hit,0.82s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", 0.82)) < EPS, `[${id}] 命中光晕中心 == resolveAnchor(target,feet,0.82s)`);

  // charge follows the CURRENT hand: a caster that walks mid-charge really moves the gathered light
  const variant = {
    ...magic,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 0.05 ? 40 * Math.min(1, (t - 0.05) / 0.1) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const chargePlan = host.plan(magic, 0.12, { seed });
  const chargeItem = itemById(chargePlan, "magic-charge");
  const baseHand = query("caster", "hand", 0.12);
  h.check(!!chargeItem && !!chargeItem.handWorld && dist3(chargeItem.handWorld, baseHand) < EPS, `[${id}] 0.12s 聚能光点 == 当前 caster.hand@0.12s（不是固定出手点）`);
  const movedPlan = host.plan(variant, 0.12, { seed });
  const movedItem = itemById(movedPlan, "magic-charge");
  const movedHand = variantQuery("caster", "hand", 0.12);
  h.check(
    !!movedItem && !!movedItem.handWorld && dist3(movedItem.handWorld, movedHand) < EPS && dist3(movedHand, baseHand) > 20,
    `[${id}] 施法者移动时聚能跟随当前手部（变体手部偏移 ${dist3(movedHand, baseHand).toFixed(1)} 世界单位 >20）`,
  );
  h.check(!itemById(host.plan(magic, 0.4, { seed }), "magic-charge"), `[${id}] 0.4s 聚能项已消失（0.2s 出手后不再跟随手部）`);

  // flight is bracketed by the two captures: exact endpoints + bounded deviation from the world chord
  const endpoints = magic.debug.flightAt(anchors, 0.2, DEFAULT_FACING);
  const endHit = magic.debug.flightAt(anchors, 0.82, DEFAULT_FACING);
  h.check(!!endpoints && dist3(endpoints.world, anchors.launch) < EPS && !!endHit && dist3(endHit.world, anchors.hit) < EPS, `[${id}] 飞行两端严格等于固定捕获锚点（0.2s 手部 / 0.82s 受击点，1e-9）`);
  const dir = { x: anchors.hit.x - anchors.launch.x, y: anchors.hit.y - anchors.launch.y };
  const chordLen = Math.hypot(dir.x, dir.y);
  const chordUnit = { x: dir.x / chordLen, y: dir.y / chordLen };
  let bracketOk = true;
  let maxPerp = 0;
  for (let k = 1; k < 20; k += 1) {
    const p = k / 20;
    const f = magic.debug.flightAt(anchors, 0.2 + 0.62 * p, DEFAULT_FACING);
    const rel = { x: f.world.x - anchors.launch.x, y: f.world.y - anchors.launch.y };
    const along = rel.x * chordUnit.x + rel.y * chordUnit.y;
    const u = along / chordLen;
    const perp = Math.abs(rel.x * chordUnit.y - rel.y * chordUnit.x);
    maxPerp = Math.max(maxPerp, perp);
    if (u < -0.06 || u > 1.06) bracketOk = false;
  }
  h.check(bracketOk, `[${id}] 飞行段严格介于两个捕获点之间：地面投影参数 ∈[-0.06,1.06]（20 个采样）`);
  h.check(maxPerp <= timeline.weaveLat + 1, `[${id}] 编织飞行横向偏移有界：最大 ${maxPerp.toFixed(2)} 世界单位 ≤ weaveLat+1 (${timeline.weaveLat + 1})`);
  let aboveGround = true;
  for (let k = 0; k <= 20; k += 1) if (magic.debug.flightAt(anchors, 0.2 + 0.62 * (k / 20), DEFAULT_FACING).world.z < 0) aboveGround = false;
  h.check(aboveGround, `[${id}] 编织飞行全程 z≥0（不会穿地）`);

  // twisting ribbon: emitted at fixed times, so earlier world points never move on a later frame
  const earlyRibbon = magic.debug.ribbonAt(0.5, anchors, seed, DEFAULT_FACING);
  const lateRibbon = magic.debug.ribbonAt(0.7, anchors, seed, DEFAULT_FACING);
  let ribbonFrozen = earlyRibbon.length >= 6 && lateRibbon.length > earlyRibbon.length;
  for (const point of earlyRibbon) {
    const twin = lateRibbon.find((entry) => entry.i === point.i);
    if (!twin || dist3(twin.world, point.world) > EPS) ribbonFrozen = false;
  }
  h.check(ribbonFrozen, `[${id}] 扭转光带按固定发射时刻冻结：0.5s 的 ${earlyRibbon.length} 个光带点在 0.7s 逐点相等（1e-9）`);
  h.check(earlyRibbon.some((point) => point.twist > 0) && earlyRibbon.some((point) => point.twist < 0), `[${id}] 光带确实在扭转（twist 有正有负）`);

  // hit star burst: item appears exactly at the captured hit, white flash + target chest alignment
  const hitPlan = host.plan(magic, 0.82, { seed });
  const burst = itemById(hitPlan, "magic-burst");
  h.check(!!burst && !!burst.hitWorld && dist3(burst.hitWorld, anchors.hit) < EPS && burst.layer === "world", `[${id}] 0.82s 星爆项 hitWorld == target.hit@0.82s 且在 world 层`);
  h.check(!itemById(host.plan(magic, 0.815, { seed }), "magic-burst"), `[${id}] 命中前 5ms 没有星爆项（命中拍精确）`);
  const hitPx = host.api.project(anchors.hit);
  const whiteHit = whitePixelCount(host.render(magic, 0.82, { seed }), hitPx, 12);
  const whiteBefore = whitePixelCount(host.render(magic, 0.80, { seed }), hitPx, 12);
  h.check(whiteHit > 15 && whiteHit > whiteBefore + 10, `[${id}] 0.82s 星爆白闪：半径 12px 内纯白 ${whiteHit}px（命中前 ${whiteBefore}px）`);

  // eight facings: launch/hit anchors and the burst item stay exactly on the fixed-time anchors
  let dirOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(magic, f);
    const facingAnchors = magic.debug.castAnchors(facingQuery);
    if (dist3(facingAnchors.launch, facingQuery("caster", "hand", 0.2)) > EPS) dirOk = false;
    if (dist3(facingAnchors.hit, facingQuery("target", "hit", 0.82)) > EPS) dirOk = false;
    const item = itemById(host.plan(magic, 0.82, { seed, facing: f }), "magic-burst");
    if (!item || !item.hitWorld || dist3(item.hitWorld, facingQuery("target", "hit", 0.82)) > EPS) dirOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirOk, `[${id}] 八方向出手/命中锚点与星爆项全部等于该方向固定时刻挂点 (1e-9)`);

  checkTargetPixelAlignment(h, host, magic, 0.82, "魔法飞弹命中");

  // tail: lingering stars keep painting right before the end, then clean up
  const bg = backgroundFills(host, magic);
  const tail = host.render(magic, magic.duration - 1e-3, { seed });
  h.check(tail.fills.length > bg + 3, `[${id}] duration-1e-3 仍有漂散星点/冷却光（${tail.fills.length} vs 纯背景 ${bg} fills）`);
  h.check(!!itemById(host.plan(magic, magic.duration - 1e-3, { seed }), "magic-aftermath"), `[${id}] duration-1e-3 余波项仍在（结束才清空）`);
}

// ---- plasma-shot: loop phase modulo, always-flying instance, seam, heading ----------------------
function checkPlasma(h, host) {
  const id = plasma.id;
  const { timeline } = plasma.debug;
  const seed = plasma.defaultSeed;
  h.section(`[${id}] acceptance: 0.8s loop with staggered instances (phase modulo / seam / heading)`);

  h.check(Math.abs(plasma.duration - 0.8) < EPS && plasma.loop === true, `[${id}] 上游 0.8s 循环周期保留 (loop=true)`);
  h.check(timeline.instanceCount === 3 && Math.abs(timeline.durationMs - 800) < EPS, `[${id}] 3 个错相实例填满 800ms 周期`);

  // instance phase is the STRICT modulo of the quantised loop time
  const offsets = timeline.instanceOffsetMs;
  h.check(new Set(offsets).size === 3 && offsets[0] === 0, `[${id}] 实例整毫秒偏移去重且从 0 开始 (${offsets.join("/")})`);
  const spacings = offsets.map((value, index) => (index ? value - offsets[index - 1] : NaN)).slice(1);
  h.check(spacings.every((gap) => Math.abs(gap - 800 / 3) <= 2), `[${id}] 实例相位近似均分周期（间距 ${spacings.join("/")} vs ${(800 / 3).toFixed(1)}±2ms）`);
  let phaseOk = true;
  const phaseTimes = [0, 0.031, 0.117, 0.253, 0.396, 0.5, 0.623, 0.79, -0.2, -1.3, 1.7, 4.9];
  for (const t of phaseTimes) {
    const { ms } = plasma.debug.loopTime(t);
    if (!Number.isInteger(ms) || ms < 0 || ms >= 800) phaseOk = false;
    for (let k = 0; k < 3; k += 1) {
      const local = plasma.debug.instanceLocalMs(t, k);
      const expected = (ms + offsets[k]) % 800;
      if (local !== expected || !(local >= 0 && local < 800)) phaseOk = false;
      if (plasma.debug.instanceLocalMs(t + plasma.duration, k) !== local) phaseOk = false;
      if (plasma.debug.instanceLocalMs(t, k + 3) !== local) phaseOk = false;
    }
  }
  h.check(phaseOk, `[${id}] 实例相位严格模周期：localMs == (loopMs + offset_k) mod 800，且 local(t)==local(t+0.8)==local(负时间归一) (${phaseTimes.length} 组时刻×3 实例)`);
  h.check(plasma.debug.loopTime(0.8004).ms === 0, `[${id}] loopTime 毫秒量化取模：0.8004s → round(800.4)=800 → ms 0（实际 ${plasma.debug.loopTime(0.8004).ms}）`);

  // at least one instance is flying at every effect time -> the loop can never be empty
  let minBodies = Infinity;
  let emptyFrames = 0;
  const driven = 97;
  for (let i = 0; i <= driven; i += 1) {
    const t = (i / driven) * plasma.duration;
    const plan = host.plan(plasma, t, { seed });
    const bodies = plan.items.all.filter((item) => String(item.id).startsWith("plasma-body-")).length;
    minBodies = Math.min(minBodies, bodies);
    if (effectFills(host, plasma, t) === 0) emptyFrames += 1;
  }
  h.check(minBodies >= 1 && emptyFrames === 0, `[${id}] 任意帧 ≥1 个飞行实例且非空（${driven + 1} 帧驱动，最少 ${minBodies} 个本体，空帧 ${emptyFrames}）`);
  h.check(minBodies >= 2, `[${id}] 3 错相实例时任何时刻至少 2 个本体在飞（最少 ${minBodies}）`);

  // seam: frames next to the wrap are non-empty; the seam is bit-exact between t and t+duration
  const seamEdges = [-1e-6, 0, plasma.duration - 1e-6, plasma.duration, plasma.duration + 1e-6, 2 * plasma.duration];
  let holes = 0;
  for (const t of seamEdges) if (effectFills(host, plasma, t) === 0) holes += 1;
  h.check(holes === 0, `[${id}] 接缝相邻帧无空洞（-ε/0/边界/边界+ε/2 周期 共 ${seamEdges.length} 帧全部非空）`);
  const seamPairs = [
    [plasma.duration - 1e-6, 0],
    [plasma.duration + 1e-6, 1e-6],
    [0.23 * plasma.duration, 0.23 * plasma.duration + plasma.duration],
  ];
  let seamExact = true;
  for (const [a, b] of seamPairs) if (effectHash(host, plasma, a) !== effectHash(host, plasma, b)) seamExact = false;
  h.check(seamExact, `[${id}] 接缝两侧 effect-only 哈希严格相等（毫秒量化：duration-ε 与 0 同帧）`);

  // local sprite heading == projected flight direction (< 20°)
  const anchors = plasma.debug.captureAnchors(queryOf(plasma));
  let worstHeading = 0;
  let headingSamples = 0;
  for (const phase of [0.02, 0.11, 0.23, 0.37, 0.52, 0.68, 0.9]) {
    const t = phase * plasma.duration;
    for (const instance of plasma.debug.instancesAt(t, { facing: DEFAULT_FACING, resolveAnchor: queryOf(plasma) })) {
      if (!instance.inFlight) continue;
      const angle = plasma.debug.bodyAngleAt(host.api.project, t, instance.index, { facing: DEFAULT_FACING, resolveAnchor: queryOf(plasma) });
      const p0 = host.api.project(plasma.debug.pathAt(anchors, instance.progress, DEFAULT_FACING));
      const p1 = host.api.project(plasma.debug.pathAt(anchors, Math.min(1, instance.progress + 0.02), DEFAULT_FACING));
      const expected = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      let diff = Math.abs(angle - expected);
      while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
      worstHeading = Math.max(worstHeading, (diff * 180) / Math.PI);
      headingSamples += 1;
    }
  }
  h.check(headingSamples >= 10 && worstHeading < 20, `[${id}] 本体朝向 == 投影飞行方向：${headingSamples} 个采样最大偏差 ${worstHeading.toFixed(2)}° < 20°`);

  // the three in-flight instances of one frame are the staggered phases of the same cycle
  const t0 = 0.297;
  const insts = plasma.debug.instancesAt(t0, { facing: DEFAULT_FACING, resolveAnchor: queryOf(plasma) });
  const flying = insts.filter((instance) => instance.inFlight);
  h.check(flying.length === 3, `[${id}] 0.297s 三个实例同时位于周期内（${flying.length} 个飞行）`);
  const progressValues = flying.map((instance) => instance.progress);
  h.check(progressValues.every((value, i) => i === 0 || value !== progressValues[i - 1]), `[${id}] 同帧三实例进度互不相同（${progressValues.map((value) => value.toFixed(2)).join("/")}）`);

  // churning core / corona / cooling tail droplets are periodic and well-formed
  const state = plasma.debug.stateAt({ t: 0.31, facing: DEFAULT_FACING, resolveAnchor: queryOf(plasma), seed });
  h.check(state.cores.every((knots) => knots.length === 3), `[${id}] 每个实例核内 3 个翻涌热结 (${state.cores.map((knots) => knots.length).join("/")})`);
  h.check(state.arcs.every((arcs) => arcs.length === 3 && arcs.every((arc) => arc.pts.length === 7)), `[${id}] 每个实例表皮 3 条锯齿电弧（每条 7 点）`);
  const periodicState = plasma.debug.stateAt({ t: 0.31 + plasma.duration, facing: DEFAULT_FACING, resolveAnchor: queryOf(plasma), seed });
  h.check(
    JSON.stringify(state.cores) === JSON.stringify(periodicState.cores) && JSON.stringify(state.droplets) === JSON.stringify(periodicState.droplets),
    `[${id}] 核内热结/尾液滴数据严格周期（t 与 t+0.8 逐字段相等）`,
  );
  let dropletOk = true;
  let cooled = 0;
  let newborn = 0;
  for (const list of state.droplets) {
    for (const drop of list) {
      if (!(drop.cool >= 0 && drop.cool <= 1)) dropletOk = false;
      if (drop.cool > 0.7) cooled += 1;
      if (drop.cool < 0.25) newborn += 1;
    }
  }
  h.check(dropletOk && cooled >= 1 && newborn >= 1, `[${id}] 尾部缩颈液滴冷却：${state.droplets.flat().length} 颗中 ${newborn} 颗新生 / ${cooled} 颗已冷却，cool∈[0,1]`);
  // the cooling is monotonic in age for one slot
  const slot = plasma.debug.dropletsOf(0, seed, 0)[0] ?? plasma.debug.dropletsOf(50, seed, 0)[0];
  if (slot) {
    const life = slot.life;
    const ages = [0.05, 0.12, 0.2].filter((age) => age <= life);
    let monotonic = true;
    let previousCool = -Infinity;
    for (const age of ages) {
      const localMs = Math.round(age * 1000);
      const drop = plasma.debug.dropletsOf(localMs, seed, 0).find((entry) => entry.slot === slot.slot);
      if (drop) {
        if (drop.cool < previousCool - 1e-9) monotonic = false;
        previousCool = drop.cool;
      }
    }
    h.check(monotonic, `[${id}] 同一液滴槽位随年龄冷却（cool 随 age 单调不减）`);
  }

  // impact flash sits on the captured hit point / feet
  const hitItem = itemById(host.plan(plasma, 0.6, { seed }), "plasma-impact-0");
  h.check(
    !!hitItem && !!hitItem.hitWorld && dist3(hitItem.hitWorld, anchors.hit) < EPS && Math.abs(hitItem.groundPoint.x - anchors.hitFeet.x) < EPS,
    `[${id}] 实例 0 在 0.6s 命中闪光 hitWorld == target.hit@0.6s、groundPoint == target.feet`,
  );
  const spawnItem = itemById(host.plan(plasma, 0, { seed }), "plasma-spawn-0");
  h.check(!!spawnItem && !!spawnItem.launchWorld && dist3(spawnItem.launchWorld, anchors.launch) < EPS, `[${id}] 实例 0 在本地 0s 出生闪光 launchWorld == caster.hand@0`);

  // eight facings: the captured launch rotates, the captured hit stays the same
  let dirOk = true;
  let eastLaunch = null;
  let westLaunch = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(plasma, f);
    const facingAnchors = plasma.debug.captureAnchors(facingQuery);
    if (dist3(facingAnchors.launch, facingQuery("caster", "hand", 0)) > EPS) dirOk = false;
    if (dist3(facingAnchors.hit, facingQuery("target", "hit", 0.6)) > EPS) dirOk = false;
    if (direction.id === "e") eastLaunch = facingAnchors.launch;
    if (direction.id === "w") westLaunch = facingAnchors.launch;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirOk, `[${id}] 八方向：launch==caster.hand@0 且 hit==target.hit@0.6 逐方向精确 (1e-9)`);
  h.check(!!eastLaunch && !!westLaunch && Math.hypot(eastLaunch.x - westLaunch.x, eastLaunch.y - westLaunch.y) > 8, `[${id}] 东/西朝向发射点相差 >8 世界单位`);
}

function queryOf(sample) {
  return resolverFor(sample);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [cannon, flare, magic]) await checkGenericOnce(h, host, sample);
  await checkGenericLoop(h, host, plasma);
  checkCannonball(h, host);
  checkFlare(h, host);
  checkMagic(h, host);
  checkPlasma(h, host);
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