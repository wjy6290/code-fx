// Grow line C / G4-i acceptance suite — the two nature effects (boulder + vine-whip). Standalone:
//
//   node work/oblique/samples/test/batch1-grow-g4-i.test.mjs
//
// Both samples are driven through the *real* gallery scene host (work/oblique/scene) via test/scene-support.mjs,
// so what is asserted here is exactly what the gallery plays (projection, depth sorting, actor-relative layers,
// staged scene and the character pixel snapshot).
//
// Per sample:
//   generic floor  : interface / keyframes / determinism + shuffled jump-to-time / eight directions (non-empty,
//                    crisp, effect-hash direction-sensitive) / seed sensitivity / one-shot tail + cleanup /
//                    whole-timeline integer pixels / the side-view original reference player (DOM stub) / perf;
//   boulder        : upstream ballistic hit beat 0.4788775 s preserved, the flight arc rises then falls and its
//                    ground track is the exact launch->hit lerp, the break sits on the fixed captured hit anchor,
//                    debris never sinks under the floor and rests at exactly z = 0, the eight facings rotate the
//                    throwing hand / flight heading (east vs west launch > 8 world units apart), the white break is
//                    only on the hit frame, the dust wave + scar sit on the captured target feet and survive to the
//                    last frame, and a caster that walks after the throw cannot bend the captured flight;
//   vine-whip      : upstream LASH 0.36 s and CRACK ≈ 0.55555 s preserved, the vine is rooted on the floor (z = 0)
//                    and bursts upwards, the lash wave runs up the chain (early segments move before the tip), the
//                    tip is exactly the captured `target.hit@CRACK` for all eight facings (1e-9), the smear has a
//                    white leading edge + cooling green streaks, the target is staged GAP=30 ahead and shoved
//                    KNOCKBACK=10 along the facing, the vine retracts and leaves the torn root hole + sap spots on
//                    the ground, and the crack pop is on the fixed captured chest anchor;
//   shared         : real target chest pixels (CHARACTER_PALETTES.target.chest) vs the projected hit anchor for all
//                    eight facings, plus the characterPixels snapshot agreement (scene facing vs sprite facing).

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import {
  createSceneHost,
  EIGHT_DIRECTIONS,
  nonIntegerFills,
  paintMap,
  sampleTimes,
} from "./scene-support.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, CHARACTER_PALETTES, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as boulder from "../fx/boulder.mjs";
import * as vineWhip from "../fx/vine-whip.mjs";

export const title = "grow-C G4-i: nature — boulder (ballistic throw, fixed impact, bouncing debris) + vine-whip (floor burst, exact tip crack, retract)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const SAMPLES = [boulder, vineWhip];
/** The probe time used by the direction-sensitivity checks (facing-sensitive phase of each effect). */
const DIRECTION_PROBE = Object.freeze({ boulder: 0.25, "vine-whip": 0.44 });

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const unit = (v) => {
  const len = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / len, y: v.y / len };
};
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
function groundItemById(plan, id) {
  return plan.ground.find((entry) => entry.id === id) ?? null;
}
function actorFootOfPlan(plan, id = "caster") {
  const entry = plan.entries.find((item) => item.kind === "actor" && item.label === id);
  return entry ? { x: entry.anchorX, y: entry.sortY } : null;
}
/** The fixed world anchor from a plan snapshot: resolveAnchor as the scene host evaluated it for that plan. */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
/** Effect-only draw-trace hash (same definition as the official batch1-generic effectHash). */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}
/** Draw one draw item of a frame in isolation; returns its fillRect trace (or null if absent). */
function itemFills(host, sample, t, id, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const item = plan.items.all.find((entry) => entry.id === id);
  if (!item) return null;
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}
/** Paint the "white flash" signature: opaque pure-white design pixels inside a screen-space disc. */
function whitePixelCount(frame, center, radius) {
  const map = paintMap(frame.fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`);
      if (entry && entry.color === "#ffffff" && (entry.alpha ?? 1) > 0.5) count += 1;
    }
  }
  return count;
}
/** Colours present in a fill trace that are *not* in a given list. */
function nonColorFills(fills, colors) {
  return fills.filter((fill) => !colors.includes(fill.color));
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10, one-shot edition) -------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract (one-shot)`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === false, `[${id}] loop === false（一次性）`);
  h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed ${sample.defaultSeed}`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 10, `[${id}] description`);
  const keys = Array.isArray(sample.keyframes) ? sample.keyframes : [];
  h.check(keys.length >= 4 && keys.length <= 7, `[${id}] keyframes 4-7 个 (${keys.length})`);
  h.check(
    keys.every(
      (key, i) =>
        Number.isFinite(key.t) &&
        key.t >= 0 &&
        key.t < sample.duration &&
        typeof key.label === "string" &&
        key.label.length > 0 &&
        (i === 0 || key.t > keys[i - 1].t),
    ),
    `[${id}] keyframes 时间严格递增且在 [0,duration) 内（${keys.map((key) => key.t.toFixed(3)).join(" < ")}）`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug.timeline 遥测`);
  h.check(Number.isFinite(sample.debug.timeline.duration) && sample.debug.timeline.duration === sample.duration, `[${id}] debug.timeline.duration == duration`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: DEFAULT_FACING, resolveAnchor: resolverFor(sample) })), `[${id}] NaN 时间容错`);

  // deterministic frames + shuffled jump-to-time (effect-only trace, so actor breathing cannot mask state leaks)
  const probe = [...new Set([sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78])];
  const forward = new Map(probe.map((t) => [t, effectHash(host, sample, t)]));
  let stateless = true;
  for (const t of [probe[2], probe[0], probe[1], probe[0]]) if (effectHash(host, sample, t) !== forward.get(t)) stateless = false;
  for (const t of probe) if (effectHash(host, sample, t) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 (t,seed,facing) 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty, crisp; the effect trace is direction-sensitive at the facing probe
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, DIRECTION_PROBE[id], { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.fills.length || nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(effectHash(host, sample, DIRECTION_PROBE[id], { facing: direction.facing }));
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向效果帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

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
  h.check(sample.frameAt(-1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length > 0, `[${id}] t<0 按首帧处理（非空）`);
  h.check(effectHash(host, sample, -0.5) === effectHash(host, sample, 0), `[${id}] 负时间归一为首帧（同效果帧哈希）`);

  // seed sensitivity (both effects use seeded debris/dust)
  const seedChanged = probe.some((t) => effectHash(host, sample, t, { seed: sample.defaultSeed + 13 }) !== effectHash(host, sample, t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  // side-view original reference player (vendor source + runtime/player.js under the DOM stub)
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
    await ref.ready;
    h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")})`);
    const refT = Math.min(sample.duration * 0.6, ref.meta.duration * 0.6);
    ref.render(refT);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width > 0 && image.height > 0, `[${id}] 横版原版渲染出整帧`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(refT);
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

// ---- boulder specific acceptance ----------------------------------------------------------------
function checkBoulder(h, host) {
  const id = boulder.id;
  const { timeline } = boulder.debug;
  const seed = boulder.defaultSeed;
  const HIT = timeline.hitT;
  const LOOSE = timeline.looseT;
  const UP = timeline.upstream;
  h.section(`[${id}] acceptance: ballistic throw + fixed-time impact + bouncing debris`);

  // ---- upstream beats --------------------------------------------------------------------------
  const upstreamHit = (-UP.vy + Math.sqrt(UP.vy * UP.vy - 2 * UP.g * (UP.y0 + UP.rad * 0.8))) / UP.g;
  h.check(Math.abs(HIT - upstreamHit) < 1e-12 && Math.abs(upstreamHit - 0.478877504950955) < 1e-10, `[${id}] 命中拍 ${HIT.toFixed(6)}s == 上游弹道公式解 (0.4788775s)`);
  h.check(boulder.duration === 2.3 && timeline.duration === 2.3, `[${id}] 上游 2.3s 总时长不变`);
  h.check(Math.abs(timeline.fly - (HIT - LOOSE)) < 1e-12 && timeline.fly > 0.3, `[${id}] 飞行段 ${timeline.fly.toFixed(3)}s（0.06s 出手 → 0.479s 命中）`);
  h.check(boulder.debug.phaseAt(-1) === "idle" && boulder.debug.phaseAt(0) === "windup" && boulder.debug.phaseAt(0.25) === "flight" && boulder.debug.phaseAt(HIT) === "impact" && boulder.debug.phaseAt(1.0) === "burst" && boulder.debug.phaseAt(2.2) === "fade" && boulder.debug.phaseAt(boulder.duration) === "done", `[${id}] 生命周期阶段 windup/flight/impact/burst/fade/done 精确`);

  // ---- fixed capture ---------------------------------------------------------------------------
  const q = resolverFor(boulder);
  const anchors = boulder.debug.castAnchors(q, DEFAULT_FACING);
  h.check(
    dist3(anchors.launch, q("caster", "hand", LOOSE)) < EPS && dist3(anchors.hit, q("target", "hit", HIT)) < EPS && dist3(anchors.targetFeet, q("target", "feet", HIT)) < EPS,
    `[${id}] launch==hand@0.06 / hit==target.hit@0.479 / targetFeet==target.feet@0.479 (1e-9)`,
  );
  const planAtHit = host.plan(boulder, HIT, { seed });
  const hitCapture = boulder.debug.hitCapture(q, DEFAULT_FACING);
  h.check(
    dist3(hitCapture.hit, anchors.hit) < EPS && dist3(hitCapture.targetFeet, anchors.targetFeet) < EPS && dist3(hitCapture.launch, anchors.launch) < EPS,
    `[${id}] debug.hitCapture() 与 debug.castAnchors() 的固定捕获一致 (1e-9)`,
  );
  const flashItem = itemById(planAtHit, "boulder-impact-flash");
  h.check(!!flashItem && !!flashItem.hitWorld && dist3(flashItem.hitWorld, anchors.hit) < EPS, `[${id}] 命中帧冲击项 hitWorld == 固定捕获 target.hit (1e-9)`);
  const scarItem = groundItemById(host.plan(boulder, HIT + 0.4, { seed }), "boulder-scar");
  h.check(
    !!scarItem && Math.abs(scarItem.groundPoint.x - anchors.targetFeet.x) < EPS && Math.abs(scarItem.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 地面凹坑/裂纹 groundPoint == 固定捕获 target.feet (1e-9)`,
  );

  // ---- the flight arc rises first, then falls --------------------------------------------------
  const flight = [];
  for (let i = 0; i <= 20; i += 1) flight.push(boulder.debug.flightAt(anchors, LOOSE + (timeline.fly * i) / 20));
  let peakIndex = 0;
  for (let i = 1; i < flight.length; i += 1) if (flight[i].world.z > flight[peakIndex].world.z) peakIndex = i;
  const peakZ = flight[peakIndex].world.z;
  const zStart = flight[0].world.z;
  const zEnd = flight[flight.length - 1].world.z;
  let riseOk = true;
  for (let i = 1; i <= peakIndex; i += 1) if (!(flight[i].world.z >= flight[i - 1].world.z - 1e-9)) riseOk = false;
  let fallOk = true;
  for (let i = peakIndex + 1; i < flight.length; i += 1) if (!(flight[i].world.z <= flight[i - 1].world.z + 1e-9)) fallOk = false;
  h.check(peakIndex > 3 && peakIndex < flight.length - 4, `[${id}] 飞行高度峰值落在中段（第 ${peakIndex}/20 采样点）`);
  h.check(riseOk && fallOk, `[${id}] 高度先升后落单调（${zStart.toFixed(1)} -> ${peakZ.toFixed(1)} -> ${zEnd.toFixed(1)} 世界 z）`);
  h.check(peakZ > Math.max(zStart, zEnd) + 10, `[${id}] 弧顶比两端高 ${(peakZ - Math.max(zStart, zEnd)).toFixed(1)} 世界单位 (>10)`);
  h.check(Math.abs(zStart - anchors.launch.z) < 1e-9 && Math.abs(zEnd - anchors.hit.z) < 1e-9, `[${id}] 轨迹两端 z == 捕获手部/受击点高度`);
  let trackOk = true;
  for (const f of flight) {
    const p = f.p;
    if (Math.abs(f.ground.x - (anchors.launch.x + (anchors.hit.x - anchors.launch.x) * p)) > 1e-9) trackOk = false;
    if (Math.abs(f.ground.y - (anchors.launch.y + (anchors.hit.y - anchors.launch.y) * p)) > 1e-9) trackOk = false;
  }
  h.check(trackOk, `[${id}] 地面轨迹严格是 launch->hit 的世界 lerp（无侧向漂移，1e-9）`);
  const flightItem = itemById(host.plan(boulder, 0.25, { seed }), "boulder-flight");
  h.check(!!flightItem, `[${id}] 飞行中段有 boulder-flight 绘制项`);

  // ---- debris never sinks through the floor and rests at exactly z = 0 ------------------------
  const chunks = boulder.debug.chunksOf(q, DEFAULT_FACING, seed);
  const grit = boulder.debug.gritOf(q, DEFAULT_FACING, seed);
  let minZ = Infinity;
  let underground = 0;
  let restBad = 0;
  let frozenBad = 0;
  for (const spec of [...chunks, ...grit]) {
    let landed = false;
    for (let i = 0; i <= 220; i += 1) {
      const t = HIT + (i / 220) * (boulder.duration - HIT);
      const z = spec.zAt(t);
      if (!Number.isFinite(z) || z < 0) underground += 1;
      minZ = Math.min(minZ, z);
      if (z <= 0) landed = true;
    }
    if (!landed) restBad += 1;
    if (spec.zAt(spec.restT + 1e-6) !== 0) restBad += 1;
    const restA = spec.groundAt(spec.restT + 0.01);
    const restB = spec.groundAt(spec.restT + 0.2);
    if (Math.abs(restA.x - restB.x) > EPS || Math.abs(restA.y - restB.y) > EPS) frozenBad += 1;
  }
  h.check(underground === 0 && minZ >= 0, `[${id}] ${chunks.length} 块碎石 + ${grit.length} 粒砾石全程 z>=0（最低 ${minZ.toFixed(3)}，无穿地）`);
  h.check(restBad === 0, `[${id}] 所有碎石最终落定且落定后 z 精确为 0`);
  h.check(frozenBad === 0, `[${id}] 落定后地面位置冻结（不再滑动）`);
  const maxRestT = Math.max(...chunks.map((spec) => spec.restT));
  h.check(maxRestT < boulder.duration, `[${id}] 最晚碎石落定 ${maxRestT.toFixed(2)}s < 2.3s`);
  h.check(Math.max(...chunks.map((spec) => spec.peakZ)) > 10, `[${id}] 大碎石被抛起 (峰值 z=${Math.max(...chunks.map((spec) => spec.peakZ)).toFixed(1)})`);

  // ---- the white break is only on the hit frame ------------------------------------------------
  const hitScreen = host.api.project(anchors.hit);
  const whiteAtHit = whitePixelCount(host.render(boulder, HIT, { seed }), hitScreen, 18);
  const whiteBefore = whitePixelCount(host.render(boulder, HIT - 0.02, { seed }), hitScreen, 18);
  h.check(whiteAtHit > 30, `[${id}] 命中帧命中点半径 18px 内纯白像素 ${whiteAtHit} 个 (>30)`);
  h.check(whiteBefore === 0, `[${id}] 命中前一帧命中点没有白闪（冲击拍精确；${whiteBefore} px）`);
  h.check(!itemById(host.plan(boulder, HIT - 0.02, { seed }), "boulder-impact-flash"), `[${id}] 命中前一帧没有 boulder-impact-flash 项`);
  h.check(!itemById(host.plan(boulder, HIT + 0.15, { seed }), "boulder-impact-flash"), `[${id}] 命中 0.15s 后白闪项已消失`);

  // ---- dust wave / scar / shock ring on the captured target feet ------------------------------
  const dustPlan = host.plan(boulder, HIT + 0.2, { seed });
  for (const groundId of ["boulder-shock-ring", "boulder-scar", "boulder-dust-wave"]) {
    const entry = groundItemById(dustPlan, groundId);
    if (!entry || Math.abs(entry.groundPoint.x - anchors.targetFeet.x) > EPS || Math.abs(entry.groundPoint.y - anchors.targetFeet.y) > EPS) {
      h.check(false, `[${id}] ${groundId} groundPoint 对齐捕获 target.feet`);
    }
  }
  h.check(
    !!groundItemById(dustPlan, "boulder-shock-ring") && !!groundItemById(dustPlan, "boulder-scar") && !!groundItemById(dustPlan, "boulder-dust-wave") && !!itemById(dustPlan, "boulder-dust-air"),
    `[${id}] 命中后帧含 冲击环/凹坑裂纹/地面尘浪/空中扬尘 四个组件`,
  );
  h.check(!groundItemById(host.plan(boulder, HIT - 0.02, { seed }), "boulder-scar") && !groundItemById(host.plan(boulder, HIT - 0.02, { seed }), "boulder-dust-wave"), `[${id}] 命中前一帧还没有地面尘浪/凹坑（命中拍精确）`);
  const lastFrame = host.render(boulder, boulder.duration - 1e-3, { seed });
  h.check(!!groundItemById(host.plan(boulder, boulder.duration - 1e-3, { seed }), "boulder-scar") && lastFrame.fills.length > 20, `[${id}] 末帧仍有凹坑残留且实际绘制 (${lastFrame.fills.length} fills)`);

  // ---- eight facings rotate the throw; the impact stays on the fixed capture ------------------
  let launchOk = true;
  let hitFixed = true;
  let headingOk = true;
  const headingSet = new Set();
  const dirHashes = new Set();
  const launchDetails = [];
  let east = null;
  let west = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(boulder, f);
    const facingAnchors = boulder.debug.castAnchors(facingQuery, f);
    if (dist3(facingAnchors.launch, facingQuery("caster", "hand", LOOSE)) > EPS) launchOk = false;
    if (dist3(facingAnchors.hit, q("target", "hit", HIT)) > EPS) hitFixed = false;
    if (facingAnchors.hit.x !== anchors.hit.x || facingAnchors.hit.y !== anchors.hit.y) hitFixed = false;
    const mid = boulder.debug.flightAt(facingAnchors, LOOSE + timeline.fly * 0.5);
    const heading = boulder.debug.screenHeading(host.api.project, facingAnchors, LOOSE + timeline.fly * 0.5);
    headingSet.add(heading.toFixed(4));
    if (!Number.isFinite(heading)) headingOk = false;
    // the throw is over the shoulder: the launch sits on the facing side of the caster's feet
    const feet = facingQuery("caster", "feet", LOOSE);
    if ((facingAnchors.launch.x - feet.x) * f.x + (facingAnchors.launch.y - feet.y) * f.y <= 0) launchOk = false;
    if (!mid) headingOk = false;
    dirHashes.add(effectHash(host, boulder, 0.25, { facing: f }));
    if (direction.id === "e") east = facingAnchors.launch;
    if (direction.id === "w") west = facingAnchors.launch;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(launchOk, `[${id}] 八方向 launch == resolveAnchor(caster,hand,0.06) 且位于该朝向的正前方手部 (1e-9)`);
  h.check(hitFixed, `[${id}] 八方向命中点固定为 target.hit@0.479（不随朝向移动，1e-9）`);
  h.check(!!east && !!west && Math.hypot(east.x - west.x, east.y - west.y) > 8, `[${id}] 东/西朝向发射点相差 ${east && west ? Math.hypot(east.x - west.x, east.y - west.y).toFixed(1) : "?"} 世界单位 >8（弹道随朝向旋转）`);
  h.check(headingOk && headingSet.size >= 6, `[${id}] 八方向投影航向随 facing 旋转（${headingSet.size} 个不同航向）`);
  h.check(dirHashes.size >= 6, `[${id}] 八方向飞行段效果帧方向敏感 (${dirHashes.size} 个不同帧)`);

  // ---- the target staggers away from the blast (fixed direction, built-in staging) -------------
  let staggerOk = true;
  for (const t of [0, HIT - 1e-6, HIT + 0.34, boulder.duration]) {
    const target = boulder.debug.targetMoveAt(t);
    if (!Number.isFinite(target.x) || !Number.isFinite(target.y) || target.z !== 0) staggerOk = false;
  }
  const staggerStart = boulder.debug.targetMoveAt(0);
  const staggerEnd = boulder.debug.targetMoveAt(boulder.duration);
  const staggerLen = Math.hypot(staggerEnd.x - staggerStart.x, staggerEnd.y - staggerStart.y);
  const away = unit({ x: staggerEnd.x - staggerStart.x, y: staggerEnd.y - staggerStart.y });
  h.check(staggerOk, `[${id}] 目标受击位移是地面世界位移（z 恒为 0，无 NaN）`);
  h.check(Math.abs(staggerLen - timeline.stagger) < EPS && dist3(boulder.debug.targetMoveAt(HIT), staggerStart) < EPS, `[${id}] 目标 0.479s 前不动，之后沿弹道方向后退 ${staggerLen.toFixed(2)} 世界单位`);
  h.check(away.x > 0.9, `[${id}] 击退方向沿「施法者->目标」弹道方向 (dx=${away.x.toFixed(2)})`);

  // ---- moving after the throw cannot bend the captured flight ---------------------------------
  const variant = {
    ...boulder,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 1.2 ? 40 * Math.min(1, (t - 1.2) / 0.2) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
      target: { moveAt: boulder.debug.targetMoveAt },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantAnchors = boulder.debug.castAnchors(variantQuery, DEFAULT_FACING);
  const variantEarlyHash = effectHash(host, variant, 0.25);
  const baseEarlyHash = effectHash(host, boulder, 0.25);
  const variantLateFoot = actorFootOfPlan(host.plan(variant, 1.6, { seed }));
  const baseLateFoot = actorFootOfPlan(host.plan(boulder, 1.6, { seed }));
  h.check(
    dist3(variantAnchors.launch, anchors.launch) < EPS && dist3(variantAnchors.hit, anchors.hit) < EPS && variantEarlyHash === baseEarlyHash,
    `[${id}] 后段施法者移动不改变已捕获的发射/命中锚点与飞行帧（固定时刻捕获）`,
  );
  h.check(!!variantLateFoot && !!baseLateFoot && Math.hypot(variantLateFoot.x - baseLateFoot.x, variantLateFoot.y - baseLateFoot.y) > 20, `[${id}] 变体施法者 1.6s 确实移动到别处（位移 ${variantLateFoot && baseLateFoot ? Math.hypot(variantLateFoot.x - baseLateFoot.x, variantLateFoot.y - baseLateFoot.y).toFixed(1) : "?"}px）`);
}

// ---- vine-whip specific acceptance --------------------------------------------------------------
function checkVineWhip(h, host) {
  const id = vineWhip.id;
  const { timeline } = vineWhip.debug;
  const seed = vineWhip.defaultSeed;
  const CRACK = timeline.crack;
  const LASH = timeline.lash;
  h.section(`[${id}] acceptance: floor-burst vine + exact tip crack + retract`);

  // ---- upstream beats --------------------------------------------------------------------------
  const UP = timeline.upstream;
  const upstreamCrack = LASH + UP.lag * UP.segments + (Math.PI - Math.atan(UP.omega * UP.tauS)) / UP.omega;
  h.check(vineWhip.duration === 1.4 && timeline.duration === 1.4, `[${id}] 上游 1.4s 总时长不变`);
  h.check(Math.abs(LASH - 0.36) < 1e-12 && Math.abs(CRACK - upstreamCrack) < 1e-12 && CRACK > LASH + 0.15, `[${id}] LASH=0.36s、CRACK=${CRACK.toFixed(5)}s == 上游 spring 公式解（0.36+ 鞭击）`);
  h.check(vineWhip.debug.phaseAt(-1) === "idle" && vineWhip.debug.phaseAt(0.05) === "burst" && vineWhip.debug.phaseAt(0.2) === "rear" && vineWhip.debug.phaseAt(0.45) === "lash" && vineWhip.debug.phaseAt(CRACK) === "crack" && vineWhip.debug.phaseAt(1.1) === "sink" && vineWhip.debug.phaseAt(1.3) === "residue" && vineWhip.debug.phaseAt(1.4) === "done", `[${id}] 生命周期阶段 burst/rear/lash/crack/recover/sink/residue/done 精确`);

  // ---- the vine is rooted on the floor and bursts up out of it --------------------------------
  const q = resolverFor(vineWhip);
  const cap = vineWhip.debug.capture(q, DEFAULT_FACING);
  const feet = q("caster", "feet", 0);
  h.check(
    Math.abs(cap.root.z) < EPS && Math.abs(cap.root.x - (feet.x + DEFAULT_FACING.x * timeline.rootOffset)) < EPS && Math.abs(cap.root.y - feet.y) < EPS,
    `[${id}] 藤蔓根点 z=0，位于捕获脚点正前方 ${timeline.rootOffset} 世界单位`,
  );
  h.check(dist3(cap.hit, q("target", "hit", CRACK)) < EPS && dist3(cap.targetFeet, q("target", "feet", CRACK)) < EPS, `[${id}] hit == target.hit@CRACK、targetFeet == target.feet@CRACK (1e-9)`);
  const geo = vineWhip.debug.geometryOf(q, DEFAULT_FACING);
  let rootOnFloor = true;
  for (const t of [0, 0.01, 0.06, 0.2, 0.36, 0.45, CRACK, 0.8, 1.1]) {
    const pose = vineWhip.debug.poseAt(t, geo);
    if (Math.abs(pose.points[0].z) > EPS) rootOnFloor = false;
    if (Math.hypot(pose.points[0].x - geo.root.x, pose.points[0].y - geo.root.y) > EPS) rootOnFloor = false;
  }
  h.check(rootOnFloor, `[${id}] 藤蔓起点全程固定在地面根点 (z=0，1e-9)`);
  const early = vineWhip.debug.poseAt(0.05, geo);
  h.check(early.tip.z > 1 && vineWhip.debug.poseAt(0.02, geo).scale < early.scale && early.scale < 1, `[${id}] 0.02→0.05s 藤蔓从地面向上爆出（tip z=${early.tip.z.toFixed(1)}，长度缩放 ${early.scale.toFixed(2)}）`);
  const tipTrajectory = [0.05, 0.12, 0.2, 0.3, 0.36].map((t) => vineWhip.debug.poseAt(t, geo).tip);
  h.check(tipTrajectory.every((tip, i) => i === 0 || tip.z >= -EPS), `[${id}] 蓄力阶段藤蔓始终在地面以上`);

  // ---- the lash wave runs up the chain, and the tip cracks exactly on the captured hit --------
  const lashProgress = vineWhip.debug.lashProgressAt(0.4);
  h.check(lashProgress[0] > 0.9 && lashProgress[timeline.segments - 1] === 0, `[${id}] 0.40s 时波已传到前段（首段 ${lashProgress[0].toFixed(2)}），鞭梢尚未动（末段 0）`);
  h.check(vineWhip.debug.lashProgressAt(CRACK).every((p) => p === 1), `[${id}] CRACK 时刻全部 ${timeline.segments} 段都完成甩击（波走完全长）`);
  const tipAtCrack = vineWhip.debug.poseAt(CRACK, geo).tip;
  h.check(dist3(tipAtCrack, cap.hit) < EPS, `[${id}] CRACK 时刻鞭梢 == 固定捕获 target.hit (1e-9)`);
  const vineShape = vineWhip.debug.vineShapeAt(CRACK, q, DEFAULT_FACING);
  const vineHitCapture = vineWhip.debug.hitCapture(q, DEFAULT_FACING);
  h.check(
    vineShape.points.length === timeline.segments + 1 &&
      Math.abs(vineShape.root.z) < EPS &&
      dist3(vineShape.tip, cap.hit) < EPS &&
      dist3(vineHitCapture.hit, cap.hit) < EPS &&
      dist3(vineHitCapture.root, cap.root) < EPS,
    `[${id}] debug.vineShapeAt/hitCapture 与固定捕获一致（${vineShape.points.length} 段点，根点 z=0，1e-9）`,
  );
  const tipBefore = vineWhip.debug.poseAt(CRACK - 0.02, geo).tip;
  h.check(dist3(tipBefore, cap.hit) > 0.1, `[${id}] 命中前一帧鞭梢仍在扫掠途中（距命中点 ${dist3(tipBefore, cap.hit).toFixed(2)} 世界单位）`);
  const crackItem = itemById(host.plan(vineWhip, CRACK, { seed }), "vine-crack-flash");
  h.check(!!crackItem && !!crackItem.hitWorld && dist3(crackItem.hitWorld, cap.hit) < EPS, `[${id}] 命中帧 crack 项 hitWorld == 固定捕获 target.hit (1e-9)`);
  const tipScreen = host.api.project(cap.hit);
  h.check(whitePixelCount(host.render(vineWhip, CRACK, { seed }), tipScreen, 16) > 15, `[${id}] 命中帧鞭梢白爆像素 ${whitePixelCount(host.render(vineWhip, CRACK, { seed }), tipScreen, 16)} 个 (>15)`);

  // ---- white leading edge + cooling colour streaks in the lash smear --------------------------
  const smearFills = itemFills(host, vineWhip, CRACK, "vine-lash-smear");
  const whiteFills = smearFills ? smearFills.filter((fill) => fill.color === "#ffffff") : [];
  const coolFills = smearFills ? nonColorFills(smearFills, ["#ffffff", "#f4ffd0"]) : [];
  h.check(!!smearFills && whiteFills.length >= 10, `[${id}] 鞭击白色前缘存在（smear 纯白填充 ${whiteFills.length} 个 ≥10）`);
  h.check(!!smearFills && coolFills.length >= 40, `[${id}] 冷却色痕存在（smear 非白绿系填充 ${coolFills.length} 个 ≥40）`);
  h.check(!itemById(host.plan(vineWhip, LASH - 0.02, { seed }), "vine-lash-smear"), `[${id}] LASH 之前还没有鞭击残影（0.36s 起鞭）`);

  // ---- retract into the ground, leaving the torn root hole + sap spots ------------------------
  const tailPlan = host.plan(vineWhip, 1.3, { seed });
  h.check(!itemById(tailPlan, "vine-body"), `[${id}] 1.3s 藤蔓本体已缩回土中（无 vine-body）`);
  const hole = groundItemById(tailPlan, "vine-root-hole");
  const spots = groundItemById(tailPlan, "vine-sap-spots");
  h.check(
    !!hole && !!spots && Math.abs(hole.groundPoint.x - cap.root.x) < EPS && Math.abs(hole.groundPoint.y - cap.root.y) < EPS,
    `[${id}] 缩回后地面残留：破土洞 + 汁斑，groundPoint == 根点 (1e-9)`,
  );
  const lastFrame = host.render(vineWhip, vineWhip.duration - 1e-3, { seed });
  h.check(lastFrame.fills.length > 20, `[${id}] 末帧仍有地面残留实际绘制 (${lastFrame.fills.length} fills)`);
  h.check(vineWhip.debug.poseAt(1.19, geo).scale < 0.1 && vineWhip.debug.poseAt(1.25, geo).scale === 0, `[${id}] 1.19s 缩到 <10%，1.25s 完全收回`);

  // ---- target staged GAP ahead on the facing, shoved KNOCKBACK along it ----------------------
  let stagingOk = true;
  let knockOk = true;
  const stagingDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(vineWhip, f);
    const start = facingQuery("target", "feet", 0);
    const casterStart = facingQuery("caster", "feet", 0);
    const rel = { x: start.x - casterStart.x, y: start.y - casterStart.y };
    const gap = Math.hypot(rel.x, rel.y);
    const cos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    if (Math.abs(gap - timeline.targetGap) > EPS || Math.abs(cos - 1) > EPS || Math.abs(start.z) > EPS) stagingOk = false;
    const end = facingQuery("target", "feet", vineWhip.duration);
    const knock = { x: end.x - start.x, y: end.y - start.y };
    if (Math.abs(knock.x - f.x * timeline.knockback) > EPS || Math.abs(knock.y - f.y * timeline.knockback) > EPS || Math.abs(end.z) > EPS) knockOk = false;
    stagingDetails.push(`${direction.id}:${gap.toFixed(1)}→${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标都站在施法者正前方 facing 方向 ${timeline.targetGap} 世界单位处`);
  h.check(knockOk, `[${id}] 八方向目标整段沿 facing 击退 ${timeline.knockback} 世界单位 (1e-9; ${stagingDetails.join(", ")})`);

  // ---- eight facings: the tip lands on the rotated captured hit ------------------------------
  let tipExactOk = true;
  let lashDirOk = true;
  let dirItemsOk = true;
  const dirHashes = new Set();
  const tipErrors = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(vineWhip, f);
    const facingGeo = vineWhip.debug.geometryOf(facingQuery, f);
    const facingCap = facingGeo.cap;
    const tip = vineWhip.debug.poseAt(CRACK, facingGeo).tip;
    const err = dist3(tip, facingCap.hit);
    tipErrors.push(err.toExponential(1));
    if (err > EPS) tipExactOk = false;
    const horiz = { x: tip.x - facingGeo.root.x, y: tip.y - facingGeo.root.y };
    const hl = Math.hypot(horiz.x, horiz.y) || 1;
    if ((horiz.x * f.x + horiz.y * f.y) / hl < 0.99) lashDirOk = false;
    const plan = host.plan(vineWhip, CRACK, { seed, facing: f });
    const item = itemById(plan, "vine-crack-flash");
    if (!item || !item.hitWorld || dist3(item.hitWorld, facingCap.hit) > EPS) dirItemsOk = false;
    dirHashes.add(effectHash(host, vineWhip, 0.44, { facing: f }));
    if (nonIntegerFills(host.render(vineWhip, CRACK, { seed, facing: f })).length) dirItemsOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(tipExactOk, `[${id}] 八方向鞭梢 CRACK 时刻都精确等于该方向捕获的 target.hit (1e-9; 误差 ${tipErrors.join(", ")})`);
  h.check(lashDirOk, `[${id}] 八方向鞭击的水平方向都沿 facing 指向目标 (cos>0.99)`);
  h.check(dirItemsOk, `[${id}] 八方向命中帧 crack 项 hitWorld 均等于该方向固定捕获且像素为整数`);
  h.check(dirHashes.size >= 6, `[${id}] 八方向鞭击段效果帧方向敏感 (${dirHashes.size} 个不同帧)`);

  // ---- fixed-capture invariance: a target that keeps moving after the crack cannot move the tip
  const variant = {
    ...vineWhip,
    scene: {
      target: {
        moveAt(t, context) {
          const base = vineWhip.debug.targetMoveAt(t, context);
          const extra = t > 1.1 ? 30 * Math.min(1, (t - 1.1) / 0.2) : 0;
          return { x: base.x + extra, y: base.y, z: base.z };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantGeo = vineWhip.debug.geometryOf(variantQuery, DEFAULT_FACING);
  h.check(
    dist3(variantGeo.cap.hit, cap.hit) < EPS && dist3(variantGeo.cap.targetFeet, cap.targetFeet) < EPS,
    `[${id}] 后段目标移动不改变 CRACK 时刻捕获的命中点 (1e-9)`,
  );
  const variantLate = actorFootOfPlan(host.plan(variant, 1.3, { seed }), "target");
  const baseLate = actorFootOfPlan(host.plan(vineWhip, 1.3, { seed }), "target");
  h.check(!!variantLate && !!baseLate && Math.hypot(variantLate.x - baseLate.x, variantLate.y - baseLate.y) > 20, `[${id}] 变体目标 1.3s 确实移动到别处（证明固定捕获有效）`);
}

// ---- real target pixels vs the hit anchor (scene facing vs sprite facing separation) ------------
function checkTargetPixelAlignment(h, host, sample, hitT, label) {
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let east = null;
  let snapshotOk = true;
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
    // characterPixels snapshot must be in the same frame position as the drawn sprite / hit anchor.
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: (() => {
        const caster = resolveSceneAnchor("caster", "feet", hitT, { facing, registry });
        const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
        const len = Math.hypot(dir.x, dir.y) || 1;
        return { x: dir.x / len, y: dir.y / len };
      })(),
      sceneFacing: facing,
      time: hitT,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 1.5, `[${sample.id}] ${label}: 八方向真实目标胸口像素与 resolveAnchor(target,hit,${hitT.toFixed(4)}s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px）`);
  h.check(snapshotOk, `[${sample.id}] ${label}: 八方向 characterPixels 像素快照与同一帧命中挂点一致（≤2.5px）`);
  h.check(!!east && east.best <= 1.5, `[${sample.id}] ${label}: 复跑朝东命中拍目标胸口像素距挂点 ${east ? east.best.toFixed(2) : "∞"}px`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of SAMPLES) await checkGeneric(h, host, sample);
  checkBoulder(h, host);
  checkVineWhip(h, host);
  checkTargetPixelAlignment(h, host, boulder, boulder.debug.timeline.hitT, "命中拍");
  checkTargetPixelAlignment(h, host, vineWhip, vineWhip.debug.timeline.crack, "鞭梢抽中拍");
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