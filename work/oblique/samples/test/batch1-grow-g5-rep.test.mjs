// Grow line C · G5 representative acceptance suite — claw-swipe (pixelfx melee/claw-swipe).
//
//   node work/oblique/samples/test/batch1-grow-g5-rep.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub, so the suite tests
// exactly what the gallery plays: projection, depth sorting, actor-relative layers and the characterPixels
// capability included.
//
// Covers the G5 generic delivery floor from BATCH1-CONTRACT.md §10 plus the claw-swipe specialty:
//   * the three upstream rakes keep their stagger (0 / 0.04 / 0.08 s), tear-open time (0.05 s) and hit times
//     (0.04 / 0.08 / 0.12 s), and the wound closes from both ends from 0.16 s over 0.30 s;
//   * each rake is captured at its own fixed hit time: the strike point is the target's hit anchor plus its
//     lateral spread, and the rake runs downward through it (real world height difference);
//   * moving the target after a hit cannot move earlier rakes (fixed-time capture), checked by jumping to a late
//     frame first and then back;
//   * the hit lands on the *actual rendered target chest pixel* for all eight facings;
//   * the three hits shove the target back along the selected facing, and the one-shot clears at duration.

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
import * as clawSwipe from "../fx/claw-swipe.mjs";

export const title = "grow G5 representative: claw-swipe (three staggered rakes, fixed captures, chest-pixel hits)";

const EPS = 1e-9;
const DEFAULT_FACING = { x: 1, y: 0 };
const RED = "#f2561d"; // RAMP[2] of fitPalette(PALETTES.fire, 8): the closed-wound scar colour
const HOT_RAMP = new Set(["#4a1712", "#c9281f", "#f2561d", "#ff8a2a", "#ffc23d", "#ffe26b", "#fff3a6", "#ffffff"]);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
function colorPixelCount(frame, color, minAlpha = 0.05) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (const entry of map.values()) if (entry.color === color && (entry.alpha ?? 1) > minAlpha) count += 1;
  return count;
}
/** Summed alpha of every painted pixel whose colour is in the claw ramp (a proxy for "hot claw pixels"). */
function clawPixelWeight(frame) {
  const map = paintMap(frame.fills);
  let weight = 0;
  for (const entry of map.values()) if (HOT_RAMP.has(entry.color)) weight += entry.alpha ?? 1;
  return weight;
}
function scarWeight(frame) {
  const map = paintMap(frame.fills);
  let weight = 0;
  for (const entry of map.values()) if (entry.color === RED) weight += entry.alpha ?? 1;
  return weight;
}
/** Worst distance between the rendered target chest pixel and a fixed hit anchor, over eight facings. */
function chestPixelAlignment(sample, hitT) {
  let worst = 0;
  let worstDir = "e";
  let ok = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = { ...direction.facing };
    const registry = createActorRegistry(sample.scene ?? {});
    const query = (actor, hook, time) => resolveSceneAnchor(actor, hook, time, { facing, registry });
    const hit = query("target", "hit", hitT);
    const host = createSceneHost();
    const hitPx = host.api.project(hit);
    const snapshot = recordCharacterPixels({ actorId: "target", facing, sceneFacing: facing, time: hitT, registry });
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
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === false, `[${id}] one-shot (loop=false)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `[${id}] keyframes >= 4 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug 遥测钩子`);

  const probeTimes = [...new Set([sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, hashAt(host, sample, t, { seed: sample.defaultSeed })]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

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

  let badFills = 0;
  for (const t of sampleTimes(sample.duration, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
  const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
  h.check(lastCount > 0, `[${id}] 结束前一帧仍有内容 (${lastCount} 个绘制项)`);
  const fallback = resolverFor(sample);
  h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
  h.check(sample.frameAt(sample.duration + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 0, y: 0 }, resolveAnchor: fallback })), `[${id}] NaN 时间容错`);

  const seedChanged = probeTimes.some((t) => hashAt(host, sample, t, { seed: sample.defaultSeed + 13 }) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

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

  const started = nowMs();
  const times = sampleTimes(sample.duration, 6);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- claw-swipe specialty -----------------------------------------------------------------------
function checkClawSwipe(h, host) {
  const id = "claw-swipe";
  const { timeline } = clawSwipe.debug;
  const seed = clawSwipe.defaultSeed;
  const facing = DEFAULT_FACING;
  const query = resolverFor(clawSwipe, facing);
  h.section(`[${id}] acceptance: three staggered downward rakes with fixed-time capture`);

  // upstream timing is preserved exactly
  h.check(timeline.rake === 0.05 && timeline.stagger === 0.04, `[${id}] upstream RAKE=0.05 / STAGGER=0.04 unchanged`);
  h.check(JSON.stringify(timeline.hits) === JSON.stringify([0.04, 0.08, 0.12]), `[${id}] upstream hit beats 0.04 / 0.08 / 0.12 unchanged`);
  h.check(timeline.closeStart === 0.16 && timeline.close === 0.3, `[${id}] upstream close window 0.16 + 0.30 unchanged`);
  h.check(clawSwipe.duration === 0.9 && timeline.duration === 0.9, `[${id}] upstream total 0.9s unchanged`);
  h.check(clawSwipe.debug.phaseAt(0.02) === "ready" && clawSwipe.debug.phaseAt(0.1) === "rakes" && clawSwipe.debug.phaseAt(0.3) === "closing" && clawSwipe.debug.phaseAt(0.5) === "scar", `[${id}] 生命周期阶段 ready/rakes/closing/scar 与拍点一致`);

  // three rakes, captured at their own fixed hit times
  const rakes = clawSwipe.debug.rakes(query, facing);
  h.check(rakes.length === 3, `[${id}] 三道爪痕 (${rakes.length})`);
  h.check(rakes.every((rake, i) => rake.t0 === i * 0.04 && rake.hitT === [0.04, 0.08, 0.12][i]), `[${id}] 每道爪痕 t0 = i*0.04、hitT = 0.04/0.08/0.12`);
  let captureExact = true;
  const captureErrors = [];
  for (const rake of rakes) {
    const expectedHit = query("target", "hit", rake.hitT);
    const expectedFeet = query("target", "feet", rake.hitT);
    const err = dist3(rake.hit, expectedHit);
    captureErrors.push(err.toExponential(1));
    if (err > EPS) captureExact = false;
    if (dist3(rake.feet, expectedFeet) > EPS) captureExact = false;
  }
  h.check(captureExact, `[${id}] 每道爪痕 hit/feet 捕获 == resolveAnchor(target,hit|feet,hitT)（err ${captureErrors.join(", ")}）`);
  // lateral spread is the declared per-mark offset, perpendicular to the facing
  const right = { x: -facing.y, y: facing.x };
  const lateralErrors = rakes.map((rake, i) => {
    const expectedHit = query("target", "hit", rake.hitT);
    const dx = rake.strike.x - expectedHit.x;
    const dy = rake.strike.y - expectedHit.y;
    return Math.abs(dx * right.x + dy * right.y - rake.lateral);
  });
  h.check(lateralErrors.every((error) => error < EPS), `[${id}] 三道爪痕按声明横向错开 (${rakes.map((rake) => rake.lateral).join(" / ")} 世界单位)`);
  h.check(new Set(rakes.map((rake) => Math.round(rake.lateral))).size === 3, `[${id}] 三道爪痕横向互不重叠`);

  // the rakes really run downward in world space and on screen
  const downward = rakes.every((rake) => rake.start.z - rake.end.z >= 20);
  h.check(downward, `[${id}] 每道爪痕在世界 z 上向下撕开 (落差 ${rakes.map((rake) => (rake.start.z - rake.end.z).toFixed(1)).join("/")} 世界单位)`);
  const topPx = host.api.project(rakes[0].start);
  const bottomPx = host.api.project(rakes[0].end);
  h.check(bottomPx.y - topPx.y > 15, `[${id}] 第一道爪痕在屏幕上向下（${(bottomPx.y - topPx.y).toFixed(1)} 设计像素）`);

  // open / close / heat schedule (the upstream head whips out with an exponential ease-out, so a mark is
  // nearly fully open two frames after its start; the stagger is what makes them read as three rakes)
  const phases0 = rakes.map((rake) => clawSwipe.debug.markPhase(rake, 0.05));
  h.check(phases0[0].alive && phases0[0].open > 0.6 && !phases0[2].alive, `[${id}] 0.05s 第三道爪痕尚未开始、第一道已撕开 (open ${phases0.map((p) => p.open.toFixed(2)).join("/")})`);
  h.check(phases0[0].open > phases0[1].open, `[${id}] 0.05s 第一道爪痕领先第二道 (stagger 生效)`);
  const phases1 = rakes.map((rake) => clawSwipe.debug.markPhase(rake, 0.13));
  h.check(phases1.every((phase) => phase.open > 0.98), `[${id}] 0.13s 时三道爪痕全部撕开`);
  const closePhases = rakes.map((rake) => clawSwipe.debug.markPhase(rake, 0.34));
  h.check(closePhases.every((phase) => phase.close > 0.05 && phase.close < 0.95), `[${id}] 0.34s 三道爪痕都在闭合中 (${closePhases.map((p) => p.close.toFixed(2)).join("/")})`);
  h.check(closePhases[0].close > closePhases[1].close && closePhases[1].close > closePhases[2].close, `[${id}] 闭合按爪痕顺序先后推进`);
  const closed = clawSwipe.debug.markPhase(rakes[0], 0.47);
  h.check(closed.close === 1, `[${id}] 0.47s 第一道爪痕完全闭合`);
  const hotEarly = clawSwipe.debug.markPhase(rakes[0], 0.06).heat;
  const coolLate = clawSwipe.debug.markPhase(rakes[0], 0.4).heat;
  h.check(hotEarly > 0.85 && coolLate < 0.4 && hotEarly > coolLate, `[${id}] 爪痕随时间冷却 (heat ${hotEarly.toFixed(2)} -> ${coolLate.toFixed(2)})`);

  // item lifecycle + fixed world points survive jumping around
  h.check(!clawSwipe.debug.markPhase(rakes[0], -0.01).alive && !clawSwipe.debug.markPhase(rakes[2], 0.05).alive, `[${id}] 负时间与第三道爪痕开始前都未激活`);
  h.check(!!itemById(host.plan(clawSwipe, 0.06, { seed }), "claw-mark-0"), `[${id}] 0.06s 第一道爪痕 item 已出现`);
  const late = host.plan(clawSwipe, 0.5, { seed });
  const early = host.plan(clawSwipe, 0.14, { seed });
  let groundPointsFixed = true;
  for (let i = 0; i < 3; i += 1) {
    const a = itemById(late, `claw-mark-${i}`);
    const b = itemById(early, `claw-mark-${i}`);
    if (!a || !b) groundPointsFixed = false;
    else if (a.groundPoint.x !== b.groundPoint.x || a.groundPoint.y !== b.groundPoint.y) groundPointsFixed = false;
  }
  h.check(groundPointsFixed, `[${id}] 乱序跳帧（0.5 -> 0.14）不改变三道爪痕的固定世界锚点`);
  h.check(!!itemById(host.plan(clawSwipe, 0.2, { seed }), "claw-dust"), `[${id}] 0.2s 有膝高尘土 item`);
  h.check(!itemById(host.plan(clawSwipe, 0.8, { seed }), "claw-dust"), `[${id}] 尘土在 0.72s 后清理`);

  // the claw band paints a real (non-empty) middle and cools to the red scar
  const openFrame = host.render(clawSwipe, 0.2, { seed });
  const closedFrame = host.render(clawSwipe, 0.55, { seed });
  const lateFrame = host.render(clawSwipe, 0.85, { seed });
  h.check(clawPixelWeight(openFrame) > 60, `[${id}] 0.20s 三道爪痕铺开（热色像素权重 ${clawPixelWeight(openFrame).toFixed(0)}）`);
  h.check(clawPixelWeight(openFrame) > clawPixelWeight(closedFrame), `[${id}] 闭合后热色像素减少（${clawPixelWeight(openFrame).toFixed(0)} -> ${clawPixelWeight(closedFrame).toFixed(0)}）`);
  h.check(scarWeight(closedFrame) > 0, `[${id}] 闭合后留下点状红疤 (${scarWeight(closedFrame).toFixed(1)})`);
  h.check(scarWeight(closedFrame) > scarWeight(lateFrame), `[${id}] 红疤随时间淡出（${scarWeight(closedFrame).toFixed(1)} -> ${scarWeight(lateFrame).toFixed(1)}）`);
  h.check(colorPixelCount(openFrame, "#ffffff", 0.5) >= 3, `[${id}] 爪痕撕开时有白热前缘`);

  // the hit lands on the actual target chest pixel for all eight facings, at every hit time
  for (const hitT of [0.04, 0.08, 0.12]) {
    const alignment = chestPixelAlignment(clawSwipe, hitT);
    h.check(alignment.ok, `[${id}] ${hitT.toFixed(2)}s 八方向都能记录到 target chest 像素`);
    h.check(alignment.worst <= 2.5, `[${id}] ${hitT.toFixed(2)}s 八方向真实目标胸口像素 == 命中挂点投影（最差 ${alignment.worstDir} ${alignment.worst.toFixed(2)}px ≤ 2.5px）`);
  }

  // three hits shove the target back along the facing
  const start = clawSwipe.debug.targetMoveAt(0, { facing });
  const end = clawSwipe.debug.targetMoveAt(0.899, { facing });
  const shove = { x: end.x - start.x, y: end.y - start.y };
  const shoveLen = Math.hypot(shove.x, shove.y);
  h.check(shoveLen > 10, `[${id}] 三次命中将目标沿朝向击退 ${shoveLen.toFixed(1)} 世界单位`);
  h.check((shove.x * facing.x + shove.y * facing.y) / (shoveLen || 1) > 0.99, `[${id}] 击退方向 == 场景地面朝向`);
  const north = clawSwipe.debug.targetMoveAt(0.899, { facing: { x: 0, y: -1 } });
  const northStart = clawSwipe.debug.targetMoveAt(0, { facing: { x: 0, y: -1 } });
  h.check(Math.abs(north.x - northStart.x) < 1e-9 && northStart.y - north.y > 10, `[${id}] 朝北时击退落在 -y（朝向相对）`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  await checkGeneric(h, host, clawSwipe);
  checkClawSwipe(h, host);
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