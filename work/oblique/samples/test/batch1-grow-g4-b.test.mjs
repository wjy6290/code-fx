// Grow-C line C, part G4-b acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-b.test.mjs
//
// Covers the three moves/spell combinations of the G4-b sub-batch through the *real* gallery scene host
// (work/oblique/scene):
//   * ice-lance-throw (pixelfx moves/ice-lance-throw): hand charge on the live hand anchor, the lance leaves the
//     captured throw hand at 0.8 s, flies a world-space lerp with its own height arc, and bursts exactly on the
//     captured target hit anchor at 1.14 s; the frost patch sits on the captured target feet, the snowflakes fly
//     3D trajectories and settle, and moving the caster after the throw cannot bend the captured path;
//   * lightning-call (pixelfx moves/lightning-call): the warning sigil is a ground item on the fixed target feet
//     anchor, present strictly before the strike; the bolt's trunk starts at world z = 120 (off the top of the
//     design frame) and ends exactly on the captured hit anchor at 0.76 s; the 1.04 s and 1.26 s aftershocks are
//     separate bolt items with their own life windows, and the scorch/cracks sit on the fixed feet anchor;
//   * meteor-call (pixelfx moves/meteor-call): the magic circle is a ground-layer item frozen on the caster's
//     feet captured at t = 0 (independent from the falling rock item), the meteor's z decreases monotonically to
//     the captured hit anchor at 2.05 s, the blast is centred on that hit anchor, and the thrown rock chunks
//     really bounce off the floor before they settle.
//
// Plus the generic delivery floor of GROW-C-SPEC.md §7 (interface, determinism/jump-to-time, 8 directions,
// integer pixels, one-shot tail, seed sensitivity, reference player, performance) and the shared
// "real character pixels vs the resolved hit hook" check (eight directions, CHARACTER_PALETTES.target.chest).

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import {
  createSceneHost,
  EIGHT_DIRECTIONS,
  hashAt,
  nonIntegerFills,
  paintMap,
  sampleTimes,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, CHARACTER_PALETTES, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as ice from "../fx/ice-lance-throw.mjs";
import * as lightning from "../fx/lightning-call.mjs";
import * as meteor from "../fx/meteor-call.mjs";

export const title = "grow-C G4-b moves: ice-lance-throw + lightning-call + meteor-call (fixed-time anchors, compressed one-shot tails)";

const EPS = 1e-9;
const DEFAULT_FACING = { x: 1, y: 0 };

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const xyDist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
function groundItemById(plan, id) {
  return plan.items.all.find((item) => item.id === id && item.layer === "ground") ?? null;
}
function worldItemById(plan, id) {
  return plan.items.all.find((item) => item.id === id && item.layer === "world") ?? null;
}
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
function countPlanItems(plan) {
  return plan.counts.effectGround + plan.counts.effectWorld + plan.counts.effectScreen;
}
/** Number of fills with exactly `color` inside a radius of a design-space point. */
function colorPixelCount(frame, center, radius, color) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`);
      if (entry && entry.color === color) count++;
    }
  }
  return count;
}

// ---- generic delivery floor (GROW-C-SPEC.md §7, adapted from batch1-melee) ----------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(sample.loop === false, `[${id}] G4-b moves group is one-shot (loop=false)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内 (${keyTimes.join(" < ")})`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug.timeline 遥测钩子`);
  h.check(sample.debug.timeline.duration === sample.duration, `[${id}] debug.timeline.duration == duration`);

  // deterministic frames + jump-to-time (evaluate a late frame first, then early frames again)
  const probeTimes = [...new Set([sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78])];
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

  // one-shot lifecycle: content right before the end, [] at/after the duration
  const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
  h.check(countPlanItems(lastPlan) > 0, `[${id}] 结束前一帧仍有内容 (${countPlanItems(lastPlan)} 个绘制项)`);
  const fallback = resolverFor(sample);
  h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
  h.check(sample.frameAt(sample.duration + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 0, y: 0 }, resolveAnchor: fallback })), `[${id}] NaN 时间容错`);

  // seed sensitivity (the batch gate requires seeded noise to reach the frame)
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
    h.check(first === (lastCompositedImage(canvas) ? hashBuffer(lastCompositedImage(canvas).data) : 0), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }

  // performance: frameAt + host render well under 40ms in Node at 320x180
  const started = nowMs();
  const times = sampleTimes(sample.duration, 6);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- real target pixels vs the captured hit hook (eight directions) ------------------------------
/**
 * Two independent eight-direction checks per sample:
 *   1. the *rendered* target chest pixels (screened through the frame's paint map) sit on the resolved
 *      `target.hit@hitT` projection. Rendered at `clearT`, a frame where this sample's effect does not yet cover
 *      the chest — the sprite/anchor agreement is what is being measured, not the effect's own flash.
 *   2. the `recordCharacterPixels` snapshot of the target at the exact hit time keeps a chest pixel within
 *      2.5 px of the same resolved hit hook (the snapshot is immune to any effect draw on top).
 */
function checkTargetPixelAlignment(h, host, sample, { clearT, hitT }) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worstRender = 0;
  let worstDir = "";
  let snapshotOk = true;
  const snapshotDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", hitT, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sample, clearT, { seed: sample.defaultSeed, facing });
    const map = paintMap(frame.fills);
    let best = Infinity;
    for (const [key, entry] of map) {
      if (entry.color !== CHARACTER_PALETTES.target.chest) continue;
      const comma = key.indexOf(",");
      const x = Number(key.slice(0, comma));
      const y = Number(key.slice(comma + 1));
      const d = Math.hypot(x + 0.5 - hitPx.x, y + 0.5 - hitPx.y);
      if (d < best) best = d;
    }
    if (!Number.isFinite(best)) best = 999;
    if (best > worstRender) {
      worstRender = best;
      worstDir = direction.id;
    }
    // the target sprite faces the caster, exactly like the scene host does
    const casterFeet = resolveSceneAnchor("caster", "feet", hitT, { facing, registry });
    const toward = { x: casterFeet.x - hit.x, y: casterFeet.y - hit.y };
    const len = Math.hypot(toward.x, toward.y) || 1;
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: { x: toward.x / len, y: toward.y / len },
      sceneFacing: facing,
      time: hitT,
      registry,
    });
    const chest = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chest) {
      snapshotOk = false;
      snapshotDetails.push(`${direction.id}:missing`);
      continue;
    }
    const d = Math.hypot(chest.x + 0.5 - hitPx.x, chest.y + 0.5 - hitPx.y);
    if (d > 2.5) {
      snapshotOk = false;
      snapshotDetails.push(`${direction.id}:${d.toFixed(2)}px`);
    }
  }
  host.setFacing(DEFAULT_FACING);
  h.check(
    worstRender <= 1.5,
    `[${id}] 八方向真实目标胸口像素（渲染帧，t=${clearT}s）与 resolveAnchor(target,hit,${hitT.toFixed(2)}s) 对齐（最差 ${worstDir} ${worstRender.toFixed(2)}px ≤1.5px）`,
  );
  h.check(
    snapshotOk,
    `[${id}] 八方向 characterPixels 像素快照（命中时刻）与命中挂点一致（≤2.5px）${snapshotDetails.length ? `；越界 ${snapshotDetails.join(", ")}` : ""}`,
  );
}

// ---- ice-lance-throw specific acceptance --------------------------------------------------------
function checkIceLance(h, host) {
  const id = "ice-lance-throw";
  const { timeline } = ice.debug;
  h.section(`[${id}] acceptance: captured throw hand / arc flight / snowflake burst on the hit anchor`);

  // ---- upstream beats and the documented tail compression --------------------------------------
  h.check(timeline.chargeStart === 0.06 && timeline.throwT === 0.8 && timeline.fly === 0.34, `[${id}] upstream 节拍 0.06 蓄力 / 0.8 掷出 / 0.34 飞行不变`);
  h.check(Math.abs(timeline.hitT - 1.14) < 1e-12, `[${id}] upstream HIT = THROW + FLY = 1.140s（飞行/命中时刻未压缩）`);
  h.check(ice.duration === 2.8 && Math.abs(timeline.upstreamDuration - 4.34) < 1e-9, `[${id}] 尾段压缩：上游 ${timeline.upstreamDuration.toFixed(2)}s → 2.8s（description 已注明）`);
  h.check(/压缩尾段/.test(ice.description), `[${id}] description 说明压缩尾段`);

  // ---- fixed-time anchors are exactly the scene queries for all eight facings -------------------
  const query = resolverFor(ice);
  const anchors = ice.debug.castAnchors(query, DEFAULT_FACING);
  h.check(dist3(anchors.launch, query("caster", "hand", timeline.throwT)) < EPS, `[${id}] launch == resolveAnchor(caster,hand,0.8s) (1e-9)`);
  h.check(dist3(anchors.hit, query("target", "hit", timeline.hitT)) < EPS, `[${id}] hit == resolveAnchor(target,hit,1.14s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", timeline.hitT)) < EPS, `[${id}] targetFeet == resolveAnchor(target,feet,1.14s) (1e-9)`);
  let facingAnchorsOk = true;
  let facingAnchorsDetail = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(ice, f);
    const cap = ice.debug.castAnchors(facingQuery, f);
    if (dist3(cap.launch, facingQuery("caster", "hand", timeline.throwT)) > EPS) facingAnchorsOk = false;
    if (dist3(cap.hit, facingQuery("target", "hit", timeline.hitT)) > EPS) facingAnchorsOk = false;
    if (dist3(cap.targetFeet, facingQuery("target", "feet", timeline.hitT)) > EPS) facingAnchorsOk = false;
    facingAnchorsDetail.push(`${direction.id}:launch(${cap.launch.x.toFixed(1)},${cap.launch.y.toFixed(1)})`);
  }
  h.check(facingAnchorsOk, `[${id}] 八方向固定时刻捕获都与真实场景挂点逐点相等 (1e-9; ${facingAnchorsDetail.slice(0, 3).join(" / ")} …)`);
  h.check(dist3(anchors.launch, anchors.hit) > 100, `[${id}] 发射手部与命中受击点相距 ${dist3(anchors.launch, anchors.hit).toFixed(1)} 世界单位（远程投射）`);

  // ---- the lance appears exactly at the captured hand on the throw frame ------------------------
  const throwPlan = host.plan(ice, timeline.throwT, { seed: ice.defaultSeed });
  const lanceItem = worldItemById(throwPlan, "ice-lance");
  h.check(!!lanceItem && dist3(lanceItem.lanceWorld, anchors.launch) < EPS, `[${id}] 0.8s 冰枪出现在捕获手部锚点 (1e-9)`);
  h.check(!!lanceItem && Math.abs(lanceItem.groundPoint.x - anchors.launch.x) < EPS && Math.abs(lanceItem.groundPoint.y - anchors.launch.y) < EPS, `[${id}] 0.8s 冰枪 groundPoint == 手部锚点 x/y`);
  const beforeThrow = host.plan(ice, timeline.throwT - 0.01, { seed: ice.defaultSeed });
  h.check(!itemById(beforeThrow, "ice-lance") && !itemById(beforeThrow, "ice-lance-shadow"), `[${id}] 掷出前一帧还没有冰枪/投影（出手拍精确）`);
  const throwState = ice.debug.stateAt({ resolveAnchor: query, t: timeline.throwT, facing: DEFAULT_FACING });
  h.check(dist3(throwState.lance.world, anchors.launch) < EPS, `[${id}] stateAt(0.8).lance.world == 手部锚点 (1e-9)`);

  // ---- the flight keeps its own height arc and the exact captured hit point --------------------
  const midT = (timeline.throwT + timeline.hitT) / 2;
  const mid = ice.debug.flightAt(anchors, midT);
  const linearMidZ = anchors.launch.z + (anchors.hit.z - anchors.launch.z) * mid.p;
  h.check(mid.world.z - linearMidZ > 4, `[${id}] 飞行中段 z 高出端点线性插值 ${(mid.world.z - linearMidZ).toFixed(2)} 世界单位（高度弧，arc=${timeline.arc}）`);
  h.check(Math.abs(ice.debug.flightAt(anchors, timeline.throwT).height) < EPS && Math.abs(ice.debug.flightAt(anchors, timeline.hitT).height) < EPS, `[${id}] 弧在出手/命中两端高度差为 0`);
  let monotonicArc = true;
  for (let k = 1; k < 10; k++) {
    const a = ice.debug.flightAt(anchors, timeline.throwT + ((timeline.hitT - timeline.throwT) * k) / 10);
    const b = ice.debug.flightAt(anchors, timeline.throwT + ((timeline.hitT - timeline.throwT) * (k + 1)) / 10);
    if (k < 5 && !(b.height > a.height)) monotonicArc = false;
    if (k > 5 && !(b.height < a.height)) monotonicArc = false;
  }
  h.check(monotonicArc, `[${id}] 高度弧先升后降（单一顶点在飞行中段）`);
  const hitState = ice.debug.stateAt({ resolveAnchor: query, t: timeline.hitT, facing: DEFAULT_FACING });
  h.check(dist3(hitState.lance.world, anchors.hit) < EPS && dist3(hitState.burst.world, anchors.hit) < EPS, `[${id}] 1.14s 冰枪/爆点精确等于 target.hit@1.14 (1e-9)`);
  const hitPlan = host.plan(ice, timeline.hitT, { seed: ice.defaultSeed });
  const burstItem = worldItemById(hitPlan, "ice-snow-burst");
  h.check(!!burstItem && dist3(burstItem.hitWorld, anchors.hit) < EPS, `[${id}] 命中帧雪花爆 hitWorld == 受击挂点 (1e-9)`);
  const beforeHit = host.plan(ice, timeline.hitT - 1e-6, { seed: ice.defaultSeed });
  h.check(!itemById(beforeHit, "ice-snow-burst") && !itemById(beforeHit, "ice-frost-ground"), `[${id}] 命中前一瞬还没有雪花爆/霜冻（命中拍精确）`);

  // ---- ground frost sits on the captured target feet -------------------------------------------
  const frostGround = groundItemById(hitPlan, "ice-frost-ground");
  h.check(!!frostGround, `[${id}] 命中帧有 ground 层冰霜`);
  h.check(
    !!frostGround && Math.abs(frostGround.groundPoint.x - anchors.targetFeet.x) < EPS && Math.abs(frostGround.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 地面霜冻 groundPoint == resolveAnchor(target,feet,1.14s) (1e-9)`,
  );
  const groundEntry = hitPlan.ground.find((entry) => entry.id === "ice-frost-ground");
  h.check(!!groundEntry && Math.abs(groundEntry.groundPoint.x - anchors.targetFeet.x) < EPS, `[${id}] plan.ground 排序项 groundPoint 同步（ground 层）`);
  const shockGround = groundItemById(hitPlan, "ice-cold-shock");
  h.check(!!shockGround && dist3(shockGround.hitWorld, anchors.hit) < EPS, `[${id}] 冷气冲击环 hitWorld == 受击挂点`);

  // ---- snowflakes fly on 3D trajectories, land on the floor and settle ------------------------
  const snowEarly = ice.debug.snowAt(anchors, ice.defaultSeed, timeline.hitT + 0.15);
  const snowLate = ice.debug.snowAt(anchors, ice.defaultSeed, timeline.hitT + 1.2);
  h.check(snowEarly.length >= 8, `[${id}] 命中 0.15s 后已有 ${snowEarly.length} 片雪花在飞`);
  h.check(snowEarly.every((flake) => flake.world.z >= 0), `[${id}] 雪花轨迹不穿地（z ≥ 0）`);
  h.check(snowLate.some((flake) => flake.rest && flake.world.z === 0), `[${id}] 雪花最终落地（z === 0）并进入融化/残留状态`);
  h.check(snowEarly.some((flake) => flake.world.z > anchors.hit.z - 2) || snowEarly.some((flake) => flake.world.z > 8), `[${id}] 雪花沿高度方向散开（命中高度附近仍有 z>8 的雪花）`);

  // ---- fixed-time capture: late body movement cannot bend committed geometry --------------------
  const baseAnchors = ice.debug.castAnchors(query, DEFAULT_FACING);
  // variant A: the caster walks AFTER the hit — every committed anchor was captured before that, so the lance
  // path, the burst and the frozen frost floor must stay bit-for-bit identical.
  const lateMover = {
    ...ice,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 1.3 ? 40 * Math.min(1, (t - 1.3) / 0.15) : 0;
          return { x: -70 + extra, y: 34 + extra * 0.4, z: 0 };
        },
      },
    },
  };
  const lateQuery = resolverFor(lateMover);
  const lateAnchors = ice.debug.castAnchors(lateQuery, DEFAULT_FACING);
  h.check(
    dist3(lateAnchors.launch, baseAnchors.launch) < EPS && dist3(lateAnchors.hit, baseAnchors.hit) < EPS && dist3(lateAnchors.targetFeet, baseAnchors.targetFeet) < EPS,
    `[${id}] 命中后移动施法者：固定时刻捕获的 launch / hit / targetFeet 逐位不变 (1e-9)`,
  );
  h.check(
    Math.abs(lateQuery("caster", "hand", 2.6).x - query("caster", "hand", 2.6).x) > 20,
    `[${id}] 变体施法者在 2.6s 确实已移到别处（${lateQuery("caster", "hand", 2.6).x.toFixed(1)} vs ${query("caster", "hand", 2.6).x.toFixed(1)}）`,
  );
  const lateFlightPlan = host.plan(lateMover, 1.0, { seed: ice.defaultSeed });
  const lateLance = worldItemById(lateFlightPlan, "ice-lance");
  h.check(!!lateLance && dist3(lateLance.lanceWorld, ice.debug.flightAt(baseAnchors, 1.0).world) < EPS, `[${id}] 后段位移改变后，1.0s 冰枪世界点仍逐位相同（跳帧同一轨迹）`);
  const lateHitPlan = host.plan(lateMover, timeline.hitT, { seed: ice.defaultSeed });
  const lateBurst = worldItemById(lateHitPlan, "ice-snow-burst");
  const lateFrost = groundItemById(lateHitPlan, "ice-frost-ground");
  const lateTailPlan = host.plan(lateMover, 2.5, { seed: ice.defaultSeed });
  const lateTailFrost = groundItemById(lateTailPlan, "ice-frost-ground");
  h.check(
    !!lateBurst && dist3(lateBurst.hitWorld, baseAnchors.hit) < EPS && !!lateFrost && xyDist(lateFrost.groundPoint, baseAnchors.targetFeet) < EPS,
    `[${id}] 命中点/脚点霜冻不随后段位移改变（固定时刻捕获，1e-9）`,
  );
  h.check(!!lateTailFrost && xyDist(lateTailFrost.groundPoint, baseAnchors.targetFeet) < EPS, `[${id}] 2.5s 霜冻地面仍冻结在捕获脚点（整条尾巴不受后段位移影响）`);
  // variant B: the caster moves DURING the charge — the charge follows the live hand, and the launch is the
  // scene hand queried at the fixed throw frame (0.8 s), not a stale point from before the cast.
  const chargeMover = {
    ...ice,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 0.2 ? 30 * Math.min(1, (t - 0.2) / 0.3) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
    },
  };
  const chargeQuery = resolverFor(chargeMover);
  const chargeHandLive = ice.debug.chargeHand(chargeQuery, 0.5, DEFAULT_FACING);
  const baseHandLive = ice.debug.chargeHand(query, 0.5, DEFAULT_FACING);
  const chargeLaunch = ice.debug.castAnchors(chargeQuery, DEFAULT_FACING).launch;
  const chargePlan = host.plan(chargeMover, 0.5, { seed: ice.defaultSeed });
  const chargeOrb = worldItemById(chargePlan, "ice-charge-orb");
  h.check(dist3(chargeHandLive, baseHandLive) > 20, `[${id}] 蓄力跟随实时手部锚点（移动施法者在 0.5s 手部差 ${dist3(chargeHandLive, baseHandLive).toFixed(1)} 世界单位）`);
  h.check(
    !!chargeOrb && Math.abs(chargeOrb.groundPoint.x - chargeHandLive.x) < EPS && Math.abs(chargeOrb.groundPoint.y - chargeHandLive.y) < EPS,
    `[${id}] 蓄力光球 groundPoint == resolveAnchor(caster,hand,当前时刻)（实时手部）`,
  );
  h.check(
    dist3(chargeLaunch, chargeQuery("caster", "hand", timeline.throwT)) < EPS && dist3(chargeLaunch, query("caster", "hand", timeline.throwT)) > 20,
    `[${id}] launch 取出手时刻(0.8s)的场景手部：移动过的施法者掷出点跟着场景（差 ${dist3(chargeLaunch, query("caster", "hand", timeline.throwT)).toFixed(1)}）`,
  );

  // ---- eight directions: projected heading + capture + crisp frames ----------------------------
  let headingOk = true;
  let facingHitOk = true;
  const facingHashes = new Set();
  const headingDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(ice, f);
    const cap = ice.debug.castAnchors(facingQuery, f);
    const t = 0.98;
    const a = ice.debug.flightAt(cap, t);
    const b = ice.debug.flightAt(cap, t + 0.02);
    const p0 = host.api.project(a.world);
    const p1 = host.api.project(b.world);
    const expected = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const got = ice.debug.screenHeading(host.api.project, cap, t);
    const diff = Math.abs(Math.atan2(Math.sin(got - expected), Math.cos(got - expected)));
    if (diff > 1e-9) headingOk = false;
    headingDetails.push(`${direction.id}:${got.toFixed(2)}`);
    const frame = host.render(ice, t, { seed: ice.defaultSeed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingHitOk = false;
    const plan = host.plan(ice, timeline.hitT, { seed: ice.defaultSeed, facing: f });
    const item = worldItemById(plan, "ice-snow-burst");
    if (!item || dist3(item.hitWorld, facingQuery("target", "hit", timeline.hitT)) > EPS) facingHitOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(headingOk, `[${id}] 八方向冰枪本体的屏幕朝向 == 投影飞行方向（投影后朝向，1e-9; ${headingDetails.slice(0, 3).join(", ")} …）`);
  h.check(facingHitOk, `[${id}] 八方向命中帧 hitWorld 均等于该方向固定时刻受击挂点，且帧非空/整数像素`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向飞行帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- tail: the frozen floor lingers to the very last frame ----------------------------------
  const lastPlan = host.plan(ice, ice.duration - 1e-3, { seed: ice.defaultSeed });
  h.check(!!itemById(lastPlan, "ice-frost-ground"), `[${id}] 结束前一帧仍有霜冻地面（余霜收尾到 2.8s）`);
  const lateSnow = ice.debug.snowAt(anchors, ice.defaultSeed, ice.duration - 1e-3);
  h.check(lateSnow.every((flake) => flake.world.z === 0), `[${id}] 结束前雪花都已落地（无空中残留）`);
}

// ---- lightning-call specific acceptance ---------------------------------------------------------
function checkLightningCall(h, host) {
  const id = "lightning-call";
  const { timeline } = lightning.debug;
  h.section(`[${id}] acceptance: fixed-feet warning sigil / high-z bolt / two aftershocks`);

  // ---- upstream beats unchanged ----------------------------------------------------------------
  h.check(timeline.boltT === 0.76 && timeline.after1 === 1.04 && timeline.after2 === 1.26, `[${id}] upstream 落雷 0.76s / 余震 1.04s、1.26s 不变`);
  h.check(lightning.duration === 3 && timeline.upstreamDuration === 3, `[${id}] 上游 3.0s 原时长保留`);
  h.check(timeline.topZ >= 100, `[${id}] 闪电柱顶世界高度 z = ${timeline.topZ} ≥ 100（高 z 天降）`);

  const query = resolverFor(lightning);
  const anchors = lightning.debug.castAnchors(query, DEFAULT_FACING);
  h.check(dist3(anchors.hit, query("target", "hit", timeline.boltT)) < EPS, `[${id}] hit == resolveAnchor(target,hit,0.76s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", timeline.boltT)) < EPS, `[${id}] targetFeet == resolveAnchor(target,feet,0.76s) (1e-9)`);

  // ---- the warning sigil: present strictly before the hit, on the fixed feet anchor -------------
  const sigilPlan = host.plan(lightning, 0.3, { seed: lightning.defaultSeed });
  const sigil = groundItemById(sigilPlan, "lightning-sigil");
  h.check(!!sigil, `[${id}] 命中前目标脚下有 ground 层符文预警 (t=0.3s)`);
  h.check(
    !!sigil && Math.abs(sigil.groundPoint.x - anchors.targetFeet.x) < EPS && Math.abs(sigil.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 预警符 groundPoint == resolveAnchor(target,feet,0.76s) (1e-9)`,
  );
  const sigilPlanLate = host.plan(lightning, 0.6, { seed: lightning.defaultSeed });
  const sigilGroundEntry = sigilPlanLate.ground.find((entry) => entry.id === "lightning-sigil");
  h.check(!!sigilGroundEntry && Math.abs(sigilGroundEntry.groundPoint.x - anchors.targetFeet.x) < EPS, `[${id}] 预警符在命中前 0.6s 仍固定在脚点（ground 层排序项一致）`);
  const afterHitPlan = host.plan(lightning, timeline.boltT + 0.1, { seed: lightning.defaultSeed });
  h.check(!itemById(afterHitPlan, "lightning-sigil"), `[${id}] 命中后预警符消失（0.86s 已清理）`);
  h.check(!itemById(host.plan(lightning, 1.04, { seed: lightning.defaultSeed }), "lightning-sigil"), `[${id}] 余震阶段不再有预警符`);

  // ---- the bolt: top off the top of the design frame, bottom exactly on the hit anchor ----------
  const boltPlan = host.plan(lightning, timeline.boltT, { seed: lightning.defaultSeed });
  const bolt = worldItemById(boltPlan, "lightning-bolt");
  h.check(!!bolt, `[${id}] 0.76s 有闪电柱 item`);
  h.check(!!bolt && bolt.topWorld.z === 120 && bolt.topWorld.z >= 100, `[${id}] 闪电柱顶端世界 z = ${bolt?.topWorld.z} ≥ 100`);
  const topScreen = bolt ? host.api.project(bolt.topWorld) : null;
  h.check(!!topScreen && topScreen.y < 0, `[${id}] 闪电柱顶端投影 y=${topScreen?.y.toFixed(1)} < 0（伸出画面顶部，可出画）`);
  h.check(!!bolt && dist3(bolt.hitWorld, anchors.hit) < EPS, `[${id}] 闪电落点 hitWorld == 受击挂点 (1e-9)`);
  const trunk = lightning.debug.boltTrunk(anchors, 0, lightning.defaultSeed);
  h.check(trunk.length > 16, `[${id}] 闪电主干为世界坐标折线（${trunk.length} 点）`);
  h.check(dist3(trunk[trunk.length - 1], anchors.hit) < EPS, `[${id}] 主干终点逐位等于 target.hit@0.76 (1e-9)`);
  h.check(trunk[0].z === timeline.topZ && trunk[trunk.length - 1].z === anchors.hit.z, `[${id}] 主干从 z=${timeline.topZ} 落到命中 z=${anchors.hit.z.toFixed(2)}`);
  const beforeBolt = host.plan(lightning, timeline.boltT - 1e-6, { seed: lightning.defaultSeed });
  h.check(!itemById(beforeBolt, "lightning-bolt"), `[${id}] 0.76s 前没有闪电柱（落雷拍精确）`);
  const state = lightning.debug.stateAt({ resolveAnchor: query, t: timeline.boltT, facing: DEFAULT_FACING });
  h.check(!!state.bolt && state.bolt.level === 1 && dist3(state.bolt.trunk.at(-1), anchors.hit) < EPS, `[${id}] 落雷首帧亮度 = 1 且主干末端 == 受击挂点`);

  // ---- the two aftershocks are separate items with their own windows ----------------------------
  const after1Plan = host.plan(lightning, timeline.after1, { seed: lightning.defaultSeed });
  const after2Plan = host.plan(lightning, timeline.after2, { seed: lightning.defaultSeed });
  const shock1 = worldItemById(after1Plan, "lightning-aftershock-1");
  const shock2 = worldItemById(after2Plan, "lightning-aftershock-2");
  h.check(!!shock1 && dist3(shock1.hitWorld, anchors.hit) < EPS, `[${id}] 1.04s 第一次余震 item 存在且落点 == 受击挂点`);
  h.check(!!shock2 && dist3(shock2.hitWorld, anchors.hit) < EPS, `[${id}] 1.26s 第二次余震 item 存在且落点 == 受击挂点`);
  h.check(lightning.debug.strikeLevel(0) === 1 && lightning.debug.strikeLevel(0.1) > 0 && lightning.debug.strikeLevel(0.25) === 0, `[${id}] 落雷/余震首帧亮度 = 1，随后按 upstream FLICK 表闪烁并在 0.25s 内熄灭（age 计）`);
  const cleared = host.plan(lightning, 1.62, { seed: lightning.defaultSeed });
  h.check(
    !itemById(cleared, "lightning-aftershock-1") && !itemById(cleared, "lightning-aftershock-2") && !itemById(cleared, "lightning-bolt") && !!itemById(cleared, "lightning-channel"),
    `[${id}] 1.62s 时两次余震与主闪电 item 都已清理（冷却通道仍在，按设计持续到 1.7s）`,
  );
  const afterChannel = host.plan(lightning, 1.76, { seed: lightning.defaultSeed });
  h.check(!itemById(afterChannel, "lightning-channel") && !itemById(afterChannel, "lightning-bolt"), `[${id}] 1.76s 时冷却通道也已清理`);

  // ---- ground: scorch + Lichtenberg cracks on the fixed feet anchor -----------------------------
  const scorch = groundItemById(boltPlan, "lightning-scorch");
  h.check(!!scorch, `[${id}] 命中帧有 ground 层焦痕`);
  h.check(
    !!scorch && Math.abs(scorch.groundPoint.x - anchors.targetFeet.x) < EPS && Math.abs(scorch.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 焦痕 groundPoint == resolveAnchor(target,feet,0.76s) (1e-9)`,
  );
  h.check(!!scorch && dist3(scorch.hitWorld, anchors.hit) < EPS, `[${id}] 焦痕 hitWorld == 受击挂点`);
  const cracks = lightning.debug.cracksAround(anchors.targetFeet, lightning.defaultSeed);
  const trunkBranches = cracks.filter((branch) => branch.pts[0][0] === anchors.targetFeet.x && branch.pts[0][1] === anchors.targetFeet.y);
  h.check(
    trunkBranches.length === 6 && cracks.length >= 6 && cracks.every((branch) => branch.pts.length > 2),
    `[${id}] 地面 Lichtenberg 裂纹 ${cracks.length} 条中 6 条主干从捕获脚点出发（世界坐标；含分叉）`,
  );

  // ---- residual static follows the live hand (direction-sensitive tail) ------------------------
  const livePlan = host.plan(lightning, 1.2, { seed: lightning.defaultSeed });
  const liveItem = worldItemById(livePlan, "lightning-hand-static");
  h.check(!!liveItem, `[${id}] 1.2s（0.4×duration）仍有手部余电 item（方向敏感尾段）`);
  const handAt12 = lightning.debug.liveHand(query, 1.2, DEFAULT_FACING);
  h.check(!!liveItem && Math.abs(liveItem.groundPoint.x - handAt12.x) < EPS && Math.abs(liveItem.groundPoint.y - handAt12.y) < EPS, `[${id}] 手部余电 groundPoint == 当前手部锚点 resolveAnchor(caster,hand,1.2s)`);
  h.check(!itemById(host.plan(lightning, 2.0, { seed: lightning.defaultSeed }), "lightning-hand-static"), `[${id}] 2.0s 时手部余电已消散`);

  // ---- eight directions: the sigil/charge/hit anchors rotate correctly -------------------------
  let facingAnchorsOk = true;
  let facingFramesOk = true;
  const facingHashes = new Set();
  const handSpread = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(lightning, f);
    const cap = lightning.debug.castAnchors(facingQuery, f);
    if (dist3(cap.hit, facingQuery("target", "hit", timeline.boltT)) > EPS) facingAnchorsOk = false;
    if (dist3(cap.targetFeet, facingQuery("target", "feet", timeline.boltT)) > EPS) facingAnchorsOk = false;
    const hand = lightning.debug.liveHand(facingQuery, 0.5, f);
    if (dist3(hand, facingQuery("caster", "hand", 0.5)) > EPS) facingAnchorsOk = false;
    handSpread.push(hand.x);
    const frame = host.render(lightning, 0.5, { seed: lightning.defaultSeed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingFramesOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingAnchorsOk, `[${id}] 八方向预警符/命中/手部锚点都等于真实场景挂点 (1e-9)`);
  h.check(new Set(handSpread.map((v) => v.toFixed(3))).size === 8, `[${id}] 八方向手部锚点各不相同（蓄力/余电跟随实时手部旋转）`);
  h.check(facingFramesOk && facingHashes.size >= 6, `[${id}] 八方向蓄力帧非空/整数像素且方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- tail: the floor scorch persists to the end ----------------------------------------------
  const lastPlan = host.plan(lightning, lightning.duration - 1e-3, { seed: lightning.defaultSeed });
  h.check(!!itemById(lastPlan, "lightning-scorch"), `[${id}] 结束前一帧仍有焦痕地面（余烟收尾到 3.0s）`);
}

// ---- meteor-call specific acceptance ------------------------------------------------------------
function checkMeteorCall(h, host) {
  const id = "meteor-call";
  const { timeline } = meteor.debug;
  h.section(`[${id}] acceptance: fixed magic circle / monotonic meteor fall / crater + bouncing debris`);

  // ---- upstream beats + documented tail compression -------------------------------------------
  h.check(Math.abs(timeline.meteorStart - 1.43) < 1e-12 && timeline.hitT === 2.05 && timeline.boltT === 1.52, `[${id}] upstream 节拍 1.43 陨石下落 / 1.52 指向 / 2.05 命中不变`);
  h.check(meteor.duration === 3.6 && Math.abs(timeline.upstreamDuration - 6.43) < 1e-9, `[${id}] 尾段压缩：上游 ${timeline.upstreamDuration.toFixed(2)}s → 3.6s（description 已注明）`);
  h.check(/压缩尾段/.test(meteor.description), `[${id}] description 说明压缩尾段`);
  h.check(timeline.startZ >= 120, `[${id}] 陨石出现高度 z = ${timeline.startZ} ≥ 120（高 z 天降）`);

  const query = resolverFor(meteor);
  const anchors = meteor.debug.castAnchors(query, DEFAULT_FACING);
  h.check(
    Math.abs(anchors.circle.x - query("caster", "feet", 0).x) < EPS && Math.abs(anchors.circle.y - query("caster", "feet", 0).y) < EPS,
    `[${id}] 魔法阵圆心 == resolveAnchor(caster,feet,0s) 固定世界点 (1e-9)`,
  );
  h.check(dist3(anchors.hit, query("target", "hit", timeline.hitT)) < EPS, `[${id}] hit == resolveAnchor(target,hit,2.05s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", timeline.hitT)) < EPS, `[${id}] targetFeet == resolveAnchor(target,feet,2.05s) (1e-9)`);

  // ---- the magic circle is a ground item frozen on the captured world point --------------------
  for (const t of [0.3, 1.0, 1.5]) {
    const plan = host.plan(meteor, t, { seed: meteor.defaultSeed });
    const circle = groundItemById(plan, "meteor-circle");
    h.check(
      !!circle && Math.abs(circle.groundPoint.x - anchors.circle.x) < EPS && Math.abs(circle.groundPoint.y - anchors.circle.y) < EPS,
      `[${id}] t=${t}s 魔法阵是 ground 层且 groundPoint 固定为捕获世界点 (1e-9)`,
    );
  }
  const circlePlan = host.plan(meteor, 1.5, { seed: meteor.defaultSeed });
  const circleEntry = circlePlan.ground.find((entry) => entry.id === "meteor-circle");
  h.check(!!circleEntry && Math.abs(circleEntry.groundPoint.x - anchors.circle.x) < EPS, `[${id}] 魔法阵参与 ground 层排序（plan.ground 项 groundPoint 一致）`);
  h.check(!itemById(host.plan(meteor, 2.4, { seed: meteor.defaultSeed }), "meteor-circle"), `[${id}] 2.4s 魔法阵已消散`);
  h.check(!itemById(host.plan(meteor, 0.2, { seed: meteor.defaultSeed }), "meteor-stone"), `[${id}] 施法早期没有陨石 item（法阵/陨石是两个独立阶段）`);

  // fixed world point survives a moving caster (the circle is drawn where the chant began)
  const mover = {
    ...meteor,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 0.6 ? 40 * Math.min(1, (t - 0.6) / 0.2) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
    },
  };
  const moverPlan = host.plan(mover, 1.5, { seed: meteor.defaultSeed });
  const moverCircle = groundItemById(moverPlan, "meteor-circle");
  h.check(
    !!moverCircle && Math.abs(moverCircle.groundPoint.x - anchors.circle.x) < EPS && Math.abs(moverCircle.groundPoint.y - anchors.circle.y) < EPS,
    `[${id}] 施法者后段移动后，魔法阵仍固定在起始世界点（跳帧不变）`,
  );
  // jump-frame invariance of the circle frames themselves
  const expectedLate = host.render(meteor, 1.5, { seed: meteor.defaultSeed }).hash;
  host.render(meteor, 0.3, { seed: meteor.defaultSeed });
  const replayedLate = host.render(meteor, 1.5, { seed: meteor.defaultSeed }).hash;
  h.check(expectedLate === replayedLate, `[${id}] 乱序跳帧后 1.5s 魔法阵帧逐位相同（无帧间状态）`);

  // ---- the meteor and the circle are two independent items ------------------------------------
  const flightPlan = host.plan(meteor, 1.6, { seed: meteor.defaultSeed });
  const stone = worldItemById(flightPlan, "meteor-stone");
  const circleAtFlight = groundItemById(flightPlan, "meteor-circle");
  h.check(!!stone && !!circleAtFlight && stone !== circleAtFlight, `[${id}] 下落期间魔法阵（ground）与陨石（world）是两个独立 item`);
  h.check(!!stone && (stone.layer === "world"), `[${id}] 陨石 item 在 world 层（有高度内容）`);
  const fallAt16 = meteor.debug.fallAt(anchors, DEFAULT_FACING, 1.6);
  h.check(!!stone && dist3(stone.stoneWorld, fallAt16.world) < EPS, `[${id}] 陨石 item stoneWorld == fallAt(1.6s) 世界点 (1e-9)`);
  h.check(
    !!stone && Math.abs(stone.groundPoint.x - fallAt16.ground.x) < EPS && Math.abs(stone.groundPoint.y - fallAt16.ground.y) < EPS,
    `[${id}] 陨石 groundPoint == 其投影地面点（参与深度排序）`,
  );

  // ---- z decreases monotonically during the fall and ends exactly on the hit anchor ------------
  const start = meteor.debug.fallAt(anchors, DEFAULT_FACING, timeline.meteorStart);
  h.check(start.world.z === timeline.startZ, `[${id}] 1.43s 陨石 z = ${timeline.startZ}（起点）`);
  const startScreen = host.api.project(start.world);
  h.check(startScreen.y < 20 && startScreen.y > -20, `[${id}] 陨石起点投影 y=${startScreen.y.toFixed(1)} 在画面顶缘附近（进入画面即开始下落，不是整段在画外）`);
  let monotonic = true;
  let previous = Infinity;
  for (let k = 0; k <= 40; k += 1) {
    const t = timeline.meteorStart + ((timeline.hitT - timeline.meteorStart) * k) / 40;
    const f = meteor.debug.fallAt(anchors, DEFAULT_FACING, t);
    if (!f || f.world.z > previous + 1e-9) monotonic = false;
    previous = f.world.z;
  }
  h.check(monotonic, `[${id}] 1.43–2.05s 陨石 z 单调递减`);
  const end = meteor.debug.fallAt(anchors, DEFAULT_FACING, timeline.hitT);
  h.check(dist3(end.world, anchors.hit) < EPS, `[${id}] 2.05s 陨石终点精确等于 target.hit@2.05 (1e-9)`);
  h.check(!meteor.debug.fallAt(anchors, DEFAULT_FACING, timeline.hitT + 0.01), `[${id}] 命中后不再有飞行轨迹`);
  h.check(!itemById(host.plan(meteor, timeline.hitT, { seed: meteor.defaultSeed }), "meteor-stone"), `[${id}] 命中帧陨石 item 已交给爆炸（生命周期交接精确）`);

  // ---- the blast is centred on the captured hit anchor; crater on the captured feet ------------
  const hitPlan = host.plan(meteor, timeline.hitT, { seed: meteor.defaultSeed });
  const blast = worldItemById(hitPlan, "meteor-blast");
  h.check(!!blast && dist3(blast.hitWorld, anchors.hit) < EPS, `[${id}] 爆炸 item hitWorld == 受击挂点 (1e-9)`);
  h.check(!!itemById(hitPlan, "meteor-shock") && !!itemById(hitPlan, "meteor-crater"), `[${id}] 命中帧含冲击环 + 陨坑（大爆炸 + 陨坑）`);
  const crater = groundItemById(hitPlan, "meteor-crater");
  h.check(
    !!crater && Math.abs(crater.groundPoint.x - anchors.targetFeet.x) < EPS && Math.abs(crater.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 陨坑 groundPoint == resolveAnchor(target,feet,2.05s) (1e-9)`,
  );
  const beforeHit = host.plan(meteor, timeline.hitT - 1e-6, { seed: meteor.defaultSeed });
  h.check(!itemById(beforeHit, "meteor-blast") && !itemById(beforeHit, "meteor-crater"), `[${id}] 命中前一瞬还没有爆炸/陨坑（命中拍精确）`);
  const hitFrame = host.render(meteor, timeline.hitT + 0.02, { seed: meteor.defaultSeed });
  const hitPx = host.api.project(anchors.hit);
  const whiteCount = host.render(meteor, timeline.hitT, { seed: meteor.defaultSeed }) && colorPixelCount(hitFrame, hitPx, 14, "#ffffff");
  h.check(whiteCount > 20, `[${id}] 命中帧爆炸中心有白闪像素（半径 14 内 ${whiteCount} 个纯白）`);

  // ---- thrown rock chunks really bounce off the floor ------------------------------------------
  let bounceOk = false;
  let bounceDetail = null;
  let nonNegativeZ = true;
  for (let i = 0; i < 14 && !bounceOk; i += 1) {
    let landing = null;
    for (let age = 0.15; age <= 1.45; age += 0.005) {
      const f = meteor.debug.fragmentAt(anchors, meteor.defaultSeed, i, age);
      if (!(f.world.z >= 0)) nonNegativeZ = false;
      if (f.world.z <= 0.05) {
        landing = age;
        break;
      }
    }
    if (landing === null) continue;
    for (let age = landing + 0.02; age <= Math.min(1.9, landing + 0.42); age += 0.01) {
      const z = meteor.debug.fragmentAt(anchors, meteor.defaultSeed, i, age).world.z;
      if (z > 1) {
        bounceOk = true;
        bounceDetail = `#${i} 首次触地 ${landing.toFixed(2)}s 后反弹到 z=${z.toFixed(2)}`;
        break;
      }
    }
  }
  h.check(nonNegativeZ, `[${id}] 碎片轨迹 z 不穿地（碰撞后 z ≥ 0）`);
  h.check(bounceOk, `[${id}] 命中后碎片在地面弹跳（z 触地反弹；${bounceDetail}）`);
  h.check(meteor.debug.bounceZ(0, 160, 0.9) > 0.5 && meteor.debug.bounceZ(0, 160, 0.8) < 0.01 && meteor.debug.bounceZ(0, 0, 1) === 0, `[${id}] bounceZ 闭式弹跳函数：触地时 z=0、0.1s 后反弹离地、静止碎片贴地`);
  const fragments = meteor.debug.fragmentsAt(anchors, meteor.defaultSeed, 0.9);
  h.check(fragments.length >= 8 && fragments.every((f) => f.world.z >= 0), `[${id}] 命中 0.9s 后仍有 ${fragments.length} 块碎片在飞/落定`);
  const stoneColor = meteor.debug.palettes.stone.body;
  const debrisFrame = host.render(meteor, 2.25, { seed: meteor.defaultSeed });
  const debrisFills = debrisFrame.fills.filter((fill) => fill.color === stoneColor).length;
  h.check(debrisFills > 0, `[${id}] 命中后画面实际画出石块（${debrisFills} 个石块色 fill）`);

  // ---- eight directions: the meteor start/circle rotate, the hit stays captured ----------------
  let facingFramesOk = true;
  let facingStartOk = true;
  const facingHashes = new Set();
  const startPositions = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(meteor, f);
    const cap = meteor.debug.castAnchors(facingQuery, f);
    if (dist3(cap.hit, facingQuery("target", "hit", timeline.hitT)) > EPS) facingFramesOk = false;
    if (Math.abs(cap.circle.x - facingQuery("caster", "feet", 0).x) > EPS) facingFramesOk = false;
    const startHere = meteor.debug.meteorStart(cap, f);
    startPositions.add(`${startHere.x.toFixed(3)},${startHere.y.toFixed(3)}`);
    if (startHere.z !== timeline.startZ) facingStartOk = false;
    const frame = host.render(meteor, 1.5, { seed: meteor.defaultSeed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingFramesOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingStartOk, `[${id}] 八方向陨石起点高度都 = ${timeline.startZ}，地面起点随 facing 旋转`);
  h.check(startPositions.size === 8, `[${id}] 八方向陨石起点各不相同（${startPositions.size} 个世界点）`);
  h.check(facingFramesOk && facingHashes.size >= 6, `[${id}] 八方向下落帧非空/整数像素且方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- tail: the crater lingers to the very last frame ---------------------------------------
  const lastPlan = host.plan(meteor, meteor.duration - 1e-3, { seed: meteor.defaultSeed });
  h.check(!!itemById(lastPlan, "meteor-crater"), `[${id}] 结束前一帧仍有陨坑（冷却余烟收尾到 3.6s）`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [ice, lightning, meteor]) await checkGeneric(h, host, sample);

  checkIceLance(h, host);
  checkLightningCall(h, host);
  checkMeteorCall(h, host);

  // "real character pixels vs the hit hook" — eight directions for every hit-type sample.
  checkTargetPixelAlignment(h, host, ice, { clearT: 0.4, hitT: ice.debug.timeline.hitT });
  checkTargetPixelAlignment(h, host, lightning, { clearT: 0.3, hitT: lightning.debug.timeline.boltT });
  checkTargetPixelAlignment(h, host, meteor, { clearT: 1.0, hitT: meteor.debug.timeline.hitT });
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