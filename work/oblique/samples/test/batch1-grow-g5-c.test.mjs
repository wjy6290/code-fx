// Grow-C G5-C melee acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g5-c.test.mjs
//
// Covers the four G5 close-range melee adaptations of the oblique pixel prototype (all face the real gallery scene
// host in work/oblique/scene, the same code the gallery players run):
//   * spear-sweep (pixelfx melee/spear-sweep): the upstream 0.1s shin-height low sweep rebuilt as a world-space flat
//     arc on the ground plane at z=5, centred on the captured throw hand and passing exactly through the captured
//     target hit ground point; dust/grit wake captured at fixed times, hit-stop frozen sweep clock, target staged 30
//     world units ahead on the selected facing and shoved 9 units along it;
//   * spin-slash (pixelfx melee/spin-slash): the waist ring rebuilt as a tilted world circle centred on the
//     captured caster waist anchor, radius = waist->hit distance, one full turn in 0.17s (the upstream hit beat),
//     split into behind/in-front caster depth slots; the closed ring flares white, breaks into a dotted trace; the
//     captured hit point carries the white flash / star; target staged 28 ahead and shoved 8;
//   * thrust (pixelfx melee/thrust): seven world-space streaks converging from the captured throw hand to the
//     captured target hit, the long four-point star along the projected facing, the pierce ring, speed lines, the hit
//     stop flash, a real 10-unit facing-relative caster lunge/step-back, target staged 30 ahead and shoved 10;
//   * whip-crack (pixelfx melee/whip-crack): the whip rebuilt as a world-space polyline whose travelling loop ends
//     exactly on the captured target hit at the upstream 0.21s crack beat, the white pop / air ring / sparks / smoke,
//     the recoil, target staged 30 ahead and shoved 9.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, eight
// directions, integer pixels, one-shot lifecycle, reference player, performance), the real-target-pixels-vs-hit-anchor
// alignment gate for all four, and the fixed-time capture / moving-body invariance checks.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, hashAt, nonIntegerFills, paintMap, sampleTimes } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import {
  createActorRegistry,
  CHARACTER_PALETTES,
  recordCharacterPixels,
  resolveAnchor as resolveSceneAnchor,
} from "../../scene/index.mjs";
import * as spear from "../fx/spear-sweep.mjs";
import * as spin from "../fx/spin-slash.mjs";
import * as thrust from "../fx/thrust.mjs";
import * as whip from "../fx/whip-crack.mjs";

export const title = "grow-C G5-C melee: spear-sweep + spin-slash + thrust + whip-crack (oblique close-range adaptations)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const dot2 = (a, b) => a.x * b.x + a.y * b.y;
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
/** The fixed world anchor from a plan snapshot: resolveAnchor as the scene host evaluated it for that plan. */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
/** Paint the "white flash" signature: opaque pure-white design pixels inside a screen-space disc. */
function whitePixelCount(frame, center, radius) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`);
      if (entry && entry.color === WHITE && (entry.alpha ?? 1) > 0.5) count++;
    }
  }
  return count;
}
/** Distinct painted pixels (any alpha > minAlpha) whose colour is one of `colors`, within `radius` of the points. */
function countColorsNear(frame, points, radius, colors, minAlpha = 0.25) {
  const map = paintMap(frame.fills);
  const seen = new Set();
  let count = 0;
  for (const center of points) {
    const cx = Math.round(center.x);
    const cy = Math.round(center.y);
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const key = `${cx + dx},${cy + dy}`;
        if (seen.has(key)) continue;
        const entry = map.get(key);
        if (!entry || !colors.has(entry.color) || (entry.alpha ?? 1) <= minAlpha) continue;
        seen.add(key);
        count++;
      }
    }
  }
  return count;
}
/** Projected sample points around a world ring (for pixel-count assertions around the ring). */
function ringScreenPoints(host, ring, count = 64) {
  const points = [];
  for (let i = 0; i < count; i += 1) points.push(host.api.project(spin.ringPoint(ring, (i / count) * Math.PI * 2)));
  return points;
}
/** index of the plan entry (draw order) whose label starts with `label` */
function orderIndexOf(plan, label) {
  return plan.entries.findIndex((entry) => String(entry.label).startsWith(label));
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
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug 遥测钩子（含 timeline）`);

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
    const t = Math.min(sample.duration * 0.6, ref.meta.duration * 0.6);
    ref.render(t);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width > 0 && image.height > 0, `[${id}] 横版原版渲染出整帧`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(t);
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

// ---- shared melee staging / knock-back checks ---------------------------------------------------
function checkStaging(h, host, sample, config) {
  const id = sample.id;
  const { gap, knockback, hitT } = config;
  const seed = sample.defaultSeed;
  h.section(`[${id}] acceptance: facing-relative staging + knock-back`);
  h.check(typeof sample.scene?.target?.moveAt === "function", `[${id}] export scene.target.moveAt（facing 相对位移能力）`);
  let stagingOk = true;
  let knockOk = true;
  let preHitOk = true;
  let forwardOk = true;
  const details = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(sample, f);
    const casterStart = facingQuery("caster", "feet", 0);
    const targetStart = facingQuery("target", "feet", 0);
    const rel = { x: targetStart.x - casterStart.x, y: targetStart.y - casterStart.y };
    const gapLen = Math.hypot(rel.x, rel.y);
    const cos = gapLen > EPS ? dot2(rel, f) / gapLen : -1;
    if (!(Math.abs(gapLen - gap) <= 1e-6 && Math.abs(cos - 1) <= 1e-6 && Math.abs(targetStart.z) <= EPS)) stagingOk = false;
    if (dist3(targetStart, sample.debug.targetMoveAt(0, { facing: f })) > EPS) stagingOk = false;
    // the shove starts exactly at the hit beat: the target is still on its staged spot at hitT
    const atHit = facingQuery("target", "feet", hitT);
    if (dist3(atHit, targetStart) > EPS) preHitOk = false;
    const targetEnd = facingQuery("target", "feet", sample.duration);
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * knockback) > 1e-6 || Math.abs(knock.y - f.y * knockback) > 1e-6) knockOk = false;
    if (Math.abs(targetEnd.z) > EPS) knockOk = false;
    if (dist3(targetEnd, sample.debug.targetMoveAt(sample.duration, { facing: f })) > EPS) knockOk = false;
    // monotonically increasing forward shove after the hit
    let previous = 0;
    for (const t of [hitT, hitT + 0.06, hitT + 0.12, hitT + 0.2, sample.duration]) {
      const feet = facingQuery("target", "feet", t);
      const forward = (feet.x - targetStart.x) * f.x + (feet.y - targetStart.y) * f.y;
      if (forward < previous - 1e-9) forwardOk = false;
      previous = forward;
    }
    details.push(`${direction.id}:gap ${gapLen.toFixed(1)} knock ${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标都在施法者正前方 facing 方向 ${gap} 世界单位（随朝向旋转，贴地）`);
  h.check(preHitOk, `[${id}] 命中拍（${hitT}s）前目标仍在编近位置（击退从命中开始）`);
  h.check(knockOk, `[${id}] 八方向整段沿 facing 击退 ${knockback} 世界单位 (1e-9; ${details.join(", ")})`);
  h.check(forwardOk, `[${id}] 八方向击退沿 facing 单调推进`);
}

/** Fixed-time captures reach the frame unrounded and do not follow a moved body (moving-target invariance). */
function checkFixedCaptures(h, host, sample, config) {
  const id = sample.id;
  const { hitT, itemId, worldKey = "hitWorld", moveAfter = 0.3, moveAmount = 25 } = config;
  h.section(`[${id}] acceptance: fixed-time captures (moving target / jump-frame invariance)`);
  const seed = sample.defaultSeed;
  const query = resolverFor(sample);
  const hit = query("target", "hit", hitT);
  const hitPlan = host.plan(sample, hitT, { seed });
  const item = itemById(hitPlan, itemId);
  h.check(!!item && !!item[worldKey], `[${id}] 命中帧有 ${itemId} 且带 ${worldKey}`);
  h.check(!!item && dist3(item[worldKey], hit) < EPS, `[${id}] ${itemId}.${worldKey} == resolveAnchor(target,hit,${hitT}) (1e-9)`);
  h.check(!!item && item.actor === "target" && item.relativeOrder === 1, `[${id}] ${itemId} 贴合 target（actor=target, relativeOrder=1）`);
  h.check(hitPlan.items.all.find((entry) => entry.id === itemId) && planAnchor(hitPlan, "target", "hit") && dist3(planAnchor(hitPlan, "target", "hit"), hit) < EPS, `[${id}] 场景 plan.anchors 命中挂点与样板固定时刻取点一致`);

  // variant: the target body is moved *after* the capture beat; the captured early geometry must not shift
  const variant = {
    ...sample,
    scene: {
      target: {
        moveAt(t, context) {
          const p = sample.debug.targetMoveAt(t, context);
          const extra = t > moveAfter ? moveAmount * Math.min(1, (t - moveAfter) / 0.2) : 0;
          return { x: p.x + extra, y: p.y - extra * 0.5, z: p.z };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantLate = host.plan(variant, sample.duration - 0.05, { seed });
  const variantEarly = host.plan(variant, hitT, { seed });
  const baseFeet = query("target", "feet", sample.duration - 0.05);
  const variantFeet = variantQuery("target", "feet", sample.duration - 0.05);
  h.check(dist2(baseFeet, variantFeet) > 10, `[${id}] 变体场景在尾段确实把目标移到别处（位移 ${dist2(baseFeet, variantFeet).toFixed(1)} 世界单位）`);
  const variantItem = itemById(variantEarly, itemId);
  h.check(!!variantItem && dist3(variantItem[worldKey], hit) < EPS, `[${id}] 后段位移改变后，命中帧的固定时刻捕获仍逐点相等 (1e-9)`);
  h.check(!!variantLate, `[${id}] 变体尾段帧可构建（跳帧不依赖帧间状态）`);
  const earlyGround = host.plan(sample, hitT + 0.05, { seed }).ground.filter((entry) => entry.groundPoint);
  const variantGround = host.plan(variant, hitT + 0.05, { seed }).ground.filter((entry) => entry.groundPoint);
  let groundFrozen = earlyGround.length > 0 && earlyGround.length === variantGround.length;
  for (let i = 0; i < earlyGround.length && groundFrozen; i += 1) {
    if (Math.abs(earlyGround[i].groundPoint.x - variantGround[i].groundPoint.x) > EPS) groundFrozen = false;
    if (Math.abs(earlyGround[i].groundPoint.y - variantGround[i].groundPoint.y) > EPS) groundFrozen = false;
  }
  h.check(groundFrozen, `[${id}] 命中拍地面层（尘土/痕迹）groundPoint 为固定时刻捕获，不追随后段位移`);
}

// ---- real target pixels vs hit anchors (scene facing vs sprite facing separation) ----------------
function checkTargetPixelAlignment(h, host, sample, hitT) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  let east = null;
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
    if (!Number.isFinite(best)) best = 999;
    if (best > worst) {
      worst = best;
      worstDir = direction.id;
    }
    if (direction.id === "e") east = { best, hitPx };
    // characterPixels snapshot must sit in the same frame position as the drawn sprite / hit anchor
    const caster = resolveSceneAnchor("caster", "feet", hitT, { facing, registry });
    const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: { x: dir.x / len, y: dir.y / len },
      sceneFacing: facing,
      time: hitT,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 1.5, `[${id}] 八方向真实目标胸口像素与 resolveAnchor(target,hit,${hitT}s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px）`);
  h.check(snapshotOk, `[${id}] 八方向 characterPixels 像素快照与同一帧精灵/命中挂点一致（允许 ≤2.5px 像素中心误差）`);
  h.check(east && east.best <= 1.5, `[${id}] 朝东命中帧胸口像素距命中挂点 ${east ? east.best.toFixed(2) : "∞"}px`);
}

// ---- spear-sweep specific acceptance -----------------------------------------------------------
function checkSpearSweep(h, host) {
  const id = "spear-sweep";
  const { timeline } = spear.debug;
  const seed = spear.defaultSeed;
  h.section(`[${id}] acceptance: shin-height world-space low sweep`);
  h.check(timeline.hit === 0.1 && timeline.sweep === 0.13 && timeline.hitStop === 0.12, `[${id}] upstream 0.1s 命中 / 0.13s 横扫 / 0.12s 停顿不变`);
  h.check(timeline.duration === 1.5 && spear.duration === 1.5, `[${id}] upstream 总时长 1.5s 不变`);
  h.check(timeline.shinZ >= 0 && timeline.shinZ <= 6, `[${id}] 低扫平面在小腿高度 z=${timeline.shinZ} ≤ 6`);
  h.check(timeline.targetGap === 30 && timeline.knockback === 9, `[${id}] 目标编近 GAP=30 / 击退 9`);

  const query = resolverFor(spear);
  const geo = spear.debug.arcGeometry(query);
  h.check(dist2(geo.centerXY, geo.handXY) < EPS, `[${id}] 弧圆心 x/y == resolveAnchor(caster,hand,0.1s) 的 x/y (1e-9)`);
  h.check(geo.center.z === timeline.shinZ, `[${id}] 弧平面 z == ${timeline.shinZ}（世界地面平面上的长扁弧）`);
  h.check(geo.passError < EPS, `[${id}] 命中角处弧点 x/y == resolveAnchor(target,hit,0.1s) 的地面投影 (err ${geo.passError.toExponential(1)})`);
  h.check(dist3({ ...geo.passPoint, z: geo.passPoint.z }, { ...geo.hit, z: geo.passPoint.z }) < EPS && geo.passPoint.z === timeline.shinZ, `[${id}] 弧在命中拍正过目标命中点（弧点 z=${geo.passPoint.z}）`);
  h.check(geo.maxZ <= 6 && geo.minZ >= 0, `[${id}] 弧全程贴地：min z=${geo.minZ.toFixed(2)} / max z=${geo.maxZ.toFixed(2)}（≤6）`);
  h.check(geo.behindStart < 0 && geo.frontEnd > 0, `[${id}] 弧从施法者身后起手（${geo.behindStart.toFixed(1)}）绕到身前（+${geo.frontEnd.toFixed(1)}）`);
  const hitProgress = spear.debug.headProgress(timeline.hit);
  h.check(Math.abs(hitProgress - geo.pHit) < EPS, `[${id}] 0.1s 时弧头正好推进到命中角 (p=${hitProgress.toFixed(4)})`);
  h.check(
    Math.abs(spear.debug.headProgress(timeline.hit + timeline.hitStop - 1e-9) - hitProgress) < EPS && spear.debug.headProgress(timeline.hit - 0.01) < hitProgress,
    `[${id}] 命中停顿期间弧头冻结在命中角（0.1~0.22s 不变，0.09s 尚未到）`,
  );

  // hit flash / impact item lifecycle
  const hitPx = host.api.project(geo.hit);
  const hitFrame = host.render(spear, timeline.hit, { seed });
  const preFrame = host.render(spear, timeline.hit - 0.04, { seed });
  const afterFrame = host.render(spear, 1.0, { seed });
  const flashHit = whitePixelCount(hitFrame, hitPx, 8);
  h.check(flashHit > 40, `[${id}] 命中帧命中点白闪 (${flashHit} px 半径 8 内纯白)`);
  h.check(whitePixelCount(preFrame, hitPx, 8) < 10, `[${id}] 命中前一帧没有命中白闪 (${whitePixelCount(preFrame, hitPx, 8)} px)`);
  h.check(whitePixelCount(afterFrame, hitPx, 8) === 0, `[${id}] 1.0s 后命中点无白闪残留`);
  const hitItem = itemById(hitFrame.plan, "spear-impact");
  h.check(!!hitItem && !!hitItem.hitWorld && dist3(hitItem.hitWorld, geo.hit) < EPS, `[${id}] 命中帧冲击项 hitWorld == 捕获命中点 (1e-9)`);
  h.check(!itemById(preFrame.plan, "spear-impact"), `[${id}] 命中前一帧没有星爆（命中拍精确）`);
  h.check(!itemById(afterFrame.plan, "spear-impact"), `[${id}] 1.0s 后冲击项已清理`);
  h.check(!!itemById(host.plan(spear, timeline.hit + 0.02, { seed }), "spear-impact"), `[${id}] 命中后 0.02s 星爆仍在（爆发阶段展开）`);

  // ground dust at the captured target feet (fixed world point)
  const dustPlan = host.plan(spear, 1.2, { seed });
  const dustItem = dustPlan.ground.find((entry) => entry.id === "spear-hit-dust");
  const feet = query("target", "feet", timeline.hit);
  h.check(
    !!dustItem && Math.abs(dustItem.groundPoint.x - feet.x) < EPS && Math.abs(dustItem.groundPoint.y - feet.y) < EPS,
    `[${id}] 地面尘浪 groundPoint == resolveAnchor(target,feet,0.1s)（固定捕获）`,
  );
  const wake = spear.debug.wakePoints(query);
  h.check(wake.length === timeline.wakeTimes.length && wake.every((entry, i) => entry.t === timeline.wakeTimes[i]), `[${id}] 5 个风压尘浪固定时刻捕获 (${timeline.wakeTimes.join(",")})s`);
  let wakeOnArc = true;
  for (const entry of wake) {
    // every wake point must be the ground projection of a real point of the sweep circle (z=0 copy)
    const delta = { x: entry.point.x - geo.centerXY.x, y: entry.point.y - geo.centerXY.y };
    if (Math.abs(Math.hypot(delta.x, delta.y) - geo.radius) > 1e-6) wakeOnArc = false;
  }
  h.check(wakeOnArc, `[${id}] 尘浪捕获点都在低扫圆周上（半径 ${geo.radius.toFixed(2)} 世界单位）`);

  // eight directions: arc rotates with facing, hit point / flash / floor stay exact
  let facingOk = true;
  let arcOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(spear, f);
    const facingGeo = spear.debug.arcGeometry(facingQuery, f);
    if (dist2(facingGeo.centerXY, facingGeo.handXY) > EPS) facingOk = false;
    if (facingGeo.passError > EPS) facingOk = false;
    if (facingGeo.maxZ > 6 || facingGeo.minZ < 0) facingOk = false;
    if (!(facingGeo.behindStart < 0 && facingGeo.frontEnd > 0)) facingOk = false;
    if (dist3(facingGeo.hit, facingQuery("target", "hit", timeline.hit)) > EPS) facingOk = false;
    const plan = host.plan(spear, timeline.hit, { seed, facing: f });
    const item = itemById(plan, "spear-impact");
    if (!item || dist3(item.hitWorld, facingQuery("target", "hit", timeline.hit)) > EPS) facingOk = false;
    const axis = { x: facingGeo.center.x - facingGeo.hand.x, y: facingGeo.center.y - facingGeo.hand.y };
    if (Math.abs(axis.x) > EPS || Math.abs(axis.y) > EPS) arcOk = false;
    const frame = host.render(spear, timeline.hit, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) arcOk = false;
    if (whitePixelCount(frame, host.api.project(facingQuery("target", "hit", timeline.hit)), 8) < 30) arcOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向弧心/命中点/贴地/身后到身前关系全部随朝向旋转且精确 (1e-9)`);
  h.check(arcOk, `[${id}] 八方向命中帧都可渲染、整数像素、命中点白闪可见`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);

  checkStaging(h, host, spear, { gap: timeline.targetGap, knockback: timeline.knockback, hitT: timeline.hit });
  checkFixedCaptures(h, host, spear, { hitT: timeline.hit, itemId: "spear-impact" });
  checkTargetPixelAlignment(h, host, spear, timeline.hit);
}

// ---- spin-slash specific acceptance ------------------------------------------------------------
function checkSpinSlash(h, host) {
  const id = "spin-slash";
  const { timeline } = spin.debug;
  const seed = spin.defaultSeed;
  h.section(`[${id}] acceptance: tilted waist ring, closed-ring white flare, dotted trace`);
  h.check(timeline.spin === 0.17 && timeline.hit === 0.17 && timeline.flare === 0.3, `[${id}] upstream 0.17s 合环命中 / 0.3s 白闪膨胀不变`);
  h.check(timeline.duration === 0.8 && spin.duration === 0.8, `[${id}] upstream 总时长 0.8s 不变`);
  h.check(timeline.hitStop === 0.12 && Math.abs(timeline.tilt - 0.34) < EPS, `[${id}] 0.12s 停顿 / 倾斜平面 tilt=0.34`);
  h.check(timeline.targetGap === 28 && timeline.knockback === 8, `[${id}] 目标编近 GAP=28 / 击退 8`);

  const query = resolverFor(spin);
  const geo = spin.debug.ringGeometry(query);
  h.check(dist3(geo.center, geo.waist) < EPS, `[${id}] 环心 == resolveAnchor(caster,hit,0.17s)（腰部挂点，含 z）`);
  h.check(geo.passError < EPS, `[${id}] 环 theta=0 点 x/y == resolveAnchor(target,hit,0.17s) 的地面投影 (1e-9)`);
  h.check(geo.maxZ > geo.center.z && geo.minZ < geo.center.z, `[${id}] 环是倾斜平面：z ${geo.minZ.toFixed(1)}~${geo.maxZ.toFixed(1)} 跨过腰高 ${geo.center.z.toFixed(1)}`);
  h.check(geo.minZ >= 0, `[${id}] 倾斜环没有穿到地面以下 (min z=${geo.minZ.toFixed(2)})`);
  h.check(geo.radius > 10, `[${id}] 环半径 ${geo.radius.toFixed(2)} 世界单位（绕腰一整圈）`);

  // the edge really advances a large angle between two early frames, and the ring closes on the hit beat
  const stepA = spin.debug.turnAt(0.05);
  const stepB = spin.debug.turnAt(0.1);
  h.check(stepB - stepA > 0.2 && (stepB - stepA) * Math.PI * 2 > 1.2, `[${id}] 0.05→0.1s 之间整环角度推进 ${((stepB - stepA) * Math.PI * 2).toFixed(2)} rad > 1.2`);
  h.check(spin.debug.turnAt(timeline.hit) === 1 && spin.debug.headAngle(timeline.hit) === Math.PI * 2, `[${id}] 命中拍（0.17s）时环恰好闭合（整圈 2π）`);
  h.check(spin.debug.turnAt(0.01) < 0.1, `[${id}] 起手时环只扫过很小角度 (${spin.debug.turnAt(0.01).toFixed(3)})`);

  // ring pixels: flare thick/white at the closure, then the trace thins into dots (increase then decrease)
  const samples = ringScreenPoints(host, geo.ring);
  const ringColors = new Set([...spin.debug.ringRamp, ...spin.debug.dimRamp, WHITE]);
  const early = countColorsNear(host.render(spin, 0.02, { seed }), samples, 4, ringColors);
  const pre = countColorsNear(host.render(spin, 0.14, { seed }), samples, 4, ringColors);
  const peak = countColorsNear(host.render(spin, timeline.hit, { seed }), samples, 4, ringColors);
  const after = countColorsNear(host.render(spin, 0.5, { seed }), samples, 4, ringColors);
  h.check(peak > early * 3 && peak > pre * 1.2, `[${id}] 合环帧环像素先增：起手 0.02s ${early}px → 合环前 ${pre}px → 命中 0.17s ${peak}px`);
  h.check(after < peak * 0.2, `[${id}] 点状残痕阶段环像素后减：0.17s ${peak}px → 0.5s ${after}px（<0.2×）`);
  const whiteSamples = new Set([WHITE]);
  const preWhite = countColorsNear(host.render(spin, 0.14, { seed }), samples, 4, whiteSamples, 0.5);
  const peakWhite = countColorsNear(host.render(spin, 0.19, { seed }), samples, 4, whiteSamples, 0.5);
  const afterWhite = countColorsNear(host.render(spin, 0.5, { seed }), samples, 4, whiteSamples, 0.5);
  h.check(
    peakWhite > preWhite * 2 && afterWhite < peakWhite * 0.2,
    `[${id}] 合环白闪像素先增后减：0.14s ${preWhite}px → 0.19s ${peakWhite}px → 0.5s ${afterWhite}px`,
  );

  // occlusion split: one ring item behind the caster and one in front (relativeOrder -1 / +1)
  const splitPlan = host.plan(spin, 0.3, { seed });
  const backItem = itemById(splitPlan, "spin-ring-back");
  const frontItem = itemById(splitPlan, "spin-ring-front");
  const backIndex = orderIndexOf(splitPlan, "spin-ring-back");
  const casterIndex = orderIndexOf(splitPlan, "caster");
  const frontIndex = orderIndexOf(splitPlan, "spin-ring-front");
  h.check(!!backItem && backItem.actor === "caster" && backItem.relativeOrder === -1, `[${id}] 环后半为 caster relativeOrder=-1 贴身项（被角色遮挡）`);
  h.check(!!frontItem && frontItem.actor === "caster" && frontItem.relativeOrder === 1, `[${id}] 环前半为 caster relativeOrder=+1 贴身项（覆盖角色）`);
  h.check(backIndex >= 0 && casterIndex >= 0 && frontIndex >= 0 && backIndex < casterIndex && casterIndex < frontIndex, `[${id}] 绘制顺序 环后半 → caster → 环前半（前后拆遮挡生效）`);

  // hit flash / impact item
  const hitPx = host.api.project(geo.hit);
  const hitFrame = host.render(spin, timeline.hit, { seed });
  const preFrame = host.render(spin, 0.14, { seed });
  const afterFrame = host.render(spin, 0.6, { seed });
  const flashHit = whitePixelCount(hitFrame, hitPx, 7);
  h.check(flashHit > 40, `[${id}] 命中帧命中点白闪/白爆 (${flashHit} px 半径 7 内纯白)`);
  h.check(whitePixelCount(preFrame, hitPx, 7) < 10, `[${id}] 命中前一帧命中点没有白闪 (${whitePixelCount(preFrame, hitPx, 7)} px)`);
  h.check(whitePixelCount(afterFrame, hitPx, 7) === 0, `[${id}] 0.6s 后命中点无白闪残留`);
  const hitItem = itemById(hitFrame.plan, "spin-impact");
  h.check(!!hitItem && !!hitItem.hitWorld && dist3(hitItem.hitWorld, geo.hit) < EPS, `[${id}] 冲击项 hitWorld == 捕获命中点 (1e-9)`);
  h.check(!itemById(preFrame.plan, "spin-impact"), `[${id}] 命中前一帧没有星爆`);
  h.check(!itemById(afterFrame.plan, "spin-impact"), `[${id}] 0.6s 后冲击项已清理`);
  h.check(!!itemById(host.plan(spin, timeline.hit + 0.02, { seed }), "spin-impact"), `[${id}] 命中后 0.02s 星爆仍展开`);
  const cues = spin.debug.cueCounts(query);
  h.check(cues.sparks === 16 && cues.twinkles === 6, `[${id}] 合环甩出 16 火星 + 6 挂环碎星（固定捕获）`);

  // eight directions: ring centre/pass-through rotate, both halves still split, flash lands on the hit anchor
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(spin, f);
    const facingGeo = spin.debug.ringGeometry(facingQuery, f);
    if (dist3(facingGeo.center, facingQuery("caster", "hit", timeline.hit)) > EPS) facingOk = false;
    if (facingGeo.passError > EPS) facingOk = false;
    if (Math.abs(facingGeo.minZ) < 0 || facingGeo.maxZ <= facingGeo.minZ) facingOk = false;
    const plan = host.plan(spin, 0.3, { seed, facing: f });
    const back = orderIndexOf(plan, "spin-ring-back");
    const casterAt = orderIndexOf(plan, "caster");
    const front = orderIndexOf(plan, "spin-ring-front");
    if (!(back >= 0 && casterAt >= 0 && front >= 0 && back < casterAt && casterAt < front)) facingOk = false;
    const hit = facingQuery("target", "hit", timeline.hit);
    const frame = host.render(spin, timeline.hit, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (whitePixelCount(frame, host.api.project(hit), 7) < 30) facingOk = false;
    const item = itemById(frame.plan, "spin-impact");
    if (!item || dist3(item.hitWorld, hit) > EPS) facingOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向环心/过目标点/前后分层/命中白闪/冲击项全部随朝向旋转且精确 (1e-9)`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);

  checkStaging(h, host, spin, { gap: timeline.targetGap, knockback: timeline.knockback, hitT: timeline.hit });
  checkFixedCaptures(h, host, spin, { hitT: timeline.hit, itemId: "spin-impact" });
  checkTargetPixelAlignment(h, host, spin, timeline.hit);
}

// ---- thrust specific acceptance ----------------------------------------------------------------
function checkThrust(h, host) {
  const id = "thrust";
  const { timeline } = thrust.debug;
  const seed = thrust.defaultSeed;
  h.section(`[${id}] acceptance: world-space streak bundle + long four-point star`);
  h.check(timeline.out === 0.07 && timeline.hit === 0.07 && timeline.hitStop === 0.12, `[${id}] upstream 0.07s 突刺命中 / 0.12s 停顿不变`);
  h.check(timeline.hold === 0.06 && timeline.pull === 0.2 && Math.abs(timeline.pullEnd - 0.33) < EPS, `[${id}] 0.06s 停顿 + 0.2s 收枪（0.33s 收完）不变`);
  h.check(timeline.duration === 0.75 && thrust.duration === 0.75, `[${id}] upstream 总时长 0.75s 不变`);
  h.check(timeline.targetGap === 30 && timeline.knockback === 10 && timeline.lunge === 10, `[${id}] 目标编近 GAP=30 / 击退 10 / 突进 10`);

  const query = resolverFor(thrust);
  const strike = thrust.debug.strikeTelemetry(query);
  h.check(strike.dotFacing > 0.7, `[${id}] 突刺方向沿 facing（世界 hit→hand 与 facing 点积 ${strike.dotFacing.toFixed(3)} > 0.7）`);
  h.check(dist3(strike.hit, query("target", "hit", timeline.hit)) < EPS, `[${id}] 命中点 == resolveAnchor(target,hit,0.07s) (1e-9)`);
  h.check(dist3(strike.hand, query("caster", "hand", timeline.hit)) < EPS, `[${id}] 束线起点 == resolveAnchor(caster,hand,0.07s) (1e-9)`);
  h.check(strike.length > 8 && strike.length < 30, `[${id}] 突刺长度 ${strike.length.toFixed(2)} 世界单位`);

  const streaks = thrust.debug.streakTelemetry(query);
  h.check(streaks.count === 7 && streaks.hotCount === 1, `[${id}] 速度线束 7 条（1 条白热中线）`);
  h.check(streaks.minLength > 5 && streaks.maxLength < 40, `[${id}] 束线长度 ${streaks.minLength.toFixed(1)}~${streaks.maxLength.toFixed(1)} 世界单位`);
  const center = streaks.endpoints.find((entry) => entry.hot);
  h.check(!!center && dist3(center.end, strike.hit) < EPS, `[${id}] 白热中线终点 == 捕获命中点 (1e-9)`);
  const outer = streaks.endpoints.filter((entry) => !entry.hot);
  h.check(outer.every((entry) => entry.stopShort < 1) && outer.every((entry) => entry.stopShort > 0.7), `[${id}] 外侧束线在命中点前收住（stopShort ${outer.map((entry) => entry.stopShort.toFixed(2)).join("/")}）`);
  const speedLines = thrust.debug.speedLineTelemetry();
  h.check(speedLines.count === 10 && speedLines.minSpeed > 100 && speedLines.maxSpeed < 400, `[${id}] 10 条速度线，速度 ${speedLines.minSpeed.toFixed(0)}~${speedLines.maxSpeed.toFixed(0)} 世界单位/秒`);
  h.check(speedLines.minLength > 5 && speedLines.maxLength < 30, `[${id}] 速度线长度 ${speedLines.minLength.toFixed(1)}~${speedLines.maxLength.toFixed(1)}`);
  const geo = thrust.debug.thrustGeometry(query);
  const built = thrust.debug.buildStreaks(geo, seed);
  const centerStreak = built.find((entry) => entry.hot);
  const heads = [0.01, 0.03, 0.05, 0.07].map((t) => thrust.debug.streakHead(centerStreak, t));
  h.check(heads.every((value, i) => i === 0 || value >= heads[i - 1]) && heads[3] > 0.95, `[${id}] 中线随命中拍推进 (${heads.map((v) => v.toFixed(2)).join(" → ")})`);
  h.check(thrust.debug.pullAt(0.13) < 0.2 && thrust.debug.pullAt(0.33) === 1, `[${id}] 停顿后 0.2s 收枪：0.13s 未收 / 0.33s 收完`);

  // caster really lunges 10 world units along the facing (upstream LUNGE pose) and steps back
  let lungeOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(thrust, f);
    const start = facingQuery("caster", "feet", 0);
    const atHit = facingQuery("caster", "feet", timeline.hit);
    const forward = (atHit.x - start.x) * f.x + (atHit.y - start.y) * f.y;
    if (Math.abs(forward - timeline.lunge) > 1e-6) lungeOk = false;
    const end = facingQuery("caster", "feet", thrust.duration);
    if (dist3(end, start) > EPS) lungeOk = false;
  }
  h.check(lungeOk, `[${id}] 八方向施法者命中拍已沿 facing 突进 ${timeline.lunge} 世界单位，结束时回到起点 (1e-9)`);

  // flash / impact item lifecycle
  const hitPx = host.api.project(strike.hit);
  const hitFrame = host.render(thrust, timeline.hit, { seed });
  const preFrame = host.render(thrust, 0.04, { seed });
  const afterFrame = host.render(thrust, 0.55, { seed });
  const flashHit = whitePixelCount(hitFrame, hitPx, 7);
  const flashPre = whitePixelCount(preFrame, hitPx, 7);
  h.check(flashHit > 50 && flashHit > flashPre * 5, `[${id}] 命中帧白色爆点 (${flashHit} px) 远多于命中前 (${flashPre} px，>5×)`);
  h.check(whitePixelCount(afterFrame, hitPx, 7) === 0, `[${id}] 0.55s 后命中点无白爆残留`);
  const hitItem = itemById(hitFrame.plan, "thrust-impact");
  h.check(!!hitItem && !!hitItem.hitWorld && dist3(hitItem.hitWorld, strike.hit) < EPS, `[${id}] 冲击项 hitWorld == 捕获命中点 (1e-9)`);
  h.check(!itemById(preFrame.plan, "thrust-impact"), `[${id}] 命中前一帧没有星爆`);
  h.check(!itemById(afterFrame.plan, "thrust-impact"), `[${id}] 0.55s 后冲击项已清理`);
  h.check(!!itemById(host.plan(thrust, timeline.hit + 0.02, { seed }), "thrust-impact"), `[${id}] 命中后 0.02s 星爆仍展开`);
  const starFrame = host.render(thrust, timeline.hit + 0.03, { seed });
  h.check(whitePixelCount(starFrame, hitPx, 12) > 20, `[${id}] 长四角星爆发可见 (${whitePixelCount(starFrame, hitPx, 12)} px)`);

  // floor dust captures are fixed world points
  const dustPlan = host.plan(thrust, 0.6, { seed });
  const takeoff = dustPlan.ground.find((entry) => entry.id === "thrust-takeoff-dust");
  const hitDust = dustPlan.ground.find((entry) => entry.id === "thrust-hit-dust");
  const casterStart = query("caster", "feet", 0);
  const expectTakeoff = { x: casterStart.x - DEFAULT_FACING.x * 6, y: casterStart.y - DEFAULT_FACING.y * 6 };
  h.check(
    !!takeoff && Math.abs(takeoff.groundPoint.x - expectTakeoff.x) < EPS && Math.abs(takeoff.groundPoint.y - expectTakeoff.y) < EPS,
    `[${id}] 突进起飞尘 groundPoint == 捕获起点后 6 世界单位（固定）`,
  );
  const targetFeet = query("target", "feet", timeline.hit);
  h.check(
    !!hitDust && Math.abs(hitDust.groundPoint.x - targetFeet.x) < EPS && Math.abs(hitDust.groundPoint.y - targetFeet.y) < EPS,
    `[${id}] 命中地面尘 groundPoint == resolveAnchor(target,feet,0.07s)（固定）`,
  );

  checkStaging(h, host, thrust, { gap: timeline.targetGap, knockback: timeline.knockback, hitT: timeline.hit });
  checkFixedCaptures(h, host, thrust, { hitT: timeline.hit, itemId: "thrust-impact" });
  checkTargetPixelAlignment(h, host, thrust, timeline.hit);
}

// ---- whip-crack specific acceptance ------------------------------------------------------------
function checkWhipCrack(h, host) {
  const id = "whip-crack";
  const { timeline } = whip.debug;
  const seed = whip.defaultSeed;
  h.section(`[${id}] acceptance: travelling whip loop, tip lands exactly on the captured hit`);
  h.check(timeline.rollStart === 0.02 && timeline.roll === 0.19 && timeline.crack === 0.21 && timeline.hit === 0.21, `[${id}] upstream 0.02s 起甩 / 0.21s 鞭梢翻转发白爆不变`);
  h.check(timeline.hitStop === 0.1 && timeline.recoil === 0.16, `[${id}] 0.1s 停顿 / 0.16s 回缩不变`);
  h.check(timeline.duration === 0.85 && whip.duration === 0.85, `[${id}] upstream 总时长 0.85s 不变`);
  h.check(timeline.targetGap === 30 && timeline.knockback === 9, `[${id}] 目标编近 GAP=30 / 击退 9`);

  const query = resolverFor(whip);
  const geo = whip.debug.buildWhip(query);
  h.check(dist3(geo.handle, query("caster", "hand", 0)) < EPS, `[${id}] 鞭柄 == resolveAnchor(caster,hand,0s) (1e-9)`);
  h.check(dist3(geo.hit, query("target", "hit", timeline.crack)) < EPS, `[${id}] 鞭梢目标 == resolveAnchor(target,hit,0.21s) (1e-9)`);
  h.check(Math.abs(Math.hypot(geo.dir.x, geo.dir.y) - 1) < EPS, `[${id}] 传播方向归一化`);
  h.check(geo.len > 8 && geo.total > geo.len, `[${id}] 鞭长 ${geo.total.toFixed(1)} 世界单位（到命中点 ${geo.len.toFixed(1)} + 鞭圈）`);

  // the tip travels forward along the propagation direction and lands exactly on the hit
  const tipTimes = [0.04, 0.08, 0.12, 0.16, 0.19, 0.2, 0.21];
  const tips = tipTimes.map((t) => whip.debug.tipTelemetry(t, query));
  let tipForwardOk = true;
  for (let i = 1; i < tips.length; i += 1) if (!(tips[i].forward > tips[i - 1].forward + 1e-6)) tipForwardOk = false;
  h.check(tipForwardOk, `[${id}] 命中前鞭梢沿传播方向推进 (${tips.map((entry) => entry.forward.toFixed(1)).join(" → ")})`);
  const crackTip = tips[tips.length - 1];
  h.check(crackTip.crackTipError < 1e-6, `[${id}] 0.21s 鞭梢精确落在捕获命中点 (3D err ${crackTip.crackTipError.toExponential(1)})`);
  h.check(Math.abs(crackTip.forward - geo.len) < 1e-6, `[${id}] 命中拍鞭梢推进距离 == 鞭长 ${geo.len.toFixed(2)} (1e-6)`);
  const shapeAt = whip.debug.shapeAt(0.12, geo);
  h.check(shapeAt.length >= 20 && dist3(shapeAt[0], geo.handle) < EPS, `[${id}] 鞭身折线从鞭柄出发（${shapeAt.length} 个世界点）`);
  let loopOk = true;
  let previousLam = -Infinity;
  let previousRadius = Infinity;
  for (const t of [0.04, 0.08, 0.12, 0.16, 0.2]) {
    const lam = whip.debug.loopStartAt(t);
    const radius = whip.debug.loopRadiusAt(t);
    if (!(lam > previousLam)) loopOk = false;
    if (!(radius < previousRadius)) loopOk = false;
    previousLam = lam;
    previousRadius = radius;
  }
  h.check(loopOk, `[${id}] 鞭圈沿长度加速推进且半径收缩（lam ${previousLam.toFixed(1)}，r ${previousRadius.toFixed(2)}）`);
  h.check(Math.abs(whip.debug.loopRadiusAt(timeline.crack) - timeline.loopRadiusCrack) < 1e-6, `[${id}] 命中拍鞭圈半径收缩到 ${timeline.loopRadiusCrack}`);
  const tipTrail = whip.debug.tipTrail(query);
  h.check(tipTrail.length === 6 && dist3(tipTrail[tipTrail.length - 1].point, geo.hit) < 1e-6, `[${id}] 鞭梢轨迹 6 个固定时刻捕获，末点 == 命中点 (1e-6)`);
  let trailForward = true;
  for (let i = 1; i < tipTrail.length; i += 1) {
    const a = tipTrail[i - 1].point;
    const b = tipTrail[i].point;
    const fa = (a.x - geo.handle.x) * geo.dir.x + (a.y - geo.handle.y) * geo.dir.y;
    const fb = (b.x - geo.handle.x) * geo.dir.x + (b.y - geo.handle.y) * geo.dir.y;
    if (!(fb > fa)) trailForward = false;
  }
  h.check(trailForward, `[${id}] 命中前最后 0.05s 鞭梢轨迹沿传播方向前进`);

  // hit-stop freezes the whip pose; after the stop the recoil starts changing it
  const frozenA = whip.debug.tipTelemetry(timeline.crack, query);
  const frozenB = whip.debug.tipTelemetry(timeline.crack + timeline.hitStop - 1e-9, query);
  const recoilStart = timeline.crack + timeline.hitStop + 0.06;
  const moving = whip.debug.tipTelemetry(recoilStart, query);
  h.check(dist3(frozenA.tip, frozenB.tip) < EPS, `[${id}] 0.1s 命中停顿期间鞭身几何冻结`);
  h.check(whip.debug.recoilAt(recoilStart) > 0.02 && dist3(frozenB.tip, moving.tip) > 0.1, `[${id}] 停顿结束后鞭身开始回缩 (recoil ${whip.debug.recoilAt(recoilStart).toFixed(2)}，鞭梢位移 ${dist3(frozenB.tip, moving.tip).toFixed(2)} 世界单位)`);

  // white pop / hit item lifecycle
  const hitPx = host.api.project(geo.hit);
  const hitFrame = host.render(whip, timeline.crack, { seed });
  const preFrame = host.render(whip, 0.16, { seed });
  const afterFrame = host.render(whip, 0.55, { seed });
  const flashHit = whitePixelCount(hitFrame, hitPx, 7);
  const flashPre = whitePixelCount(preFrame, hitPx, 7);
  h.check(flashHit > 30 && flashHit > flashPre * 2, `[${id}] 命中帧鞭梢白色爆点 (${flashHit} px) 多于命中前 (${flashPre} px)`);
  h.check(whitePixelCount(afterFrame, hitPx, 7) === 0, `[${id}] 0.55s 后命中点无白爆残留`);
  const crackItem = itemById(hitFrame.plan, "whip-crack");
  h.check(!!crackItem && !!crackItem.hitWorld && dist3(crackItem.hitWorld, geo.hit) < EPS, `[${id}] 白爆项 hitWorld == 捕获命中点 (1e-9)`);
  h.check(!!crackItem && crackItem.actor === "target" && crackItem.relativeOrder === 1, `[${id}] 白爆项贴合 target（relativeOrder=1）`);
  h.check(!itemById(preFrame.plan, "whip-crack"), `[${id}] 鞭梢翻转前一帧没有白爆`);
  h.check(!!itemById(host.plan(whip, timeline.crack + 0.02, { seed }), "whip-crack"), `[${id}] 命中后 0.02s 白爆仍展开`);
  const cueCounts = whip.debug.cueCounts(query);
  h.check(cueCounts.sparks === 16 && cueCounts.smoke === 4 && cueCounts.tipTrailPoints === 6, `[${id}] 白爆同时甩出 16 火星 + 4 团烟 + 6 点鞭梢轨迹`);

  // air ring expands after the pop
  h.check(whip.debug.airRingRadius(0.05) > whip.debug.airRingRadius(0.02) && whip.debug.airRingRadius(0.15) > 17, `[${id}] 空气环随时间扩张 (${whip.debug.airRingRadius(0.05).toFixed(1)} → ${whip.debug.airRingRadius(0.15).toFixed(1)}px)`);
  h.check(whip.debug.airRingRadius(0.21) === 0 && whip.debug.airRingRadius(0.02) === 4, `[${id}] 空气环只在白爆后 0~0.2s 存在`);

  // eight directions: tip still lands exactly on the rotated hit anchor, white pop visible
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(whip, f);
    const facingGeo = whip.debug.buildWhip(facingQuery, f);
    const tip = whip.debug.tipTelemetry(timeline.crack, facingQuery, f);
    if (tip.crackTipError > 1e-6) facingOk = false;
    const hit = facingQuery("target", "hit", timeline.crack);
    if (dist3(facingGeo.hit, hit) > EPS) facingOk = false;
    const frame = host.render(whip, timeline.crack, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (whitePixelCount(frame, host.api.project(hit), 7) < 25) facingOk = false;
    const item = itemById(frame.plan, "whip-crack");
    if (!item || dist3(item.hitWorld, hit) > EPS) facingOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk, `[${id}] 八方向鞭梢都精确落在目标命中挂点、白爆可见且 hitWorld 精确 (1e-6)`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);

  checkStaging(h, host, whip, { gap: timeline.targetGap, knockback: timeline.knockback, hitT: timeline.hit });
  checkFixedCaptures(h, host, whip, { hitT: timeline.hit, itemId: "whip-crack" });
  checkTargetPixelAlignment(h, host, whip, timeline.hit);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [spear, spin, thrust, whip]) await checkGeneric(h, host, sample);
  checkSpearSweep(h, host);
  checkSpinSlash(h, host);
  checkThrust(h, host);
  checkWhipCrack(h, host);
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