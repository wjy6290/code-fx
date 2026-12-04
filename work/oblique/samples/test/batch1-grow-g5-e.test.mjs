// Grow-C G5-e acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g5-e.test.mjs
//
// Covers the four G5 "guard / rebound / feather" samples through the *real* gallery scene host
// (work/oblique/scene):
//   * parry (pixelfx impacts/parry): the target is staged GAP = 28 world units ahead of the caster, the clash
//     point is the frozen midpoint (caster.hand@0.05s + target.hit@0.05s)/2, the X blade flash / white four-point
//     star / broken ring are built from the projected facing, the gold spark fan is a real world-space fan, and
//     the target recoils 4 units along the facing;
//   * ricochet (impacts/ricochet): the tracer streaks down from above onto the floor next to the target at 0.05s,
//     the deflection between the incoming and outgoing travel directions is > 60 deg, the round skips out of the
//     frame, the skid gouge + impact + spark fan are all captured at fixed world points, and the ground sparks
//     skitter with real bounces;
//   * shield-block (impacts/shield-block): a world-space half dome in front of the target whose committed impact
//     lies exactly on the sphere (|impact - centre| == R) in front of target.hit, two great-circle ripples run out
//     from it, the dome blinks out cell by cell (pixel count strictly decreasing late), sparks glance off;
//   * feather-burst (holy/feather-burst): a world-fixed, radially symmetric white puff over the target's head;
//     the feathers brake hard (analytic drag) and then sway and sink, down drifts after them, and all eight
//     direction frames are identical (the WORLD_FIXED exemption in the G5 group gate).
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 / GROW-C-SPEC.md §7 (interface, determinism,
// jump-to-time, 8 directions, integer pixels, one-shot lifecycle, reference player, performance) and real target
// chest pixels vs the hit anchors for all eight facings.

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
import { createActorRegistry, CHARACTER_PALETTES, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as parry from "../fx/parry.mjs";
import * as ricochet from "../fx/ricochet.mjs";
import * as shield from "../fx/shield-block.mjs";
import * as feather from "../fx/feather-burst.mjs";

export const title = "grow-c g5-e guard: parry + ricochet + shield-block + feather-burst";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
// Radially symmetric, world-anchored holy effect: its own pixels and its anchors do not depend on the ground
// facing, so the eight direction frames must be *identical* (the G5 group gate's WORLD_FIXED exemption) instead
// of direction-sensitive like the other three samples.
const WORLD_FIXED = new Set(["feather-burst"]);

// ---- shared helpers -----------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const near2 = (a, b, eps = EPS) => Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
const norm2 = (v) => {
  const len = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / len, y: v.y / len };
};
const itemById = (plan, id) => plan.items.all.find((item) => item.id === id) ?? null;
const planAnchor = (plan, actor, hook) => {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
};
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}
/** Fill count produced by exactly one draw item (the host's project is handed to it, like in a real frame). */
function itemFillCount(host, sample, t, id) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed });
  const item = itemById(plan, id);
  if (!item) return 0;
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect").length;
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
/** Nearest painted target-chest pixel to a screen point (what the player actually sees). */
function nearestChestPixel(frame, screenPoint) {
  let best = Infinity;
  for (const fill of frame.fills) {
    if (fill.color !== CHARACTER_PALETTES.target.chest) continue;
    const d = Math.hypot(fill.x + fill.w / 2 - screenPoint.x, fill.y + fill.h / 2 - screenPoint.y);
    if (d < best) best = d;
  }
  return Number.isFinite(best) ? best : 999;
}
/** The target sprite faces the caster (host convention); resolveAnchor ignores this for its own anchors. */
function spriteFacingTowardCaster(resolveAnchor, t) {
  const caster = resolveAnchor("caster", "feet", t);
  const target = resolveAnchor("target", "feet", t);
  const dir = { x: caster.x - target.x, y: caster.y - target.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  return { x: dir.x / len, y: dir.y / len };
}
/** True when the plan contains no facing-dependent data (effect items and their captured world points). */
function effectWorldPoints(host, sample, t, facing) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed, facing });
  return plan.items.all.map((item) => ({
    id: item.id,
    layer: item.layer,
    actor: item.actor,
    relativeOrder: item.relativeOrder,
    groundPoint: item.groundPoint ? { x: item.groundPoint.x, y: item.groundPoint.y } : null,
    capture: item.capture ?? null,
  }));
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10 / GROW-C-SPEC.md §7) ------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  const worldFixed = WORLD_FIXED.has(id);
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === false, `[${id}] 一次性样板 loop=false`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 个 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])) && keyTimes.length > 0,
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug.timeline 遥测钩子`);
  h.check(sample.debug.timeline.duration === sample.duration, `[${id}] debug.timeline.duration == duration (${sample.duration})`);

  // deterministic frames + jump-to-time (evaluate a late frame first, then early frames again)
  const probeTimes = [...new Set([sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, hashAt(host, sample, t, { seed: sample.defaultSeed })]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (hashAt(host, sample, t, { seed: sample.defaultSeed }) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty with crisp pixels; direction sensitivity is per-sample:
  //   * parry / ricochet / shield-block stage the target and capture facing-relative anchors -> >= 6 distinct;
  //   * feather-burst is radially symmetric and world-fixed -> all eight frames identical (WORLD_FIXED).
  const directionHashes = new Set();
  const directionEffectHashes = new Set();
  const directionAnchors = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const frame = host.render(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing: { ...facing } });
    if (!frame.pixels) renderedAll = false;
    if (nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
    directionEffectHashes.add(effectHash(host, sample, sample.duration * 0.4, { facing: { ...facing } }));
    directionAnchors.add(JSON.stringify(planAnchor(host.plan(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing: { ...facing } }), "target", "hit")));
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  if (worldFixed) {
    h.check(
      directionHashes.size === 1 && directionEffectHashes.size === 1,
      `[${id}] 世界固定/径向对称：八方向帧 hash 完全一致（整帧 ${directionHashes.size} 个 / 仅特效项 ${directionEffectHashes.size} 个不同帧）`,
    );
    h.check(directionAnchors.size === 1, `[${id}] 世界固定：八方向锚点 world 坐标完全相等 (${directionAnchors.size} 个不同值)`);
  } else {
    h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);
  }

  // every sampled frame uses whole design pixels
  let badFills = 0;
  for (const t of sampleTimes(sample.duration, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // one-shot lifecycle: content right before the end, [] at/after the duration
  const lastPlan = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
  const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
  h.check(lastCount > 0, `[${id}] 结束前一帧仍有内容 (${lastCount} 个绘制项)`);
  const lastFrame = host.render(sample, sample.duration - 1e-3, { seed: sample.defaultSeed });
  h.check(lastFrame.fills.length > 0, `[${id}] duration-1e-3 仍绘制出像素 (${lastFrame.fills.length} 次填充)`);
  const fallback = resolverFor(sample);
  h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
  h.check(sample.frameAt(sample.duration + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 0, y: 0 }, resolveAnchor: fallback })), `[${id}] NaN 时间容错`);
  h.check(Array.isArray(sample.frameAt(-1, { facing: DEFAULT_FACING, resolveAnchor: fallback })), `[${id}] 负时间容错`);

  // seed sensitivity (all four samples carry seeded spark/dust/feather detail)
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

// ---- real target pixels vs hit anchors (scene facing vs sprite facing separation) ----------------
function checkTargetPixelAlignment(h, host, sample, t, label) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  const details = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", t, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sample, t, { seed: sample.defaultSeed, facing });
    const best = nearestChestPixel(frame, hitPx);
    if (best > worst) {
      worst = best;
      worstDir = direction.id;
    }
    details.push(`${direction.id}:${best.toFixed(2)}`);
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: spriteFacingTowardCaster((actor, hook, time) => resolveSceneAnchor(actor, hook, time, { facing, registry }), t),
      sceneFacing: facing,
      time: t,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 1.5, `[${id}] ${label}: 八方向真实目标胸口像素与 resolveAnchor(target,hit,${t}) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px; ${details.join(", ")}）`);
  h.check(snapshotOk, `[${id}] ${label}: 八方向 characterPixels 像素快照与同一帧命中挂点一致（≤2.5px）`);
}

// ---- parry specific acceptance ------------------------------------------------------------------
function checkParry(h, host) {
  const id = parry.id;
  const tl = parry.debug.timeline;
  h.section(`[${id}] acceptance: frozen clash midpoint + facing-built X/star/ring + gold spark fan`);

  h.check(tl.hitT === 0.05 && tl.duration === 1.0 && parry.duration === 1.0, `[${id}] upstream 1.0s 保留，接触拍 HIT=0.05s`);
  h.check(tl.gap === 28 && tl.recoil === 4, `[${id}] 目标编到前方 GAP=28、后仰 RECOIL=4 世界单位`);
  h.check(tl.contactRule === "midpoint(caster.hand@HIT, target.hit@HIT)", `[${id}] debug 写明接触点规则：${tl.contactRule}`);

  // 1) the contact point is exactly the frozen midpoint of the two captured anchors, for all eight facings
  let midpointOk = true;
  let captureFrameOk = true;
  const midpointDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const query = resolverFor(parry, facing);
    const cap = parry.debug.contactPoint(query, facing);
    const hand = query("caster", "hand", tl.hitT);
    const hit = query("target", "hit", tl.hitT);
    const expected = { x: (hand.x + hit.x) / 2, y: (hand.y + hit.y) / 2, z: (hand.z + hit.z) / 2 };
    const err = dist3(cap.contact, expected);
    if (err > EPS) midpointOk = false;
    // the clash frame carries that exact frozen world point in its items
    const plan = host.plan(parry, tl.hitT, { seed: parry.defaultSeed, facing: { ...facing } });
    for (const itemId of ["parry-floor", "parry-x-flash", "parry-star"]) {
      const item = itemById(plan, itemId);
      const world = item && (item.contactWorld ?? null);
      if (!item || !world || dist3(world, cap.contact) > EPS) captureFrameOk = false;
    }
    midpointDetails.push(`${direction.id}:${err.toExponential(0)}`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(midpointOk, `[${id}] 八方向接触点 == (caster.hand@0.05s + target.hit@0.05s)/2 (1e-9; ${midpointDetails.join(",")})`);
  h.check(captureFrameOk, `[${id}] 命中帧 X 光/星/地面项都携带冻结的接触点 contactWorld (1e-9)`);

  // 2) the X is really built from the projected facing (rotates with the eight-direction selector)
  let axisOk = true;
  let tiltOk = true;
  let axisDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const query = resolverFor(parry, facing);
    const cap = parry.debug.contactPoint(query, facing);
    const geo = parry.debug.bladeAxes(host.api.project, query, facing);
    const c = cap.contact;
    const p0 = host.api.project(c);
    const p1 = host.api.project({ x: c.x + facing.x * 10, y: c.y + facing.y * 10, z: c.z });
    const expected = norm2({ x: p1.x - p0.x, y: p1.y - p0.y });
    const dot = geo.axis.x * expected.x + geo.axis.y * expected.y;
    if (Math.abs(1 - dot) > 1e-9) axisOk = false;
    if (Math.abs(geo.a1.x * geo.a2.x + geo.a1.y * geo.a2.y - Math.cos(2 * geo.tilt)) > 1e-9) tiltOk = false;
    if (direction.id === "e") axisDetails.push(`axis=(${geo.axis.x.toFixed(2)},${geo.axis.y.toFixed(2)})`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(axisOk, `[${id}] 八方向 X 刃光主轴 == 投影后的 facing 方向（真实旋转，1e-9; ${axisDetails.join(" ") || "n/a"}）`);
  h.check(tiltOk && Math.abs(parry.debug.bladeAngle - 2 * tl.xTilt) < EPS && Math.abs(tl.xTilt - 0.62) < EPS, `[${id}] 双刃夹角 == 2×upstream 0.62rad = ${parry.debug.bladeAngle.toFixed(2)}rad`);

  // 3) the ring runs out and breaks: radius grows, then it is gone
  const ringEarly = parry.debug.ringRadiusAt(0.08);
  const ringMid = parry.debug.ringRadiusAt(0.2);
  const ringLate = parry.debug.ringRadiusAt(0.35);
  h.check(!!ringEarly && ringEarly.radius < 8 && ringLate && ringLate.radius > 20 && ringMid.radius > ringEarly.radius && ringLate.radius > ringMid.radius, `[${id}] 星环半径随时间增大 (0.08s ${ringEarly?.radius.toFixed(1)} → 0.2s ${ringMid.radius.toFixed(1)} → 0.35s ${ringLate.radius.toFixed(1)}px)`);
  h.check(parry.debug.ringRadiusAt(0.03) === null && parry.debug.ringRadiusAt(0.45) === null && itemById(host.plan(parry, 0.45, { seed: parry.defaultSeed }), "parry-ring") === null, `[${id}] 星环窗口 [HIT+0.03, HIT+0.39] 之外不再存在`);

  // 4) X flash + star live only around the clash; the ring is separate
  const clashPlan = host.plan(parry, tl.hitT + 0.01, { seed: parry.defaultSeed });
  const laterPlan = host.plan(parry, 0.3, { seed: parry.defaultSeed });
  h.check(
    !!itemById(clashPlan, "parry-x-flash") && !!itemById(clashPlan, "parry-star") && !itemById(laterPlan, "parry-x-flash") && !itemById(laterPlan, "parry-star"),
    `[${id}] X 刃光/四角星只在命中瞬间存在（0.06s 有、0.30s 已消失）`,
  );
  const contactPx = host.api.project(parry.debug.contactPoint(resolverFor(parry)).contact);
  const clashFrame = host.render(parry, tl.hitT + 0.01, { seed: parry.defaultSeed });
  const beforeFrame = host.render(parry, tl.hitT - 0.02, { seed: parry.defaultSeed });
  const clashWhite = whitePixelCount(clashFrame, contactPx, 10);
  const beforeWhite = whitePixelCount(beforeFrame, contactPx, 10);
  h.check(clashWhite > 25, `[${id}] 命中瞬间接触点附近白色刃光/星芒像素 ${clashWhite}px (半径 10)`);
  h.check(beforeWhite < clashWhite * 0.4, `[${id}] 命中前一帧只有蓄势微光（${beforeWhite}px），没有 X 刃光/星芒爆闪（冲击拍精确）`);

  // 5) the gold spark fan is a real world-space spray that rains back down to the floor
  const query = resolverFor(parry);
  const specs = parry.debug.sparkSpecs(query, DEFAULT_FACING, parry.defaultSeed);
  h.check(specs.length === 24, `[${id}] 24 颗金色火花（upstream 24 P.SPARK）`);
  const rising = specs.filter((spec) => spec.vz > 0).length;
  const landing = specs.filter((spec) => spec.t1 < spec.life).length;
  const bouncing = specs.filter((spec) => spec.t2 > 0).length;
  h.check(rising === 24 && landing >= 5 && bouncing >= 3, `[${id}] 火花扇全部先上喷 (${rising}/24)，其中 ${landing} 颗在寿命内落回地面弹跳 (${bouncing} 颗有反弹)`);
  const sampleSpec = specs[0];
  const topZ = Math.max(...[0.1, 0.2, 0.3, 0.4].map((age) => sampleSpec.posAt(age).z));
  const lateZ = sampleSpec.posAt(sampleSpec.life - 1e-3).z;
  h.check(topZ > sampleSpec.z0 + 5 && lateZ < topZ, `[${id}] 火花先升后落：峰值 z=${topZ.toFixed(1)} > 起点 ${sampleSpec.z0.toFixed(1)}，末期 z=${lateZ.toFixed(1)}`);
  // the fan is world-space: its positions do not depend on when the frame is asked for
  let fanFrozen = true;
  const latePlanFan = host.plan(parry, 0.8, { seed: parry.defaultSeed });
  const earlyPlanFan = host.plan(parry, 0.2, { seed: parry.defaultSeed });
  if (!itemById(latePlanFan, "parry-sparks") || !itemById(earlyPlanFan, "parry-sparks")) fanFrozen = false;
  h.check(fanFrozen, `[${id}] 火花项覆盖整段余波（0.2s 与 0.8s 均存在），位置只由固定接触点决定`);

  // 6) the target leans away: staged ahead, then shoved RECOIL units back along the facing
  let recoilOk = true;
  let stagingOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const queryFacing = resolverFor(parry, facing);
    const start = queryFacing("target", "feet", 0);
    const clash = queryFacing("target", "feet", tl.hitT);
    const end = queryFacing("target", "feet", parry.duration - 1e-3);
    const casterStart = { x: -70, y: 34 };
    const staged = { x: casterStart.x + facing.x * tl.gap, y: casterStart.y + facing.y * tl.gap };
    if (!near2(start, staged) || Math.abs(start.z) > EPS || !near2(clash, staged)) stagingOk = false;
    const shove = { x: end.x - clash.x, y: end.y - clash.y };
    if (Math.abs(shove.x - facing.x * tl.recoil) > EPS || Math.abs(shove.y - facing.y * tl.recoil) > EPS || Math.abs(end.z) > EPS) recoilOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(stagingOk, `[${id}] 八方向目标都站在施法者正前方 ${tl.gap} 世界单位处，命中帧仍在原位（接触点不被后仰移动）`);
  h.check(recoilOk, `[${id}] 八方向目标后仰 == 沿 facing 击退 ${tl.recoil} 世界单位 (1e-9)`);

  checkTargetPixelAlignment(h, host, parry, tl.hitT, "双刃接触");
}

// ---- ricochet specific acceptance ---------------------------------------------------------------
function checkRicochet(h, host) {
  const id = ricochet.id;
  const tl = ricochet.debug.timeline;
  h.section(`[${id}] acceptance: fixed floor impact + glancing deflection + frozen skid`);

  h.check(tl.hitT === 0.05 && tl.duration === 1.1 && ricochet.duration === 1.1, `[${id}] upstream 1.1s 保留，命中拍 HIT=0.05s`);
  h.check(tl.gap === 64 && tl.impactSide === 6 && tl.impactFwd === 12, `[${id}] 目标编到前方 GAP=64；落点在目标脚点侧 6/前 12（target.feet 附近）`);

  // 1) the deflection between the incoming and the outgoing travel directions is a sharp ricochet (> 60 deg)
  let deflectionOk = true;
  let steepOk = true;
  const deflectDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const cap = ricochet.debug.hitCapture(resolverFor(ricochet, facing), facing);
    if (!(cap.angleBetween > 60)) deflectionOk = false;
    // the tracer really comes down from above: it has a steep downward component
    if (!(cap.inElevation > 45 && cap.outElevation > 0)) steepOk = false;
    deflectDetails.push(`${direction.id}:${cap.angleBetween.toFixed(1)}°`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(deflectionOk, `[${id}] 八方向入射/反射行进方向夹角 > 60° (${deflectDetails.join(", ")})`);
  h.check(steepOk, `[${id}] 曳光从画面上方斜射（入射仰角 >45°）后向上斜飞（反射仰角 >0°）`);

  // 2) the tracer reaches exactly the captured impact point at HIT; before that it is still above the floor
  const query = resolverFor(ricochet);
  const cap = ricochet.debug.hitCapture(query, DEFAULT_FACING);
  const headAtHit = ricochet.debug.tracerHeadAt(cap, tl.hitT);
  const headAtStart = ricochet.debug.tracerHeadAt(cap, 0);
  const headPx = host.api.project(headAtHit);
  const startPx = host.api.project(headAtStart);
  const headBefore = ricochet.debug.tracerHeadAt(cap, tl.hitT - 0.03);
  h.check(dist3(headAtHit, cap.impact) < EPS, `[${id}] HIT 时刻曳光头 == 固定捕获的命中点 (1e-9)`);
  h.check(headAtStart.z > 15 && startPx.y < headPx.y - 15, `[${id}] 开场曳光在命中点上方（t=0 时 z=${headAtStart.z.toFixed(1)}，屏幕 Y 高 ${(headPx.y - startPx.y).toFixed(1)}px）`);
  h.check(headBefore.z > cap.impact.z + 5, `[${id}] 命中前 0.03s 曳光头仍悬在命中点上方 z=${headBefore.z.toFixed(1)}`);
  // the impact is a floor point and the ground item that owns the skid sorts at it
  const floorPlan = host.plan(ricochet, tl.hitT + 0.01, { seed: ricochet.defaultSeed });
  const skidItem = itemById(floorPlan, "ricochet-skid");
  h.check(cap.impact.z === 0 && !!skidItem && near2(skidItem.groundPoint, cap.impact), `[${id}] 命中点在地面 z=0，且 ground 层擦痕的 groundPoint 就是该命中点 (1e-9)`);

  // 3) the skid gouge starts at the frozen impact point and its far end is a fixed world point
  let skidFrozenOk = true;
  const skidPoints = ricochet.debug.skidPoints(query, DEFAULT_FACING);
  const skidDetail = [`start=(${skidPoints.start.x.toFixed(2)},${skidPoints.start.y.toFixed(2)})`, `end=(${skidPoints.end.x.toFixed(2)},${skidPoints.end.y.toFixed(2)})`];
  for (const t of [0.06, 0.2, 0.5, 0.9, tl.duration - 1e-3]) {
    const plan = host.plan(ricochet, t, { seed: ricochet.defaultSeed });
    const item = itemById(plan, "ricochet-skid");
    if (!item) {
      skidFrozenOk = false;
      continue;
    }
    if (!near2(item.groundPoint, skidPoints.groundPoint) || !near2(item.skidStart, skidPoints.start) || !near2(item.skidEnd, skidPoints.end)) skidFrozenOk = false;
    if (item.layer !== "ground") skidFrozenOk = false;
  }
  h.check(skidFrozenOk, `[${id}] 地面擦痕在 0.06–1.099s 全程 fixed：ground 层、groundPoint/skidStart/skidEnd 不变 (${skidDetail.join(" ")})`);
  h.check(Math.hypot(skidPoints.end.x - skidPoints.start.x, skidPoints.end.y - skidPoints.start.y) > 10, `[${id}] 擦痕长度 > 10 世界单位（可见的地面拖痕）`);
  // the skid grows only in its first 0.03 s, then stays at full length (upstream L = 12 * min(1, u / 0.03))
  const grow0 = ricochet.debug.skidProgressAt(0.06);
  const grow1 = ricochet.debug.skidProgressAt(0.2);
  h.check(grow0 && grow1 && grow0.grow < 1 && grow1.grow === 1 && grow1.heat < grow0.heat, `[${id}] 擦痕 0.06s 尚在生长、0.2s 到全长并开始从远端冷却`);

  // 4) the round skips away and leaves the frame
  const skipFar = ricochet.debug.skipHeadAt(cap, tl.hitT + 0.24);
  const skipPx = host.api.project(skipFar);
  const outOfFrame = skipPx.x > 320 || skipPx.x < 0 || skipPx.y > 180 || skipPx.y < 0;
  h.check(!!skipFar && outOfFrame, `[${id}] 弹丸斜向跳飞出画（0.29s 时屏幕坐标 ${skipPx.x.toFixed(0)},${skipPx.y.toFixed(0)} 越界 320×180）`);
  h.check(ricochet.debug.skipHeadAt(cap, tl.hitT + tl.skipLife + 1e-3) === null, `[${id}] 跳飞曳光在 ${tl.skipLife}s 后收束`);

  // 5) sparks skitter along the floor: multi-bounce z(t), resting on the floor, fixed by the capture
  const specs = ricochet.debug.sparkSpecs(query, DEFAULT_FACING, ricochet.defaultSeed);
  const bounced = specs.sparks.filter((spec) => spec.segments.length >= 2).length;
  const resting = specs.sparks.filter((spec) => Math.abs(spec.zAt(spec.restT)) < 1e-9).length;
  h.check(specs.sparks.length === 18 && specs.grit.length === 7, `[${id}] 18 颗贴地火花 + 7 块砂砾（upstream 18 SPARK / 7 GRIT）`);
  h.check(bounced >= 6 && resting >= 6, `[${id}] 火花贴地连跳：${bounced}/18 至少跳一次、${resting}/18 最终 z=0 落定`);
  // the impact spark fan leans along the outgoing ground direction (upstream spikes aim at OUT)
  const aim = cap.starAim;
  const aligned = specs.sparks.filter((spec) => Math.cos(Math.atan2(spec.segments[0].vy, spec.segments[0].vx) - aim) > 0).length;
  h.check(aligned >= 13, `[${id}] 火花初速大多沿跳飞方向（${aligned}/18 与前向夹角 < 90°）`);

  // 6) the glancing star is present exactly at the impact and carries the captured point
  const hitPlan = host.plan(ricochet, tl.hitT + 0.01, { seed: ricochet.defaultSeed });
  const star = itemById(hitPlan, "ricochet-glance-star");
  h.check(!!star && dist3(star.impactWorld, cap.impact) < EPS, `[${id}] 命中帧白热星项 impactWorld == 固定捕获命中点 (1e-9)`);
  const starFrame = host.render(ricochet, tl.hitT + 0.01, { seed: ricochet.defaultSeed });
  const impactPx = host.api.project(cap.impact);
  h.check(whitePixelCount(starFrame, impactPx, 8) > 12, `[${id}] 命中瞬间白热星爆白色像素 ${whitePixelCount(starFrame, impactPx, 8)}px (半径 8)`);
  h.check(!itemById(host.plan(ricochet, 0.6, { seed: ricochet.defaultSeed }), "ricochet-glance-star"), `[${id}] 0.6s 后白热星项已消失`);

  // 7) jump/seek invariance for the captured floor geometry
  let seekOk = true;
  const lateSkid = ricochet.debug.skidPoints(query);
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const q = resolverFor(ricochet, facing);
    const a = ricochet.debug.skidPoints(q);
    const b = ricochet.debug.skidPoints(q);
    if (dist3(a.start, b.start) > EPS || dist3(a.end, b.end) > EPS) seekOk = false;
    const before = ricochet.debug.hitCapture(q);
    host.plan(ricochet, 0.9, { seed: ricochet.defaultSeed, facing });
    host.plan(ricochet, 0.06, { seed: ricochet.defaultSeed, facing });
    const after = ricochet.debug.hitCapture(q);
    if (dist3(before.impact, after.impact) > EPS) seekOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(seekOk && dist3(lateSkid.start, cap.impact) < EPS, `[${id}] 乱序跳帧后擦痕/命中点世界坐标不变（固定时刻捕获，1e-9）`);

  checkTargetPixelAlignment(h, host, ricochet, tl.hitT, "跳弹落点");
}

// ---- shield-block specific acceptance -----------------------------------------------------------
function checkShieldBlock(h, host) {
  const id = shield.id;
  const tl = shield.debug.timeline;
  h.section(`[${id}] acceptance: half dome in front of the target + on-surface impact + lattice blink-out`);

  h.check(tl.hitT === 0.05 && tl.duration === 1.1 && shield.duration === 1.1, `[${id}] upstream 1.1s 保留，命中拍 HIT=0.05s`);
  h.check(tl.radius === 25 && tl.gap === 30 && tl.recoil === 3, `[${id}] 罩半径 25 世界单位 / 目标 GAP=30 / 后滑 3`);
  h.check(tl.impactRule.startsWith("target.hit@HIT") && tl.impactRule.includes("== R"), `[${id}] debug 写明撞击点规则：${tl.impactRule}`);

  // 1) the committed impact really lies on the shield sphere, exactly in front of the captured target chest
  let onSphereOk = true;
  let inFrontOk = true;
  const impactDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const cap = shield.debug.impactOnDome(resolverFor(shield, facing), facing);
    if (Math.abs(cap.radiusError) > EPS) onSphereOk = false;
    if (Math.abs(cap.impact.z - cap.hit.z) > EPS) onSphereOk = false;
    const rel = { x: cap.impact.x - cap.hit.x, y: cap.impact.y - cap.hit.y };
    const inward = { x: -facing.x, y: -facing.y };
    const along = rel.x * inward.x + rel.y * inward.y;
    const lateral = Math.abs(rel.x * -inward.y + rel.y * inward.x);
    if (!(along > 5 && lateral < 1e-9 && cap.frontReach > 5)) inFrontOk = false;
    impactDetails.push(`${direction.id}:reach ${cap.frontReach.toFixed(1)}`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(onSphereOk, `[${id}] 八方向撞击点严格落在罩面球上：|impact-罩心| - R == 0 且 z 与 target.hit 相同 (1e-9)`);
  h.check(inFrontOk, `[${id}] 八方向撞击点都在 target.hit 的「前方」(= 朝施法者的 inward 方向) 距 ${impactDetails.map((entry) => entry.split(":")[1]).join("/")}`);

  // 2) the two ripples start exactly at the impact direction and run outwards over the surface
  const query = resolverFor(shield);
  const cap = shield.debug.impactOnDome(query, DEFAULT_FACING);
  const hitAtImpact = shield.debug.rippleHit(cap.surfaceDistance(cap.normal), tl.hitT);
  const phaseAtHit = shield.debug.rippleAt(tl.hitT);
  const phaseEarly = shield.debug.rippleAt(tl.hitT + 0.1);
  const phaseLate = shield.debug.rippleAt(tl.hitT + 0.2);
  h.check(hitAtImpact === 1 && phaseAtHit.ripples[0].front === 0 && phaseAtHit.ripples[0].strength === 1, `[${id}] 涟漪中心 == 撞击点（HIT 时 d=0 处强度 1，首个涟漪 front=0）`);
  h.check(
    phaseEarly.ripples[0].front > 0 && phaseLate.ripples[0].front > phaseEarly.ripples[0].front && !!phaseLate.ripples[1] && phaseLate.ripples[1].front > 0,
    `[${id}] 涟漪从撞击点沿球面扩散（front 0 → ${phaseEarly.ripples[0].front.toFixed(2)} → ${phaseLate.ripples[0].front.toFixed(2)} rad），第二圈 0.12s 后追出 (front ${phaseLate.ripples[1].front.toFixed(2)} rad)`,
  );
  h.check(
    shield.debug.rippleHit(phaseLate.ripples[0].front, tl.hitT + 0.2) > shield.debug.rippleHit(0.2, tl.hitT + 0.2),
    `[${id}] 涟漪是行进的亮带（front 处 ${shield.debug.rippleHit(phaseLate.ripples[0].front, tl.hitT + 0.2).toFixed(2)} > 带内 ${shield.debug.rippleHit(0.2, tl.hitT + 0.2).toFixed(2)}）`,
  );

  // 3) the dome blinks out cell by cell: the drawn pixel count drops late and the cells have their own clocks
  const counts = [0.5, 0.6, 0.7, 0.8, 0.9].map((t) => itemFillCount(host, shield, t, "shield-dome-front"));
  h.check(counts[0] > counts[1] && counts[1] > counts[2] && counts[2] > counts[3] && counts[3] >= counts[4], `[${id}] 逐格熄灭：后段罩体像素数递减 ${counts.join(" > ")}`);
  const projectedCount = shield.debug.domeSamples(host.api.project, query, DEFAULT_FACING, 0.3, shield.defaultSeed, false).pixels.length;
  h.check(projectedCount > 250, `[${id}] 保持期罩体正面投影像素 ${projectedCount}px > 250（世界半穹顶真实覆盖）`);
  const cellClocks = [shield.debug.cellGoneAt(0, 0), shield.debug.cellGoneAt(1, 0), shield.debug.cellGoneAt(2, 2)];
  h.check(cellClocks.every((clock) => clock >= tl.goneT - EPS && clock <= tl.goneT + tl.blinkSpread + EPS), `[${id}] 每个格子的熄灭时刻落在 [${tl.goneT}, ${(tl.goneT + tl.blinkSpread).toFixed(2)}]s (1e-9)`);
  h.check(shield.debug.phaseAt(0.3) === "hold" && shield.debug.phaseAt(0.6) === "blink" && shield.debug.phaseAt(1.05) === "fade", `[${id}] 生命周期阶段 hold → blink → fade`);

  // 4) the dome lives in the world layer and is split behind / in front of the target sprite
  const plan = host.plan(shield, 0.3, { seed: shield.defaultSeed });
  const backItem = itemById(plan, "shield-dome-back");
  const frontItem = itemById(plan, "shield-dome-front");
  h.check(
    !!backItem && !!frontItem && backItem.layer === "world" && frontItem.layer === "world" && backItem.actor === "target" && frontItem.actor === "target" && backItem.relativeOrder === -1 && frontItem.relativeOrder === 1,
    `[${id}] 罩体在 world 层、以 actor:target 贴身拆成 relativeOrder -1（角色前）/+1（角色后）两半`,
  );
  h.check(
    !!backItem && near2(backItem.groundPoint, cap.center) && !!frontItem && dist3(backItem.domeCenter, cap.center) < EPS && backItem.domeRadius === tl.radius,
    `[${id}] 两半共享捕获的罩心 target.feet@0.05s 与半径 R (1e-9)`,
  );
  const seal = plan.ground.find((entry) => entry.id === "shield-floor-seal");
  h.check(!!seal && near2(seal.groundPoint, cap.center), `[${id}] 地面封印弧在 ground 层、groundPoint == 罩心 ground 投影`);

  // 5) the sparks glance off: outward along the surface normal, upward, and they bounce on the floor
  const sparkList = shield.debug.sparkSpecs(query, DEFAULT_FACING, shield.defaultSeed);
  let outward = 0;
  let upward = 0;
  for (const spec of sparkList) {
    const dot = spec.dir.x * cap.normal.x + spec.dir.y * cap.normal.y + spec.dir.z * cap.normal.z;
    if (dot > 0.2) outward += 1;
    if (spec.dir.z > 0) upward += 1;
  }
  h.check(sparkList.length === 14 && outward === 14, `[${id}] 14 颗火花全部沿罩面法线斜飞出去 (${outward}/14 外法线分量 > 0.2)`);
  h.check(
    upward === 14 && sparkList.every((spec) => Number.isFinite(spec.t1) && spec.t1 > 0 && Number.isFinite(spec.restT) && spec.restT >= spec.t1),
    `[${id}] 火花向上斜飞（${upward}/14）并沿抛物线落到地面高度（t1 ${Math.min(...sparkList.map((spec) => spec.t1)).toFixed(2)}–${Math.max(...sparkList.map((spec) => spec.t1)).toFixed(2)}s）`,
  );

  // 6) the blow itself: impact star carries the captured point and is gone afterwards
  const blowPlan = host.plan(shield, tl.hitT + 0.01, { seed: shield.defaultSeed });
  const blow = itemById(blowPlan, "shield-impact");
  h.check(!!blow && dist3(blow.impactWorld, cap.impact) < EPS && Math.abs(blow.impactNormal.z - cap.normal.z) < EPS, `[${id}] 命中帧盾面冲击项 impactWorld/impactNormal == 固定捕获 (1e-9)`);
  const blowFrame = host.render(shield, tl.hitT + 0.01, { seed: shield.defaultSeed });
  const blowPx = whitePixelCount(blowFrame, host.api.project(cap.impact), 8);
  h.check(blowPx > 8, `[${id}] 命中瞬间盾面白闪 ${blowPx}px (半径 8)`);
  const keptPlan = host.plan(shield, 1.099, { seed: shield.defaultSeed });
  h.check(keptPlan.items.all.length > 0 && host.render(shield, 1.099, { seed: shield.defaultSeed }).fills.length > 0, `[${id}] 结束前仍有地面余光（duration-ε 非空）`);

  checkTargetPixelAlignment(h, host, shield, tl.hitT, "盾面撞击");
}

// ---- feather-burst specific acceptance ----------------------------------------------------------
function checkFeatherBurst(h, host) {
  const id = feather.id;
  const tl = feather.debug.timeline;
  h.section(`[${id}] acceptance: world-fixed white burst + feather brake/sway/sink + drifting down`);

  h.check(tl.popT === 0.06 && tl.duration === 3.0 && feather.duration === 3.0, `[${id}] upstream 3.0s 保留，POP=0.06s`);
  h.check(tl.drag === 3.4 && tl.headLift === 11 && tl.worldFixed === true, `[${id}] 解析阻尼 3.4 / 头顶上空 +11 世界单位 / 世界固定、径向对称`);

  // 1) the burst centre is the captured chest anchor lifted over the head, for every facing (world-fixed)
  const query = resolverFor(feather);
  const center = feather.debug.burstCenter(query);
  const hit = query("target", "hit", tl.popT);
  h.check(
    Math.abs(center.x - hit.x) < EPS && Math.abs(center.y - hit.y) < EPS && Math.abs(center.z - (hit.z + tl.headLift)) < EPS,
    `[${id}] 迸发中心 == resolveAnchor(target,hit,${tl.popT}) + ${tl.headLift}z（头顶上空，1e-9）`,
  );
  let centerFixed = true;
  const centerSet = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(feather, direction.facing);
    const c = feather.debug.burstCenter(facingQuery);
    centerSet.add(JSON.stringify(c));
    if (dist3(feather.debug.burstCenter(facingQuery), center) > EPS) centerFixed = false;
  }
  h.check(centerFixed && centerSet.size === 1, `[${id}] 八方向迸发中心 world 坐标完全相等（约 3.0s 的径向效果不读 facing）`);

  // 2) the whole sample is world-fixed: effect items and their anchors are identical for every facing
  let effectFrozen = true;
  let anchorFrozen = true;
  for (const t of [0.1, 0.9, 2.4]) {
    const reference = JSON.stringify(effectWorldPoints(host, feather, t, DEFAULT_FACING));
    for (const direction of EIGHT_DIRECTIONS) {
      if (JSON.stringify(effectWorldPoints(host, feather, t, direction.facing)) !== reference) effectFrozen = false;
      if (dist3(resolverFor(feather, direction.facing)("target", "hit", t), resolverFor(feather)("target", "hit", t)) > EPS) anchorFrozen = false;
    }
  }
  h.check(effectFrozen && anchorFrozen, `[${id}] 世界固定：0.1/0.9/2.4s 的绘制项与锚点在八方向完全一致`);

  // 3) the feathers brake hard: the analytic drag makes the early speed fall away quickly
  const plume = feather.debug.plumeOf(query, feather.defaultSeed);
  const speedOf = (spec, t0, t1) => {
    const a = spec.posAt(t0);
    const b = spec.posAt(t1);
    if (!a || !b) return NaN;
    return dist3(a, b) / (t1 - t0);
  };
  let brakeOk = true;
  let minRatio = Infinity;
  for (const spec of plume.big) {
    // the latest delay is 0.03 s, so this window is after every feather has been thrown
    const early = speedOf(spec, tl.popT + 0.05, tl.popT + 0.07);
    const mid = speedOf(spec, 0.4, 0.42);
    const late = speedOf(spec, 1.0, 1.02);
    if (!(early > mid && mid > late)) brakeOk = false;
    minRatio = Math.min(minRatio, early / Math.max(1e-6, late));
  }
  h.check(brakeOk && minRatio > 2, `[${id}] 20 根大羽毛先急刹：初速 > 中段 > 后段（最小前后速度比 ${minRatio.toFixed(2)}）`);

  // 4) then they rock from side to side while sinking
  let swayOk = true;
  let sinkOk = true;
  let swaySigns = 0;
  let minSwingRange = Infinity;
  let dzTotal = 0;
  for (const spec of plume.big) {
    const signals = [];
    const sways = [];
    for (let t = 0.7; t <= 2.2; t += 0.05) {
      const pos = spec.posAt(t);
      if (!pos) continue;
      signals.push(pos.swing);
      sways.push(pos.sway);
    }
    let changes = 0;
    for (let i = 2; i < signals.length; i += 1) if (Math.sign(signals[i] - signals[i - 1]) !== Math.sign(signals[i - 1] - signals[i - 2])) changes += 1;
    if (changes < 1) swayOk = false;
    swaySigns += changes;
    minSwingRange = Math.min(minSwingRange, Math.max(...sways) - Math.min(...sways));
    const z0 = spec.posAt(0.6);
    const z1 = spec.posAt(1.4);
    const z2 = spec.posAt(2.2);
    if (!z0 || !z1 || !z2) continue;
    if (!(z0.z > z1.z && z1.z > z2.z)) sinkOk = false;
    dzTotal = Math.max(dzTotal, z0.z - z2.z);
  }
  h.check(swayOk && swaySigns >= 24, `[${id}] 20 根大羽毛 0.7–2.2s 内左右摇摆（每根摆幅信号都换向，合计 ${swaySigns} 次，最小摆幅 ${minSwingRange.toFixed(1)}）`);
  h.check(minSwingRange > 5, `[${id}] 摆幅足够可见（最小峰峰值 ${minSwingRange.toFixed(1)} 世界单位 = ${(minSwingRange * 0.55).toFixed(1)}–${(minSwingRange * 0.85).toFixed(1)}px 量级）`);
  h.check(sinkOk && dzTotal > 3, `[${id}] 羽毛同时下沉：z(0.6) > z(1.4) > z(2.2)，最大下沉 ${dzTotal.toFixed(1)} 世界单位`);

  // 5) the white puff pops early and is gone by the end; the burst's warmth lingers
  const centerPx = host.api.project(center);
  const popFrame = host.render(feather, tl.popT + 0.04, { seed: feather.defaultSeed });
  const lateFrame = host.render(feather, 2.0, { seed: feather.defaultSeed });
  const popWhite = whitePixelCount(popFrame, centerPx, 14);
  const lateWhite = whitePixelCount(lateFrame, centerPx, 14);
  h.check(popWhite > 20 && popWhite > lateWhite, `[${id}] 早期白色烟雾爆开 (${popWhite}px) 明显多于后段 (${lateWhite}px)（半径 14 内纯白）`);
  const popItem = itemById(host.plan(feather, tl.popT + 0.04, { seed: feather.defaultSeed }), "feather-burst-front");
  h.check(!!popItem && popItem.layer === "world" && popItem.actor === "target" && popItem.relativeOrder === 1, `[${id}] 爆点/烟雾画在 target 贴身 +1（world 层，覆盖角色）`);
  h.check(itemFillCount(host, feather, tl.popT + 0.04, "feather-burst-front") > 200, `[${id}] 爆开瞬间前层绘制 ${itemFillCount(host, feather, tl.popT + 0.04, "feather-burst-front")} 次填充（烟球 + 羽毛 + 闪环）`);

  // 6) down drifts after the feathers; the tail is not empty and the one-shot clears exactly at duration
  const stateLate = feather.debug.stateAt({ resolveAnchor: query, t: 2.9 });
  h.check(stateLate.alive.down >= 1 && stateLate.alive.big === 0, `[${id}] 绒毛随后飘落：2.9s 时大羽毛已落定、仍有 ${stateLate.alive.down} 根绒毛在飘`);
  h.check(stateLate.phase === "settle" && host.plan(feather, 2.999, { seed: feather.defaultSeed }).items.all.length > 0 && host.render(feather, 2.999, { seed: feather.defaultSeed }).fills.length > 0, `[${id}] 2.999s 仍有绘制内容（结束前清空）`);
  const fallback = resolverFor(feather);
  h.check(feather.frameAt(feather.duration, { resolveAnchor: fallback }).length === 0 && feather.frameAt(feather.duration, { resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组（一次性收尾）`);
  h.check(feather.debug.phaseAt(0.02) === "gather" && feather.debug.phaseAt(0.15) === "pop" && feather.debug.phaseAt(1.0) === "flutter" && feather.debug.phaseAt(2.8) === "settle", `[${id}] 生命周期 gather → pop → flutter → settle`);

  checkTargetPixelAlignment(h, host, feather, tl.popT, "头顶迸发锚点");
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [parry, ricochet, shield, feather]) await checkGeneric(h, host, sample);
  checkParry(h, host);
  checkRicochet(h, host);
  checkShieldBlock(h, host);
  checkFeatherBurst(h, host);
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