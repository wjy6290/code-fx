// Batch-1 melee acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-melee.test.mjs
//
// Covers the two melee-group spatial adaptations through the *real* gallery scene host (work/oblique/scene):
//   * sword-combo (pixelfx moves/sword-combo): three upstream strokes on the upstream cue times, a caster that
//     really walks forward along the selected ground facing (`scene.caster.moveAt(t, { facing })`, three 11-unit
//     strides = facing*33), a target staged ahead on that facing and shoved 26 units along it, fixed-time hit
//     anchors that stay exact for all eight facings, a finisher whose floor contact stays at z=0 with debris, and
//     earlier-segment geometry that does not shift when later body positions change;
//   * uppercut (pixelfx melee/uppercut): a floor->face crescent whose start screen Y is far below the apex contact
//     screen Y, an apex impact flash that holds through the hit-stop and is gone well after, and the exact fixed-time
//     hand anchor for all eight facings.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, 8 directions,
// integer pixels, one-shot tail, reference player, performance).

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
import * as sword from "../fx/sword-combo.mjs";
import * as uppercut from "../fx/uppercut.mjs";

export const title = "batch-1 melee: sword-combo (walking three-stroke combo) + uppercut (rising arc, comic apex)";

const EPS = 1e-9;
const DEFAULT_FACING = { x: 1, y: 0 };

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const record = (condition, list, detail) => {
  list.push(`${condition ? "ok" : "FAIL"} ${detail}`);
  return !!condition;
};
/** The actor entry of a scene plan (its projected ground contact point: what the host sorts/draws at). */
function actorFoot(plan, id = "caster") {
  const entry = plan.entries.find((item) => item.kind === "actor" && item.label === id);
  return entry ? { x: entry.anchorX, y: entry.sortY } : null;
}
/** The fixed world anchor from a plan snapshot: resolveAnchor as the scene host evaluated it for that plan. */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
function itemOfBeat(sample, plan, beatId) {
  if (beatId === "cleave") return itemById(plan, "combo-target-hit");
  return itemById(plan, `combo-impact-${beatId}`);
}
/** Paint the "white flash" signature: opaque pure-white design pixels inside a screen-space disc. */
function whitePixelCount(frame, center, radius) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`);
      if (entry && entry.color === "#ffffff" && (entry.alpha ?? 1) > 0.5) count++;
    }
  }
  return count;
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) -------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(sample.loop === false, `[${id}] melee group is one-shot (loop=false)`);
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

// ---- sword-combo specific acceptance -----------------------------------------------------------
function checkSwordCombo(h, host) {
  const id = "sword-combo";
  const { timeline } = sword.debug;
  const seed = sword.defaultSeed;
  h.section(`[${id}] acceptance: facing-relative walking three-stroke combo`);

  // upstream cue timing is preserved exactly
  h.check(timeline.a === 0 && timeline.b === 0.5 && timeline.c === 1.04, `[${id}] upstream 三段 cue 0 / 0.5 / 1.04s unchanged`);
  h.check(timeline.slashHit === 0.06 && timeline.doubleDownHit === 0.56 && timeline.doubleUpHit === 0.66 && timeline.cleaveHit === 1.375, `[${id}] upstream relative hit times shifted by the cues (0.06 / 0.56 / 0.66 / 1.375)`);
  h.check(timeline.duration === 2.975 && sword.duration === 2.975, `[${id}] upstream 总时长 2.975s unchanged`);

  const query = resolverFor(sword);
  const segments = sword.debug.segments(query);
  h.check(segments.length === 3, `[${id}] 3 action segments declared (${segments.map((segment) => segment.id).join("/")})`);
  h.check(segments.every((segment, i) => segment.cue === [0, 0.5, 1.04][i]), `[${id}] segment cues = 0 / 0.5 / 1.04s`);
  h.check(
    segments.every((segment, i) => segment.hitTimes.every((t) => t >= segment.cue && t < (i < 2 ? segments[i + 1].cue : sword.duration))),
    `[${id}] 每个 hit beat 落在自己的动作段内 (${segments.map((segment) => segment.hitTimes.join("+")).join(" | ")})`,
  );

  // hit beats strictly ordered and exactly the fixed-time anchors they document
  const beats = sword.debug.hitBeats(query);
  h.check(beats.length === 4, `[${id}] 4 strike beats (slash, double down, double up, cleave) — got ${beats.length}`);
  let ordered = true;
  for (let i = 1; i < beats.length; i++) if (!(beats[i].t > beats[i - 1].t)) ordered = false;
  h.check(ordered, `[${id}] hit beats strictly ordered (${beats.map((beat) => beat.t).join(" < ")})`);
  let anchorsExact = true;
  const anchorErrors = [];
  for (const beat of beats) {
    const expected = query(beat.sourceActor, beat.sourceHook, beat.t);
    const err = dist3(beat.point, expected);
    anchorErrors.push(err.toExponential(1));
    if (Math.hypot(beat.point.x - expected.x, beat.point.y - expected.y, beat.point.z - expected.z) > EPS) anchorsExact = false;
    // a "slash" beat must be the caster's hand anchor or the target's hit anchor, exactly
    if (beat.sourceHook !== "hit" && beat.sourceHook !== "hand") anchorsExact = false;
  }
  h.check(anchorsExact, `[${id}] 每个 hit beat 等于 resolveAnchor(${beats[0].sourceActor},${beats[0].sourceHook},beatTime) (max err ${anchorErrors.join(", ")})`);

  // the same fixed anchors reach the frame: impact items carry the captured world point unrounded
  let frameAnchorsExact = true;
  for (const beat of beats) {
    const plan = host.plan(sword, beat.t, { seed: sword.defaultSeed });
    const item = itemOfBeat(sword, plan, beat.id);
    if (!item || !item.hitWorld) {
      frameAnchorsExact = false;
      continue;
    }
    const expected = query(beat.sourceActor, beat.sourceHook, beat.t);
    if (dist3(item.hitWorld, expected) > EPS) frameAnchorsExact = false;
  }
  h.check(frameAnchorsExact, `[${id}] 命中帧的冲击项 hitWorld == 对应命中挂点 (1e-9)`);
  // and the frame's own anchor snapshot agrees with the resolver
  let snapshotOk = true;
  const slashPlan = host.plan(sword, sword.debug.timeline.slashHit, { seed: sword.defaultSeed });
  const snapshotHand = planAnchor(slashPlan, "target", "hit");
  if (!snapshotHand || dist3(snapshotHand, query("target", "hit", sword.debug.timeline.slashHit)) > EPS) snapshotOk = false;
  h.check(snapshotOk, `[${id}] 场景 plan.anchors 与样板固定时刻取点一致`);

  // ---- the caster takes three 11-unit strides along the selected ground facing -------------------
  h.check(
    typeof sword.scene?.caster?.moveAt === "function" && typeof sword.scene?.target?.moveAt === "function",
    `[${id}] export scene.caster/target.moveAt (真实 facing 相对位移能力)`,
  );
  const footOf = (plan, actor = "caster") => planAnchor(plan, actor, "feet");
  // readability floor kept from the previous round: the default east walk is 33 design px on screen
  const footStart = footOf(host.plan(sword, 0, { seed }));
  const footEnd = footOf(host.plan(sword, timeline.cleaveHit, { seed }));
  const screenStart = host.api.project(footStart);
  const screenEnd = host.api.project(footEnd);
  const travelled = Math.hypot(screenEnd.x - screenStart.x, screenEnd.y - screenStart.y);
  h.check(Math.abs(travelled - timeline.travel) < 1e-6, `[${id}] 东向脚点屏幕位移 ${travelled.toFixed(2)}px == 3 步 × ${timeline.step} 世界单位`);

  const strideTimes = [0, 0.5, 1.04, timeline.cleaveHit];
  let strideVectorsOk = true;
  let forwardOk = true;
  let strideSyncOk = true;
  const strideDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(sword, f);
    const startFeet = footOf(host.plan(sword, 0, { seed, facing: f }));
    const progress = [];
    for (let k = 0; k < strideTimes.length; k += 1) {
      const feet = footOf(host.plan(sword, strideTimes[k], { seed, facing: f }));
      const disp = { x: feet.x - startFeet.x, y: feet.y - startFeet.y };
      const expected = { x: f.x * timeline.step * k, y: f.y * timeline.step * k };
      if (Math.abs(disp.x - expected.x) > EPS || Math.abs(disp.y - expected.y) > EPS || Math.abs(feet.z) > EPS) strideVectorsOk = false;
      progress.push(disp.x * f.x + disp.y * f.y);
    }
    for (let i = 1; i < progress.length; i += 1) if (!(progress[i] >= progress[i - 1] - EPS)) forwardOk = false;
    if (Math.abs(progress[progress.length - 1] - timeline.travel) > EPS) strideVectorsOk = false;
    // debug.moveAt(t, { facing }) agrees with both the host actor anchors and the resolver at every cue frame
    for (const t of [0, 0.2, 0.38, 0.5, 0.8, 0.98, 1.04, 1.26, timeline.cleaveHit, 2.0, sword.duration]) {
      const hostFeet = footOf(host.plan(sword, t, { seed, facing: f }));
      if (dist3(hostFeet, sword.debug.moveAt(t, { facing: f })) > EPS) strideSyncOk = false;
      if (dist3(hostFeet, facingQuery("caster", "feet", t)) > EPS) strideSyncOk = false;
    }
    strideDetails.push(`${direction.id}→(${(startFeet.x + f.x * timeline.travel).toFixed(1)},${(startFeet.y + f.y * timeline.travel).toFixed(1)})`);
  }
  h.check(
    strideVectorsOk,
    `[${id}] 八方向 caster 脚点位移 == facing×${timeline.travel}（0.5 / 1.04 / 1.375s 同步点各 facing×${timeline.step}）(1e-9)`,
  );
  h.check(forwardOk, `[${id}] 八方向沿 facing 的推进单调不减 (${strideDetails.join(", ")})`);
  h.check(strideSyncOk, `[${id}] 八方向 actor feet 锚点 == debug.moveAt(t,{facing}) == 宿主 resolveAnchor("caster","feet",t) (1e-9)`);

  // ---- the target is staged ahead on that facing and shoved along it ----------------------------
  let stagingOk = true;
  let knockOk = true;
  let targetLiftOk = true;
  const targetDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(sword, f);
    const stagePlan = host.plan(sword, 0, { seed, facing: f });
    const casterStart = footOf(stagePlan, "caster");
    const targetStart = footOf(stagePlan, "target");
    const rel = { x: targetStart.x - casterStart.x, y: targetStart.y - casterStart.y };
    const gap = Math.hypot(rel.x, rel.y);
    const gapCos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    // staged exactly on the facing ray, ahead of the caster, on the floor: (for +x this is the old (-38, 34) spot)
    if (!(Math.abs(gap - timeline.targetGap) <= EPS && Math.abs(gapCos - 1) <= EPS && Math.abs(targetStart.z) <= EPS)) stagingOk = false;
    if (dist3(targetStart, sword.debug.targetMoveAt(0, { facing: f })) > EPS) stagingOk = false;
    // whole-combo knock-back == facing * KNOCKBACK, feet on the floor at both ends
    const targetEnd = footOf(host.plan(sword, sword.duration, { seed, facing: f }), "target");
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * timeline.knockback) > EPS || Math.abs(knock.y - f.y * timeline.knockback) > EPS) knockOk = false;
    if (dist3(targetEnd, sword.debug.targetMoveAt(sword.duration, { facing: f })) > EPS) knockOk = false;
    if (dist3(targetEnd, facingQuery("target", "feet", sword.duration)) > EPS) knockOk = false;
    // the knock-up is preserved: z=0 on the floor at the cleave hit and at the end, lifted in between
    const liftMid = sword.debug.targetMoveAt(timeline.cleaveHit + 0.4, { facing: f }).z;
    if (!(Math.abs(targetStart.z) <= EPS && Math.abs(targetEnd.z) <= EPS && Math.abs(sword.debug.targetMoveAt(timeline.cleaveHit, { facing: f }).z) <= EPS && liftMid > 5)) {
      targetLiftOk = false;
    }
    targetDetails.push(`${direction.id}:gap ${gap.toFixed(1)}, knock ${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标都站在施法者正前方 facing 方向 ${timeline.targetGap} 世界单位处（随朝向旋转）`);
  h.check(knockOk, `[${id}] 八方向目标整段沿 facing 击退 ${timeline.knockback} 世界单位 (1e-9; ${targetDetails.join(", ")})`);
  h.check(targetLiftOk, `[${id}] 目标击退两端与砸地命中帧 z=0，抛起峰值保留`);

  // ---- default facing: the finisher still cleaves the floor with its full debris set -------------
  host.setFacing(DEFAULT_FACING);
  const impact = sword.debug.groundImpact(query);
  h.check(impact.contactWorld.z === 0, `[${id}] 重劈地面接触 z === 0`);
  h.check(impact.sourceZ === 0, `[${id}] 地面接触来源 (target.feet@1.375s) 本身在地面`);
  const feetAtImpact = query("target", "feet", impact.t);
  h.check(
    Math.abs(impact.contactWorld.x - feetAtImpact.x) < EPS && Math.abs(impact.contactWorld.y - feetAtImpact.y) < EPS,
    `[${id}] 地面接触点 x/y == resolveAnchor(target,feet,1.375s) 的 x/y (1e-9)`,
  );
  const cleaveGround = segments[2].anchors.ground;
  h.check(cleaveGround.z === 0 && Math.abs(cleaveGround.x - impact.contactWorld.x) < EPS, `[${id}] 终段 cleave 弧终点 == 地面接触点`);
  const impactPlan = host.plan(sword, impact.t + 0.02, { seed });
  const groundItem = impactPlan.ground.find((entry) => entry.id === "combo-cleave-ground");
  h.check(
    !!groundItem && Math.abs(groundItem.groundPoint.x - impact.contactWorld.x) < EPS && Math.abs(groundItem.groundPoint.y - impact.contactWorld.y) < EPS,
    `[${id}] 砸地帧含 ground 层 combo-cleave-ground，groundPoint 对齐 z=0 接触点`,
  );
  const debrisIds = ["combo-cleave-impact", "combo-cleave-shock", "combo-cleave-dust", "combo-cleave-ground", "combo-target-hit"];
  const debrisPresent = debrisIds.every((itemId) => itemById(impactPlan, itemId));
  h.check(debrisPresent, `[${id}] 砸地帧包含冲击白闪/震环/扬尘/崩裂/受击反馈 (${debrisIds.join(", ")})`);
  const beforeImpact = host.plan(sword, impact.t - 0.02, { seed });
  h.check(!itemById(beforeImpact, "combo-cleave-impact") && !itemById(beforeImpact, "combo-cleave-ground"), `[${id}] 砸地前一帧还没有地面冲击（命中拍精确）`);

  // ---- moving-caster invariance: later body positions must not shift captured early geometry ----
  const baselineEarly = host.plan(sword, 0.4, { seed: sword.defaultSeed });
  const baselineLate = host.plan(sword, 2.4, { seed: sword.defaultSeed });
  const scarsOf = (plan) =>
    plan.ground
      .filter((entry) => String(entry.id).startsWith("combo-scar-") || String(entry.id).startsWith("combo-scuff-"))
      .map((entry) => ({ id: entry.id, point: entry.groundPoint }));
  const earlyScars = scarsOf(baselineEarly);
  const lateScars = scarsOf(baselineLate);
  let frozenOk = earlyScars.length >= 1 && lateScars.length >= 6;
  for (const scar of earlyScars) {
    const twin = lateScars.find((entry) => entry.id === scar.id);
    if (!twin || Math.abs(twin.point.x - scar.point.x) > EPS || Math.abs(twin.point.y - scar.point.y) > EPS) frozenOk = false;
  }
  const expectedScars = sword.debug.scarGroundPoints(query);
  for (const scar of lateScars) {
    const twin = expectedScars.find((entry) => `combo-scar-${entry.id}` === scar.id || `combo-${entry.id}` === scar.id);
    if (!twin || Math.abs(twin.groundPoint.x - scar.point.x) > EPS || Math.abs(twin.groundPoint.y - scar.point.y) > EPS) frozenOk = false;
  }
  h.check(frozenOk, `[${id}] 早段刀痕/足迹捕获后位置冻结，整段连招不变 (${lateScars.length} 个地面痕迹)`);

  // variant: the body starts moving differently after 2.0s; the early hit anchors/scars must stay identical
  const variant = {
    ...sword,
    scene: {
      caster: {
        moveAt(t, context) {
          const p = sword.debug.moveAt(t, context);
          const extra = t > 2.0 ? 45 * Math.min(1, (t - 2.0) / 0.2) : 0;
          return { x: p.x + extra, y: p.y + (t > 2.0 ? 10 * Math.min(1, (t - 2.0) / 0.2) : 0), z: 0 };
        },
      },
      target: {
        moveAt(t, context) {
          const p = sword.debug.targetMoveAt(t, context);
          const extra = t > 2.0 ? 22 * Math.min(1, (t - 2.0) / 0.2) : 0;
          return { x: p.x + extra, y: p.y, z: p.z };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantLate = host.plan(variant, 2.4, { seed });
  const variantFoot = actorFoot(variantLate);
  h.check(
    !!variantFoot && Math.hypot(variantFoot.x - screenEnd.x, variantFoot.y - screenEnd.y) > 20,
    `[${id}] 变体场景在 2.4s 确实移到别处（后段位置被改变；位移 ${variantFoot ? Math.hypot(variantFoot.x - screenEnd.x, variantFoot.y - screenEnd.y).toFixed(1) : "?"}px）`,
  );
  const variantScars = scarsOf(variantLate);
  let variantFrozen = variantScars.length === lateScars.length;
  for (const scar of lateScars) {
    const twin = variantScars.find((entry) => entry.id === scar.id);
    if (!twin || Math.abs(twin.point.x - scar.point.x) > EPS || Math.abs(twin.point.y - scar.point.y) > EPS) variantFrozen = false;
  }
  h.check(variantFrozen, `[${id}] 跳到后段帧：早段已捕获的几何不随后段位置变化（跳帧得到同一批刀痕点）`);
  const variantBeats = sword.debug.hitBeats(variantQuery);
  const beatsUnchanged = beats.every((beat, i) => dist3(beat.point, variantBeats[i].point) < EPS);
  h.check(beatsUnchanged, `[${id}] 后段位移改变后，早段 hit beat 世界点仍逐点相等 (1e-9)`);

  // ---- 8 directions: hit beats / swing arcs / frame items / ground contact / traces / sort anchors
  let hitAnchorsOk = true;
  let facingFrameOk = true;
  let arcsOk = true;
  let contactOk = true;
  let tracesOk = true;
  let sortOk = true;
  let renderOk = true;
  const facingHashes = new Set();
  const facingBeatTimes = [timeline.slashHit, timeline.doubleDownHit, timeline.doubleUpHit, timeline.cleaveHit];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(sword, f);
    const facingCapture = sword.debug.capture(facingQuery, f);
    const facingBeats = sword.debug.hitBeats(facingQuery, f);

    // (a) every hit point is the target's chest anchor at its fixed beat time (1e-9)
    if (facingBeats.map((beat) => beat.t).join(",") !== facingBeatTimes.join(",")) hitAnchorsOk = false;
    for (const beat of facingBeats) {
      const expected = facingQuery("target", "hit", beat.t);
      if (dist3(beat.point, expected) > EPS) hitAnchorsOk = false;
    }
    // (b) the exact beat frames put those captured points into their impact items
    for (const beat of facingBeats) {
      const plan = host.plan(sword, beat.t, { seed, facing: f });
      const item = itemOfBeat(sword, plan, beat.id);
      const expected = facingQuery("target", "hit", beat.t);
      if (!item || !item.hitWorld || dist3(item.hitWorld, expected) > EPS) facingFrameOk = false;
    }
    // (c) every swing arc is centred on the captured hand and passes through the point it was captured from
    const expectedBySwing = {
      slash: facingCapture.slash.hit,
      "double-down": facingCapture.doubleDown.hit,
      "double-up": facingCapture.doubleUp.hit,
      cleave: facingCapture.cleave.ground,
    };
    const handBySwing = {
      slash: facingCapture.slash.hand,
      "double-down": facingCapture.doubleDown.hand,
      "double-up": facingCapture.doubleUp.hand,
      cleave: facingCapture.cleave.hand,
    };
    for (const swing of sword.debug.buildSwings(facingCapture, f)) {
      if (dist3(sword.debug.arcPoint(swing.arc, swing.arc.hitTheta), expectedBySwing[swing.id]) > EPS) arcsOk = false;
      if (dist3(swing.arc.center, handBySwing[swing.id]) > EPS) arcsOk = false;
    }
    // (d) finisher floor contact: z=0, equals the target's feet at 1.375s and the cleave arc endpoint
    const facingImpact = sword.debug.groundImpact(facingQuery, f);
    const targetFeetAtFinisher = facingQuery("target", "feet", timeline.cleaveHit);
    if (
      facingImpact.contactWorld.z !== 0 ||
      Math.abs(facingImpact.contactWorld.x - targetFeetAtFinisher.x) > EPS ||
      Math.abs(facingImpact.contactWorld.y - targetFeetAtFinisher.y) > EPS ||
      Math.abs(facingImpact.sourceZ) > EPS ||
      facingCapture.cleave.ground.z !== 0 ||
      dist3(facingCapture.cleave.ground, facingImpact.contactWorld) > EPS
    ) {
      contactOk = false;
    }
    // (e) persistent traces: scars are the fixed hit points, scuffs the rotated fixed-time caster feet
    const tracePlan = host.plan(sword, 2.6, { seed, facing: f });
    const expectedTraces = sword.debug.scarGroundPoints(facingQuery, f);
    for (const trace of expectedTraces) {
      const traceId = trace.id.startsWith("scuff-") ? `combo-${trace.id}` : `combo-scar-${trace.id}`;
      const item = tracePlan.ground.find((entry) => entry.id === traceId);
      if (!item || Math.abs(item.groundPoint.x - trace.groundPoint.x) > EPS || Math.abs(item.groundPoint.y - trace.groundPoint.y) > EPS) tracesOk = false;
    }
    for (const [index, landing] of [0.38, 0.98, 1.26].entries()) {
      const landingFeet = facingQuery("caster", "feet", landing);
      const trace = expectedTraces.find((entry) => entry.id === `scuff-${index}`);
      if (!trace || Math.abs(trace.groundPoint.x - landingFeet.x) > EPS || Math.abs(trace.groundPoint.y - landingFeet.y) > EPS) tracesOk = false;
    }
    // (f) the plan sorts/draws the actors at their rotated ground contacts (sortY == current foot projection)
    const sortPlan = host.plan(sword, timeline.cleaveHit, { seed, facing: f });
    for (const actor of ["caster", "target"]) {
      const entry = sortPlan.entries.find((item) => item.kind === "actor" && item.label === actor);
      const foot = footOf(sortPlan, actor);
      const projected = host.api.project({ x: foot.x, y: foot.y, z: 0 });
      if (!entry || Math.abs(entry.anchorX - projected.x) > EPS || Math.abs(entry.sortY - projected.y) > EPS) sortOk = false;
    }
    // (g) the direction is visibly rendered: crisp, non-empty frames at every beat
    const facingFrame = host.render(sword, timeline.cleaveHit, { seed, facing: f });
    facingHashes.add(facingFrame.hash);
    if (!facingFrame.pixels || nonIntegerFills(facingFrame).length) renderOk = false;
    for (const t of [timeline.slashHit, timeline.doubleDownHit, timeline.doubleUpHit]) {
      const beatFrame = host.render(sword, t, { seed, facing: f });
      if (!beatFrame.pixels || nonIntegerFills(beatFrame).length) renderOk = false;
    }
  }
  host.setFacing(DEFAULT_FACING);
  h.check(hitAnchorsOk, `[${id}] 八方向每个 hit beat 均等于 resolveAnchor("target","hit",beatTime) (1e-9)`);
  h.check(facingFrameOk, `[${id}] 八方向命中帧冲击项 hitWorld 均等于该方向固定时刻受击挂点 (1e-9)`);
  h.check(arcsOk, `[${id}] 八方向挥砍弧都以捕获手部为圆心并穿过该方向捕获的命中/砸地点 (1e-9)`);
  h.check(contactOk, `[${id}] 八方向砸地接触 z=0 且 == resolveAnchor(target,feet,1.375) == cleave 弧终点`);
  h.check(tracesOk, `[${id}] 八方向刀痕/足迹均为固定时刻捕获，足迹 == 该方向 caster 脚点锚点`);
  h.check(sortOk, `[${id}] 八方向 plan 的 actor sortY/anchorX == 当前脚点投影（排序跟随朝向）`);
  h.check(renderOk, `[${id}] 八方向命中帧都非空且全部落在整数像素`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- jump/seek invariance: scrubbing across facings never leaks frame state --------------------
  let seekOk = true;
  const eastProbe = host.render(sword, 0.7, { seed, facing: DEFAULT_FACING }).hash;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const late = host.render(sword, 2.4, { seed, facing: f }).hash;
    host.render(sword, 0.2, { seed, facing: f });
    if (host.render(sword, 2.4, { seed, facing: f }).hash !== late) seekOk = false;
    host.render(sword, 2.4, { seed, facing: f });
    if (host.render(sword, 0.7, { seed, facing: DEFAULT_FACING }).hash !== eastProbe) seekOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(seekOk, `[${id}] jump/seek 不变性：跨朝向跳帧后回到同一时刻仍是同一帧（无帧间状态）`);
}

// ---- uppercut specific acceptance --------------------------------------------------------------
function checkUppercut(h, host) {
  const id = "uppercut";
  const { timeline } = uppercut.debug;
  h.section(`[${id}] acceptance: rising arc + comic apex impact`);

  h.check(timeline.duration === 0.85 && uppercut.duration === 0.85, `[${id}] upstream 时长 0.85s 不变`);
  h.check(Math.abs(timeline.hit - 0.076) < 1e-12, `[${id}] upstream apex hit beat 0.076s`);
  h.check(timeline.hitStop === 0.13, `[${id}] upstream hit-stop 0.13s`);

  const query = resolverFor(uppercut);
  // ---- the crescent genuinely rises: floor start -> face-height apex contact --------------------
  const geometry = uppercut.debug.arcGeometry(query, DEFAULT_FACING, host.api.project);
  h.check(Math.abs(geometry.start.z) < 1e-12, `[${id}] 弧起点在地面 z=0`);
  h.check(geometry.apex.z >= 12 && geometry.apex.z <= 24, `[${id}] 顶点命中在脸部高度 (z=${geometry.apex.z.toFixed(2)} 世界单位)`);
  const handAtApex = query("caster", "hand", timeline.hit);
  h.check(dist3(geometry.apex, handAtApex) < EPS, `[${id}] 弧顶点 == resolveAnchor(caster,hand,0.076s) (1e-9)`);
  h.check(
    geometry.deltaY > 10 && geometry.startScreen.y > geometry.apexScreen.y,
    `[${id}] 弧起点屏幕 Y ${geometry.startScreen.y.toFixed(1)} 远低于顶点接触屏幕 Y ${geometry.apexScreen.y.toFixed(1)}（ΔY=${geometry.deltaY.toFixed(1)}px > 10px）`,
  );
  const rise = uppercut.debug.spanAt(timeline.hit);
  h.check(Math.abs(rise.head - 1) < 1e-12 && Math.abs(rise.tail) < 1e-12, `[${id}] 0.076s 时月牙弧恰好扫到顶点（head=1, tail=0）`);
  const early = uppercut.debug.spanAt(0.05);
  h.check(early.span > 0.4 && early.span < 0.99, `[${id}] 0.05s 时弧已从地面扫出一截但未到顶 (span=${early.span.toFixed(2)})`);

  // ---- hit-stop: the apex geometry freezes for the upstream 0.13s ------------------------------
  const frozenAt = uppercut.debug.hitStopState(timeline.hit);
  const frozenMid = uppercut.debug.hitStopState(timeline.hit + timeline.hitStop - 1e-6);
  const afterStop = uppercut.debug.hitStopState(timeline.hit + timeline.hitStop + 1e-6);
  h.check(frozenAt.active && frozenMid.active && !afterStop.active, `[${id}] hit-stop 窗口 [0.076, 0.206)s 生效`);
  h.check(
    Math.abs(uppercut.debug.headProgress(timeline.hit) - 1) < 1e-12 &&
      Math.abs(uppercut.debug.headProgress(timeline.hit + 0.12) - 1) < 1e-12 &&
      uppercut.debug.headProgress(timeline.hit - 0.02) < 1,
    `[${id}] 命中停顿期间弧头几何冻结在顶点（0.076/0.196s 均为 1，命中前 <1）`,
  );

  // ---- apex impact feedback: item + white flash present at apex, absent well after --------------
  const apexScreen = host.api.project(geometry.apex);
  const apexPlan = host.plan(uppercut, timeline.hit, { seed: uppercut.defaultSeed });
  const impactItem = itemById(apexPlan, "uppercut-impact");
  h.check(!!impactItem && !!impactItem.hitWorld, `[${id}] 顶点帧有 uppercut-impact 冲击项`);
  h.check(!!impactItem && dist3(impactItem.hitWorld, handAtApex) < EPS, `[${id}] 冲击项 hitWorld == 顶点手部挂点 (1e-9)`);
  const apexFrame = host.render(uppercut, timeline.hit, { seed: uppercut.defaultSeed });
  const flashAtApex = whitePixelCount(apexFrame, apexScreen, 12);
  h.check(flashAtApex > 30, `[${id}] 顶点帧有明确白闪像素 (${flashAtApex} px 半径 12 内纯白)`);
  const beforeFrame = host.render(uppercut, timeline.hit - 0.02, { seed: uppercut.defaultSeed });
  h.check(whitePixelCount(beforeFrame, apexScreen, 12) === 0, `[${id}] 命中前一帧没有顶点白闪（冲击拍精确）`);
  const afterFrame = host.render(uppercut, 0.7, { seed: uppercut.defaultSeed });
  const afterPlan = host.plan(uppercut, 0.7, { seed: uppercut.defaultSeed });
  h.check(!itemById(afterPlan, "uppercut-impact"), `[${id}] 0.7s 时冲击项已消失`);
  h.check(whitePixelCount(afterFrame, apexScreen, 12) === 0, `[${id}] 0.7s 后顶点区域无残留白闪`);
  // the comic star itself shows up just after the hit beat (spikes + burst lines)
  const starFrame = host.render(uppercut, timeline.hit + 0.03, { seed: uppercut.defaultSeed });
  h.check(whitePixelCount(starFrame, apexScreen, 16) > 10, `[${id}] 命中后冲击星爆发可见 (${whitePixelCount(starFrame, apexScreen, 16)} px)`);

  // ---- 8 facings: the apex contact stays exactly the rotated hand anchor -----------------------
  let facingOk = true;
  let minDelta = Infinity;
  const facingHashes = new Set();
  const facingDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(uppercut, direction.facing);
    const facingGeometry = uppercut.debug.arcGeometry(facingQuery, direction.facing, host.api.project);
    const hand = facingQuery("caster", "hand", timeline.hit);
    const err = dist3(facingGeometry.apex, hand);
    minDelta = Math.min(minDelta, facingGeometry.deltaY);
    if (err > EPS) facingOk = false;
    if (Math.abs(facingGeometry.start.z) > 1e-12) facingOk = false;
    const frame = host.render(uppercut, timeline.hit, { seed: uppercut.defaultSeed, facing: direction.facing });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingOk = false;
    const plan = host.plan(uppercut, timeline.hit, { seed: uppercut.defaultSeed });
    const item = itemById(plan, "uppercut-impact");
    if (!item || !item.hitWorld || dist3(item.hitWorld, hand) > EPS) facingOk = false;
    facingDetails.push(`${direction.id}:${facingGeometry.deltaY.toFixed(1)}px`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向顶点冲击点全部等于 resolveAnchor(caster,hand,0.076s) (1e-9)`);
  h.check(minDelta > 10, `[${id}] 八方向弧起点屏幕 Y 都远低于顶点接触 Y（最小 ΔY=${minDelta.toFixed(1)}px; ${facingDetails.join(", ")}）`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);
}

// ---- real target pixels vs hit anchors (scene facing vs sprite facing separation) ----------------
function checkTargetPixelAlignment(h, host) {
  const id = sword.id;
  const t = 0.06; // acceptance re-run beat (east 0.06s combo hit)
  const registry = createActorRegistry(sword.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let east = null;
  let snapshotOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", t, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sword, t, { seed: sword.defaultSeed, facing });
    let best = Infinity;
    for (const fill of frame.fills) {
      if (fill.color !== CHARACTER_PALETTES.target.chest) continue;
      const d = Math.hypot(fill.x + fill.w / 2 - hitPx.x, fill.y + fill.h / 2 - hitPx.y);
      if (d < best) best = d;
    }
    if (!Number.isFinite(best)) best = 999;
    if (best > worst) { worst = best; worstDir = direction.id; }
    if (direction.id === "e") east = { best, hitPx, facing };
    // characterPixels snapshot must be in the same frame position as the drawn sprite / hit anchor.
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: (() => {
        // target sprite faces the caster, like the host does; resolveAnchor ignores this for "caster" mode.
        const caster = resolveSceneAnchor("caster", "feet", t, { facing, registry });
        const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
        const len = Math.hypot(dir.x, dir.y) || 1;
        return { x: dir.x / len, y: dir.y / len };
      })(),
      sceneFacing: facing,
      time: t,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 1.5, `[${id}] 八方向真实目标胸口像素与 resolveAnchor(target,hit,0.06s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px）`);
  h.check(snapshotOk, `[${id}] 八方向 characterPixels 像素快照与同一帧精灵/命中挂点一致（允许 ≤2.5px 像素中心误差）`);
  h.check(east && east.best <= 1.5, `[${id}] 复跑朝东 0.06s：目标胸口像素距命中挂点 ${east ? east.best.toFixed(2) : "∞"}px（修复前 33.68px）`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [sword, uppercut]) await checkGeneric(h, host, sample);
  checkSwordCombo(h, host);
  checkTargetPixelAlignment(h, host);
  checkUppercut(h, host);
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
