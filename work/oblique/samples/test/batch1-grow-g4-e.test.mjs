// Grow line C / G4 e — projectile in-flight loop acceptance suite (arrow, bullet-tracer, energy-disc,
// laser-bolt). Standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-e.test.mjs
//
// Every sample is driven through the *real* gallery scene host (work/oblique/scene) via test/scene-support.mjs,
// so the frames here are what the gallery plays (projection, depth sorting, actor-relative layers, staged scene).
//
// Loop seam policy: the full host frame includes the actor sprites, which breathe on absolute time and are
// intentionally NOT periodic — so, exactly like the official `batch1-generic.test.mjs` (effectHash/effectTrace)
// and `batch1-loop.test.mjs`, seam equality is measured on the sample's own effect-only draw trace. The samples
// quantise the loop time to whole milliseconds (`loopTime`) so `hash(t) === hash(t + duration) === hash(t + 2d)`
// holds bit-for-bit.
//
// Per sample:
//   generic floor  : interface, keyframes, determinism + shuffled jump-to-time, eight directions (non-empty,
//                    crisp, direction-sensitive), whole-timeline integer pixels, five loop-seam groups, never-empty
//                    frames at/around the wrap and for negative/rolled-over time, seed sensitivity, the side-view
//                    original reference player (DOM stub) and the per-frame cost budget;
//   shared loop    : N staggered instances with exact local phases, >=1 instance in transit at every frame,
//                    fixed-time launch/hit capture equal to resolveAnchor at the fixed times for all eight
//                    facings, a caster that moves later cannot bend the captured path, instance heading equals the
//                    projected flight heading (< 20 deg of the projected chord), eight-direction main axis
//                    rotation, shed particles frozen at fixed path fractions, symmetric seam windows and
//                    boundary-adjacent pixel counts;
//   per-sample art : arrow fletching flutter + head/tail orientation along the flight heading; bullet tracer
//                    cooling ramp + smoke thread; energy disc three turns per cycle, hub, teeth and tangent
//                    sparks; laser bolt tapered banded body, travelling pulses and shimmering tail dashes.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as arrow from "../fx/arrow.mjs";
import * as bulletTracer from "../fx/bullet-tracer.mjs";
import * as energyDisc from "../fx/energy-disc.mjs";
import * as laserBolt from "../fx/laser-bolt.mjs";

export const title = "grow-C G4 e: projectile in-flight loops — arrow + bullet-tracer + energy-disc + laser-bolt";

const EPS = 1e-9;
const TAU = Math.PI * 2;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const SAMPLES = [arrow, bulletTracer, energyDisc, laserBolt];

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const registryOf = (sample) => createActorRegistry(sample.scene ?? {});
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const round6 = (v) => Math.round(v * 1e6) / 1e6;
const wrapAngle = (a) => {
  let v = a;
  while (v > Math.PI) v -= TAU;
  while (v < -Math.PI) v += TAU;
  return v;
};
const unit = (v) => {
  const len = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / len, y: v.y / len };
};

/** Effect-only draw-trace hash (same definition as the official batch1-generic effectHash). */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

/** Effect-only trace of one frame: hash, fill count, painted pixel count. */
function effectTrace(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  let pixels = 0;
  for (const fill of fills) pixels += Math.max(1, Math.round(fill.w)) * Math.max(1, Math.round(fill.h));
  return { plan, fills, pixels, hash: hashCalls(ctx.calls) };
}

/** Draw only one draw item of a frame (id lookup through the raw frameAt items, so no host filtering). */
function itemFills(host, sample, t, itemId, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const item = plan.items.all.find((entry) => entry.id === itemId);
  if (!item) return null;
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}

/** Raw trace from `frameAt` items drawn straight to a stub ctx (bypasses the host, for custom resolvers). */
function rawTrace(sample, t, options) {
  const items = sample.frameAt(t, options);
  const ctx = createFakeCtx({ width: 320, height: 180 });
  const project = ({ x = 0, y = 0, z = 0 }) => ({ x: 160 + x, y: 112 + y * 0.55 - z * 0.85 });
  for (const item of items) item.draw(ctx, project);
  return { items, hash: hashCalls(ctx.calls) };
}

/** Projection through the real host scene (the same affine projection every draw callback receives). */
const projectOf = (host) => (point) => host.api.project(point);

/** Screen-space heading vector of an angle. */
const headingOf = (angle) => ({ x: Math.cos(angle), y: Math.sin(angle) });

function sampleTimes(duration, count = 6) {
  return Array.from({ length: count }, (_, i) => (duration * (i + 0.5)) / count);
}

// ---- generic delivery floor (loop edition) ------------------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract (loop)`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(sample.loop === true, `[${id}] loop === true`);
  h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed ${sample.defaultSeed}`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 10, `[${id}] description`);
  const keys = Array.isArray(sample.keyframes) ? sample.keyframes : [];
  h.check(keys.length >= 4 && keys.length <= 7, `[${id}] keyframes 4-7 个 (${keys.length})`);
  h.check(
    keys.every((key, i) => Number.isFinite(key.t) && key.t >= 0 && key.t < sample.duration && typeof key.label === "string" && key.label.length > 0 && (i === 0 || key.t > keys[i - 1].t)),
    `[${id}] keyframes 时间严格递增且在 [0,duration) 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug.timeline 遥测`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 1, y: 0 }, resolveAnchor: resolverFor(sample) })), `[${id}] NaN 时间容错`);

  // deterministic + shuffled jump-to-time (effect trace; the host frame itself is also deterministic)
  const probe = [sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78];
  const forward = new Map(probe.map((t) => [t, effectHash(host, sample, t)]));
  let stateless = true;
  for (const t of [probe[2], probe[0], probe[1], probe[0], probe[2]]) if (effectHash(host, sample, t) !== forward.get(t)) stateless = false;
  for (const t of probe) if (effectHash(host, sample, t) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions: non-empty crisp frames, direction-sensitive effect hashes
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, sample.duration * 0.42, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.fills.length || nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(effectHash(host, sample, sample.duration * 0.42, { facing: direction.facing }));
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向效果帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // integer pixels across the whole timeline
  let badFills = 0;
  for (const t of sampleTimes(sample.duration, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // loop seam: hash(t) === hash(t + duration) === hash(t + 2*duration) at five phase groups
  const d = sample.duration;
  const seamTimes = [0, d * 0.23, d * 0.5, d * 0.83, d - 0.001];
  const seamBad = [];
  for (const t of seamTimes) {
    const a = effectHash(host, sample, t);
    const b = effectHash(host, sample, t + d);
    const c = effectHash(host, sample, t + 2 * d);
    if (!(a === b && b === c)) seamBad.push(t.toFixed(3));
  }
  h.check(seamBad.length === 0, `[${id}] 循环接缝 hash(t)==hash(t+D)==hash(t+2D) 5/5 组${seamBad.length ? ` (异常 ${seamBad.join(",")})` : ""}`);

  // never empty at/around the wrap and for negative / rolled-over time
  const resolveAnchor = resolverFor(sample);
  const probes = [0, d - 1e-6, d, d + 1e-6, -1e-6, -0.37, -d - 0.5, 3.7 * d];
  const empty = probes.filter((t) => {
    const items = sample.frameAt(t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor });
    return !Array.isArray(items) || items.length === 0;
  });
  h.check(empty.length === 0, `[${id}] frameAt 在 wrap 边界/负时间/多周期时间永不返回空 (${probes.length} 个时间点)`);
  h.check(effectHash(host, sample, -0.31) === effectHash(host, sample, d - 0.31), `[${id}] 负时间归一到同一循环相位`);
  h.check(effectHash(host, sample, 4 * d + 0.29) === effectHash(host, sample, 0.29), `[${id}] t + k*duration 逐位等于 t`);

  // detached host: a stub resolver (one degenerate point) must still paint a frame without throwing
  const stub = () => ({ x: 0, y: 0, z: 0 });
  let detachedOk = true;
  try {
    for (const t of [0, d * 0.3, d * 0.66, d - 1e-6]) {
      if (sample.frameAt(t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: stub }).length === 0) detachedOk = false;
      rawTrace(sample, t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: stub });
    }
  } catch (error) {
    detachedOk = false;
  }
  h.check(detachedOk, `[${id}] 脱离宿主（stub resolveAnchor 单点）仍绘制非空且不抛错（fallback 路径）`);

  // seed sensitivity (all four samples use seeded noise)
  const seedChanged = probe.some((t) => effectHash(host, sample, t, { seed: sample.defaultSeed + 13 }) !== effectHash(host, sample, t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // side-view original reference player under the DOM stub
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
    await ref.ready;
    h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")})`);
    const refT = Math.min(1.2, ref.meta.duration * 0.5);
    ref.render(refT);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width === ref.meta.size[0] && image.height === ref.meta.size[1], `[${id}] 横版原版渲染出整帧`);
    const firstHash = image ? hashBuffer(image.data) : 0;
    ref.render(refT);
    const second = lastCompositedImage(canvas);
    h.check(firstHash === (second ? hashBuffer(second.data) : 1), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }

  // performance budget
  host.render(sample, 0.2, { seed: sample.defaultSeed }); // warm-up
  const started = nowMs();
  const times = sampleTimes(sample.duration, 8);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- shared projectile-loop acceptance ----------------------------------------------------------
/**
 * The acceptance every one of the four in-flight projectile loops must satisfy. Returns the captured anchors
 * for the default facing so the per-sample art checks can reuse them.
 */
function checkLoopStructure(h, host, sample, ids) {
  const id = sample.id;
  const d = sample.duration;
  const { timeline } = sample.debug;
  const project = projectOf(host);
  const anchors = sample.debug.castAnchors(resolverFor(sample), DEFAULT_FACING);
  const total = Math.hypot(anchors.hit.x - anchors.launch.x, anchors.hit.y - anchors.launch.y, anchors.hit.z - anchors.launch.z);

  h.section(`[${id}] acceptance: staggered in-flight projectile stream`);
  // ---- timeline / instance count ---------------------------------------------------------------
  h.check(timeline.duration === d, `[${id}] debug.timeline.duration === ${d}s（= 上游 duration）`);
  h.check(Number.isInteger(timeline.instances) && timeline.instances >= 2 && timeline.instances <= 4, `[${id}] 实例数 N=${timeline.instances} 在 2~4`);
  h.check(Math.abs(timeline.phaseStep - d / timeline.instances) < EPS, `[${id}] 每实例相位步长 D/N == ${(d / timeline.instances).toFixed(4)}s`);
  h.check(timeline.launchT === 0 && timeline.hitT === d, `[${id}] launch/hit 捕获时刻固定为 0 / ${d}s`);

  // ---- fixed-time capture is exact for all eight facings ---------------------------------------
  let captureOk = true;
  let captureWorst = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const query = resolverFor(sample, direction.facing);
    const facing = direction.facing;
    const captured = sample.debug.castAnchors(query, facing);
    const pairs = [
      [captured.launch, query("caster", "hand", timeline.launchT)],
      [captured.hit, query("target", "hit", timeline.hitT)],
      [captured.targetFeet, query("target", "feet", timeline.hitT)],
    ];
    for (const [got, expected] of pairs) {
      const err = dist3(got, expected);
      captureWorst = Math.max(captureWorst, err);
      if (err > EPS) captureOk = false;
    }
  }
  h.check(captureOk, `[${id}] 八方向 launch/hit/feet 固定时刻捕获逐位等于 resolveAnchor (最大误差 ${captureWorst.toExponential(2)})`);

  // a caster/target that moves AFTER the fixed capture times cannot bend the committed path
  const baseQuery = resolverFor(sample);
  let lateQuery = (actor, hook, time) => baseQuery(actor, hook, time);
  let variantCapture;
  {
    const base = resolverFor(sample);
    lateQuery = (actor, hook, time) => {
      const point = base(actor, hook, time);
      if (time > timeline.hitT + 0.05) return { x: point.x + 40, y: point.y + 25, z: point.z };
      return point;
    };
    variantCapture = sample.debug.castAnchors(lateQuery, DEFAULT_FACING);
  }
  h.check(
    dist3(variantCapture.launch, anchors.launch) < EPS && dist3(variantCapture.hit, anchors.hit) < EPS && dist3(variantCapture.targetFeet, anchors.targetFeet) < EPS,
    `[${id}] 后段移动施法者/受击者不改变固定时刻捕获的 launch/hit/feet (1e-9)`,
  );
  const baselineTrace = effectHash(host, sample, d * 0.42);
  const variantTrace = rawTrace(sample, d * 0.42, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: lateQuery }).hash;
  h.check(variantTrace === baselineTrace, `[${id}] 变体场景（捕获后位移）同一帧效果轨迹不变（跳帧/移动不弯曲轨迹）`);

  // ---- N staggered instances, strict equal phase split -----------------------------------------
  let phaseOk = true;
  let phaseWorst = 0;
  const phaseProbes = [0, d * 0.13, d * 0.37, d * 0.5, d * 0.71, d - 0.001];
  for (const t of phaseProbes) {
    const { time } = sample.debug.loopTime(t);
    const instances = sample.debug.instancesAt(t, { resolveAnchor: baseQuery, facing: DEFAULT_FACING, project });
    if (instances.length !== timeline.instances) phaseOk = false;
    for (let k = 0; k < timeline.instances; k += 1) {
      const expected = (time + k * timeline.phaseStep) % d;
      const err = Math.abs(instances[k].local - expected);
      phaseWorst = Math.max(phaseWorst, err);
      if (err > 1e-12) phaseOk = false;
      if (!(instances[k].local >= -1e-12 && instances[k].local < d + 1e-12)) phaseOk = false;
    }
  }
  h.check(phaseOk, `[${id}] N=${timeline.instances} 个实例 local 相位严格按 N 等分（((tt+k·D/N) mod D)，最大误差 ${phaseWorst.toExponential(2)}）`);

  // ---- at least one instance strictly in transit at every frame ---------------------------------
  let transitOk = true;
  let worstTransit = Infinity;
  for (let i = 0; i < 60; i += 1) {
    const t = (i / 60) * d + 0.004;
    const instances = sample.debug.instancesAt(t, { resolveAnchor: baseQuery, facing: DEFAULT_FACING, project });
    const inTransit = instances.filter((instance) => instance.p > 0.12 && instance.p < 0.88);
    worstTransit = Math.min(worstTransit, inTransit.length);
    if (inTransit.length < 1) transitOk = false;
  }
  h.check(transitOk, `[${id}] 任意帧至少 1 个实例在途中 (12%~88% 路径)，最小在途数 ${worstTransit}`);

  // ---- body heading == projected flight heading, within 20 deg of the projected chord -----------
  const chordAngle = (() => {
    const a = project(anchors.launch);
    const b = project(anchors.hit);
    return Math.atan2(b.y - a.y, b.x - a.x);
  })();
  let headingOk = true;
  let chordWorst = 0;
  let headingRotations = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const query = resolverFor(sample, direction.facing);
    const facingAnchors = sample.debug.castAnchors(query, direction.facing);
    const pa = project(facingAnchors.launch);
    const pb = project(facingAnchors.hit);
    const facingChord = Math.atan2(pb.y - pa.y, pb.x - pa.x);
    for (const t of [d * 0.07, d * 0.31, d * 0.55, d * 0.8]) {
      const instances = sample.debug.instancesAt(t, { resolveAnchor: query, facing: direction.facing, project });
      for (const instance of instances) {
        const expected = sample.debug.screenHeading(project, facingAnchors, instance.local);
        if (Math.abs(wrapAngle(instance.heading - expected)) > 1e-12) headingOk = false;
        const deviation = Math.abs(wrapAngle(instance.heading - facingChord));
        chordWorst = Math.max(chordWorst, deviation);
        if (deviation > (20 * Math.PI) / 180) headingOk = false;
        headingRotations.add(round6(instance.heading));
      }
    }
  }
  headingRotations = [...headingRotations].sort((a, b) => a - b);
  h.check(headingOk, `[${id}] 本体朝向 == 投影飞行方向（与投影弦夹角最大 ${(chordWorst * 180 / Math.PI).toFixed(1)}° < 20°）`);
  h.check(
    Math.abs(wrapAngle(chordAngle - Math.atan2(project(anchors.hit).y - project(anchors.launch).y, project(anchors.hit).x - project(anchors.launch).x))) < EPS &&
      headingRotations.length >= 6,
    `[${id}] 本体朝向随八方向旋转（${headingRotations.length} 个不同投影朝向）`,
  );

  // ---- eight-direction main axis rotation: flight direction follows facing ---------------------
  let axisOk = true;
  let axisDotWorst = 1;
  const screenHeadingDots = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const query = resolverFor(sample, facing);
    const captured = sample.debug.castAnchors(query, facing);
    const direction3 = { x: captured.hit.x - captured.launch.x, y: captured.hit.y - captured.launch.y };
    const worldDot = (direction3.x * facing.x + direction3.y * facing.y) / (Math.hypot(direction3.x, direction3.y) || 1);
    if (worldDot < 0.98) axisOk = false;
    // projected main axis vs projected facing (dot of unit vectors) must stay clearly positive
    const pa = project(captured.launch);
    const pb = project(captured.hit);
    const flightScreen = unit({ x: pb.x - pa.x, y: pb.y - pa.y });
    const originScreen = project({ x: 0, y: 0, z: 0 });
    const facingScreen = unit({ x: project({ x: facing.x, y: facing.y, z: 0 }).x - originScreen.x, y: project({ x: facing.x, y: facing.y, z: 0 }).y - originScreen.y });
    const dot = flightScreen.x * facingScreen.x + flightScreen.y * facingScreen.y;
    axisDotWorst = Math.min(axisDotWorst, dot);
    screenHeadingDots.push(`${direction.id}:${dot.toFixed(3)}`);
    if (dot < 0.9) axisOk = false;
  }
  h.check(axisOk, `[${id}] 八方向飞行主方向随 facing 旋转：世界方向·facing>0.98，投影主方向·投影 facing 最小 ${axisDotWorst.toFixed(3)} >0.9`);

  // ---- the staged target stands ahead on the facing ray; the caster stays put ------------------
  let stagingOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const query = resolverFor(sample, facing);
    const casterFeet = query("caster", "feet", 0);
    const casterFeet2 = query("caster", "feet", d * 0.77);
    const targetFeet = query("target", "feet", 0);
    const expectedTarget = { x: -70 + facing.x * timeline.range, y: 34 + facing.y * timeline.range };
    if (Math.abs(casterFeet.x + 70) > EPS || Math.abs(casterFeet.y - 34) > EPS) stagingOk = false;
    if (dist3(casterFeet2, casterFeet) > EPS) stagingOk = false;
    if (Math.abs(targetFeet.x - expectedTarget.x) > EPS || Math.abs(targetFeet.y - expectedTarget.y) > EPS) stagingOk = false;
  }
  h.check(stagingOk, `[${id}] 八方向 target 站在施法者前方 facing×${timeline.range} 处，caster 保持场景默认脚点（方向相对编位）`);

  // ---- shed particles are frozen at fixed path fractions --------------------------------------
  let trailOk = true;
  let trailSlots = 0;
  {
    const baselineMaps = [];
    for (const t of [d * 0.11, d * 0.37, d * 0.63, d * 0.89]) {
      const entries = sample.debug.trailAt({ resolveAnchor: baseQuery, t, facing: DEFAULT_FACING });
      const map = new Map(entries.map((entry) => [entry.j, entry.world]));
      baselineMaps.push(map);
      trailSlots = Math.max(trailSlots, entries.length);
      // every shed particle sits exactly on the captured path at its own fixed fraction
      const captured = sample.debug.castAnchors(baseQuery, DEFAULT_FACING);
      for (const entry of entries) {
        if (dist3(entry.world, sample.debug.pathAt(captured, entry.q)) > 1e-12) trailOk = false;
      }
    }
    // shuffled re-evaluation later returns the same world point for the same slot id
    for (const t of [d * 0.89, d * 0.11, d * 0.63, d * 0.37]) {
      const entries = sample.debug.trailAt({ resolveAnchor: baseQuery, t, facing: DEFAULT_FACING });
      const index = [d * 0.11, d * 0.37, d * 0.63, d * 0.89].indexOf(t);
      for (const entry of entries) {
        const before = baselineMaps[index].get(entry.j);
        if (!before || dist3(before, entry.world) > 1e-12) trailOk = false;
      }
    }
  }
  h.check(trailOk && trailSlots > 0, `[${id}] 尾迹/流线点固定发射时刻留在世界空间（乱序跳帧坐标逐位不变，最多 ${trailSlots} 个槽）`);

  // ---- symmetric seam windows + boundary-adjacent pixel counts ---------------------------------
  const seamIdPairs = ids.seamItems;
  let seamCoverOk = true;
  let muzzleFrames = 0;
  let hitFrames = 0;
  let itemOk = true;
  const phaseFraction = (2 * timeline.seamHalf) / timeline.phaseStep;
  for (let i = 0; i < 40; i += 1) {
    const t = (i / 40) * d + 0.003;
    const instances = sample.debug.instancesAt(t, { resolveAnchor: baseQuery, facing: DEFAULT_FACING });
    const nearest = Math.min(...instances.map((instance) => Math.abs(instance.seamOffset)));
    if (nearest > d / (2 * timeline.instances) + 1e-9) seamCoverOk = false;
    const plan = host.plan(sample, t, { seed: sample.defaultSeed });
    const muzzleItem = itemById(plan, seamIdPairs.muzzle);
    const hitItem = itemById(plan, seamIdPairs.hit);
    if (muzzleItem) muzzleFrames += 1;
    if (hitItem) hitFrames += 1;
    const seamActive = instances.some((instance) => instance.seamQ > 0);
    if (seamActive !== (!!muzzleItem && !!hitItem)) itemOk = false;
    if (muzzleItem && muzzleItem.actor !== "caster") itemOk = false;
    if (hitItem && hitItem.actor !== "target") itemOk = false;
  }
  h.check(seamCoverOk, `[${id}] 每一帧都存在实例落在 wrap 半相位内（|offset| <= D/(2N)，保证接缝有闪光覆盖）`);
  h.check(itemOk, `[${id}] 接缝闪光项成对出现：出生闪光挂 caster / 命中爆挂 target（${seamIdPairs.muzzle} + ${seamIdPairs.hit}）`);
  h.check(muzzleFrames / 40 > 0.5 && hitFrames / 40 > 0.5, `[${id}] 接缝闪光覆盖 ${muzzleFrames}/40 帧 > 50%（扫描半宽 ${(phaseFraction * 100).toFixed(0)}% 相位）`);

  // pixel-count continuity either side of the wrap: symmetric windows keep it as smooth as an ordinary step
  const atWrapBefore = effectTrace(host, sample, d - 1e-6);
  const atWrap = effectTrace(host, sample, 0);
  h.check(atWrapBefore.pixels > 0 && atWrap.pixels > 0 && atWrapBefore.hash === atWrap.hash, `[${id}] t=D-1e-6 与 t=0 是同一非空帧（无空洞）`);
  const nearBefore = effectTrace(host, sample, d - 0.002);
  const nearAfter = effectTrace(host, sample, 0.002);
  const nearRatio = Math.abs(nearBefore.pixels - nearAfter.pixels) / Math.max(nearBefore.pixels, nearAfter.pixels);
  h.check(
    nearBefore.pixels > 0 && nearAfter.pixels > 0 && nearRatio < 0.2,
    `[${id}] 接缝相邻帧 D-0.002 与 0.002 都非空且像素数差 ${(nearRatio * 100).toFixed(1)}% < 20%（对称闪光窗口）`,
  );
  const farBefore = effectTrace(host, sample, d - 0.01);
  const farAfter = effectTrace(host, sample, 0.01);
  const farRatio = Math.abs(farBefore.pixels - farAfter.pixels) / Math.max(farBefore.pixels, farAfter.pixels);
  h.check(farRatio < 0.25, `[${id}] 接缝更外侧 D-0.01 与 0.01 像素数差 ${(farRatio * 100).toFixed(1)}% < 25%`);

  return { anchors, total, chordAngle, project };
}

// ---- per-sample art assertions -----------------------------------------------------------------
function checkArrowArt(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  const query = resolverFor(sample);
  const anchors = sample.debug.castAnchors(query, DEFAULT_FACING);
  const project = projectOf(host);
  h.section(`[${id}] acceptance: arrow sprite, fletching flutter and air streaks`);

  // fletching flutters through several poses inside one cycle
  const poses = new Set();
  for (let i = 0; i < 20; i += 1) poses.add(sample.debug.fletchPose((i / 20) * d, sample.defaultSeed));
  h.check(poses.size >= 2, `[${id}] 尾羽三姿抖动：一个周期内出现 ${poses.size} 种姿态 (${[...poses].sort().join(",")})`);

  // body orientation: broadhead white point sits +11 px along the projected heading, fletching behind it
  const t = d * 0.35;
  const instances = sample.debug.instancesAt(t, { resolveAnchor: query, facing: DEFAULT_FACING, project });
  const instance = instances.reduce((best, entry) => (entry.p > (best?.p ?? -1) ? entry : best), null);
  const bodyFills = itemFills(host, sample, t, `arrow-flight-${instance.k}`);
  h.check(Array.isArray(bodyFills) && bodyFills.length > 20, `[${id}] 箭体绘制项 ${bodyFills?.length} 个像素`);
  const center = project(instance.world);
  const angle = sample.debug.screenHeading(project, anchors, instance.local);
  const axis = headingOf(angle);
  const expectedTip = { x: center.x + axis.x * 11, y: center.y + axis.y * 11 };
  const distTo = (fill) => Math.hypot(fill.x + 0.5 - expectedTip.x, fill.y + 0.5 - expectedTip.y);
  const whiteTip = bodyFills.filter((fill) => fill.color === "#ffffff").sort((a, b) => distTo(a) - distTo(b))[0];
  const tipError = whiteTip ? distTo(whiteTip) : Infinity;
  const along = bodyFills.map((fill) => (fill.x + 0.5 - center.x) * axis.x + (fill.y + 0.5 - center.y) * axis.y);
  const minAlong = Math.min(...along);
  const maxAlong = Math.max(...along);
  h.check(tipError <= 2.5, `[${id}] 白色箭镞沿投影飞行方向偏 +11px（误差 ${tipError.toFixed(2)}px <= 2.5）`);
  h.check(minAlong < -6 && maxAlong > 8, `[${id}] 箭体沿飞行轴展开（羽尾 ${minAlong.toFixed(1)}px ~ 箭镞 +${maxAlong.toFixed(1)}px）`);

  // world-fixed air streaks: every streak's age is "time since the most recent instance passed that path point"
  let streakOk = true;
  let maxStreaks = 0;
  let ageWorst = 0;
  for (const probe of [0.09, 0.27, 0.51, 0.84]) {
    const time = probe * d;
    const entries = sample.debug.trailAt({ resolveAnchor: query, t: time, facing: DEFAULT_FACING });
    maxStreaks = Math.max(maxStreaks, entries.length);
    const live = sample.debug.instancesAt(time, { resolveAnchor: query, facing: DEFAULT_FACING });
    if (!entries.length) streakOk = false;
    for (const entry of entries) {
      let expectedAge = d;
      for (const instance of live) {
        let age = instance.local - entry.q * d;
        if (age < 0) age += d;
        expectedAge = Math.min(expectedAge, age);
      }
      ageWorst = Math.max(ageWorst, Math.abs(entry.age - expectedAge));
      if (Math.abs(entry.age - expectedAge) > 1e-12) streakOk = false;
    }
  }
  h.check(streakOk, `[${id}] 空气流线按固定发射时刻留在路径上（age == 最近一次经过该点的实例相位差，最大误差 ${ageWorst.toExponential(2)}；最多 ${maxStreaks} 条）`);
}

function checkBulletArt(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  const query = resolverFor(sample);
  const anchors = sample.debug.castAnchors(query, DEFAULT_FACING);
  const project = projectOf(host);
  h.section(`[${id}] acceptance: tracer cooling ramp, sparks and smoke thread`);

  // cooling ramp names across the tracer lifetime, white-hot -> gold -> red -> ember
  const ramp = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3].map((age) => sample.debug.tracerHeatAt(Math.min(age, sample.debug.timeline.tracerLife)));
  h.check(ramp[0] === "white" && ramp[ramp.length - 1] === "ember" && ramp.includes("gold") && ramp.includes("red"), `[${id}] 曳光冷却色阶 ${ramp.join("→")}`);

  // the shed tracer spans hot (near the slug) to cold (tail) at any sampled frame
  let spanOk = false;
  let sparkOk = false;
  let smokeOk = false;
  for (const probe of [0.13, 0.31, 0.55, 0.79]) {
    const time = probe * d;
    const shed = sample.debug.trailAt({ resolveAnchor: query, t: time, facing: DEFAULT_FACING });
    const hot = shed.filter((entry) => entry.tracer && entry.age < 0.05).length;
    const cold = shed.filter((entry) => entry.tracer && entry.age > sample.debug.timeline.tracerLife * 0.75).length;
    if (hot > 0 && cold > 0) spanOk = true;
    if (shed.some((entry) => entry.spark)) sparkOk = true;
    if (shed.some((entry) => entry.smoke)) smokeOk = true;
  }
  h.check(spanOk, `[${id}] 同一帧内曳光既覆盖白热端（age<0.05s）又覆盖冷却端（age>75% life）`);
  h.check(sparkOk, `[${id}] 曳光沿途抛撒燃烧火星（固定路径槽上的火星粒子）`);
  h.check(smokeOk, `[${id}] 曳光冷端拖出烟丝粒子`);

  // the slug body is a white-hot pointed round facing the projected flight direction
  const t = d * 0.45;
  const instances = sample.debug.instancesAt(t, { resolveAnchor: query, facing: DEFAULT_FACING, project });
  const instance = instances.reduce((best, entry) => (entry.p > (best?.p ?? -1) ? entry : best), null);
  const slugFills = itemFills(host, sample, t, `tracer-slug-${instance.k}`);
  const whiteCount = (slugFills ?? []).filter((fill) => fill.color === "#ffffff" && (fill.alpha ?? 1) > 0.6).length;
  h.check(Array.isArray(slugFills) && whiteCount >= 4, `[${id}] 白热弹头像素 ${whiteCount} 个（>4）`);
  const slugCenter = project(instance.world);
  const angle = sample.debug.screenHeading(project, anchors, instance.local);
  const nose = { x: slugCenter.x + Math.cos(angle) * 4, y: slugCenter.y + Math.sin(angle) * 4 };
  const noseError = slugFills ? Math.min(...slugFills.map((fill) => Math.hypot(fill.x + 0.5 - nose.x, fill.y + 0.5 - nose.y))) : Infinity;
  h.check(noseError <= 2.5, `[${id}] 弹头亮点的屏幕方向 == 投影飞行方向（误差 ${noseError.toFixed(2)}px <= 2.5）`);
  h.check(sample.debug.timeline.instances === 2 && Math.abs(sample.debug.timeline.phaseStep - 0.3) < EPS, `[${id}] 两发错相（N=2，步长 0.3s）`);
}

function checkDiscArt(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  const query = resolverFor(sample);
  const project = projectOf(host);
  h.section(`[${id}] acceptance: spinning saw disc, teeth, tangent sparks`);

  // three full turns per cycle (upstream: TAU * 3 * t / D), exactly periodic
  const spin = sample.debug.spinAt;
  h.check(Math.abs(spin(0)) < EPS && Math.abs(spin(d / 3) - TAU) < 1e-12 && Math.abs(spin(d) - TAU * 3) < 1e-12, `[${id}] 一个周期正好转 3 圈（spin(D/3)=2π，spin(D)=6π）`);
  h.check(Math.abs((spin(d / 6) - spin(0)) - Math.PI) < 1e-12, `[${id}] 旋转在周期内连续等速（半程 π）`);

  // disc mask: white hub in a dark collar, bright rim, eight hooked teeth
  const mask = sample.debug.discPixels(0.4);
  const hub = mask.filter(([lx, ly, color]) => Math.hypot(lx, ly) < 1.8 && color === "#ffffff").length;
  const teeth = new Set();
  const radius = sample.debug.timeline.discRadius;
  for (const [lx, ly, color] of mask) {
    const r = Math.hypot(lx, ly);
    const th = Math.atan2(ly, lx);
    if (r > radius + 2.2 && r < radius + 4.4) teeth.add(Math.round(((th + TAU) % TAU) / (TAU / 8)));
    if (!color) throw new Error("mask pixel without a colour");
  }
  h.check(hub >= 1, `[${id}] 白色轮毂像素 ${hub} 个`);
  h.check(teeth.size === 8, `[${id}] 轮缘有 8 个齿区（debug.timeline.teeth=${sample.debug.timeline.teeth}，扫描到 ${teeth.size}）`);

  // tangent sparks: their first-order offset from the path is perpendicular to the flight direction
  const anchors = sample.debug.castAnchors(query, DEFAULT_FACING);
  let tangentOk = false;
  let sparks = 0;
  for (const probe of [0.09, 0.31, 0.57, 0.81]) {
    const shed = sample.debug.trailAt({ resolveAnchor: query, t: probe * d, facing: DEFAULT_FACING });
    for (const entry of shed) {
      if (!entry.spark) continue;
      sparks += 1;
      const offset = { x: entry.sparkWorld.x - entry.anchor.x, y: entry.sparkWorld.y - entry.anchor.y };
      const along = offset.x * entry.dir.x + offset.y * entry.dir.y;
      if (Math.abs(along) < 1e-9) tangentOk = true;
    }
  }
  h.check(tangentOk && sparks > 0, `[${id}] 切线火花沿轮缘切向飞出（${sparks} 个采样火花，切向偏移·飞行方向 == 0）`);

  // rim speed lines are emitted on both sides of the path
  const shed = sample.debug.trailAt({ resolveAnchor: query, t: d * 0.33, facing: DEFAULT_FACING });
  const rim = shed.filter((entry) => entry.rim);
  const rimFills = itemFills(host, sample, d * 0.33, "disc-shed");
  h.check(rim.length > 4 && Array.isArray(rimFills) && rimFills.length > 20, `[${id}] 轮缘速度线 ${rim.length} 条（绘制 ${rimFills?.length} 像素）`);

  // the disc body turns with the projected heading (its screen mask is oriented by it)
  const instances = sample.debug.instancesAt(d * 0.42, { resolveAnchor: query, facing: DEFAULT_FACING, project });
  const angles = new Set(instances.map((entry) => round6(entry.heading)));
  h.check(angles.size >= 1 && instances.every((entry) => Number.isFinite(entry.heading)), `[${id}] 锯盘本体朝向由投影飞行方向给出 (${[...angles].map((a) => a.toFixed(2)).join(",")})`);
}

function checkLaserArt(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  const query = resolverFor(sample);
  const anchors = sample.debug.castAnchors(query, DEFAULT_FACING);
  const project = projectOf(host);
  h.section(`[${id}] acceptance: banded body, travelling pulse, shimmering tail`);

  // rounded head -> widest just behind it -> tapers to a thread
  const halfWidth = sample.debug.bodyHalfWidth;
  const w0 = halfWidth(0);
  const wHead = halfWidth(3);
  const wMid = halfWidth(sample.debug.timeline.bodyLength * 0.5);
  const wTail = halfWidth(sample.debug.timeline.bodyLength);
  h.check(w0 < wHead && wHead > wMid && wMid > wTail && wTail < 1.1, `[${id}] 弹体宽度剖面：圆头 ${w0.toFixed(2)} < 头部 ${wHead.toFixed(2)} > 中段 ${wMid.toFixed(2)} > 尾端 ${wTail.toFixed(2)}`);

  // travelling pulses run back down the body as the phase advances
  const pulseA = sample.debug.pulseAt(0.1);
  const pulseB = sample.debug.pulseAt(0.2);
  const shift = pulseB[0] - pulseA[0];
  h.check(Math.abs(shift - 6) < 1e-9, `[${id}] 行进脉冲随相位向尾部移动（0.1→0.2 相位位移 ${shift.toFixed(2)}px == 6px）`);
  h.check(pulseA.every((value) => value >= 0 && value <= sample.debug.timeline.bodyLength) && pulseA.length > 0, `[${id}] 脉冲位置落在弹体长度内 (${pulseA.map((v) => v.toFixed(1)).join(",")})`);

  // white-hot core + rounded head: a white pixel sits at the nose along the projected heading
  const t = d * 0.45;
  const instances = sample.debug.instancesAt(t, { resolveAnchor: query, facing: DEFAULT_FACING, project });
  const instance = instances.reduce((best, entry) => (entry.p > (best?.p ?? -1) ? entry : best), null);
  const bodyFills = itemFills(host, sample, t, `laser-flight-${instance.k}`);
  const center = project(instance.world);
  const angle = sample.debug.screenHeading(project, anchors, instance.local);
  const nose = { x: center.x + Math.cos(angle), y: center.y + Math.sin(angle) };
  const whites = (bodyFills ?? []).filter((fill) => fill.color === "#ffffff" && (fill.alpha ?? 1) > 0.5);
  const noseError = whites.length ? Math.min(...whites.map((fill) => Math.hypot(fill.x + 0.5 - nose.x, fill.y + 0.5 - nose.y))) : Infinity;
  h.check(Array.isArray(bodyFills) && bodyFills.length > 60 && whites.length >= 1, `[${id}] 白热芯弹体 ${bodyFills?.length} 像素、白色 ${whites.length} 个`);
  h.check(noseError <= 2.5, `[${id}] 白热圆头位于投影飞行方向前端（误差 ${noseError.toFixed(2)}px <= 2.5）`);

  // tail dashes waver and are world-fixed
  let waverOk = false;
  let dashes = 0;
  for (const probe of [0.07, 0.29, 0.53, 0.77]) {
    const shed = sample.debug.trailAt({ resolveAnchor: query, t: probe * d, facing: DEFAULT_FACING });
    dashes = Math.max(dashes, shed.length);
    if (shed.some((entry) => Math.abs(entry.waver) > 0.15)) waverOk = true;
  }
  h.check(waverOk && dashes > 0, `[${id}] 尾端虚线在世界固定锚点上下抖动冷却（最多 ${dashes} 段虚线，|waver|>0.15）`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  const seamItems = {
    arrow: { muzzle: "arrow-muzzle-flash", hit: "arrow-hit-burst" },
    "bullet-tracer": { muzzle: "tracer-muzzle-flash", hit: "tracer-impact" },
    "energy-disc": { muzzle: "disc-muzzle-flare", hit: "disc-hit-burst" },
    "laser-bolt": { muzzle: "laser-muzzle-flash", hit: "laser-hit-star" },
  };
  for (const sample of SAMPLES) await checkGeneric(h, host, sample);
  for (const sample of SAMPLES) checkLoopStructure(h, host, sample, { seamItems: seamItems[sample.id] });
  checkArrowArt(h, host, arrow);
  checkBulletArt(h, host, bulletTracer);
  checkDiscArt(h, host, energyDisc);
  checkLaserArt(h, host, laserBolt);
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