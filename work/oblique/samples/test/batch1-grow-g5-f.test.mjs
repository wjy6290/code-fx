// Grow line C · G5-f part suite — holy support trio: blessing (loop), halo (loop), heal (one-shot).
//
//   node work/oblique/samples/test/batch1-grow-g5-f.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub. Covers the generic
// delivery floor (interface / determinism / eight directions / integer pixels / loop seam or one-shot tail /
// reference player / performance) plus one specialty section per sample:
//   * blessing: the moving light cone is anchored on the caster's head/feet hooks, the high world tip and the
//     falling motes are closed-form, and the loop is bit-identical across two period boundaries;
//   * halo: the halo is a horizontal world-plane ring at head height with a travelling glint and falling dust,
//     loop-identical across two periods;
//   * heal: petals bloom on the floor, a world hoop rises up the body, motes spiral up and pop into hearts, and
//     the whole one-shot clears at duration.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createFakeCtx, createSceneHost, EIGHT_DIRECTIONS, hashAt, hashCalls, nonIntegerFills, paintMap, sampleTimes } from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, CHARACTER_PALETTES, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as blessing from "../fx/blessing.mjs";
import * as halo from "../fx/halo.mjs";
import * as heal from "../fx/heal.mjs";

export const title = "grow G5-f: holy support — blessing / halo / heal";

const EPS = 1e-9;
const DEFAULT_FACING = { x: 1, y: 0 };
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}

/** Effect-only draw-trace hash: loop seams exclude the absolute-time breathing actor sprites. */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}
function effectFills(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
function colorCount(fills, colors) {
  let count = 0;
  for (const fill of fills) if (colors.has(fill.color) && (fill.alpha ?? 1) > 0.05) count += 1;
  return count;
}
function pixelCountNear(fills, center, radius) {
  const map = paintMap(fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      if (map.has(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`)) count += 1;
    }
  }
  return count;
}

// ---- generic delivery floor ---------------------------------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  const isLoop = sample.loop === true;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(isLoop === (id !== "heal"), `[${id}] loop 期望：blessing/halo=循环，heal=一次性`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4-7 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])), `[${id}] keyframes 递增且在 [0,duration] 内`);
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
  const seedChanged = probeTimes.some((t) => hashAt(host, sample, t, { seed: sample.defaultSeed + 13 }) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  if (isLoop) {
    let seams = 0;
    const seamTimes = [0.07, 0.23, 0.41, 0.66, 0.88].map((phase) => sample.duration * phase);
    for (const t of seamTimes) {
      const a = effectHash(host, sample, t);
      if (a === effectHash(host, sample, t + sample.duration) && a === effectHash(host, sample, t + 2 * sample.duration)) seams += 1;
    }
    h.check(seams === seamTimes.length, `[${id}] effect-only 接缝跨两个周期逐位相等 (${seams}/${seamTimes.length})`);
    const wrapEmpty = [0, sample.duration - 1e-6, sample.duration, 2 * sample.duration].filter((t) => effectFills(host, sample, t).length === 0);
    h.check(wrapEmpty.length === 0, `[${id}] wrap 边界与周期点都非空 (${wrapEmpty.length} 空帧)`);
    h.check(effectHash(host, sample, -0.31) === effectHash(host, sample, sample.duration - 0.31), `[${id}] 负时间映射回同一循环相位`);
  } else {
    const tailFills = effectFills(host, sample, sample.duration - 1e-3).length;
    h.check(tailFills > 0, `[${id}] duration-ε 仍有内容 (${tailFills} fills)`);
    const fallback = resolverFor(sample);
    h.check(sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
    h.check(sample.frameAt(sample.duration + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
    h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 0, y: 0 }, resolveAnchor: fallback })), `[${id}] NaN 时间容错`);
  }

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

// ---- blessing specialty -------------------------------------------------------------------------
function checkBlessing(h, host) {
  const id = "blessing";
  const { timeline } = blessing.debug;
  const facing = DEFAULT_FACING;
  const query = resolverFor(blessing, facing);
  h.section(`[${id}] acceptance: caster-anchored light cone + falling motes, bit-identical loop`);
  h.check(blessing.duration === 3 && timeline.duration === 3 && blessing.loop === true, `[${id}] upstream 3s loop unchanged`);
  h.check(timeline.coneTopZ >= 100, `[${id}] 光锥顶端是高世界点 (z=${timeline.coneTopZ})`);

  const anchors = blessing.debug.anchorsAt(query, 0.7, facing);
  const head = query("caster", "hit", 0.7);
  const feet = query("caster", "feet", 0.7);
  h.check(dist3(anchors.head, head) < EPS, `[${id}] 光锥底部/受光点 == resolveAnchor(caster,hit,0.7)`);
  h.check(dist3(anchors.feet, feet) < EPS, `[${id}] 光池锚点 == resolveAnchor(caster,feet,0.7)`);
  h.check(anchors.top.z >= 100 && Math.abs(anchors.top.x - anchors.base.x) < EPS && Math.abs(anchors.top.y - anchors.base.y) < EPS, `[${id}] 光锥顶端在头部正上方的世界点 (z>=100)`);

  // motes fall downward: as the loop phase advances, the same mote's world z decreases (until it wraps back to the top)
  const motes = blessing.debug.motesAt(query, 0.4, facing);
  h.check(motes.length === timeline.motes, `[${id}] 光尘数量 ${timeline.motes}`);
  let falling = 0;
  let checked = 0;
  for (let i = 0; i < timeline.motes; i += 1) {
    const a = blessing.debug.moteAt(anchors, 0.10, i);
    const b = blessing.debug.moteAt(anchors, 0.16, i);
    if (a.local > b.local && b.local >= a.local) continue; // wrapped across the loop boundary
    if (a.local >= b.local) continue;
    checked += 1;
    if (b.world.z < a.world.z) falling += 1;
  }
  h.check(checked > 4 && falling === checked, `[${id}] 光尘世界 z 随相位推进单调下落 (${falling}/${checked})`);
  const repeatA = blessing.debug.moteAt(anchors, 0.1, 0);
  const repeatB = blessing.debug.moteAt(anchors, 0.1, 0);
  h.check(repeatA.world.z === repeatB.world.z && repeatA.local === repeatB.local, `[${id}] 同一相位下光尘位置确定、不跨帧累积`);
  const moteTop = (() => {
    let best = null;
    for (let p = 0; p < 1; p += 0.005) {
      const m = blessing.debug.moteAt(anchors, p, 0);
      if (!best || m.local < best.local) best = m;
    }
    return best;
  })();
  const moteBottom = (() => {
    let best = null;
    for (let p = 0; p < 1; p += 0.005) {
      const m = blessing.debug.moteAt(anchors, p, 0);
      if (!best || m.local > best.local) best = m;
    }
    return best;
  })();
  h.check(Math.abs(moteTop.world.z - anchors.top.z) < 2, `[${id}] 最小相位时光尘在锥顶附近`);
  h.check(moteBottom.world.z <= anchors.base.z + 1, `[${id}] 最大相位时光尘落到头部附近`);

  // the cone paints a real vertical volume and the floor pool is a ground item
  const fills = effectFills(host, blessing, 0.6);
  const topPx = host.api.project(anchors.top);
  const basePx = host.api.project(anchors.base);
  const midPx = { x: (topPx.x + basePx.x) / 2, y: (topPx.y + basePx.y) / 2 };
  h.check(pixelCountNear(fills, midPx, 12) > 10, `[${id}] 光锥中段有实体像素 (${pixelCountNear(fills, midPx, 12)})`);
  h.check(colorCount(fills, new Set(["#ffd76a", "#fff0b0", "#ffffff", "#e0a838"])) > 10, `[${id}] 光锥/光尘呈金色层次`);
  const plan = host.plan(blessing, 0.6, { seed: blessing.defaultSeed });
  const pool = itemById(plan, "blessing-light-pool");
  h.check(!!pool && pool.layer === "ground" && !!pool.groundPoint, `[${id}] 地面暖光池是 ground 层且带 groundPoint`);
  const cone = itemById(plan, "blessing-cone");
  h.check(!!cone && cone.layer === "world" && cone.actor === "caster" && cone.relativeOrder === 1, `[${id}] 光锥是贴身 world 层 (+1，覆盖角色前层)`);

  // follows a moving caster
  const movingQuery = (actor, hook, time) => {
    const base = query(actor, hook, time + 0.4);
    return { x: base.x + 30, y: base.y + 12, z: base.z };
  };
  const moved = blessing.debug.anchorsAt(movingQuery, 0.7, facing);
  h.check(Math.abs(moved.head.x - anchors.head.x - 30) < 1e-6, `[${id}] 光锥跟随移动后的施法者头部锚点`);

  // eight facings: caster hit hook is facing-relative, so the frames differ (no fixed-world assumption)
  const dirHashes = new Set(EIGHT_DIRECTIONS.map((direction) => hashAt(host, blessing, 1.1, { seed: blessing.defaultSeed, facing: { ...direction.facing } })));
  host.setFacing(DEFAULT_FACING);
  h.check(dirHashes.size >= 6, `[${id}] 八方向帧哈希随施法者朝向变化 (${dirHashes.size})`);
  h.check(effectHash(host, blessing, 0.0) === effectHash(host, blessing, 0.0), `[${id}] 同相位 effect hash 复现`);
}

// ---- halo specialty -----------------------------------------------------------------------------
function checkHalo(h, host) {
  const id = "halo";
  const { timeline } = halo.debug;
  const facing = DEFAULT_FACING;
  const query = resolverFor(halo, facing);
  h.section(`[${id}] acceptance: horizontal world ring above the head + travelling glint, bit-identical loop`);
  h.check(halo.duration === 2 && timeline.duration === 2 && halo.loop === true, `[${id}] upstream 2s loop unchanged`);

  const anchors = halo.debug.anchorsAt(query, 0.7, facing);
  const head = query("caster", "hit", 0.7);
  const feet = query("caster", "feet", 0.7);
  h.check(dist3(anchors.head, head) < EPS && dist3(anchors.feet, feet) < EPS, `[${id}] 环心/脚点锚定真实施法者挂点`);
  h.check(Math.abs(anchors.ring.z - head.z - timeline.lift) < EPS, `[${id}] 光环在头部上方 ${timeline.lift} 世界单位 (z=${anchors.ring.z.toFixed(2)})`);

  // the ring is a horizontal world-plane circle
  const ring = halo.debug.ringAt(query, 0.7, facing);
  h.check(Math.abs(ring.radius - timeline.radius) < EPS, `[${id}] 光环半径 ${timeline.radius} 世界单位`);
  const p0 = halo.debug.ringPoint(anchors, 0);
  const p90 = halo.debug.ringPoint(anchors, Math.PI / 2);
  h.check(Math.abs(p0.z - anchors.ring.z) < 1 && Math.abs(p90.z - anchors.ring.z) < 1, `[${id}] 光环是水平面内圆环（世界 z 不随角度起伏）`);
  h.check(Math.abs(p0.x - anchors.ring.x - timeline.radius) < 1e-9, `[${id}] 角度 0 的环点在世界 x 上距环心 = 半径`);
  h.check(Math.abs(p90.y - anchors.ring.y - timeline.radius * 0.62) < 1e-9, `[${id}] 角度 90° 的环点在世界 y 上距环心 = 半径×纵深系数（水平面圆环）`);

  // the glint is the travelling angle in the loop phase
  const phase = halo.debug.loopTime(0.7).phase;
  h.check(Math.abs(ring.glintTheta - phase * Math.PI * 4) < 1e-9, `[${id}] 流光角速度 = 每周期两圈 (theta=${ring.glintTheta.toFixed(2)})`);
  const glintPx = host.api.project(ring.glint);
  const fills = effectFills(host, halo, 0.7);
  h.check(pixelCountNear(fills, glintPx, 5) > 3, `[${id}] 流光位置有高亮像素 (${pixelCountNear(fills, glintPx, 5)})`);
  h.check(colorCount(fills, new Set(["#ffd76a", "#fff0b0", "#ffffff", "#e0a838", "#a0701e"])) > 20, `[${id}] 光环呈金色层次`);

  // falling dust motes are closed-form and go down as their local phase advances (no wrap case)
  let fallingMotes = 0;
  let checkedMotes = 0;
  for (let i = 0; i < timeline.motes; i += 1) {
    const a = halo.debug.moteAt(anchors, 0.30, i);
    const b = halo.debug.moteAt(anchors, 0.36, i);
    if (b.local <= a.local) continue; // wrapped
    checkedMotes += 1;
    if (b.world.z < a.world.z) fallingMotes += 1;
  }
  h.check(checkedMotes > 2 && fallingMotes === checkedMotes, `[${id}] 细尘世界 z 随相位推进下落 (${fallingMotes}/${checkedMotes})`);
  const plan = host.plan(halo, 0.7, { seed: halo.defaultSeed });
  h.check(!!itemById(plan, "halo-ring") && !!itemById(plan, "halo-motes"), `[${id}] 光环与细尘是独立绘制项`);
  const dirHashes = new Set(EIGHT_DIRECTIONS.map((direction) => hashAt(host, halo, 0.7, { seed: halo.defaultSeed, facing: { ...direction.facing } })));
  host.setFacing(DEFAULT_FACING);
  h.check(dirHashes.size >= 6, `[${id}] 八方向帧哈希随施法者朝向变化 (${dirHashes.size})`);
}

// ---- heal specialty -----------------------------------------------------------------------------
function checkHeal(h, host) {
  const id = "heal";
  const { timeline } = heal.debug;
  const facing = DEFAULT_FACING;
  const query = resolverFor(heal, facing);
  h.section(`[${id}] acceptance: petal bloom -> rising hoop -> spiral motes -> hearts, one-shot lifecycle`);
  h.check(heal.duration === 1.9 && timeline.duration === 1.9 && heal.loop === false, `[${id}] upstream 1.9s one-shot unchanged`);

  const anchors = heal.debug.castAnchors(query, facing);
  const feet0 = query("caster", "feet", 0);
  const head0 = query("caster", "hit", 0);
  h.check(dist3(anchors.feet, feet0) < EPS && dist3(anchors.head, head0) < EPS, `[${id}] 脚点/受光点 == t=0 固定捕获挂点`);
  h.check(anchors.top.z >= head0.z + 20, `[${id}] 光点上升终点高于头部 (z=${anchors.top.z.toFixed(1)})`);

  // fixed capture: a caster that moves later cannot move the bloom/hoop
  const movingQuery = (actor, hook, time) => {
    const base = query(actor, hook, 0);
    return { x: base.x + (time > 0.2 ? 40 : 0), y: base.y, z: base.z };
  };
  const lateAnchors = heal.debug.castAnchors(movingQuery, facing);
  h.check(dist3(lateAnchors.feet, anchors.feet) < EPS && dist3(lateAnchors.head, anchors.head) < EPS, `[${id}] 后段移动施法者不改变固定捕获锚点`);

  // the hoop rises monotonically over its window and is a world ring, not a screen fake
  const hoop0 = heal.debug.hoopAt(0.16);
  const hoopMid = heal.debug.hoopAt(0.45);
  const hoopEnd = heal.debug.hoopAt(0.74);
  h.check(hoop0.active && hoopMid.active && hoopEnd.active, `[${id}] 光环在 0.16-0.74s 上升窗口内激活`);
  h.check(hoop0.z < hoopMid.z && hoopMid.z < hoopEnd.z, `[${id}] 光环世界 z 单调上升 (${hoop0.z.toFixed(1)} -> ${hoopMid.z.toFixed(1)} -> ${hoopEnd.z.toFixed(1)})`);
  h.check(hoop0.radius > hoopEnd.radius, `[${id}] 上升时光环半径收拢 (${hoop0.radius.toFixed(1)} -> ${hoopEnd.radius.toFixed(1)})`);
  h.check(hoopEnd.z > anchors.head.z, `[${id}] 光环升过头顶高度`);
  h.check(!heal.debug.hoopAt(0.9).active && !heal.debug.hoopAt(0.05).active, `[${id}] 光环窗口外不可见`);

  // petals bloom on the ground symmetrically around the feet, then fade
  const petals = Array.from({ length: timeline.petals }, (_, i) => heal.debug.petalAt(anchors, 0.25, i));
  h.check(petals.length === timeline.petals, `[${id}] ${timeline.petals} 片光瓣`);
  const radiusError = petals.every((petal, i) => {
    const expectedTheta = (i / timeline.petals) * Math.PI * 2 + 0.2;
    const angleOk = Math.abs(petal.theta - expectedTheta) < 1e-9;
    const radius = Math.hypot(petal.base.x - anchors.feet.x, petal.base.y - anchors.feet.y);
    return angleOk && radius > 5 && radius < 13;
  });
  h.check(radiusError, `[${id}] 光瓣绕脚点按等角度均匀绽放（同一圈半径区间）`);
  h.check(petals.every((petal) => petal.tip.z >= petal.base.z), `[${id}] 光瓣尖端微微抬起（世界 z ≥ 0）`);
  const petalEarly = heal.debug.petalAt(anchors, 0.1, 0);
  const petalLate = heal.debug.petalAt(anchors, 1.5, 0);
  h.check(petalEarly.bloom < petalLate.bloom || petalEarly.bloom < 1, `[${id}] 光瓣按 0-0.3s 绽放曲线展开`);
  h.check(petalLate.fade < petalEarly.fade + 0.001, `[${id}] 光瓣随后淡出`);

  // spiral motes: radius shrinks while world z rises; hearts pop near the top
  const mote = Array.from({ length: timeline.motes }, (_, i) => i).map((i) => {
    let found = null;
    for (let t = timeline.moteT0; t < 1.8; t += 0.01) {
      const m = heal.debug.moteAt(anchors, t, i);
      if (m.active && m.u > 0.2 && m.u < 0.6) {
        found = m;
        break;
      }
    }
    return found;
  });
  h.check(mote.filter(Boolean).length >= 10, `[${id}] 至少 10 个光点在螺旋上升 (${mote.filter(Boolean).length}/${timeline.motes})`);
  h.check(mote.filter(Boolean).every((m) => m.world.z > anchors.feet.z + 2), `[${id}] 螺旋光点世界 z 高于脚点`);
  let heartSeen = false;
  for (let i = 0; i < timeline.motes; i += 1) {
    for (let t = 1.2; t < 1.8; t += 0.02) {
      const m = heal.debug.moteAt(anchors, t, i);
      if (m.active && m.heart && m.alpha > 0.1) heartSeen = true;
    }
  }
  h.check(heartSeen, `[${id}] 光点在高处爆成小心形`);

  // the hoop paints an ellipse layer and the one-shot lifecycle holds
  const fills = effectFills(host, heal, 0.45);
  h.check(fills.length > 40, `[${id}] 0.45s 画面有可见光效 (${fills.length} fills)`);
  h.check(colorCount(fills, new Set(["#ffd76a", "#fff0b0", "#e0b8ff", "#a070c0"])) > 10, `[${id}] 光环/光瓣配色存在`);
  const plan = host.plan(heal, 0.45, { seed: heal.defaultSeed });
  h.check(!!itemById(plan, "heal-floor") && itemById(plan, "heal-floor").layer === "ground", `[${id}] 地面光池/花瓣是 ground 层`);
  h.check(!!itemById(plan, "heal-hoop") && !!itemById(plan, "heal-motes"), `[${id}] 上升光环与光点是独立 world 项`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [blessing, halo, heal]) await checkGeneric(h, host, sample);
  checkBlessing(h, host);
  checkHalo(h, host);
  checkHeal(h, host);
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