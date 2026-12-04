// GROW-C / G4-C acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-c.test.mjs
//
// Covers the three G4 samples of this part through the *real* gallery scene host (work/oblique/scene):
//   * pistol-shots  (pixelfx moves/pistol-shots):  three aimed shots on the upstream 0.14/0.42/0.70 s beats, each
//     one captured independently at its own fire time (caster hand) and hit time (target chest, +0.12 s), each with
//     its own muzzle flash / tracer / hit spark / casing; the tracer stays inside the two captured anchors, the
//     eight facings rotate the fired-from hand, and a caster that starts walking after a shot cannot bend a tracer
//     already in the air;
//   * rocket-launcher (pixelfx moves/rocket-launcher): fire at 0.6 s, flight 0.56 s (upward world-z arc, smoke
//     shed at fixed times), impact at 1.16 s; the caster really slides 6 world units along -facing with
//     `scene.caster.moveAt`, the blast is centred exactly on target.hit@1.16 and the scorch on target.feet@1.16,
//     debris falls back to the floor and the tail is still alive one millisecond before the end;
//   * meteor (pixelfx fire/meteor): a comet from the upper-left high z that lands exactly on target.hit@0.62, a
//     white flash, a fireball, rocks/brands with real gravity + a floor bounce, radial cracks and a cooling crater
//     anchored to target.feet@0.62 (ground layer), with the eight facings rotating the debris fan and the cracks.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, 8 directions,
// integer pixels, one-shot tail, reference player, performance) and the real-character-pixels vs hit-anchor check.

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
import * as pistol from "../fx/pistol-shots.mjs";
import * as rocket from "../fx/rocket-launcher.mjs";
import * as meteor from "../fx/meteor.mjs";

export const title = "GROW-C G4-C: pistol-shots (three fixed-time shots) + rocket-launcher (recoil + rocket + blast) + meteor (high-z fall + crater)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const TARGET_BASE = Object.freeze({ x: 82, y: -30 });

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const lerpN = (a, b, t) => a + (b - a) * t;

/** The fixed world anchor from a plan snapshot: resolveAnchor as the scene host evaluated it for that plan. */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
/** Paint the "white flash" signature: opaque pure-white design pixels inside a screen-space disc. */
function whitePixelCount(frame, center, radius, minAlpha = 0.5) {
  const map = paintMap(frame.fills);
  let count = 0;
  const cx = Math.round(center.x);
  const cy = Math.round(center.y);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${cx + dx},${cy + dy}`);
      if (entry && entry.color === "#ffffff" && (entry.alpha ?? 1) > minAlpha) count += 1;
    }
  }
  return count;
}
/** Number of fills the host draws for the effect alone: a frame at `duration` is the bare background. */
function backgroundFills(host, sample) {
  return host.render(sample, sample.duration, { seed: sample.defaultSeed }).fills.length;
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) -------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === false, `[${id}] loop 标记是布尔且本条为一次性 (loop=false)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 8, `[${id}] keyframes 4–8 个 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug 遥测钩子`);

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
    const again = lastCompositedImage(canvas);
    h.check(first === (again ? hashBuffer(again.data) : 0), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }

  // performance: frameAt + host render well under 40ms in Node at 320x180
  const started = nowMs();
  const times = sampleTimes(sample.duration, 8);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- real target pixels vs the fixed-time hit anchor (eight directions) --------------------------
function checkTargetPixelAlignment(h, host, sample, hitT, label) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  let missingChest = 0;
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
    if (!Number.isFinite(best)) {
      best = 999;
      missingChest += 1;
    }
    if (best > worst) {
      worst = best;
      worstDir = direction.id;
    }
    const snapshot = recordCharacterPixels({ actorId: "target", facing: { x: 1, y: 0 }, sceneFacing: facing, time: hitT, registry });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel || Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 2.5, `[${id}] ${label}：八方向真实目标胸口像素 vs resolveAnchor(target,hit,${hitT}s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤2.5px）`);
  h.check(snapshotOk, `[${id}] ${label}：characterPixels 胸口快照与同一帧命中挂点一致（≤2.5px）`);
  h.check(missingChest === 0, `[${id}] ${label}：八方向命中帧都能找到 target.chest 真实像素 (${8 - missingChest}/8)`);
}

// ---- pistol-shots: three independent fixed-time shots -------------------------------------------
function checkPistol(h, host) {
  const id = pistol.id;
  const { timeline } = pistol.debug;
  const seed = pistol.defaultSeed;
  h.section(`[${id}] acceptance: three aimed shots, per-shot fixed-time capture`);

  h.check(pistol.duration === 2.6 && pistol.loop === false, `[${id}] 上游 2.6s 一次性时长保留`);
  h.check(
    timeline.shots.length === 3 && Math.abs(timeline.shots[0] - 0.14) < EPS && Math.abs(timeline.shots[1] - 0.42) < EPS && Math.abs(timeline.shots[2] - 0.7) < EPS,
    `[${id}] 三发出手时刻 0.14 / 0.42 / 0.70s（上游）`,
  );
  h.check(timeline.fly === 0.12, `[${id}] 每发飞行 0.12s（上游 FLY）`);
  const hitTimes = timeline.hitTimes.map((t) => Number(t.toFixed(6)));
  h.check(hitTimes.length === 3 && hitTimes[0] === 0.26 && hitTimes[1] === 0.54 && hitTimes[2] === 0.82, `[${id}] 三发命中时刻严格为 0.26 / 0.54 / 0.82s（shot+FLY）`);

  const query = resolverFor(pistol);
  const anchors = pistol.debug.shotAnchors(query);
  h.check(anchors.length === 3, `[${id}] 每发独立捕获（${anchors.length} 组 launch/hit/feet）`);
  let anchorsExact = anchors.length === 3;
  for (const shot of anchors) {
    if (Math.abs(shot.hitT - (shot.shotT + timeline.fly)) > EPS) anchorsExact = false;
    if (dist3(shot.launch, query("caster", "hand", shot.shotT)) > EPS) anchorsExact = false;
    if (dist3(shot.hit, query("target", "hit", shot.hitT)) > EPS) anchorsExact = false;
    if (dist3(shot.feet, query("target", "feet", shot.hitT)) > EPS) anchorsExact = false;
  }
  h.check(anchorsExact, `[${id}] 每发 launch==caster.hand@shot、hit/feet==target.hit|feet@shot+0.12 (1e-9)`);

  // exact hit beats: the hit item exists at hitT (with the captured world point) and not one frame early
  let beatOk = true;
  let preciseOk = true;
  for (const shot of anchors) {
    const plan = host.plan(pistol, shot.hitT, { seed });
    const item = itemById(plan, `pistol-hit-${shot.i}`);
    if (!item || !item.hitWorld || dist3(item.hitWorld, query("target", "hit", shot.hitT)) > EPS) beatOk = false;
    if (item && item.layer !== "world") beatOk = false;
    const before = host.plan(pistol, shot.hitT - 0.005, { seed });
    if (itemById(before, `pistol-hit-${shot.i}`)) preciseOk = false;
    const muzzlePlan = host.plan(pistol, shot.shotT + 0.01, { seed });
    const muzzle = itemById(muzzlePlan, `pistol-muzzle-${shot.i}`);
    if (!muzzle || !muzzle.launchWorld || dist3(muzzle.launchWorld, query("caster", "hand", shot.shotT)) > EPS) beatOk = false;
  }
  h.check(beatOk, `[${id}] 三发枪口/命中项在各自固定时刻出现且锚点==resolveAnchor (1e-9)`);
  h.check(preciseOk, `[${id}] 命中拍精确：命中前 5ms 不存在该发命中火花`);

  // the tracer is always strictly inside the two captured anchors; outside the flight window there is no tracer
  let tracerOk = true;
  let tracerSamples = 0;
  for (const shot of anchors) {
    for (const p of [0.15, 0.5, 0.85]) {
      const t = shot.shotT + p * timeline.fly;
      const flight = pistol.debug.flightAt(shot, t);
      const range = pistol.debug.tracerRange(shot, t);
      if (!flight || !range) {
        tracerOk = false;
        continue;
      }
      const expectedX = shot.launch.x + (shot.hit.x - shot.launch.x) * p;
      const expectedY = shot.launch.y + (shot.hit.y - shot.launch.y) * p;
      if (Math.abs(flight.world.x - expectedX) > EPS || Math.abs(flight.world.y - expectedY) > EPS || Math.abs(flight.p - p) > EPS) tracerOk = false;
      const dx = shot.hit.x - shot.launch.x;
      const dy = shot.hit.y - shot.launch.y;
      const u = ((range.head.world.x - shot.launch.x) * dx + (range.head.world.y - shot.launch.y) * dy) / (dx * dx + dy * dy);
      const uTail = ((range.tail.world.x - shot.launch.x) * dx + (range.tail.world.y - shot.launch.y) * dy) / (dx * dx + dy * dy);
      if (!(u >= -EPS && u <= 1 + EPS && uTail >= -EPS && uTail <= u + EPS)) tracerOk = false;
      tracerSamples += 1;
    }
    if (pistol.debug.flightAt(shot, shot.hitT) !== null) tracerOk = false;
    if (pistol.debug.flightAt(shot, shot.shotT - 0.001) !== null) tracerOk = false;
  }
  h.check(tracerOk, `[${id}] 三发曳光全段位于两个捕获锚点之间（head/tail 参数 ∈ [0,1]；${tracerSamples} 个采样点；飞行窗外无曳光）`);

  // multi-shot coexistence: every shot is its own item, ordered by shot, ids unique
  const at = 0.86;
  const multiPlan = host.plan(pistol, at, { seed });
  const hitIds = multiPlan.items.all.filter((item) => /^pistol-hit-\d$/.test(String(item.id))).map((item) => item.id);
  h.check(hitIds.join(",") === "pistol-hit-1,pistol-hit-2", `[${id}] 0.86s 两发命中火花同时存在且按发次有序 (${hitIds.join(",")})`);
  const casingIds = multiPlan.items.all.filter((item) => String(item.id).startsWith("pistol-casing-")).map((item) => item.id);
  h.check(casingIds.join(",") === "pistol-casing-0,pistol-casing-1,pistol-casing-2", `[${id}] 三发弹壳各自独立 item 且按发次有序 (${casingIds.join(",")})`);
  const midPlan = host.plan(pistol, 0.55, { seed });
  const earlyHits = midPlan.items.all.filter((item) => /^pistol-hit-\d$/.test(String(item.id))).map((item) => item.id);
  h.check(earlyHits.join(",") === "pistol-hit-0,pistol-hit-1", `[${id}] 0.55s 第 1/2 发命中项共存且顺序 0→1 (${earlyHits.join(",")})`);
  const allIds = multiPlan.items.all.map((item) => item.id);
  h.check(new Set(allIds).size === allIds.length, `[${id}] 同帧 item id 唯一（每发独立 item）(${allIds.length} 项)`);
  const firstFlight = host.plan(pistol, 0.18, { seed });
  h.check(firstFlight.items.all.every((item) => !String(item.id).startsWith("pistol-hit-")), `[${id}] 第一发飞行中（0.18s）没有任何命中火花`);

  // the target staggers once per shot; the fixed hit anchors are captured before each stagger starts
  h.check(dist3(pistol.debug.targetMoveAt(0), TARGET_BASE) < EPS, `[${id}] 0s 目标仍在基准站点`);
  const firstNudge = pistol.debug.targetMoveAt(0.32);
  const nudge = Math.hypot(firstNudge.x - TARGET_BASE.x, firstNudge.y - TARGET_BASE.y);
  h.check(nudge > 0.5, `[${id}] 第一发命中后目标后仰 ${nudge.toFixed(2)} 世界单位`);
  h.check(dist3(pistol.debug.targetMoveAt(0.25), TARGET_BASE) < EPS, `[${id}] 命中前目标不移动（固定时刻捕获的 target.hit 不被后仰污染）`);
  const hostFeet = planAnchor(host.plan(pistol, 0.5, { seed }), "target", "feet");
  h.check(!!hostFeet && dist3(hostFeet, pistol.debug.targetMoveAt(0.5)) < EPS, `[${id}] 宿主 scene.target.moveAt 与 debug 后仰函数逐点一致`);

  // eight facings: the launch hand rotates with facing, the target hit stays fixed, the mid path is exact
  let dirOk = true;
  let eastLaunch = null;
  let westLaunch = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(pistol, f);
    const facingAnchors = pistol.debug.shotAnchors(facingQuery);
    for (let i = 0; i < 3; i += 1) {
      if (dist3(facingAnchors[i].launch, facingQuery("caster", "hand", facingAnchors[i].shotT)) > EPS) dirOk = false;
      if (dist3(facingAnchors[i].hit, query("target", "hit", facingAnchors[i].hitT)) > EPS) dirOk = false;
    }
    const first = facingAnchors[0];
    const flight = pistol.debug.flightAt(first, first.shotT + timeline.fly * 0.5);
    const expected = {
      x: first.launch.x + (first.hit.x - first.launch.x) * 0.5,
      y: first.launch.y + (first.hit.y - first.launch.y) * 0.5,
    };
    if (!flight || Math.abs(flight.world.x - expected.x) > EPS || Math.abs(flight.world.y - expected.y) > EPS) dirOk = false;
    if (direction.id === "e") eastLaunch = first.launch;
    if (direction.id === "w") westLaunch = first.launch;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirOk, `[${id}] 八方向弹道锚点随 facing 旋转：launch==hand@shot、命中点不变、飞行中点严格在锚点连线上 (1e-9)`);
  h.check(!!eastLaunch && !!westLaunch && Math.hypot(eastLaunch.x - westLaunch.x, eastLaunch.y - westLaunch.y) > 8, `[${id}] 东/西朝向发射点相差 ${eastLaunch && westLaunch ? Math.hypot(eastLaunch.x - westLaunch.x, eastLaunch.y - westLaunch.y).toFixed(1) : "?"} 世界单位 >8（弹道确实随朝向旋转）`);

  // moving-caster invariance: shoot first, walk later -> the earlier captured tracer geometry must not move
  const variant = {
    ...pistol,
    scene: {
      ...pistol.scene,
      caster: {
        moveAt(t) {
          const extra = t > 0.3 ? 40 * Math.min(1, (t - 0.3) / 0.1) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantAnchors = pistol.debug.shotAnchors(variantQuery);
  const earlyFrozen = dist3(variantAnchors[0].launch, anchors[0].launch) < EPS && dist3(variantAnchors[0].hit, anchors[0].hit) < EPS;
  const laterMoved = dist3(variantAnchors[1].launch, anchors[1].launch) > 10;
  const baselineTracer = itemById(host.plan(pistol, 0.2, { seed }), "pistol-tracer-0");
  const variantTracer = itemById(host.plan(variant, 0.2, { seed }), "pistol-tracer-0");
  const tracerFrozen =
    !!baselineTracer &&
    !!variantTracer &&
    Math.abs(baselineTracer.groundPoint.x - variantTracer.groundPoint.x) < EPS &&
    Math.abs(baselineTracer.groundPoint.y - variantTracer.groundPoint.y) < EPS;
  h.check(earlyFrozen && laterMoved, `[${id}] 发射后施法者走动：第 1 发锚点冻结不变（后续发次确实随新位置改变，变体有效）`);
  h.check(tracerFrozen, `[${id}] 跳帧到 0.2s：已发射曳光世界点与基线逐点相等（不随后段施法者位置弯折）`);

  // pixel alignment of the hit spark with the real target chest pixels
  checkTargetPixelAlignment(h, host, pistol, 0.26, "第一发命中");

  // the spent casings keep the very last frame alive (the upstream settle tail is preserved)
  const bg = backgroundFills(host, pistol);
  const tail = host.render(pistol, pistol.duration - 1e-3, { seed });
  h.check(tail.fills.length > bg + 3, `[${id}] duration-1e-3 仍有可见弹壳/残烟（${tail.fills.length} vs 纯背景 ${bg} fills）`);
}

// ---- rocket-launcher: fire / flight / impact ----------------------------------------------------
function checkRocket(h, host) {
  const id = rocket.id;
  const { timeline } = rocket.debug;
  const seed = rocket.defaultSeed;
  h.section(`[${id}] acceptance: recoil fire + arced rocket + fixed-time big blast`);

  h.check(timeline.fireT === 0.6 && Math.abs(timeline.hitT - 1.16) < EPS && Math.abs(timeline.fly - 0.56) < EPS, `[${id}] 上游节拍保留：发射 0.6s / 飞行 0.56s / 命中 1.16s`);
  h.check(rocket.duration === 3.2 && rocket.loop === false, `[${id}] 压缩后一次性 3.2s`);
  h.check(timeline.duration === 6.56 || /6\.56/.test(rocket.description), `[${id}] description 注明压缩尾段（上游 6.56s）`);

  const query = resolverFor(rocket);
  const HIT = rocket.debug.timeline.hitT; // 1.16 (the exact captured impact beat)
  const anchors = rocket.debug.castAnchors(query);
  h.check(dist3(anchors.launch, query("caster", "hand", 0.6)) < EPS, `[${id}] 发射点 == resolveAnchor(caster,hand,0.6s) (1e-9)`);
  h.check(dist3(anchors.hit, query("target", "hit", HIT)) < EPS, `[${id}] 命中点 == resolveAnchor(target,hit,1.16s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", HIT)) < EPS, `[${id}] 焦痕/冲击环中心 == resolveAnchor(target,feet,1.16s) (1e-9)`);

  const muzzlePlan = host.plan(rocket, 0.61, { seed });
  const muzzle = itemById(muzzlePlan, "rocket-muzzle");
  h.check(!!muzzle && !!muzzle.launchWorld && dist3(muzzle.launchWorld, anchors.launch) < EPS, `[${id}] 发射帧枪口项 launchWorld == caster.hand@0.6s`);
  const hitPlan = host.plan(rocket, HIT, { seed });
  const blastItem = itemById(hitPlan, "rocket-blast");
  h.check(!!blastItem && !!blastItem.hitWorld && dist3(blastItem.hitWorld, anchors.hit) < EPS, `[${id}] 命中帧爆炸项 hitWorld == target.hit@1.16s`);
  const scorchEntry = host.plan(rocket, 1.5, { seed }).ground.find((entry) => entry.id === "rocket-scorch");
  const scorchRaw = itemById(host.plan(rocket, 1.5, { seed }), "rocket-scorch");
  h.check(
    !!scorchEntry &&
      !!scorchRaw &&
      scorchRaw.layer === "ground" &&
      Math.abs(scorchEntry.groundPoint.x - anchors.targetFeet.x) < EPS &&
      Math.abs(scorchEntry.groundPoint.y - anchors.targetFeet.y) < EPS,
    `[${id}] 焦痕是 ground 层且 groundPoint == target.feet@1.16s (1e-9)`,
  );

  // the flight really arcs upward and returns to the captured impact point
  const startFlight = rocket.debug.flightAt(anchors, 0.6);
  const midFlight = rocket.debug.flightAt(anchors, 0.6 + (HIT - 0.6) * 0.5);
  const endFlight = rocket.debug.flightAt(anchors, HIT);
  const straightMidZ = (anchors.launch.z + anchors.hit.z) * 0.5;
  const arcAdded = midFlight ? midFlight.world.z - straightMidZ : -999;
  h.check(
    !!startFlight && !!endFlight && Math.abs(startFlight.world.z - anchors.launch.z) < EPS && Math.abs(endFlight.world.z - anchors.hit.z) < 1e-6 && Math.abs(endFlight.world.x - anchors.hit.x) < EPS,
    `[${id}] 飞行两端 z/x 回到捕获锚点（1.16s 命中点不被弧线带偏）`,
  );
  h.check(arcAdded > timeline.arc * 0.9, `[${id}] 飞行中段 z 有上弧：比直连线高 ${arcAdded.toFixed(1)} 世界单位（弧顶 ${timeline.arc}）`);
  const arcValues = [0.7, 0.8, 0.9, 1.0, 1.1].map((t) => rocket.debug.arcAt(anchors, t));
  h.check(arcValues.every((value) => value > 0) && Math.max(...arcValues) >= timeline.arc - 0.6, `[${id}] 弧线各采样点 >0 且峰值≈${timeline.arc}（${arcValues.map((v) => v.toFixed(1)).join(",")}）`);
  h.check(rocket.debug.flightAt(anchors, 0.59) === null && rocket.debug.flightAt(anchors, 1.17) === null, `[${id}] 飞行窗口外（0.59/1.17s）没有火箭`);

  // the smoke trail is frozen at its emission times
  const earlyTrail = rocket.debug.trailAt(0.9, anchors, seed, DEFAULT_FACING);
  const lateTrail = rocket.debug.trailAt(1.1, anchors, seed, DEFAULT_FACING);
  let trailFrozen = earlyTrail.length >= 5 && lateTrail.length > earlyTrail.length;
  for (const point of earlyTrail) {
    const twin = lateTrail.find((entry) => entry.i === point.i);
    if (!twin || dist3(twin.world, point.world) > EPS) trailFrozen = false;
  }
  h.check(trailFrozen, `[${id}] 烟迹按固定发射时刻冻结：0.9s 的 ${earlyTrail.length} 个烟点在 1.1s 帧逐点相等（1e-9）`);
  const seekA = host.render(rocket, 0.72, { seed }).hash;
  host.render(rocket, 1.6, { seed });
  const seekB = host.render(rocket, 0.72, { seed }).hash;
  h.check(seekA === seekB, `[${id}] 乱序跳帧：飞行段尾迹帧可复现（跳帧不改变烟迹空间位置）`);

  // impact: flash/rings/blast at the hit, smoke column + debris after the hit
  const impactPx = host.api.project(anchors.hit);
  const hitFrame = host.render(rocket, HIT, { seed });
  const beforeFrame = host.render(rocket, HIT - 0.005, { seed });
  const whiteHit = whitePixelCount(hitFrame, impactPx, 12);
  const whiteBefore = whitePixelCount(beforeFrame, impactPx, 12);
  h.check(whiteHit > 25 && whiteHit > whiteBefore + 20, `[${id}] 1.16s 命中白闪：半径 12px 内纯白 ${whiteHit} px（命中前 ${whiteBefore} px）`);
  h.check(!itemById(host.plan(rocket, HIT - 0.01, { seed }), "rocket-blast"), `[${id}] 命中前一帧没有爆炸项（命中拍精确）`);
  const aftermath = host.plan(rocket, 1.2, { seed });
  const presentIds = ["rocket-blast", "rocket-smoke", "rocket-embers"].filter((itemId) => itemById(aftermath, itemId));
  const rockItems = aftermath.items.all.filter((item) => String(item.id).startsWith("rocket-rock-"));
  h.check(presentIds.length === 3 && rockItems.length >= 10, `[${id}] 1.2s 命中后存在爆炸/烟柱/余烬与 ${rockItems.length} 个碎片 item`);
  const lateSmoke = host.plan(rocket, 2.0, { seed });
  h.check(!!itemById(lateSmoke, "rocket-smoke"), `[${id}] 2.0s 烟柱仍在上升`);

  // debris physics: z >= 0, up then down, lands back on the floor
  const rocks = rocket.debug.rocksOf(query, DEFAULT_FACING, seed);
  let debrisOk = rocks.length >= 10;
  let peakZ = 0;
  for (const rock of rocks) {
    peakZ = Math.max(peakZ, rock.peakZ);
    for (let k = 0; k <= 40; k += 1) {
      const t = rock.spawnT + ((rock.landT - rock.spawnT + 0.3) * k) / 40;
      if (rock.zAt(t) < -1e-9) debrisOk = false;
    }
    if (Math.abs(rock.zAt(rock.landT + 0.3)) > EPS) debrisOk = false;
  }
  h.check(debrisOk && peakZ > 10, `[${id}] ${rocks.length} 块碎石真实弹道：z≥0、落地后归零（峰值 ${peakZ.toFixed(1)} 世界单位）`);
  const brands = rocket.debug.brandsOf(query, DEFAULT_FACING, seed);
  h.check(brands.length >= 5 && brands.every((brand) => brand.landT > brand.spawnT + 0.1), `[${id}] ${brands.length} 片燃烧木片被抛出后落回地面`);

  // one millisecond before the end the scorch/embers are still painting pixels
  const bg = backgroundFills(host, rocket);
  const tail = host.render(rocket, rocket.duration - 1e-3, { seed });
  h.check(tail.fills.length > bg + 8, `[${id}] duration-1e-3 仍有可见余波（${tail.fills.length} vs 纯背景 ${bg} fills）`);
  const tailScorch = itemById(host.plan(rocket, rocket.duration - 1e-3, { seed }), "rocket-scorch");
  h.check(!!tailScorch, `[${id}] duration-1e-3 焦痕 item 仍在（结束才清空）`);

  // caster recoil: the fire instant keeps the pre-kick pose, then the body slides 6 units along -facing
  const base = { x: -70, y: 34, z: 0 };
  h.check(dist3(rocket.debug.casterMoveAt(0.6), base) < EPS, `[${id}] 0.6s 发射瞬间施法者仍在起点（发射点不被后坐污染）`);
  let recoilOk = true;
  const recoilDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const kicked = rocket.debug.casterMoveAt(1.0, { facing: f });
    const expected = { x: base.x - f.x * timeline.recoil, y: base.y - f.y * timeline.recoil, z: 0 };
    if (dist3(kicked, expected) > EPS) recoilOk = false;
    const hostFeet = planAnchor(host.plan(rocket, 1.0, { seed, facing: f }), "caster", "feet");
    if (!hostFeet || dist3(hostFeet, kicked) > EPS) recoilOk = false;
    if (dist3(rocket.debug.casterMoveAt(3.1, { facing: f }), base) > 1e-6) recoilOk = false;
    recoilDetails.push(`${direction.id}:${(kicked.x - base.x).toFixed(1)}`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(recoilOk, `[${id}] 八方向后坐位移 == -facing×${timeline.recoil} 世界单位且 3.1s 归位（宿主 moveAt 同步；${recoilDetails.join(",")}）`);

  // eight facings: launch and impact anchors are exactly the fixed-time anchors of that facing
  let dirOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(rocket, f);
    const facingAnchors = rocket.debug.castAnchors(facingQuery);
    if (dist3(facingAnchors.launch, facingQuery("caster", "hand", 0.6)) > EPS) dirOk = false;
    if (dist3(facingAnchors.hit, facingQuery("target", "hit", HIT)) > EPS) dirOk = false;
    if (dist3(facingAnchors.targetFeet, facingQuery("target", "feet", HIT)) > EPS) dirOk = false;
    const plan = host.plan(rocket, HIT, { seed, facing: f });
    const item = itemById(plan, "rocket-blast");
    if (!item || !item.hitWorld || dist3(item.hitWorld, facingQuery("target", "hit", HIT)) > EPS) dirOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirOk, `[${id}] 八方向发射/命中/焦痕锚点全部等于该方向固定时刻挂点 (1e-9)`);

  checkTargetPixelAlignment(h, host, rocket, HIT, "火箭命中");
}

// ---- meteor: high-z fall + crater ---------------------------------------------------------------
function checkMeteor(h, host) {
  const id = meteor.id;
  const { timeline } = meteor.debug;
  const seed = meteor.defaultSeed;
  h.section(`[${id}] acceptance: high-z fire meteor fall + crater`);

  h.check(meteor.duration === 3.4 && meteor.loop === false, `[${id}] 压缩后一次性 3.4s`);
  h.check(timeline.hitT === 0.62, `[${id}] 上游命中节拍 0.62s 保留`);
  h.check(/5\.0/.test(meteor.description) && /3\.4/.test(meteor.description), `[${id}] description 注明压缩尾段（上游 5.0s → 3.4s）`);

  const query = resolverFor(meteor);
  const anchors = meteor.debug.impactAnchors(query);
  h.check(dist3(anchors.impact, query("target", "hit", 0.62)) < EPS, `[${id}] 0.62s 命中中心 == resolveAnchor(target,hit,0.62s) (1e-9)`);
  h.check(dist3(anchors.feet, query("target", "feet", 0.62)) < EPS, `[${id}] 陨坑/焦痕中心 == resolveAnchor(target,feet,0.62s) (1e-9)`);
  h.check(
    Math.abs(anchors.start.x - (anchors.impact.x + timeline.startOffset.x)) < EPS &&
      Math.abs(anchors.start.y - (anchors.impact.y + timeline.startOffset.y)) < EPS &&
      Math.abs(anchors.start.z - (anchors.impact.z + timeline.fallZ)) < EPS,
    `[${id}] 流星起点 = 命中点左上 ${-timeline.startOffset.x}/${-timeline.startOffset.y} + z ${timeline.fallZ}（世界左上方高处）`,
  );

  // the descent is an exact world lerp towards the captured impact point, z strictly decreasing
  let fallOk = true;
  let previousZ = Infinity;
  const fallSamples = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.61];
  for (const t of fallSamples) {
    const fall = meteor.debug.fallAt(anchors, t);
    const u = meteor.debug.fallProgress(t);
    if (!(fall.world.z < previousZ + EPS)) fallOk = false;
    previousZ = fall.world.z;
    if (Math.abs(fall.world.x - lerpN(anchors.start.x, anchors.impact.x, u)) > EPS) fallOk = false;
    if (Math.abs(fall.world.y - lerpN(anchors.start.y, anchors.impact.y, u)) > EPS) fallOk = false;
    if (Math.abs(fall.world.z - lerpN(anchors.start.z, anchors.impact.z, u)) > EPS) fallOk = false;
  }
  h.check(fallOk, `[${id}] 0.62s 前坠落轨迹：z 单调递减且位置严格沿世界插值走向 target.hit (1e-9)`);
  const endFall = meteor.debug.fallAt(anchors, 0.62);
  h.check(Math.abs(endFall.world.z - anchors.impact.z) < EPS && Math.abs(endFall.world.x - anchors.impact.x) < EPS, `[${id}] 0.62s 坠落终点 == 捕获命中点`);

  // the impact beat is sharp: comet only before, flash/crater from the beat on
  const before = host.plan(meteor, 0.615, { seed });
  h.check(!!itemById(before, "meteor-comet") && !itemById(before, "meteor-flash") && !itemById(before, "meteor-crater"), `[${id}] 命中前有坠落项、没有白闪/陨坑（命中拍精确）`);
  const hitPlan = host.plan(meteor, 0.62, { seed });
  h.check(!!itemById(hitPlan, "meteor-flash") && !itemById(hitPlan, "meteor-comet"), `[${id}] 0.62s 命中帧：白闪出现、流星消失`);
  const impactPx = host.api.project(anchors.impact);
  const hitFrame = host.render(meteor, 0.62, { seed });
  const beforeFrame = host.render(meteor, 0.6, { seed });
  const whiteHit = whitePixelCount(hitFrame, impactPx, 14);
  const whiteBefore = whitePixelCount(beforeFrame, impactPx, 14);
  h.check(whiteHit > 40 && whiteHit > whiteBefore + 25, `[${id}] 0.62s 命中白闪：半径 14px 内纯白 ${whiteHit} px（命中前 ${whiteBefore} px）`);

  // the crater is a ground item anchored to the captured feet point and keeps cooling
  const craterPlan = host.plan(meteor, 0.9, { seed });
  const craterEntry = craterPlan.ground.find((entry) => entry.id === "meteor-crater");
  const craterRaw = itemById(craterPlan, "meteor-crater");
  h.check(
    !!craterEntry &&
      !!craterRaw &&
      craterRaw.layer === "ground" &&
      Math.abs(craterEntry.groundPoint.x - anchors.feet.x) < EPS &&
      Math.abs(craterEntry.groundPoint.y - anchors.feet.y) < EPS,
    `[${id}] 地面焦痕/陨坑是 ground 层且 groundPoint == target.feet@0.62s (1e-9)`,
  );
  const cracksEntry = craterPlan.ground.find((entry) => entry.id === "meteor-cracks");
  h.check(!!cracksEntry && Math.abs(cracksEntry.groundPoint.x - anchors.feet.x) < EPS, `[${id}] 地面裂纹也在 ground 层且对齐 target.feet@0.62s`);
  const craterHot = meteor.debug.craterState(0.75);
  const craterCold = meteor.debug.craterState(3.0);
  h.check(craterHot.heat > 0.9 && craterCold.heat < 0.12 && craterHot.radius >= 29, `[${id}] 陨坑从白热冷却：0.75s heat=${craterHot.heat.toFixed(2)} → 3.0s heat=${craterCold.heat.toFixed(2)}（半径 ${craterHot.radius.toFixed(0)}）`);
  h.check(itemById(host.plan(meteor, 2.2, { seed }), "meteor-crater") && meteor.debug.craterState(2.2).fade > 0.05, `[${id}] 2.2s 陨坑仍在冷却发光（fade=${meteor.debug.craterState(2.2).fade.toFixed(2)}）`);

  // debris: real gravity, first up then down, a floor bounce, never below the floor
  const rocks = meteor.debug.rocksOf(query, DEFAULT_FACING, seed);
  let debrisOk = rocks.length >= 12;
  let peakZ = 0;
  for (const rock of rocks.slice(0, 12)) {
    peakZ = Math.max(peakZ, rock.peakZ);
    if (!(rock.zAt(rock.spawnT + 0.06) > rock.zAt(rock.spawnT + 0.005))) debrisOk = false;
    const bounceMid = (rock.firstTouchT + rock.landT) * 0.5;
    if (!(rock.zAt(bounceMid) > 0.5)) debrisOk = false;
    if (Math.abs(rock.zAt(rock.landT + 0.3)) > EPS) debrisOk = false;
    for (let k = 0; k <= 50; k += 1) {
      const t = rock.spawnT + ((rock.landT - rock.spawnT + 0.4) * k) / 50;
      if (rock.zAt(t) < -1e-9) debrisOk = false;
    }
  }
  h.check(debrisOk && peakZ > 10, `[${id}] 石块先升后落、接地反弹且 z≥0（峰值 ${peakZ.toFixed(1)} 世界单位，${rocks.length} 块）`);
  const brands = meteor.debug.brandsOf(query, DEFAULT_FACING, seed);
  h.check(brands.length >= 6 && brands.every((brand) => brand.landT > brand.spawnT + 0.1), `[${id}] ${brands.length} 片燃烧木片抛出并落地（落地后继续燃烧）`);
  h.check(meteor.debug.gritOf(query, DEFAULT_FACING, seed).length >= 20, `[${id}] 高温碎屑/砂砾存在 (${meteor.debug.gritOf(query, DEFAULT_FACING, seed).length} 粒)`);

  // fireball / smoke column / embers after the impact
  const aftermath = host.plan(meteor, 0.9, { seed });
  const aftermathIds = ["meteor-fireball", "meteor-smoke", "meteor-embers"].filter((itemId) => itemById(aftermath, itemId));
  const fireballPx = whitePixelCount(hitFrame, impactPx, 16);
  h.check(aftermathIds.length === 3 && fireballPx > 0, `[${id}] 0.9s 命中后存在火球/烟柱/余烬 (${aftermathIds.join(",")})`);
  h.check(!!itemById(host.plan(meteor, 1.6, { seed }), "meteor-smoke"), `[${id}] 1.6s 烟柱仍存在`);

  // eight facings: the impact anchors stay fixed, the debris fan + floor cracks rotate with facing
  let dirAnchorsOk = true;
  let fanOk = true;
  let crackRotated = 0;
  const baseCrackAngle = meteor.debug.cracksOf(DEFAULT_FACING, seed)[0].angle;
  let eastMean = 0;
  let westMean = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(meteor, f);
    const facingAnchors = meteor.debug.impactAnchors(facingQuery);
    if (dist3(facingAnchors.impact, anchors.impact) > EPS || dist3(facingAnchors.feet, anchors.feet) > EPS) dirAnchorsOk = false;
    if (dist3(facingAnchors.start, anchors.start) > EPS) dirAnchorsOk = false;
    const facingCracks = meteor.debug.cracksOf(f, seed);
    if (Math.abs(facingCracks[0].angle - baseCrackAngle) > 0.2) crackRotated += 1;
    const facingRocks = meteor.debug.rocksOf(facingQuery, f, seed);
    let fan = 0;
    let meanX = 0;
    for (const rock of facingRocks) {
      fan += (rock.rest.x - facingAnchors.impact.x) * f.x + (rock.rest.y - facingAnchors.impact.y) * f.y;
      meanX += rock.rest.x - facingAnchors.impact.x;
    }
    if (!(fan > 0)) fanOk = false;
    if (direction.id === "e") eastMean = meanX / facingRocks.length;
    if (direction.id === "w") westMean = meanX / facingRocks.length;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(dirAnchorsOk, `[${id}] 八方向命中/陨坑/起点锚点固定（飞行锚定 target 区域，1e-9）`);
  h.check(fanOk && eastMean > 0 && westMean < 0, `[${id}] 八方向碎石扇沿 facing 前抛（东向平均 x 位移 +${eastMean.toFixed(1)}，西向 ${westMean.toFixed(1)}，全部 fan 点积>0）`);
  h.check(crackRotated >= 6, `[${id}] 八方向地面裂纹随朝向旋转（${crackRotated}/7 个非东方向旋转 >0.2rad）`);

  // tail: still painting pixels one millisecond before the end, empty from duration on
  const bg = backgroundFills(host, meteor);
  const tail = host.render(meteor, meteor.duration - 1e-3, { seed });
  h.check(tail.fills.length > bg + 8, `[${id}] duration-1e-3 仍有可见陨坑/余烬（${tail.fills.length} vs 纯背景 ${bg} fills）`);
  h.check(meteor.debug.craterState(meteor.duration - 1e-3).fade > 0.02, `[${id}] duration-1e-3 陨坑焦痕 fade 仍 >0.02`);
  const fallback = resolverFor(meteor);
  h.check(meteor.frameAt(meteor.duration, { seed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组（结尾清空）`);

  // fixed-time capture: a target that moves only after the impact cannot move the crater / the fall
  const variant = {
    ...meteor,
    scene: {
      target: {
        moveAt(t) {
          const extra = t > 0.62 ? 40 * Math.min(1, (t - 0.62) / 0.1) : 0;
          return { x: 82 + extra, y: -30, z: 0 };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantAnchors = meteor.debug.impactAnchors(variantQuery);
  const variantCrater = host.plan(variant, 0.9, { seed }).ground.find((entry) => entry.id === "meteor-crater");
  const craterFrozen =
    dist3(variantAnchors.impact, anchors.impact) < EPS &&
    dist3(variantAnchors.feet, anchors.feet) < EPS &&
    !!variantCrater &&
    Math.abs(variantCrater.groundPoint.x - anchors.feet.x) < EPS &&
    Math.abs(variantCrater.groundPoint.y - anchors.feet.y) < EPS;
  h.check(craterFrozen, `[${id}] 命中后目标走动：陨坑 groundPoint 与坠落锚点仍逐点等于 0.62s 固定捕获 (1e-9)`);

  checkTargetPixelAlignment(h, host, meteor, 0.62, "流星命中");
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [pistol, rocket, meteor]) await checkGeneric(h, host, sample);
  checkPistol(h, host);
  checkRocket(h, host);
  checkMeteor(h, host);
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