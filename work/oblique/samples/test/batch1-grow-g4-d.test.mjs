// Grow-C line C, part G4-d acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-d.test.mjs
//
// Covers the three fire loop samples of the G4 batch through the *real* gallery scene host (work/oblique/scene):
//   * fire-breath   (pixelfx fire/fire-breath):   the live hand/mouth anchor, a facing-relative cone that is
//     white-hot at the lips and cools through orange and red into smoke, forward-flung sparks, upward embers and
//     the warm floor light ahead of the caster; exact 1.5 s loop;
//   * fireball      (pixelfx fire/fireball):      three staggered instances of one flying fireball — fixed-time
//     captured launch hand and target hit, a world-space flight arc, long cooling tail + shed sparks, a white-hot
//     head sprite rotated to the *projected* flight direction, spawn flash / hit explosion masking the seam;
//     exact 1.2 s loop;
//   * flamethrower  (pixelfx fire/flamethrower):  the live nozzle, a tight white->yellow->orange->red jet with
//     surges racing downstream, the once-per-loop cough (a gap that travels down the stream), flames licking off
//     the fuel, burning drops falling to the floor, and the tip curling up into smoke; exact 1.6 s loop.
//
// Generic delivery floor (GROW-C-SPEC.md §7 / BATCH1-CONTRACT.md §10, loop edition): interface, determinism and
// jump-to-time, eight directions (renderable, crisp, direction-sensitive), integer pixels, seed sensitivity, loop
// seam across two period boundaries, never-empty frames at/around the wrap and for negative/rolled-over time,
// the side-view original reference player (DOM stub) and the per-frame performance budget.
//
// Loop hashes are compared on the sample's OWN draw trace (`plan.items.all`), exactly like the official
// batch1-generic suite: the whole-scene frame also contains the host's breathing actor sprites, which are driven
// by absolute time `t` and are intentionally not periodic, so they cannot be part of a loop-seam comparison.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import {
  createFakeCtx,
  createSceneHost,
  DEFAULT_FACING,
  EIGHT_DIRECTIONS,
  hashCalls,
  nonIntegerFills,
  paintMap,
  sampleTimes,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as fireBreath from "../fx/fire-breath.mjs";
import * as fireball from "../fx/fireball.mjs";
import * as flamethrower from "../fx/flamethrower.mjs";

export const title = "grow-C G4-d fire loops: fire-breath + fireball + flamethrower (facing-relative cones, staggered instances, live nozzle)";

const EPS = 1e-9;
const DEG = Math.PI / 180;

// ---- helpers ------------------------------------------------------------------------------------

/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}

const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const relDiff = (a, b) => (a === b ? 0 : Math.abs(a - b) / Math.max(1, a, b));
const angleDiff = (a, b) => {
  let d = Math.abs(a - b) % (2 * Math.PI);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
};
const colorSet = (fills) => new Set(fills.map((fill) => fill.color));

/**
 * Effect-only draw trace of one frame: builds the real scene plan (production projection / item validation) but
 * draws only the sample's own items. `plan.items.all` keeps the module's frameAt order (the official
 * batch1-generic effect-hash convention), so this is exactly the periodic content the gallery player renders.
 */
function effectTrace(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, facing: DEFAULT_FACING, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = host.api.project;
  for (const item of plan.items.all) item.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    pixels += Math.max(1, Math.round(fill.w)) * Math.max(1, Math.round(fill.h));
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { plan, fills, hash: hashCalls(ctx.calls), pixels, signature };
}

function effectHash(host, sample, t, options = {}) {
  return effectTrace(host, sample, t, options).hash;
}

/** Fills of a single item of a frame (the item is found in `plan.items.all`). */
function itemFills(host, sample, t, id, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, facing: DEFAULT_FACING, ...options });
  const item = plan.items.all.find((candidate) => candidate.id === id);
  if (!item) return null;
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Number of pixels of exactly `color` within `radius` design px of a projected point. */
function colorCountNear(fills, center, radius, color) {
  const map = paintMap(fills);
  let count = 0;
  const R = Math.ceil(radius);
  for (let dy = -R; dy <= R; dy += 1) {
    for (let dx = -R; dx <= R; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`);
      if (entry && entry.color === color) count += 1;
    }
  }
  return count;
}

/** Cosine between a projected ground axis and the projected image of the facing vector (dot of unit directions). */
function projectedFacingDot(project, origin, tip, facing, probe = 10) {
  const head = project(origin);
  const projectedTip = project(tip);
  const facingHead = project({ x: origin.x, y: origin.y, z: 0 });
  const facingTip = project({ x: origin.x + facing.x * probe, y: origin.y + facing.y * probe, z: 0 });
  const sx = projectedTip.x - head.x;
  const sy = projectedTip.y - head.y;
  const fx = facingTip.x - facingHead.x;
  const fy = facingTip.y - facingHead.y;
  const sl = Math.hypot(sx, sy) || 1;
  const fl = Math.hypot(fx, fy) || 1;
  return (sx * fx + sy * fy) / (sl * fl);
}

/** 0 = identical appearance, 1 = nothing in common (Jaccard distance of the ink signatures). */
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

// ---- generic loop delivery floor (GROW-C-SPEC.md §7) -------------------------------------------

async function checkGeneric(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  h.section(`[${id}] generic loop contract`);

  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(d) && d > 0, `[${id}] duration ${d}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(sample.loop === true, `[${id}] G4-d fire group is a loop (loop=true)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => Number.isFinite(t) && t >= 0 && t < d && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在一个周期内 (${keyTimes.map((t) => t.toFixed(2)).join(" < ")})`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug.timeline 遥测钩子`);
  h.check(sample.debug.timeline.duration === d && sample.debug.timeline.loop === true, `[${id}] debug.timeline.duration == duration && loop`);
  h.check(typeof sample.debug.phaseAt === "function" && typeof sample.debug.anchorsAt === "function", `[${id}] debug.phaseAt(t) / anchorsAt(resolveAnchor,facing,t) 断言接口`);
  h.check(
    sample.debug.phaseAt(d * 0.3) === sample.debug.phaseAt(d * 0.3 + d) && Math.abs(sample.debug.phaseAt(0)) < EPS,
    `[${id}] debug.phaseAt 是周期相位 [0,1)：phaseAt(0)=0，phaseAt(t+d)==phaseAt(t)`,
  );

  // deterministic frames + jump-to-time (evaluate a late frame first, then early frames again)
  const probeTimes = [...new Set([d * 0.17, d * 0.45, d * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, effectHash(host, sample, t)]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (effectHash(host, sample, t) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (effectHash(host, sample, t) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 (t,seed,facing) 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty, direction-sensitive frames, crisp pixels (through the real host render)
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, d * 0.4, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.pixels) renderedAll = false;
    if (nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // every sampled frame uses whole design pixels
  let badFills = 0;
  for (const t of sampleTimes(d, 7)) badFills += nonIntegerFills({ fills: effectTrace(host, sample, t).fills }).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // seed sensitivity (hash-random particles must reach the frame)
  const seedChanged = probeTimes.some((t) => effectHash(host, sample, t, { seed: sample.defaultSeed + 13 }) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // loop seam: effect-only hash is bit-identical at t, t + duration and t + 2 * duration (>= 5 groups)
  const seamTimes = [0, d * 0.13, d * 0.37, d * 0.5, d - 0.001];
  const seamBad = [];
  for (const t of seamTimes) {
    const h0 = effectHash(host, sample, t);
    const h1 = effectHash(host, sample, t + d);
    const h2 = effectHash(host, sample, t + 2 * d);
    if (!(h0 === h1 && h1 === h2)) seamBad.push(t.toFixed(6));
  }
  h.check(seamBad.length === 0, `[${id}] 循环接缝 hash(t) === hash(t+duration) === hash(t+2*duration)（${seamTimes.length} 组${seamBad.length ? `；不等 ${seamBad.join(", ")}` : ""}）`);

  // never empty at / around the wrap and for negative / rolled-over times; the pure frameAt must be drawable
  // without a host too (fallback anchors)
  const fallback = () => ({ x: 0, y: 0, z: 0 });
  let nonEmpty = true;
  for (const t of [0, d - 1e-6, d, d + 1e-6, -1e-6, -0.37, -d - 0.5, 3.7 * d, NaN]) {
    const items = sample.frameAt(t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback });
    if (!Array.isArray(items) || items.length === 0) nonEmpty = false;
  }
  h.check(nonEmpty, `[${id}] frameAt 在循环 wrap / 负时间 / 多周期 / NaN 都不返回空数组`);
  const wrapPlan = host.plan(sample, d - 1e-6, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
  const zeroPlan = host.plan(sample, 0, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
  const planItems = (plan) => plan.counts.effectGround + plan.counts.effectWorld + plan.counts.effectScreen;
  h.check(planItems(wrapPlan) > 0 && planItems(zeroPlan) > 0, `[${id}] t=duration-1e-6 与 t=0 都有绘制项 (${planItems(wrapPlan)}/${planItems(zeroPlan)})`);

  // loop normalisation: negative and multi-period times reduce onto the same phase (effect-only)
  h.check(effectHash(host, sample, -0.31) === effectHash(host, sample, d - 0.31), `[${id}] 负时间归一到一个周期内（-0.31 → d-0.31）`);
  h.check(effectHash(host, sample, 4 * d + 0.29) === effectHash(host, sample, 0.29), `[${id}] t + k*duration 与 t 逐位相同 (k=4)`);

  // performance: frameAt + whole host render well under 40 ms in Node at the design resolution
  host.render(sample, 0, { seed: sample.defaultSeed, facing: DEFAULT_FACING }); // warm-up
  const started = nowMs();
  const times = sampleTimes(d, 6);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

/**
 * Data-driven loop acceptance copied from the official batch1-generic suite: drive the real host at ~1/30 s over
 * TWO full periods plus one step and assert (a) no empty frame, (b) t and t+duration effect hashes are exactly
 * equal, (c) the frames either side of both period boundaries keep moving, (d) the boundary is about as far from
 * its neighbour as ordinary adjacent frames, and (e) the boundary frame equals its same-phase neighbour one period
 * earlier.
 */
function loopDrivingChecks(h, host, sample) {
  const id = sample.id;
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30));
  const dt = duration / steps;
  const frames = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) frames.push(effectTrace(host, sample, i * dt));

  const emptyFrames = frames.filter((frame) => frame.fills.length === 0 || frame.pixels === 0).length;
  h.check(emptyFrames === 0, `[${id}] 连续驱动 ${frames.length} 帧（dt=${dt.toFixed(4)}s≈1/30，跨 2 个完整周期）每帧都渲染出内容（空帧 ${emptyFrames}）`);

  const samePhaseMisses = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i * dt;
    if (frames[i].hash !== effectHash(host, sample, t + duration)) samePhaseMisses.push(t.toFixed(3));
  }
  h.check(
    samePhaseMisses.length === 0,
    `[${id}] 同相位效果轨迹哈希严格相等（${steps + 1} 个相位，t 与 t+duration）${samePhaseMisses.length ? `；不匹配 ${samePhaseMisses.slice(0, 4).join(", ")}` : ""}`,
  );

  const boundaryIndexes = [steps, 2 * steps];
  const frozen = boundaryIndexes.filter((index) => frames[index - 1].hash === frames[index].hash);
  h.check(frozen.length === 0, `[${id}] 两个周期边界两侧的相邻帧仍在运动（冻结 ${frozen.length}/2）`);

  const adjacent = [];
  for (let i = 1; i < frames.length; i += 1) adjacent.push(inkDistance(frames[i - 1].signature, frames[i].signature));
  const sortedAdjacent = [...adjacent].sort((a, b) => a - b);
  const medianAdjacent = sortedAdjacent[Math.floor(sortedAdjacent.length / 2)];
  const boundaryDistance = boundaryIndexes.map((index) => inkDistance(frames[index - 1].signature, frames[index].signature));
  const boundaryLimit = Math.min(0.99, Math.max(0.35, medianAdjacent * 2.5));
  h.check(
    boundaryDistance.every((value) => value <= boundaryLimit),
    `[${id}] 周期边界相邻帧与普通相邻帧外观差异相当（边界 ${boundaryDistance.map((value) => `${(value * 100).toFixed(1)}%`).join("/")} ≤ 上限 ${(boundaryLimit * 100).toFixed(1)}%，普通中位 ${(medianAdjacent * 100).toFixed(1)}%）`,
  );

  const wrappedMismatches = boundaryIndexes.filter((index) => inkDistance(frames[index].signature, frames[index - steps].signature) !== 0);
  h.check(wrappedMismatches.length === 0, `[${id}] 边界帧与一个周期前的同相位回绕邻居外观一致（${boundaryIndexes.length - wrappedMismatches.length}/${boundaryIndexes.length}）`);
}

/** Side-view original reference player (vendor pixelfx module + runtime/player.js) under the shared DOM stub. */
async function referencePlayerCheck(h, sample) {
  const id = sample.id;
  const canvas = createFakeCanvas();
  const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
  await ref.ready;
  h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")}, ${ref.meta?.duration}s)`);
  const t = Math.min(sample.duration * 0.6, ref.meta.duration * 0.6);
  ref.render(t);
  const image = lastCompositedImage(canvas);
  h.check(!!image && image.width === ref.meta.size[0] && image.height === ref.meta.size[1], `[${id}] 横版原版渲染出整帧 (${image?.width}x${image?.height})`);
  const first = image ? hashBuffer(image.data) : 0;
  ref.render(t);
  const second = lastCompositedImage(canvas) ? hashBuffer(lastCompositedImage(canvas).data) : 1;
  h.check(first === second, `[${id}] 横版原版 seek 可复现`);
  ref.dispose();
  h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
}

// ---- fire-breath specific acceptance -----------------------------------------------------------

function checkFireBreath(h, host) {
  const s = fireBreath;
  const id = s.id;
  const d = s.duration;
  const colors = s.debug.colors;
  const tl = s.debug.timeline;
  h.section(`[${id}] acceptance: white-hot -> orange -> red -> smoke cone that follows the live hand and facing`);

  h.check(d === 1.5 && s.loop === true && tl.duration === 1.5, `[${id}] 上游 1.5s 循环周期不变`);
  h.check(tl.reach >= 60 && tl.mouthForward > 0 && tl.mouthRise > 0 && tl.groundForward > 0, `[${id}] 几何常量：reach=${tl.reach} 世界单位，口部前移 ${tl.mouthForward} / 上移 ${tl.mouthRise}`);
  h.check(Array.isArray(tl.layers) && tl.layers.length === 4, `[${id}] 四层冷却声明（白热芯/橙/红/烟）：${tl.layers?.join(" -> ")}`);

  // ---- the mouth follows the LIVE hand anchor, rotated with every facing -----------------------
  let mouthOk = true;
  let mouthMoved = 0;
  const mouthDetail = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const query = resolverFor(s, f);
    let lastMouth = null;
    for (const t of [0, 0.37, 0.83, 1.41]) {
      const mouth = s.debug.mouthAt(query, t, f);
      lastMouth = mouth;
      const hand = query("caster", "hand", s.debug.loopTime(t).time);
      const expected = {
        x: hand.x + f.x * tl.mouthForward,
        y: hand.y + f.y * tl.mouthForward,
        z: (hand.z ?? 0) + tl.mouthRise,
      };
      if (dist3(mouth, expected) > EPS) mouthOk = false;
    }
    // a resolver that moves with time must move the mouth: it is the current hand, not a frozen capture
    const moving = (actor, hook, time) => ({ x: 10 + time * 90, y: -5 - time * 60, z: hook === "feet" ? 0 : 12 });
    const early = s.debug.mouthAt(moving, 0.2, f);
    const late = s.debug.mouthAt(moving, 1.1, f);
    if (dist3(early, late) > 20) mouthMoved += 1;
    mouthDetail.push(`${direction.id}:(${lastMouth.x.toFixed(1)},${lastMouth.y.toFixed(1)})`);
  }
  h.check(mouthOk, `[${id}] 八方向口部 == resolveAnchor(caster,hand,loopTime(t)) + facing*${tl.mouthForward} + z*${tl.mouthRise} (1e-9)；${mouthDetail.join(", ")}`);
  h.check(mouthMoved === 8, `[${id}] 口部跟随当前手部锚点实时移动（时间变化 resolver 后 8/8 方向口部移动 >20 世界单位）`);
  const anchorProbe = s.debug.anchorsAt(resolverFor(s, DEFAULT_FACING), DEFAULT_FACING, 0.5);
  h.check(
    dist3(anchorProbe.mouth, s.debug.mouthAt(resolverFor(s, DEFAULT_FACING), 0.5, DEFAULT_FACING)) < EPS &&
      dist3(anchorProbe.hand, resolverFor(s, DEFAULT_FACING)("caster", "hand", s.debug.loopTime(0.5).time)) < EPS,
    `[${id}] debug.anchorsAt 返回当前口部/手部世界点（与 mouthAt / resolveAnchor 一致 1e-9）`,
  );

  // ---- the cone's main axis is the projected facing (dot > 0.8) --------------------------------
  let minDot = 1;
  let minScreenDot = 1;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const query = resolverFor(s, f);
    for (const t of [0.1, 0.55, 1.0, 1.35]) {
      const cone = s.debug.coneAt(t, { seed: s.defaultSeed, facing: f, resolveAnchor: query });
      const gx = cone.tip.x - cone.origin.x;
      const gy = cone.tip.y - cone.origin.y;
      const len = Math.hypot(gx, gy) || 1;
      minDot = Math.min(minDot, (gx * f.x + gy * f.y) / len);
      minScreenDot = Math.min(minScreenDot, projectedFacingDot(host.api.project, cone.origin, cone.tip, f));
    }
  }
  h.check(minDot > 0.8, `[${id}] 火锥主方向（世界坐标）== 八方向 facing：最小 dot=${minDot.toFixed(4)} > 0.8`);
  h.check(minScreenDot > 0.8, `[${id}] 火锥主方向（投影后屏幕坐标）== 投影 facing：最小 dot=${minScreenDot.toFixed(4)} > 0.8`);

  // ---- white-hot / orange / red / smoke are all on screen at every sampled phase ---------------
  let layerOk = true;
  const missing = [];
  for (const k of [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.95]) {
    const fills = effectTrace(host, s, k * d).fills;
    const present = colorSet(fills);
    for (const key of ["core", "orange", "red", "smoke"]) {
      if (!present.has(colors[key])) {
        layerOk = false;
        missing.push(`${k}:${key}`);
      }
    }
  }
  h.check(layerOk, `[${id}] 整循环 8 个相位都同时存在白热芯 ${colors.core} / 橙 ${colors.orange} / 红 ${colors.red} / 烟 ${colors.smoke}${missing.length ? `；缺 ${missing.join(",")}` : ""}`);

  // ---- the cone widens along the axis, its puffs spread out, its core is at the mouth ----------
  const f0 = DEFAULT_FACING;
  const query0 = resolverFor(s, f0);
  const cone = s.debug.coneAt(0.5, { seed: s.defaultSeed, facing: f0, resolveAnchor: query0 });
  const widthRatio = cone.halfWidthAt(0.9) / cone.halfWidthAt(0.1);
  h.check(widthRatio > 2.5, `[${id}] 锥体沿轴向扩张：末端半宽 / 口部半宽 = ${widthRatio.toFixed(2)} > 2.5（长 ${cone.length.toFixed(1)} 世界单位）`);
  const puffs = s.debug.puffsAt(0.5, { seed: s.defaultSeed, facing: f0, resolveAnchor: query0 });
  const maxLateral = Math.max(...puffs.map((puff) => Math.abs(puff.lateral)));
  h.check(puffs.length >= 15 && maxLateral > 8, `[${id}] 火焰颗粒在锥内散开：${puffs.length} 个存活、最大横向偏移 ${maxLateral.toFixed(1)} 世界单位`);

  // ---- sparks are flung AHEAD (positive facing projection) and burn out ------------------------
  let sparksForward = true;
  let sparkFrames = 0;
  let maxSpeed = 0;
  for (const t of [0.1, 0.4, 0.7, 1.0, 1.3]) {
    const sparks = s.debug.sparksAt(t, { seed: s.defaultSeed, facing: f0, resolveAnchor: query0 });
    if (sparks.length) sparkFrames += 1;
    for (const spark of sparks) {
      if (!(spark.forward > 0)) sparksForward = false;
      maxSpeed = Math.max(maxSpeed, spark.speed);
    }
  }
  h.check(sparkFrames === 5 && sparksForward && maxSpeed > 120, `[${id}] 火星前抛：5/5 采样帧有存活火星，全部沿 facing 正向（forward>0），最快 ${maxSpeed.toFixed(0)} 世界单位/s`);

  // ---- embers only ever gain world height -----------------------------------------------------
  const mouth = s.debug.mouthAt(query0, 0.8, f0);
  const right = { x: -f0.y, y: f0.x };
  let emberUp = true;
  let emberSeen = 0;
  for (const ember of s.debug.embersOf(s.defaultSeed)) {
    const a = s.debug.emberAt(mouth, f0, right, ember, s.debug.loopTime(0.8).time);
    const b = s.debug.emberAt(mouth, f0, right, ember, s.debug.loopTime(0.8).time + 0.05);
    if (a.active && b.active) {
      emberSeen += 1;
      if (!(b.world.z > a.world.z)) emberUp = false;
    }
  }
  h.check(emberSeen >= 5 && emberUp, `[${id}] 余烬只上升：${emberSeen} 个连续采样的余烬 z 单调增加`);

  // ---- warm floor light is a ground item ahead of the caster, frozen to the mouth anchor --------
  let groundOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const plan = host.plan(s, 0.6, { seed: s.defaultSeed, facing: f });
    const item = plan.items.all.find((candidate) => candidate.id === "fire-breath-ground");
    if (!item || item.layer !== "ground") {
      groundOk = false;
      continue;
    }
    const expected = s.debug.mouthAt(resolverFor(s, f), 0.6, f);
    const want = { x: expected.x + f.x * tl.groundForward, y: expected.y + f.y * tl.groundForward };
    if (dist2(item.groundPoint, want) > EPS) groundOk = false;
    if (!((item.groundPoint.x - plan.anchors.find((a) => a.actor === "caster" && a.hook === "feet").world.x) * f.x +
      (item.groundPoint.y - plan.anchors.find((a) => a.actor === "caster" && a.hook === "feet").world.y) * f.y > 0)) groundOk = false;
  }
  h.check(groundOk, `[${id}] 贴地暖光是 ground 项、落在口部沿 facing 前方 ${tl.groundForward} 世界单位（八方向 1e-9，且在施法者前方）`);

  // ---- the seam is a normal step of motion, not a jump ----------------------------------------
  const beforeSeam = effectTrace(host, s, d - 1 / 30).fills.length;
  const atSeam = effectTrace(host, s, 0).fills.length;
  h.check(relDiff(beforeSeam, atSeam) < 0.15, `[${id}] 接缝相邻帧像素数差小（d-1/30s ${beforeSeam} fills vs 0s ${atSeam} fills, 相对差 ${(relDiff(beforeSeam, atSeam) * 100).toFixed(1)}% < 15%）`);
  h.check(effectHash(host, s, d - 1e-6) === effectHash(host, s, 0), `[${id}] 毫秒量化后 t=duration-1e-6 与 t=0 是同一帧（逐位相等）`);
}

// ---- fireball specific acceptance ---------------------------------------------------------------

function checkFireball(h, host) {
  const s = fireball;
  const id = s.id;
  const d = s.duration;
  const tl = s.debug.timeline;
  const colors = s.debug.colors;
  const project = host.api.project;
  h.section(`[${id}] acceptance: three staggered instances, fixed-time captures, projected-heading sprite`);

  h.check(d === 1.2 && s.loop === true && tl.duration === 1.2, `[${id}] 上游 1.2s 循环周期不变`);
  h.check(tl.instanceCount === 3 && tl.instanceMs * 3 === tl.durationMs, `[${id}] 3 个错相实例，相位间隔 ${tl.instanceMs}ms（整毫秒，循环可整除）`);
  h.check(tl.launchT === 0 && tl.hitT === 0.9 && tl.flightEnd > tl.hitT && tl.hitTail > 0 && tl.arc > 0, `[${id}] 固定捕获时刻 launchT=${tl.launchT} / hitT=${tl.hitT}，飞行 [0,${tl.flightEnd}]，命中爆炸窗口 ${tl.hitTail}s，弧高 ${tl.arc}`);

  // ---- both ends are captured at FIXED effect-local times, never at the rendered t -------------
  const recorded = [];
  const recording = (actor, hook, time) => {
    recorded.push({ actor, hook, time });
    return { x: actor === "caster" ? -60 + time * 12 : 70 - time * 8, y: time * 20 - 10, z: hook === "feet" ? 0 : 13 };
  };
  const captured = s.debug.captureAnchors(recording, DEFAULT_FACING);
  const launchQueries = recorded.filter((entry) => entry.actor === "caster" && entry.hook === "hand");
  const hitQueries = recorded.filter((entry) => entry.actor === "target" && entry.hook === "hit");
  h.check(
    launchQueries.length === 1 && launchQueries[0].time === tl.launchT && hitQueries.length === 1 && hitQueries[0].time === tl.hitT,
    `[${id}] 固定捕获只查一次 launchT=${tl.launchT} 手部 / hitT=${tl.hitT} 受击点（记录到的时间：${recorded.map((e) => `${e.actor}.${e.hook}@${e.time}`).join(", ")}）`,
  );
  h.check(
    dist3(captured.launch, recording("caster", "hand", tl.launchT)) < EPS && dist3(captured.hit, recording("target", "hit", tl.hitT)) < EPS,
    `[${id}] 捕获结果 == resolver 在固定时刻的取值 (1e-9)`,
  );

  // ---- eight directions: capture == the real host resolver at exactly those times --------------
  let captureOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const query = resolverFor(s, direction.facing);
    const anchors = s.debug.captureAnchors(query, direction.facing);
    if (dist3(anchors.launch, query("caster", "hand", tl.launchT)) > EPS) captureOk = false;
    if (dist3(anchors.hit, query("target", "hit", tl.hitT)) > EPS) captureOk = false;
    if (dist3(anchors.hitFeet, query("target", "feet", tl.hitT)) > EPS) captureOk = false;
  }
  h.check(captureOk, `[${id}] 八方向 launch == resolveAnchor(caster,hand,${tl.launchT})、hit == resolveAnchor(target,hit,${tl.hitT})、hitFeet == feet (1e-9)`);
  const alias = s.debug.anchorsAt(resolverFor(s, DEFAULT_FACING), DEFAULT_FACING);
  h.check(dist3(alias.launch, s.debug.captureAnchors(resolverFor(s, DEFAULT_FACING), DEFAULT_FACING).launch) < EPS, `[${id}] debug.anchorsAt 是捕获 launch/hit 的断言入口（与 captureAnchors 一致 1e-9）`);

  // ---- the committed flight path is frozen: a time-moving resolver cannot bend it --------------
  const moving = (actor, hook, time) => ({ x: time * 70 + (actor === "target" ? 20 : 0), y: -time * 40, z: hook === "feet" ? 0 : 12 });
  const frozenAnchors = s.debug.captureAnchors(moving, DEFAULT_FACING);
  let frozenOk = true;
  for (const t of [0.2, 0.6, 1.0]) {
    for (const instance of s.debug.instancesAt(t, { facing: DEFAULT_FACING, resolveAnchor: moving })) {
      if (!instance.inFlight) continue;
      if (dist3(instance.world, s.debug.pathAt(frozenAnchors, instance.progress)) > EPS) frozenOk = false;
    }
  }
  h.check(frozenOk, `[${id}] 已捕获的飞行轨迹不随后段锚点移动（moving resolver 下仍 == pathAt(捕获锚点, progress) 1e-9）`);

  // ---- 3 instances always present, phases evenly spread, >= 2 bodies in the air at any time ----
  const query = resolverFor(s, DEFAULT_FACING);
  let instanceOk = true;
  let minFlight = 3;
  let minSpread = 1;
  const localAt = [];
  for (const t of sampleTimes(d, 8)) {
    const instances = s.debug.instancesAt(t, { facing: DEFAULT_FACING, resolveAnchor: query });
    if (instances.length !== 3) instanceOk = false;
    const locals = instances.map((instance) => instance.local);
    if (new Set(locals.map((value) => value.toFixed(6))).size !== 3) instanceOk = false;
    if (locals.some((value) => !(value >= 0 && value < d))) instanceOk = false;
    minFlight = Math.min(minFlight, instances.filter((instance) => instance.inFlight).length);
    minSpread = Math.min(minSpread, Math.max(...locals) - Math.min(...locals));
    localAt.push(locals.map((value) => value.toFixed(2)).join("/"));
  }
  h.check(instanceOk && minFlight >= 2, `[${id}] 每帧 3 个错相实例、每次至少 2 个在途（最少在途 ${minFlight}；locals ${localAt.slice(0, 3).join(" | ")} ...）`);
  h.check(minSpread >= 0.5 * d, `[${id}] 实例相位均匀错开：任意时刻局部相位最大跨度 ${minSpread.toFixed(3)}s ≥ duration/2`);

  // ---- the head sprite is rotated to the PROJECTED flight direction (< 20 deg) -----------------
  let angleOk = true;
  let maxAngleError = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const facingQuery = resolverFor(s, facing);
    const anchors = s.debug.captureAnchors(facingQuery, facing);
    const chord = Math.atan2(project(anchors.hit).y - project(anchors.launch).y, project(anchors.hit).x - project(anchors.launch).x);
    for (const k of [0, 1, 2]) {
      for (const t of [0.3, 0.62, 0.9]) {
        const angle = s.debug.bodyAngleAt(project, t, k, { facing, resolveAnchor: facingQuery });
        if (angle === null) continue;
        const error = angleDiff(angle, chord) / DEG;
        maxAngleError = Math.max(maxAngleError, error);
        if (error > 20) angleOk = false;
      }
    }
  }
  h.check(angleOk, `[${id}] 本体朝向 == 投影飞行方向（八方向 × 3 实例 × 3 时刻，最大偏差 ${maxAngleError.toFixed(1)}° < 20°）`);

  // ---- ... and the drawn pixels really trail BEHIND the head (orientation reaches the canvas) ---
  let tailOk = true;
  const tailDetails = [];
  for (const t of [0.35, 0.5, 0.8]) {
    const plan = host.plan(s, t, { seed: s.defaultSeed, facing: DEFAULT_FACING });
    const anchors = s.debug.captureAnchors(query, DEFAULT_FACING);
    for (const item of plan.items.all.filter((candidate) => String(candidate.id).startsWith("fireball-body-"))) {
      const instance = s.debug.instancesAt(t, { facing: DEFAULT_FACING, resolveAnchor: query })[item.instanceIndex];
      const head = project(instance.world);
      const angle = s.debug.screenHeading(project, instance, anchors) ?? 0;
      const fx = Math.cos(angle);
      const fy = Math.sin(angle);
      const fills = itemFills(host, s, t, item.id, { facing: DEFAULT_FACING });
      let maxFront = 0;
      let maxBack = 0;
      for (const fill of fills) {
        const dx = fill.x + (fill.w - 1) / 2 - head.x;
        const dy = fill.y + (fill.h - 1) / 2 - head.y;
        const along = dx * fx + dy * fy;
        if (along > 0) maxFront = Math.max(maxFront, along);
        else maxBack = Math.max(maxBack, -along);
      }
      if (!(maxBack > 10 && maxFront < 12 && maxFront < maxBack * 0.7)) tailOk = false;
      tailDetails.push(`t=${t}:${item.id} front=${maxFront.toFixed(1)} back=${maxBack.toFixed(1)}`);
    }
  }
  h.check(tailOk, `[${id}] 火球本体像素沿投影飞行方向拖尾：尾部在身后 10px 以上、头部前方 ≤12px（${tailDetails.join("; ")}）`);

  // ---- spawn flash sits on the captured hand; hit explosion sits on the captured hit ----------
  const anchors = s.debug.captureAnchors(query, DEFAULT_FACING);
  const spawnFrame = effectTrace(host, s, 0);
  const spawnItem = spawnFrame.plan.items.all.find((item) => item.id === "fireball-spawn-0");
  const launchWhite = colorCountNear(spawnFrame.fills, project(anchors.launch), 8, "#ffffff");
  h.check(
    !!spawnItem && spawnItem.spawnAge === 0 && dist3(spawnItem.launchWorld, anchors.launch) < EPS && launchWhite >= 5,
    `[${id}] t=0 实例 0 在固定捕获手部出生：spawn 闪光项 + 白闪像素 ${launchWhite} 个（≤8px 半径）`,
  );
  const hitT = tl.flightEnd + 0.02;
  const hitFrame = effectTrace(host, s, hitT);
  const hitItem = hitFrame.plan.items.all.find((item) => item.id === "fireball-hit-0");
  const hitWhite = colorCountNear(hitFrame.fills, project(anchors.hit), 10, "#ffffff");
  h.check(
    !!hitItem && hitItem.hitAge !== null && dist3(hitItem.hitWorld, anchors.hit) < EPS && hitWhite >= 5,
    `[${id}] 命中爆炸在固定捕获受击点：hit 项 hitWorld == 捕获点 (1e-9)，白闪像素 ${hitWhite} 个（≤10px 半径）`,
  );

  // ---- the explosion only exists inside its tail window; the body is gone while it plays -------
  const hasHit = (t) => effectTrace(host, s, t).plan.items.all.some((item) => String(item.id).startsWith("fireball-hit"));
  h.check(!hasHit(0.6) && !hasHit(tl.flightEnd - 0.02) && hasHit(tl.flightEnd + 0.001), `[${id}] 命中爆炸只在周期末尾 ${tl.hitTail}s 窗口内出现（0.6s / flightEnd-0.02 无，flightEnd+0.001 有）`);

  // ---- eight directions: hit explosion keeps the captured hit point ---------------------------
  let hitAnchorOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const facingQuery = resolverFor(s, facing);
    const plan = host.plan(s, hitT, { seed: s.defaultSeed, facing });
    const item = plan.items.all.find((candidate) => candidate.id === "fireball-hit-0");
    if (!item || dist3(item.hitWorld, facingQuery("target", "hit", tl.hitT)) > EPS) hitAnchorOk = false;
  }
  h.check(hitAnchorOk, `[${id}] 八方向命中爆炸 hitWorld == 固定捕获 target.hit@${tl.hitT} (1e-9)`);

  // ---- long cooling tail + smoke colour on screen; shadow/light ground item frozen -------------
  const trailCounts = [0.5, 0.7, 0.9].map((t) =>
    [0, 1, 2].map((k) => s.debug.trailPointCount(t, k, { facing: DEFAULT_FACING, resolveAnchor: query })),
  );
  const maxTrail = Math.max(...trailCounts.flat());
  let smokeOk = true;
  for (const k of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
    if (!colorSet(effectTrace(host, s, k * d).fills).has(colors.smoke)) smokeOk = false;
  }
  h.check(maxTrail > 10 && smokeOk, `[${id}] 长尾烟：在途实例最多 ${maxTrail} 个尾迹采样，整循环 7 个相位都有烟色 ${colors.smoke}`);
  const groundPlan = host.plan(s, 0.4, { seed: s.defaultSeed, facing: DEFAULT_FACING });
  const groundItem = groundPlan.items.all.find((candidate) => candidate.id === "fireball-ground");
  h.check(
    !!groundItem && groundItem.layer === "ground" && dist2(groundItem.groundPoint, anchors.launch) < EPS,
    `[${id}] 地面层阴影/暖光项 groundPoint == 固定捕获发射点 x/y (1e-9)`,
  );

  // ---- the seam is hidden by a spawn flash on one side and an explosion on the other ----------
  const beforeSeam = effectTrace(host, s, d - 1 / 30).fills.length;
  const atSeam = effectTrace(host, s, 0).fills.length;
  h.check(relDiff(beforeSeam, atSeam) < 0.35, `[${id}] 接缝相邻帧像素数差小（d-1/30s ${beforeSeam} fills vs 0s ${atSeam} fills, 相对差 ${(relDiff(beforeSeam, atSeam) * 100).toFixed(1)}% < 35%）`);
  const seamPlan = effectTrace(host, s, d - 0.001);
  h.check(
    effectTrace(host, s, 0).plan.items.all.some((item) => String(item.id).startsWith("fireball-spawn-")) &&
      seamPlan.plan.items.all.some((item) => String(item.id).startsWith("fireball-hit-")),
    `[${id}] 接缝两侧由出生闪光（t=0）与命中爆炸（t=duration-0.001）掩盖`,
  );
  h.check(effectHash(host, s, d - 1e-6) === effectHash(host, s, 0), `[${id}] 毫秒量化后 t=duration-1e-6 与 t=0 是同一帧（逐位相等）`);
}

// ---- flamethrower specific acceptance -----------------------------------------------------------

function checkFlamethrower(h, host) {
  const s = flamethrower;
  const id = s.id;
  const d = s.duration;
  const colors = s.debug.colors;
  const tl = s.debug.timeline;
  const project = host.api.project;
  h.section(`[${id}] acceptance: live nozzle jet with travelling surges, cough gap, curling smoke and burning drops`);

  h.check(d === 1.6 && s.loop === true && tl.duration === 1.6, `[${id}] 上游 1.6s 循环周期不变`);
  h.check(tl.reach === 112 && tl.speed === 280 && tl.cough === 0.55 && tl.surgeCycles === 3, `[${id}] 上游参数：reach=${tl.reach}、speed=${tl.speed}、cough=${tl.cough}s、涌动/周期=${tl.surgeCycles}`);
  h.check(Array.isArray(tl.pilot) && tl.pilot.length === 3, `[${id}] 蓝色引燃点三色 ${tl.pilot?.join(" / ")}`);

  // ---- the nozzle follows the LIVE hand anchor for every facing --------------------------------
  let nozzleOk = true;
  let nozzleMoved = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const query = resolverFor(s, f);
    for (const t of [0, 0.31, 0.79, 1.47]) {
      const nozzle = s.debug.nozzleAt(query, t, f);
      const hand = query("caster", "hand", s.debug.loopTime(t).time);
      const expected = {
        x: hand.x + f.x * tl.nozzleForward,
        y: hand.y + f.y * tl.nozzleForward,
        z: (hand.z ?? 0) + tl.nozzleRise,
      };
      if (dist3(nozzle, expected) > EPS) nozzleOk = false;
    }
    const moving = (actor, hook, time) => ({ x: 10 + time * 90, y: -5 - time * 60, z: hook === "feet" ? 0 : 12 });
    if (dist3(s.debug.nozzleAt(moving, 0.2, f), s.debug.nozzleAt(moving, 1.1, f)) > 20) nozzleMoved += 1;
  }
  h.check(nozzleOk, `[${id}] 八方向喷嘴 == resolveAnchor(caster,hand,loopTime(t)) + facing*${tl.nozzleForward} + z*${tl.nozzleRise} (1e-9)`);
  h.check(nozzleMoved === 8, `[${id}] 喷嘴跟随当前手部锚点实时移动（时间变化 resolver 后 8/8 方向移动 >20 世界单位）`);
  const nozzleAlias = s.debug.anchorsAt(resolverFor(s, DEFAULT_FACING), DEFAULT_FACING, 0.5);
  h.check(dist3(nozzleAlias.nozzle, s.debug.nozzleAt(resolverFor(s, DEFAULT_FACING), 0.5, DEFAULT_FACING)) < EPS, `[${id}] debug.anchorsAt 返回当前喷嘴世界点（与 nozzleAt 一致 1e-9）`);

  // ---- the stream's main axis is the projected facing (dot > 0.8) ------------------------------
  let minDot = 1;
  let minScreenDot = 1;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const query = resolverFor(s, f);
    for (const t of [0.1, 0.55, 1.0, 1.45]) {
      const stream = s.debug.streamAt(t, { facing: f, resolveAnchor: query });
      const gx = stream.tip.x - stream.origin.x;
      const gy = stream.tip.y - stream.origin.y;
      const len = Math.hypot(gx, gy) || 1;
      minDot = Math.min(minDot, (gx * f.x + gy * f.y) / len);
      minScreenDot = Math.min(minScreenDot, projectedFacingDot(project, stream.origin, stream.tip, f));
    }
  }
  h.check(minDot > 0.8, `[${id}] 主流主方向（世界坐标）== 八方向 facing：最小 dot=${minDot.toFixed(4)} > 0.8`);
  h.check(minScreenDot > 0.8, `[${id}] 主流主方向（投影后）== 投影 facing：最小 dot=${minScreenDot.toFixed(4)} > 0.8`);

  // ---- the blue pilot is at the nozzle at every phase ------------------------------------------
  const query = resolverFor(s, DEFAULT_FACING);
  let pilotOk = true;
  const pilotDetail = [];
  for (const k of [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.95]) {
    const t = k * d;
    const frame = effectTrace(host, s, t);
    const nozzle = s.debug.nozzleAt(query, t, DEFAULT_FACING);
    const nozzlePx = project(nozzle);
    const blue = ["pilotDeep", "pilotMid", "pilotLight"].reduce((sum, key) => sum + colorCountNear(frame.fills, nozzlePx, 8, colors[key]), 0);
    if (blue <= 0) pilotOk = false;
    pilotDetail.push(`${k}:${blue}`);
  }
  h.check(pilotOk, `[${id}] 每帧喷嘴 8px 半径内都有蓝色引燃点像素 (${pilotDetail.join(", ")})`);

  // ---- white core / yellow / orange / red skin are all on screen at every phase ---------------
  let layerOk = true;
  const missing = [];
  for (const k of [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.95]) {
    const present = colorSet(effectTrace(host, s, k * d).fills);
    for (const key of ["core", "yellow", "orange", "red"]) {
      if (!present.has(colors[key])) {
        layerOk = false;
        missing.push(`${k}:${key}`);
      }
    }
  }
  h.check(layerOk, `[${id}] 整循环 8 个相位都同时存在白芯 ${colors.core} / 黄 ${colors.yellow} / 橙 ${colors.orange} / 红 ${colors.red}${missing.length ? `；缺 ${missing.join(",")}` : ""}`);

  // ---- the jet widens along its length and its profile is multiplicative in the flow -----------
  const widthRatio = s.debug.profileWidthAt(0.9) / s.debug.profileWidthAt(0.1);
  h.check(widthRatio > 1.8, `[${id}] 紧流沿长度扩张：末端/口部半宽 = ${widthRatio.toFixed(2)} > 1.8`);
  const steady = 0.3;
  const wMidSteady = s.debug.widthAt(steady, 0.5 * tl.reach);
  h.check(Math.abs(wMidSteady - s.debug.profileWidthAt(0.5) * s.debug.flowAt(steady - 0.5 * tl.reach / tl.speed)) < EPS, `[${id}] 宽度 = 几何剖面 × 发射时刻流量（呛咳会沿流传播）`);

  // ---- surges race DOWNSTREAM: the crest advances by exactly one wave per loop phase ----------
  let crestOk = true;
  const expectedAdvance = (tl.surgeCycles * tl.reach * 0.05) / d;
  const crestDetail = [];
  for (const t of [0.3, 0.6, 1.0, 1.3]) {
    const d1 = s.debug.crestAt(t);
    const d2 = s.debug.crestAt(t + 0.05);
    let advance = d2 - d1;
    if (advance < -tl.reach / 2) advance += tl.reach;
    if (!(d1 >= 0 && d1 < tl.reach && Math.abs(advance - expectedAdvance) < 0.6)) crestOk = false;
    crestDetail.push(`${t}:${d1.toFixed(1)}→${d2.toFixed(1)}(+${advance.toFixed(1)})`);
  }
  h.check(crestOk, `[${id}] 涌动峰沿长度向前传播：每 0.05s 前进 ${expectedAdvance.toFixed(1)} 世界单位（${crestDetail.join(", ")}）`);

  // ---- the cough: flow collapses once per loop and its gap travels downstream -----------------
  const coughFlow = s.debug.flowAt(0.62);
  const steadyFlow = s.debug.flowAt(0.3);
  const recoveryFlow = s.debug.flowAt(0.75);
  const gapDistance = (0.75 - 0.62) * tl.speed;
  const gapWidth = s.debug.widthAt(0.75, gapDistance);
  const beforeGap = s.debug.widthAt(0.75, 10);
  const afterGap = s.debug.widthAt(0.75, 90);
  h.check(
    coughFlow < 0.2 && steadyFlow > 0.95 && recoveryFlow > 1.1,
    `[${id}] 呛咳：flow(cough+0.07)=${coughFlow.toFixed(3)} < 0.2，稳定期 ${steadyFlow.toFixed(2)}，回涌 ${recoveryFlow.toFixed(2)} > 1.1`,
  );
  h.check(
    gapWidth < 0.2 && beforeGap > 0.8 && afterGap > 1.2,
    `[${id}] 呛咳造成的流缺口随时间向下游传播：t=0.75s 时 d≈${gapDistance.toFixed(0)} 处半宽 ${gapWidth.toFixed(2)}（10 处 ${beforeGap.toFixed(2)}，90 处 ${afterGap.toFixed(2)}）`,
  );

  // ---- the tip curls up into smoke ------------------------------------------------------------
  const flowPoint = s.debug.flowPoint(0.7, 0.5 * tl.reach, { facing: DEFAULT_FACING, resolveAnchor: query });
  const flowAlong = (flowPoint.x - s.debug.nozzleAt(query, 0.7, DEFAULT_FACING).x) * DEFAULT_FACING.x + (flowPoint.y - s.debug.nozzleAt(query, 0.7, DEFAULT_FACING).y) * DEFAULT_FACING.y;
  h.check(Math.abs(flowAlong - 0.5 * tl.reach) < 1.5, `[${id}] debug.flowPoint(t,d) 返回流中心线上沿 facing 距离 d 处（d=${(0.5 * tl.reach).toFixed(1)}，实测 ${flowAlong.toFixed(1)}）`);
  const tipWorld = s.debug.streamPointAt(0.6, tl.reach, { facing: DEFAULT_FACING, resolveAnchor: query });
  const nozzle = s.debug.nozzleAt(query, 0.6, DEFAULT_FACING);
  const right = { x: -DEFAULT_FACING.y, y: DEFAULT_FACING.x };
  let curlAbove = 0;
  for (const q of s.debug.curlOf(s.defaultSeed).smoke) {
    const state = s.debug.curlParticleAt(nozzle, DEFAULT_FACING, right, q, s.debug.loopTime(0.6).time);
    if (state.active && state.world.z > tipWorld.z) curlAbove += 1;
  }
  let smokeOk = true;
  for (const k of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
    if (!colorSet(effectTrace(host, s, k * d).fills).has(colors.smoke)) smokeOk = false;
  }
  h.check(curlAbove >= 3 && smokeOk, `[${id}] 末端上卷成烟：t=0.6s 有 ${curlAbove} 个烟团高于流轴末端，整循环 7 个相位都有烟色 ${colors.smoke}`);

  // ---- burning drops fall, land and burn out on the floor ------------------------------------
  const falling = [];
  let onFloorFrames = 0;
  let forwardOk = true;
  let totalDrops = 0;
  for (let i = 0; i < 24; i += 1) {
    const t = (i / 24) * d;
    const drops = s.debug.dropsAt(t, { facing: DEFAULT_FACING, resolveAnchor: query, seed: s.defaultSeed, });
    if (drops.some((drop) => drop.onFloor)) onFloorFrames += 1;
    for (const drop of drops) {
      totalDrops += 1;
      const state = s.debug.dropWorldAt(nozzle, DEFAULT_FACING, right, drop.drop, drop.age);
      const later = s.debug.dropWorldAt(nozzle, DEFAULT_FACING, right, drop.drop, Math.min(drop.age + 0.25, drop.drop.life));
      if (!(later.z < state.z || later.onFloor)) falling.push(`${drop.drop.i}@${drop.age.toFixed(2)}`);
      if (!(drop.forward > 0)) forwardOk = false;
    }
  }
  h.check(falling.length === 0 && forwardOk, `[${id}] 燃滴下坠：${totalDrops} 个活跃燃滴都在 0.25s 内下降或落地，全部位于喷嘴前方`);
  h.check(onFloorFrames >= 2, `[${id}] 燃滴落地燃烧：24 个采样帧中有 ${onFloorFrames} 帧存在已落地燃滴`);

  // ---- warm floor light is a ground item anchored ahead of the nozzle ------------------------
  let groundOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const plan = host.plan(s, 0.7, { seed: s.defaultSeed, facing: f });
    const item = plan.items.all.find((candidate) => candidate.id === "flamethrower-ground");
    if (!item || item.layer !== "ground") {
      groundOk = false;
      continue;
    }
    const nozzleFacing = s.debug.nozzleAt(resolverFor(s, f), 0.7, f);
    const want = { x: nozzleFacing.x + f.x * tl.groundForward, y: nozzleFacing.y + f.y * tl.groundForward };
    if (dist2(item.groundPoint, want) > EPS) groundOk = false;
  }
  h.check(groundOk, `[${id}] 贴地暖光是 ground 项、锚在喷嘴沿 facing 前方 ${tl.groundForward} 世界单位（八方向 1e-9）`);

  // ---- the seam is a normal step of motion ---------------------------------------------------
  const beforeSeam = effectTrace(host, s, d - 1 / 30).fills.length;
  const atSeam = effectTrace(host, s, 0).fills.length;
  h.check(relDiff(beforeSeam, atSeam) < 0.15, `[${id}] 接缝相邻帧像素数差小（d-1/30s ${beforeSeam} fills vs 0s ${atSeam} fills, 相对差 ${(relDiff(beforeSeam, atSeam) * 100).toFixed(1)}% < 15%）`);
  h.check(effectHash(host, s, d - 1e-6) === effectHash(host, s, 0), `[${id}] 毫秒量化后 t=duration-1e-6 与 t=0 是同一帧（逐位相等）`);
}

// ---- runner -------------------------------------------------------------------------------------

export async function run(h) {
  const host = createSceneHost();
  const samples = [fireBreath, fireball, flamethrower];

  for (const sample of samples) await checkGeneric(h, host, sample);

  // the horizontal side-view originals run through runtime/player.js under the shared DOM stub
  const dom = installDomStub();
  try {
    h.section("side-view original reference players (fire-breath / fireball / flamethrower)");
    for (const sample of samples) {
      try {
        await referencePlayerCheck(h, sample);
      } catch (error) {
        h.fail(`[${sample.id}] 横版原版播放器失败: ${error.message}`);
      }
    }
  } finally {
    dom.restore();
  }

  // data-driven loop acceptance (official batch1-generic drive, two full periods)
  for (const sample of samples) loopDrivingChecks(h, host, sample);

  // per-sample specialty acceptance
  checkFireBreath(h, host);
  checkFireball(h, host);
  checkFlamethrower(h, host);

  // whole-scene smoke: the real host still renders a complete crisp frame for each sample
  h.section("whole-scene render smoke (real host)");
  for (const sample of samples) {
    const frame = host.render(sample, sample.duration * 0.37, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    h.check(frame.fills.length > 300 && frame.pixels > 500, `[${sample.id}] 整场景帧有实体内容 (${frame.fills.length} fills, ${frame.pixels} px)`);
    h.check(nonIntegerFills(frame).length === 0, `[${sample.id}] 整场景帧整数像素`);
  }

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
    console.log(`\nok 3 samples, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}