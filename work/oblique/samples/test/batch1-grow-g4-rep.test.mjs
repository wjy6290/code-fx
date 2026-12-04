// Grow line C · G4 representative acceptance suite — arrow-shot (pixelfx moves/arrow-shot).
//
//   node work/oblique/samples/test/batch1-grow-g4-rep.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub, so the suite tests
// exactly what the gallery plays: projection, depth sorting, actor-relative layers, the screen layer and the
// characterPixels capability included.
//
// Covers the G4 generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, eight
// directions, integer pixels, one-shot tail, reference player, performance) plus the arrow-shot specialty:
//   * the upstream loose / flight / hit beats (0.56 / 0.24 / 0.80 s) are preserved;
//   * the loose hand, the target hit point and the target feet are captured at those fixed times and reach the
//     frame unrounded, so a moving caster cannot bend an already loosed arrow;
//   * the flight is a real world-space arc between the captured launch and hit points, with its ground shadow;
//   * the hit cross/sparks appear only after HIT and the impact stays on the target's chest anchor, which the
//     suite checks against the *actual rendered target pixels* for all eight facings;
//   * the one-shot paints a settling tail until duration - ε and clears at duration.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import {
  createSceneHost,
  EIGHT_DIRECTIONS,
  entryOf,
  hashAt,
  nonIntegerFills,
  paintMap,
  sampleTimes,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, CHARACTER_PALETTES, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as arrowShot from "../fx/arrow-shot.mjs";

export const title = "grow G4 representative: arrow-shot (bow draw -> fixed-time flight -> chest hit cross)";

const EPS = 1e-9;
const DEFAULT_FACING = { x: 1, y: 0 };
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}

function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}

/** Count painted design pixels whose colour is `color` (alpha above `minAlpha`). */
function colorPixelCount(frame, color, minAlpha = 0.05) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (const entry of map.values()) if (entry.color === color && (entry.alpha ?? 1) > minAlpha) count += 1;
  return count;
}

/** Painted pixel count inside a design-space disc. */
function pixelCountNear(frame, center, radius) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      if (map.has(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`)) count += 1;
    }
  }
  return count;
}

/** Worst distance between the rendered target chest pixel and the fixed-time hit anchor, over eight facings. */
function chestPixelAlignment(sample, hitT) {
  const host = createSceneHost();
  let worst = 0;
  let worstDir = "e";
  let ok = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = { ...direction.facing };
    const registry = createActorRegistry(sample.scene ?? {});
    const query = (actor, hook, time) => resolveSceneAnchor(actor, hook, time, { facing, registry });
    const hit = query("target", "hit", hitT);
    const hitPx = host.api.project(hit);
    // the target sprite faces the caster: record its pixels at the same time through the same registry/facing
    const snapshot = recordCharacterPixels({ actorId: "target", facing: query("target", "feet", hitT) && facing, sceneFacing: facing, time: hitT, registry });
    const chest = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chest) {
      ok = false;
      continue;
    }
    const distance = Math.hypot(chest.x + 0.5 - hitPx.x, chest.y + 0.5 - hitPx.y);
    if (distance > worst) {
      worst = distance;
      worstDir = direction.id;
    }
  }
  return { worst, worstDir, ok };
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) --------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  const isLoop = sample.loop === true;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(isLoop === false, `[${id}] representative is one-shot (loop=false)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `[${id}] keyframes >= 4 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug 遥测钩子`);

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
  const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
  h.check(lastCount > 0, `[${id}] 结束前一帧仍有内容 (${lastCount} 个绘制项)`);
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

// ---- arrow-shot specialty -----------------------------------------------------------------------
function checkArrowShot(h, host) {
  const id = "arrow-shot";
  const { timeline } = arrowShot.debug;
  const seed = arrowShot.defaultSeed;
  const facing = DEFAULT_FACING;
  const query = resolverFor(arrowShot, facing);
  h.section(`[${id}] acceptance: upstream loose/flight/hit beats + fixed-time capture`);

  // upstream cue timing is preserved exactly
  h.check(timeline.loose === 0.56 && timeline.fly === 0.24 && timeline.hit === 0.8, `[${id}] upstream LOOSE=0.56 / FLY=0.24 / HIT=0.80 unchanged`);
  h.check(arrowShot.duration === 1.9 && timeline.duration === 1.9, `[${id}] upstream total 1.9s unchanged`);
  h.check(arrowShot.debug.phaseAt(0.3) === "draw" && arrowShot.debug.phaseAt(0.7) === "flight" && arrowShot.debug.phaseAt(0.85) === "impact", `[${id}] 生命周期阶段 draw/flight/impact 与拍点一致`);

  // fixed-time capture equals the host anchors, exactly
  const anchors = arrowShot.debug.castAnchors(query, facing);
  const expectedLoose = query("caster", "hand", 0.56);
  const expectedHit = query("target", "hit", 0.8);
  const expectedFeet = query("target", "feet", 0.8);
  h.check(dist3(anchors.loose, expectedLoose) < EPS, `[${id}] launch == resolveAnchor(caster,hand,0.56) (err ${dist3(anchors.loose, expectedLoose).toExponential(1)})`);
  h.check(dist3(anchors.hit, expectedHit) < EPS, `[${id}] hit == resolveAnchor(target,hit,0.80) (err ${dist3(anchors.hit, expectedHit).toExponential(1)})`);
  h.check(dist3(anchors.targetFeet, expectedFeet) < EPS, `[${id}] targetFeet == resolveAnchor(target,feet,0.80)`);

  // the flight is exactly bounded by the captured anchors, with its own height arc
  const atLoose = arrowShot.debug.flightAt(anchors, 0.56);
  const atHit = arrowShot.debug.flightAt(anchors, 0.8);
  const atMid = arrowShot.debug.flightAt(anchors, 0.68);
  h.check(atLoose && dist3(atLoose.world, anchors.loose) < EPS, `[${id}] t=0.56 箭矢世界位置 == 松弦手部锚点`);
  h.check(atHit && dist3(atHit.world, anchors.hit) < EPS, `[${id}] t=0.80 箭矢世界位置 == 受击点锚点`);
  h.check(atMid && atMid.arc > 0.5 && atMid.world.z > (atLoose.world.z + atHit.world.z) / 2, `[${id}] 飞行中段有独立高度弧 (arc +${atMid?.arc.toFixed(2)} 世界单位)`);
  h.check(arrowShot.debug.flightAt(anchors, 0.55) === null && arrowShot.debug.flightAt(anchors, 0.81) === null, `[${id}] 飞行严格限定在 [0.56,0.80] 内`);

  // a moving caster cannot bend the already-loose flight: capture only reads the fixed times
  const movingQuery = (actor, hook, time) => {
    const base = query(actor, hook, time);
    if (actor === "caster") return { x: base.x + (time - 0.56) * 80, y: base.y + (time - 0.56) * 40, z: base.z };
    return base;
  };
  const movingAnchors = arrowShot.debug.castAnchors(movingQuery, facing);
  h.check(dist3(movingAnchors.loose, arrowsAt(0.56)) < EPS && dist3(movingAnchors.hit, expectedHit) < EPS, `[${id}] 移动施法者：松弦/命中捕获仍取固定时刻锚点`);
  function arrowsAt(t) {
    // the host caster hand at the fixed loose time (not the current one)
    return query("caster", "hand", t);
  }

  // item lifecycle: bow while drawing, flight only during the flight, hit only after HIT
  const drawing = host.plan(arrowShot, 0.3, { seed });
  const flying = host.plan(arrowShot, 0.7, { seed });
  const hitFrames = host.plan(arrowShot, 0.82, { seed });
  h.check(!!itemById(drawing, "arrow-bow"), `[${id}] 拉弓阶段有弓/搭箭 item`);
  h.check(!itemById(drawing, "arrow-flight"), `[${id}] 拉弓阶段没有飞行箭矢 item`);
  const flightItem = itemById(flying, "arrow-flight");
  h.check(!!flightItem, `[${id}] 飞行阶段有箭矢 item`);
  const flightAt07 = arrowShot.debug.flightAt(anchors, 0.7);
  h.check(!!flightItem && flightItem.groundPoint.x === flightAt07.ground.x && flightItem.groundPoint.y === flightAt07.ground.y, `[${id}] 箭矢 item 的 groundPoint == 飞行地面投影（排序锚点）`);
  h.check(!!itemById(flying, "arrow-shadow"), `[${id}] 飞行阶段地面有箭影 item`);
  h.check(!itemById(flying, "arrow-hit-flash"), `[${id}] 命中前没有命中闪光 item`);
  const hitItem = itemById(hitFrames, "arrow-hit-flash");
  h.check(!!hitItem, `[${id}] 命中后有命中闪光 item`);
  h.check(!!hitItem && dist3(hitItem.hitWorld, anchors.hit) < EPS, `[${id}] 命中 item.hitWorld == 固定受击点锚点`);
  h.check(!!itemById(hitFrames, "arrow-hit-sparks"), `[${id}] 命中后有火花锥 item`);
  const lateFrame = host.plan(arrowShot, 1.35, { seed });
  h.check(!itemById(lateFrame, "arrow-hit-flash") && !itemById(lateFrame, "arrow-hit-sparks"), `[${id}] 命中火花在 0.5s 后清理`);
  h.check(!itemById(host.plan(arrowShot, 1.0, { seed }), "arrow-aim-guide"), `[${id}] 命中后瞄准虚线清理`);
  h.check(!!itemById(drawing, "arrow-aim-guide"), `[${id}] 拉弓阶段有地面瞄准虚线`);

  // the cross flare is painted white at the hit point right after HIT
  const hitPx = host.api.project(anchors.hit);
  const impactFrame = host.render(arrowShot, 0.805, { seed });
  h.check(pixelCountNear(impactFrame, hitPx, 7) > 12, `[${id}] 命中帧在受击点附近有实体像素 (${pixelCountNear(impactFrame, hitPx, 7)} px)`);
  h.check(colorPixelCount(impactFrame, "#ffffff", 0.5) >= 3, `[${id}] 命中白闪十字存在`);

  // eight facings: the hit stays on the actual rendered target chest pixel
  const alignment = chestPixelAlignment(arrowShot, 0.8);
  h.check(alignment.ok, `[${id}] 八方向都能记录到 target chest 像素`);
  h.check(alignment.worst <= 2.5, `[${id}] 八方向真实目标胸口像素 == 命中挂点投影（最差 ${alignment.worstDir} ${alignment.worst.toFixed(2)}px ≤ 2.5px）`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  await checkGeneric(h, host, arrowShot);
  checkArrowShot(h, host);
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