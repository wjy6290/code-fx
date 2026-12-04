// GROW-C / G4-H acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-h.test.mjs
//
// Covers the four G4 samples of this part through the *real* gallery scene host (work/oblique/scene):
//   * ice-lance (pixelfx ice/ice-lance, loop 0.8 s): two stagger instances of the faceted ice spear fill the cycle;
//     launch/hit/feet are captured at fixed effect times (caster.hand@0, target.hit@0.62, target.feet@0.62); local
//     phases are integer milliseconds `(tt + k*D/2) mod D`; at least one spear is in flight on every frame; the
//     body heading equals the projected flight heading (white nose + long fanned tail); the cold-air rings are true
//     world-space circles perpendicular to the flight direction; a caster that moves after the capture cannot bend
//     the frozen arc; the loop seam closes bit for bit on the effect-only trace.
//   * arcane-missiles (pixelfx arcane/arcane-missiles, once 1.75 s): five bolts fan out of the hand on their own
//     fire beats (0.05/0.15/0.25/0.35/0.45 s) and land on the captured chest point of their own hit beat
//     (0.77/0.85/0.95/1.08/1.2 s); the Bezier path ends exactly on the capture; the ribbons are world-fixed at
//     their emission times; pops appear one after another and never before their beat; the lock brackets pulse on
//     every pop; the afterglow keeps the last frames alive.
//   * life-steal (pixelfx shadow/life-steal, once 2.2 s): the wound is target.hit@0.01 and every one of the seven
//     orbs whips home to its own fixed-time capture of caster.hit@arrival; the orbs really hover first and then
//     approach the sink monotonically, ending exactly on it; blood drops land and leave stains; the caster's visible
//     pixels are re-coloured through the blood ramp (characterPixels) with a documented fallback.
//   * soul-drain (pixelfx shadow/soul-drain, loop 3.2 s): four souls on the upstream `born/travel` timing follow
//     eleven world-space funnel streamlines into the black crystal vessel; all phases derive from the quantised
//     millisecond loop phase, so the seam closes bit for bit; at least one soul is being drained every frame and the
//     vessel flare is synchronised with each landing.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, eight
// directions, integer pixels, loop seams / one-shot tail, reference player, performance) and the
// real-character-pixels vs fixed-time hit-anchor check for every sample.

import { pathToFileURL } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills, paintMap } from "./scene-support.mjs";
import { createFakeCtx, hashCalls } from "./fake-ctx.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { createActorRegistry, CHARACTER_PALETTES, recordCharacterPixels, resolveAnchor as resolveSceneAnchor } from "../../scene/index.mjs";
import * as iceLance from "../fx/ice-lance.mjs";
import * as arcaneMissiles from "../fx/arcane-missiles.mjs";
import * as lifeSteal from "../fx/life-steal.mjs";
import * as soulDrain from "../fx/soul-drain.mjs";

export const title = "GROW-C G4-H: ice-lance (staggered ice spear loop) + arcane-missiles (five fixed-time volley) + life-steal (orbs whip home) + soul-drain (soul funnel loop)";

const EPS = 1e-9;
const TAU = Math.PI * 2;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const SAMPLES = [iceLance, arcaneMissiles, lifeSteal, soulDrain];
const ONCE_SAMPLES = [arcaneMissiles, lifeSteal];
const LOOP_SAMPLES = [iceLance, soulDrain];

// ---- helpers ------------------------------------------------------------------------------------

/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const registryOf = (sample) => createActorRegistry(sample.scene ?? {});
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const round6 = (v) => Math.round(v * 1e6) / 1e6;
const unit = (v) => {
  const len = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / len, y: v.y / len };
};
const wrapAngle = (a) => {
  let v = a;
  while (v > Math.PI) v -= TAU;
  while (v < -Math.PI) v += TAU;
  return v;
};

/** Effect-only draw-trace hash (same definition as the official batch1-generic `effectHash`). */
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

/** Fill calls of one draw item only (id lookup through the plan's raw frame items). */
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

/** Paint the "white flash" signature: opaque near-white design pixels inside a screen-space disc. */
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

/** Number of fills the host draws for the scene alone at a time the effect is empty. */
function backgroundFills(host, sample) {
  return host.render(sample, sample.duration, { seed: sample.defaultSeed }).fills.length;
}

function sampleTimes(duration, count = 6) {
  return Array.from({ length: count }, (_, i) => (duration * (i + 0.5)) / count);
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) -------------------------------------------

async function checkInterface(h, sample, expectLoop) {
  const id = sample.id;
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean" && sample.loop === expectLoop, `[${id}] loop === ${expectLoop}`);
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
  h.check(sample.debug.timeline.duration === sample.duration, `[${id}] debug.timeline.duration === ${sample.duration}s`);
  h.check(typeof sample.debug.anchorsAt === "function" && typeof sample.debug.phaseAt === "function", `[${id}] debug.anchorsAt / phaseAt`);
  const specialised = typeof sample.debug.instancesAt === "function" || typeof sample.debug.boltsAt === "function" || typeof sample.debug.orbsAt === "function" || typeof sample.debug.soulsAt === "function";
  h.check(specialised, `[${id}] debug 专项遥测（instancesAt / boltsAt / orbsAt / soulsAt）`);
  h.check(Array.isArray(sample.frameAt(NaN, { facing: { x: 1, y: 0 }, resolveAnchor: resolverFor(sample) })), `[${id}] NaN 时间容错`);
}

async function checkReferencePlayer(h, sample) {
  const id = sample.id;
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
    await ref.ready;
    h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪 (${ref.meta?.name}, ${ref.meta?.size?.join("x")})`);
    const t = Math.min(1.2, ref.meta.duration * 0.5);
    ref.render(t);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width === ref.meta.size[0] && image.height === ref.meta.size[1], `[${id}] 横版原版渲染出整帧 (${image?.width}x${image?.height})`);
    const first = image ? hashBuffer(image.data) : 0;
    ref.render(t);
    const second = lastCompositedImage(canvas);
    h.check(first === (second ? hashBuffer(second.data) : 1), `[${id}] 横版原版 seek 可复现`);
    ref.dispose();
    h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
  } catch (error) {
    h.fail(`[${id}] 横版原版播放器失败: ${error.message}`);
  } finally {
    dom.restore();
  }
  return null;
}

function checkPerformance(h, host, sample) {
  const id = sample.id;
  host.render(sample, sample.duration * 0.2, { seed: sample.defaultSeed }); // warm-up
  const started = nowMs();
  const times = sampleTimes(sample.duration, 8);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
  return perFrame;
}

async function checkGenericLoop(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  h.section(`[${id}] generic contract (loop)`);
  await checkInterface(h, sample, true);

  // deterministic + shuffled jump-to-time on the effect-only trace
  const probe = [d * 0.17, d * 0.45, d * 0.78];
  const first = probe.map((t) => effectHash(host, sample, t));
  let stateless = true;
  for (const t of [probe[2], probe[0], probe[1], probe[0]]) {
    const index = probe.indexOf(t);
    if (index === -1 || effectHash(host, sample, t) !== first[index]) stateless = false;
  }
  for (let i = 0; i < probe.length; i += 1) if (effectHash(host, sample, probe[i]) !== first[i]) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions: non-empty crisp frames, direction-sensitive effect hashes
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, d * 0.42, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.fills.length || nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(effectHash(host, sample, d * 0.42, { facing: direction.facing }));
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向效果帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // integer pixels across the whole timeline
  let badFills = 0;
  for (const t of sampleTimes(d, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // loop seam: hash(t) === hash(t + duration) === hash(t + 2*duration) at five phase groups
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
  const emptyFills = probes.filter((t) => effectTrace(host, sample, t).fills.length === 0);
  h.check(empty.length === 0 && emptyFills.length === 0, `[${id}] frameAt 在 wrap 边界/负时间/多周期时间永不返回空 (${probes.length} 个时间点)`);
  h.check(effectHash(host, sample, -0.31) === effectHash(host, sample, d - 0.31), `[${id}] 负时间归一到同一循环相位`);
  h.check(effectHash(host, sample, 4 * d + 0.29) === effectHash(host, sample, 0.29), `[${id}] t + k*duration 逐位等于 t`);

  // seam-boundary neighbours are the same non-empty frame
  const before = effectTrace(host, sample, d - 1e-6);
  const at = effectTrace(host, sample, 0);
  h.check(before.hash === at.hash && before.pixels > 0 && at.pixels > 0, `[${id}] t=D-1e-6 与 t=0 是同一非空帧（接缝无空洞）`);

  // seed sensitivity
  const seedChanged = probe.some((t) => effectHash(host, sample, t, { seed: sample.defaultSeed + 13 }) !== effectHash(host, sample, t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  await checkReferencePlayer(h, sample);
  checkPerformance(h, host, sample);
}

async function checkGenericOnce(h, host, sample) {
  const id = sample.id;
  const d = sample.duration;
  h.section(`[${id}] generic contract (one-shot)`);
  await checkInterface(h, sample, false);

  // deterministic + shuffled jump-to-time
  const probeTimes = [...new Set([d * 0.17, d * 0.45, d * 0.78])];
  const forward = new Map(probeTimes.map((t) => [t, hashAtFrame(host, sample, t)]));
  const shuffle = [probeTimes[2], probeTimes[0], probeTimes[1], probeTimes[0]];
  let stateless = true;
  for (const t of shuffle) if (hashAtFrame(host, sample, t) !== forward.get(t)) stateless = false;
  for (const t of probeTimes) if (hashAtFrame(host, sample, t) !== forward.get(t)) stateless = false;
  h.check(stateless, `[${id}] 同 seed 复现且乱序跳帧与顺序播放一致`);

  // eight directions render non-empty, direction-sensitive frames, crisp pixels
  const directionHashes = new Set();
  let renderedAll = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(sample, d * 0.4, { seed: sample.defaultSeed, facing: { ...direction.facing } });
    if (!frame.fills.length || nonIntegerFills(frame).length) renderedAll = false;
    directionHashes.add(frame.hash);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(renderedAll, `[${id}] 八方向都可渲染、非空且全部落在整数像素`);
  h.check(directionHashes.size >= 6, `[${id}] 八方向帧哈希方向敏感 (${directionHashes.size} 个不同帧)`);

  // whole-timeline integer pixels
  let badFills = 0;
  for (const t of sampleTimes(d, 7)) badFills += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length;
  h.check(badFills === 0, `[${id}] 全时间轴整数像素填充 (${badFills} 个小数填充)`);

  // one-shot lifecycle: content right before the end, [] at/after the duration, negatives clamp to t=0
  const lastPlan = host.plan(sample, d - 1e-3, { seed: sample.defaultSeed });
  const lastCount = lastPlan.counts.effectGround + lastPlan.counts.effectWorld + lastPlan.counts.effectScreen;
  h.check(lastCount > 0, `[${id}] 结束前一帧仍有内容 (${lastCount} 个绘制项)`);
  const fallback = resolverFor(sample);
  h.check(sample.frameAt(d, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] duration 时刻返回空数组`);
  h.check(sample.frameAt(d + 1, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback }).length === 0, `[${id}] 结束后清理为空`);
  // the sample's own effect trace (the host frame evaluates the actor sprites at the absolute t, which is not the
  // sample's responsibility): negative time must clamp onto the first frame.
  const rawHash = (t) => {
    const items = sample.frameAt(t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: fallback });
    const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
    for (const item of items) item.draw(ctx, host.api.project);
    return hashCalls(ctx.calls);
  };
  h.check(rawHash(-0.5) === rawHash(0) && rawHash(-10) === rawHash(0), `[${id}] 负时间按 0 处理（效果轨迹 hash(-0.5)==hash(-10)==hash(0)）`);

  // seed sensitivity
  const seedChanged = probeTimes.some((t) => hashAtFrame(host, sample, t, sample.defaultSeed + 13) !== forward.get(t));
  h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

  await checkReferencePlayer(h, sample);
  checkPerformance(h, host, sample);
}

/** Full host-frame hash (actor sprites included) — used only for one-shot determinism. */
function hashAtFrame(host, sample, t, seed = sample.defaultSeed) {
  return host.render(sample, t, { seed }).hash;
}

// ---- real target pixels vs the fixed-time hit anchor (eight directions) -------------------------

function checkTargetPixelAlignment(h, host, sample, hitTimes, label) {
  const id = sample.id;
  const registry = registryOf(sample);
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  let missingChest = 0;
  for (const hitT of hitTimes) {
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
        worstDir = `${direction.id}@${hitT}`;
      }
      const snapshot = recordCharacterPixels({ actorId: "target", facing: { x: 1, y: 0 }, sceneFacing: facing, time: hitT, registry });
      const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
      if (!chestPixel || Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
    }
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 2.5, `[${id}] ${label}：八方向真实目标胸口像素 vs resolveAnchor(target,hit,${hitTimes.join("/")}s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤2.5px）`);
  h.check(snapshotOk, `[${id}] ${label}：characterPixels 胸口快照与同一帧命中挂点一致（≤2.5px）`);
  h.check(missingChest === 0, `[${id}] ${label}：八方向命中帧都能找到 target.chest 真实像素 (${8 * hitTimes.length - missingChest}/${8 * hitTimes.length})`);
}

// ---- ice-lance: staggered in-flight spear stream ------------------------------------------------

function checkIceLance(h, host) {
  const sample = iceLance;
  const id = sample.id;
  const d = sample.duration;
  const seed = sample.defaultSeed;
  const { timeline } = sample.debug;
  const project = (point) => host.api.project(point);
  const query = resolverFor(sample);
  h.section(`[${id}] acceptance: staggered ice-spear stream`);

  // (1) upstream duration / loop / instance fill structure
  h.check(d === 0.8 && sample.loop === true, `[${id}] 上游 0.8s 循环保留 (duration=${d}, loop=true)`);
  h.check(timeline.durationMs === 800 && timeline.instanceCount === 2 && timeline.instanceMs === 400, `[${id}] 两个错相实例（D=800ms，步长 400ms，整数相位）`);
  h.check(timeline.launchT === 0 && Math.abs(timeline.hitT - 0.62) < EPS && timeline.upstreamDuration === 0.8, `[${id}] 固定捕获时刻 launch=0s / hit=0.62s（上游 0.8s 周期）`);

  // (2) fixed-time capture is exact for all eight facings
  let captureOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(sample, direction.facing);
    const captured = sample.debug.anchorsAt(facingQuery, direction.facing);
    if (dist3(captured.launch, facingQuery("caster", "hand", timeline.launchT)) > EPS) captureOk = false;
    if (dist3(captured.hit, facingQuery("target", "hit", timeline.hitT)) > EPS) captureOk = false;
    if (dist3(captured.targetFeet, facingQuery("target", "feet", timeline.hitT)) > EPS) captureOk = false;
  }
  h.check(captureOk, `[${id}] 八方向 launch==caster.hand@0s、hit==target.hit@0.62s、feet==target.feet@0.62s (1e-9)`);

  // (3) instance phases are exactly ((tt + k*D/N) mod D) in whole milliseconds
  let phaseOk = true;
  const phaseProbes = [0, d * 0.13, d * 0.37, d * 0.5, d * 0.71, d - 0.001];
  for (const t of phaseProbes) {
    const { ms } = sample.debug.loopTime(t);
    const instances = sample.debug.instancesAt(t, { resolveAnchor: query, facing: DEFAULT_FACING });
    if (instances.length !== timeline.instanceCount) phaseOk = false;
    for (let k = 0; k < timeline.instanceCount; k += 1) {
      const expected = (ms + k * timeline.instanceMs) % timeline.durationMs;
      if (instances[k].localMs !== expected) phaseOk = false;
      if (instances[k].localMs % 1 !== 0) phaseOk = false;
    }
  }
  h.check(phaseOk, `[${id}] 实例相位严格为 ((tt+k*D/N) mod D) 的整数毫秒（N=2，6 组时间点）`);

  // (4) at least one instance strictly in flight at every frame
  let minFlight = Infinity;
  let totalInstances = 0;
  for (let i = 0; i < 120; i += 1) {
    const t = (i / 120) * d + 0.004;
    const instances = sample.debug.instancesAt(t, { resolveAnchor: query, facing: DEFAULT_FACING });
    totalInstances += instances.length;
    minFlight = Math.min(minFlight, instances.filter((instance) => instance.inFlight).length);
  }
  h.check(minFlight >= 1 && totalInstances === 240, `[${id}] 任意帧至少 1 个实例在飞（120 帧扫描，最小 ${minFlight}；实例总数 ${totalInstances}）`);

  // (5) body heading == projected flight heading; white nose pixel on the projected heading
  const anchors = sample.debug.anchorsAt(query, DEFAULT_FACING);
  const tProbe = d * 0.27;
  const instances = sample.debug.instancesAt(tProbe, { resolveAnchor: query, facing: DEFAULT_FACING });
  const live = instances.reduce((best, entry) => (entry.inFlight && (best === null || entry.progress > best.progress) ? entry : best), null);
  const center = project(live.world);
  const angle = sample.debug.screenHeading(project, live.anchors, live.progress);
  const axis = { x: Math.cos(angle), y: Math.sin(angle) };
  const bodyFills = itemFills(host, sample, tProbe, `ice-lance-flight-${live.index}`);
  const along = (bodyFills ?? []).map((fill) => (fill.x + 0.5 - center.x) * axis.x + (fill.y + 0.5 - center.y) * axis.y);
  const minAlong = along.length ? Math.min(...along) : 0;
  const maxAlong = along.length ? Math.max(...along) : 0;
  const nose = { x: center.x + axis.x * 4.5, y: center.y + axis.y * 4.5 };
  const whiteFills = (bodyFills ?? []).filter((fill) => fill.color === "#ffffff");
  const noseError = whiteFills.length ? Math.min(...whiteFills.map((fill) => Math.hypot(fill.x + 0.5 - nose.x, fill.y + 0.5 - nose.y))) : Infinity;
  h.check(Array.isArray(bodyFills) && bodyFills.length > 80, `[${id}] 冰矛飞行绘制项 ${bodyFills?.length} 个像素`);
  h.check(noseError <= 3, `[${id}] 白色矛尖落在投影飞行方向 +4.5px 处（误差 ${noseError.toFixed(2)}px ≤3）`);
  h.check(minAlong < -12 && maxAlong > 3, `[${id}] 冰矛 + 霜尾沿投影飞行轴展开：尾端 ${minAlong.toFixed(1)}px ~ 矛尖 +${maxAlong.toFixed(1)}px`);
  let headingOk = true;
  const headings = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(sample, direction.facing);
    const facingAnchors = sample.debug.anchorsAt(facingQuery, direction.facing);
    for (const t of [d * 0.07, d * 0.31, d * 0.55, d * 0.8]) {
      const list = sample.debug.instancesAt(t, { resolveAnchor: facingQuery, facing: direction.facing });
      for (const instance of list) {
        if (!instance.inFlight) continue;
        const expected = sample.debug.screenHeading(project, instance.anchors, instance.progress);
        const drawn = sample.debug.bodyAngleAt(project, t, instance.index, { resolveAnchor: facingQuery, facing: direction.facing });
        if (drawn === null || Math.abs(wrapAngle(drawn - expected)) > 1e-12) headingOk = false;
        const chord = Math.atan2(project(instance.anchors.hit).y - project(instance.anchors.launch).y, project(instance.anchors.hit).x - project(instance.anchors.launch).x);
        if (Math.abs(wrapAngle(drawn - chord)) > (20 * Math.PI) / 180) headingOk = false;
        headings.add(round6(drawn));
      }
    }
  }
  h.check(headingOk, `[${id}] 本体朝向 == 投影飞行切线方向，且与投影弦夹角 <20°（八方向 × 4 时间点）`);
  h.check(headings.size >= 6, `[${id}] 本体朝向随八方向旋转（${headings.size} 个不同投影朝向）`);

  // (6) cold-air rings are true world-space circles perpendicular to the flight direction
  let ringOk = true;
  const ringAnchors = sample.debug.anchorsAt(query, DEFAULT_FACING);
  const fdx = ringAnchors.hit.x - ringAnchors.launch.x;
  const fdy = ringAnchors.hit.y - ringAnchors.launch.y;
  const flen = Math.hypot(fdx, fdy) || 1;
  const dirGround = { x: fdx / flen, y: fdy / flen };
  for (const p of [0.1, 0.4, 0.7, 0.95]) {
    const centerWorld = sample.debug.pathAt(ringAnchors, p);
    const radius = 3 + 4 * p;
    const points = sample.debug.coldRingPoints(ringAnchors, p, radius, 24);
    if (points.length !== 25) ringOk = false;
    for (const point of points) {
      const offset = { x: point.x - centerWorld.x, y: point.y - centerWorld.y };
      if (Math.abs(offset.x * dirGround.x + offset.y * dirGround.y) > 1e-9) ringOk = false;
      if (Math.abs(Math.hypot(offset.x, offset.y, point.z - centerWorld.z) - radius) > 1e-9) ringOk = false;
    }
  }
  h.check(ringOk, `[${id}] 尖端冷气环是垂直于飞行方向的世界空间 3D 圆（环平面·飞行方向 ==0，半径精确）`);

  // (7) hit beat precision + item anchors
  const hitBeatPlan = host.plan(sample, 0.62, { seed });
  const hitItem = itemById(hitBeatPlan, "ice-lance-hit-0");
  h.check(!!hitItem && !!hitItem.hitWorld && dist3(hitItem.hitWorld, anchors.hit) < EPS && hitItem.actor === "target", `[${id}] 0.62s 命中项 hitWorld == target.hit@0.62s 且挂在 target 前层`);
  h.check(!itemById(host.plan(sample, 0.615, { seed }), "ice-lance-hit-0"), `[${id}] 命中拍精确：命中前 5ms 没有该实例命中项`);
  const flightPlan = host.plan(sample, 0.3, { seed });
  const flightItem = itemById(flightPlan, "ice-lance-flight-0");
  h.check(
    !!flightItem && dist3(flightItem.bodyWorld, sample.debug.pathAt(anchors, flightItem.progress)) < EPS && dist3(flightItem.launchWorld, anchors.launch) < EPS,
    `[${id}] 飞行项的本体世界点严格在捕获的 launch→hit 路径上（0.3s）`,
  );
  const spawnPlan = host.plan(sample, 0.04, { seed });
  const spawnItem = itemById(spawnPlan, "ice-lance-spawn-0");
  h.check(!!spawnItem && spawnItem.actor === "caster" && spawnItem.spawnAge >= 0, `[${id}] 0.04s 手部出生闪光项存在且挂 caster`);

  // (8) fixed-time capture: a caster that moves after the capture cannot bend the committed arc
  const base = resolverFor(sample);
  const lateQuery = (actor, hook, time) => {
    const point = base(actor, hook, time);
    return time > timeline.hitT + 0.05 ? { x: point.x + 40, y: point.y + 25, z: point.z } : point;
  };
  const lateAnchors = sample.debug.anchorsAt(lateQuery, DEFAULT_FACING);
  const frozen = dist3(lateAnchors.launch, anchors.launch) < EPS && dist3(lateAnchors.hit, anchors.hit) < EPS && dist3(lateAnchors.targetFeet, anchors.targetFeet) < EPS;
  const rawItems = sample.frameAt(0.3, { seed, facing: DEFAULT_FACING, resolveAnchor: lateQuery });
  const ctxLate = createFakeCtx({ width: 320, height: 180 });
  for (const item of rawItems) item.draw(ctxLate, host.api.project);
  h.check(frozen && hashCalls(ctxLate.calls) === effectHash(host, sample, 0.3), `[${id}] 捕获后施法者走动不改变锚点与同一帧效果轨迹（跳帧/移动不弯曲冰矛轨道）`);

  // (9) seam boundary neighbours: both sides non-empty and internally continuous. The stagger swaps a fading hit
  // burst (just before the wrap) for a spawn flash at the hand (just after), so the two-sided pixel counts may step
  // once per instance, but neither side may have a hole or a cliff — checked within each side of the seam.
  const seamBefore = effectTrace(host, sample, d - 0.002);
  const seamBeforeInner = effectTrace(host, sample, d - 0.01);
  const seamAfter = effectTrace(host, sample, 0.002);
  const seamAfterInner = effectTrace(host, sample, 0.01);
  const beforeRatio = Math.abs(seamBeforeInner.pixels - seamBefore.pixels) / Math.max(seamBeforeInner.pixels, seamBefore.pixels);
  const afterRatio = Math.abs(seamAfterInner.pixels - seamAfter.pixels) / Math.max(seamAfterInner.pixels, seamAfter.pixels);
  h.check(
    seamBefore.pixels > 0 && seamAfter.pixels > 0 && beforeRatio < 0.15 && afterRatio < 0.15,
    `[${id}] 接缝两侧都非空且各自内部连续（D-2ms 与 D-10ms 差 ${(beforeRatio * 100).toFixed(1)}%，0.002s 与 0.01s 差 ${(afterRatio * 100).toFixed(1)}%，均 <15%）`,
  );
  h.check(effectHash(host, sample, d * 0.5, { seed: seed + 13 }) !== effectHash(host, sample, d * 0.5), `[${id}] 换 seed 改变霜晶/霜雾随机细节`);

  // (10) real target pixels vs the fixed hit anchor
  checkTargetPixelAlignment(h, host, sample, [timeline.hitT], "冰矛命中");
}

// ---- arcane-missiles: five fixed-time bolts -----------------------------------------------------

function checkArcaneMissiles(h, host) {
  const sample = arcaneMissiles;
  const id = sample.id;
  const d = sample.duration;
  const seed = sample.defaultSeed;
  const { timeline } = sample.debug;
  const project = (point) => host.api.project(point);
  const query = resolverFor(sample);
  h.section(`[${id}] acceptance: five fixed-time bolts, ordered pops`);

  // (1) upstream beats / duration
  h.check(d === 1.75 && sample.loop === false, `[${id}] 上游 1.75s 一次性时长保留`);
  const fires = timeline.fireTimes.map((t) => round6(t));
  const hits = timeline.hitTimes.map((t) => round6(t));
  h.check(fires.join(",") === "0.05,0.15,0.25,0.35,0.45", `[${id}] 五发出手时刻 0.05/0.15/0.25/0.35/0.45s（上游 t0=0.05+i*0.1）(${fires.join(",")})`);
  h.check(hits.join(",") === "0.77,0.85,0.95,1.08,1.2", `[${id}] 五发命中时刻 0.77/0.85/0.95/1.08/1.2s（上游 act.hits）(${hits.join(",")})`);
  h.check(timeline.hitTimes.every((t, i) => i === 0 || t > timeline.hitTimes[i - 1]), `[${id}] 命中时刻严格递增（依次爆点）`);

  // (2) each bolt captures its own launch / hit / feet at its own fixed time, for all eight facings
  let captureOk = true;
  let worstCapture = 0;
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(sample, direction.facing);
    const bolts = sample.debug.boltAnchors(facingQuery, direction.facing);
    if (bolts.length !== 5) captureOk = false;
    for (const bolt of bolts) {
      const errs = [
        dist3(bolt.launch, facingQuery("caster", "hand", bolt.fireT)),
        dist3(bolt.hit, facingQuery("target", "hit", bolt.hitT)),
        dist3(bolt.feet, facingQuery("target", "feet", bolt.hitT)),
        dist3(sample.debug.endPoint(bolt), bolt.hit),
      ];
      for (const err of errs) {
        worstCapture = Math.max(worstCapture, err);
        if (err > EPS) captureOk = false;
      }
    }
  }
  h.check(captureOk, `[${id}] 五发各自的 launch==caster.hand@fireT、hit/feet==target.hit|feet@hitT，Bezier 终点==hit（八方向，最大误差 ${worstCapture.toExponential(2)}）`);

  // (3) ordered hit beats: pop item appears exactly on its beat with the captured world point, one frame later it is gone
  let beatOk = true;
  for (let i = 0; i < timeline.hitTimes.length; i += 1) {
    const hitT = timeline.hitTimes[i];
    const plan = host.plan(sample, hitT, { seed });
    const item = itemById(plan, `arcane-pop-${i}`);
    if (!item || !item.hitWorld || dist3(item.hitWorld, query("target", "hit", hitT)) > EPS) beatOk = false;
    if (item && (item.actor !== "target" || item.layer !== "world")) beatOk = false;
    if (itemById(host.plan(sample, hitT - 0.005, { seed }), `arcane-pop-${i}`)) beatOk = false;
  }
  h.check(beatOk, `[${id}] 五发爆点在各自命中拍出现（hitWorld==该拍 target.hit，挂 target 前层），命中前 5ms 不存在`);

  // (4) flight path: starts at the captured hand, ends exactly on the captured chest, null outside the window
  let pathOk = true;
  const anchors = sample.debug.anchorsAt(query, DEFAULT_FACING);
  for (const bolt of anchors.bolts) {
    if (sample.debug.flightAt(bolt, bolt.fireT - 0.001) !== null) pathOk = false;
    if (sample.debug.flightAt(bolt, bolt.hitT + 0.001) !== null) pathOk = false;
    const atStart = sample.debug.flightAt(bolt, bolt.fireT);
    const atEnd = sample.debug.flightAt(bolt, bolt.hitT);
    if (!atStart || !atEnd) pathOk = false;
    else {
      if (dist3(atStart.world, bolt.launch) > EPS) pathOk = false;
      if (dist3(atEnd.world, bolt.hit) > EPS) pathOk = false;
      if (sample.debug.uAt(bolt, bolt.hitT) !== 1) pathOk = false;
    }
  }
  h.check(pathOk, `[${id}] 五发飞行：起飞点为捕获手部、终点精确落在捕获受击点（1e-9），飞行窗口外无弹体`);

  // (5) ribbons are world-fixed at their emission times (shuffled re-evaluation returns identical points)
  let ribbonOk = true;
  let ribbonSlots = 0;
  for (const bolt of anchors.bolts) {
    const maps = [];
    const probeTimes = [bolt.fireT + 0.2, bolt.fireT + 0.32, bolt.hitT - 0.02];
    for (const t of probeTimes) {
      const points = sample.debug.trailAt(bolt, t);
      ribbonSlots = Math.max(ribbonSlots, points.length);
      maps.push(new Map(points.map((point) => [point.e, point.world])));
      for (const point of points) {
        if (dist3(point.world, sample.debug.bezierAt(sample.debug.controlPoints(bolt), point.u)) > 1e-12) ribbonOk = false;
      }
    }
    for (const t of [...probeTimes].reverse()) {
      const points = sample.debug.trailAt(bolt, t);
      const index = probeTimes.indexOf(t);
      for (const point of points) {
        const before = maps[index].get(point.e);
        if (!before || dist3(before, point.world) > 1e-12) ribbonOk = false;
      }
    }
  }
  h.check(ribbonOk && ribbonSlots > 0, `[${id}] 扭转光带按固定发射时刻冻结在世界空间（乱序跳帧逐点不变，最多 ${ribbonSlots} 个采样槽）`);

  // (6) multi-bolt coexistence and ordered pops
  const midPlan = host.plan(sample, 0.6, { seed });
  const flightIds = midPlan.items.all.filter((item) => /^arcane-bolt-\d$/.test(String(item.id))).map((item) => item.id);
  h.check(flightIds.join(",") === "arcane-bolt-0,arcane-bolt-1,arcane-bolt-2,arcane-bolt-3,arcane-bolt-4", `[${id}] 0.6s 五发同时在飞且按发次有序 (${flightIds.join(",")})`);
  const popsAt = (t) => host.plan(sample, t, { seed }).items.all.filter((item) => /^arcane-pop-\d$/.test(String(item.id))).map((item) => item.id);
  h.check(popsAt(0.9).join(",") === "arcane-pop-0,arcane-pop-1", `[${id}] 0.9s 已依次爆开第 1/2 发 (${popsAt(0.9).join(",")})`);
  h.check(popsAt(1.3).join(",") === "arcane-pop-3,arcane-pop-4", `[${id}] 1.3s 只剩第 4/5 发的爆点 (${popsAt(1.3).join(",")})`);
  h.check(popsAt(1.6).length === 0, `[${id}] 1.6s 爆点全部结束`);

  // (7) lock brackets pulse on each pop
  const lockFillsAt = (t) => {
    const fills = itemFills(host, sample, t, "arcane-lock");
    if (!fills) return null;
    const lockPx = project(anchors.lock);
    let white = 0;
    for (const fill of fills) if (fill.color === "#ffffff" && Math.hypot(fill.x + 0.5 - lockPx.x, fill.y + 0.5 - lockPx.y) < 26) white += 1;
    return { count: fills.length, white };
  };
  const lockBefore = lockFillsAt(0.7);
  const lockAtHit = lockFillsAt(0.77);
  const lockLast = lockFillsAt(1.2);
  h.check(
    !!lockBefore && !!lockAtHit && !!lockLast && lockAtHit.white > lockBefore.white && lockLast.white > 0 && lockLast.white > lockBefore.white,
    `[${id}] 锁定括号逐拍脉冲：0.7s 白色 ${lockBefore?.white} → 0.77s 命中帧 ${lockAtHit?.white} → 1.2s 末发 ${lockLast?.white}`,
  );
  h.check(!!itemById(host.plan(sample, 1.5, { seed }), "arcane-lock"), `[${id}] 1.5s 锁定括号仍在（淡出尾段）`);

  // (8) afterglow keeps the tail alive, duration cleanly empty
  const bg = backgroundFills(host, arcaneMissiles);
  const tailTrace = host.render(sample, d - 1e-3, { seed });
  h.check(!!itemById(host.plan(sample, d - 1e-3, { seed }), "arcane-afterglow") && tailTrace.fills.length > bg + 8, `[${id}] duration-1e-3 仍有奥术余尘（${tailTrace.fills.length} vs 纯背景 ${bg} fills）`);
  h.check(sample.frameAt(d, { seed, facing: DEFAULT_FACING, resolveAnchor: query }).length === 0, `[${id}] duration 时刻清空`);

  // (9) late caster movement cannot bend committed bolts
  const base = resolverFor(sample);
  const lateQuery = (actor, hook, time) => {
    const point = base(actor, hook, time);
    return time > 1.2 ? { x: point.x + 40, y: point.y + 25, z: point.z } : point;
  };
  const lateAnchors = sample.debug.anchorsAt(lateQuery, DEFAULT_FACING);
  const lateCtx = createFakeCtx({ width: 320, height: 180 });
  for (const item of sample.frameAt(0.6, { seed, facing: DEFAULT_FACING, resolveAnchor: lateQuery })) item.draw(lateCtx, host.api.project);
  h.check(
    dist3(lateAnchors.launch, anchors.launch) < EPS && dist3(lateAnchors.hits[0], anchors.hits[0]) < EPS && hashCalls(lateCtx.calls) === effectHash(host, sample, 0.6),
    `[${id}] 捕获后施法者走动不改变手部/命中锚点与同一帧光带轨迹`,
  );

  // (10) eight facings: the hand rotates, the target hits stay fixed
  const eastHands = sample.debug.boltAnchors(resolverFor(sample, { x: 1, y: 0 }), { x: 1, y: 0 }).map((bolt) => bolt.launch);
  const westHands = sample.debug.boltAnchors(resolverFor(sample, { x: -1, y: 0 }), { x: -1, y: 0 }).map((bolt) => bolt.launch);
  const handSep = Math.min(...eastHands.map((hand, i) => Math.hypot(hand.x - westHands[i].x, hand.y - westHands[i].y)));
  h.check(handSep > 6, `[${id}] 东/西朝向的手部发射点相差 ${handSep.toFixed(1)} 世界单位 >6（扇出方向随朝向旋转）`);

  // (11) real target pixels vs the captured chest anchor (first and last hit beats)
  checkTargetPixelAlignment(h, host, sample, [timeline.hitTimes[0], timeline.hitTimes[timeline.hitTimes.length - 1]], "奥术命中");
}

// ---- life-steal: hover, whip home, crimson caster ----------------------------------------------

function checkLifeSteal(h, host) {
  const sample = lifeSteal;
  const id = sample.id;
  const d = sample.duration;
  const seed = sample.defaultSeed;
  const { timeline } = sample.debug;
  const project = (point) => host.api.project(point);
  const query = resolverFor(sample);
  h.section(`[${id}] acceptance: blood orbs hover then whip home, caster flushes crimson`);

  // (1) upstream beats / duration
  h.check(d === 2.2 && sample.loop === false, `[${id}] 上游 2.2s 一次性时长保留`);
  h.check(timeline.hitT === 0.01 && timeline.orbCount === 7 && timeline.upstreamDuration === 2.2, `[${id}] 0.01s 击中 / 7 颗血球（上游 N=7）`);

  // (2) two-anchor round trip: wound == target.hit@0.01, each sink == caster.hit@that orb's arrival time
  const anchors = sample.debug.anchorsAt(query, DEFAULT_FACING, seed);
  h.check(dist3(anchors.wound, query("target", "hit", 0.01)) < EPS, `[${id}] 迸出点 == resolveAnchor(target,hit,0.01s) (1e-9)`);
  h.check(dist3(anchors.targetFeet, query("target", "feet", 0.01)) < EPS, `[${id}] 血渍地面点 == resolveAnchor(target,feet,0.01s) (1e-9)`);
  let sinkOk = true;
  let sinkWorst = 0;
  for (const orb of anchors.orbs) {
    const err = dist3(orb.sink, query("caster", "hit", orb.arriveT));
    sinkWorst = Math.max(sinkWorst, err);
    if (err > EPS) sinkOk = false;
  }
  h.check(sinkOk, `[${id}] 七颗血球的回吸末点各自 == resolveAnchor(caster,hit,各自回吸时刻)（最大误差 ${sinkWorst.toExponential(2)}）`);
  for (const direction of EIGHT_DIRECTIONS) {
    const facingQuery = resolverFor(sample, direction.facing);
    const facingAnchors = sample.debug.anchorsAt(facingQuery, direction.facing, seed);
    if (dist3(facingAnchors.wound, facingQuery("target", "hit", 0.01)) > EPS) sinkOk = false;
    for (const orb of facingAnchors.orbs) if (dist3(orb.sink, facingQuery("caster", "hit", orb.arriveT)) > EPS) sinkOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(sinkOk, `[${id}] 八方向下两个锚点（wound / 七条 sink）全部等于固定时刻 resolveAnchor`);

  // (3) hover first, then a monotonic whip home ending exactly on the capture
  let hoverOk = true;
  let whipOk = true;
  let endOk = true;
  for (const orb of anchors.orbs) {
    const drift = dist3(sample.debug.orbAt(orb, orb.homeT - 0.06).world, sample.debug.orbAt(orb, orb.homeT).world);
    const hovered = dist3(sample.debug.orbAt(orb, orb.homeT).world, orb.hover);
    // during the return the distance to the sink must strictly decrease, and the movement per 60 ms must dominate the hover drift
    let prev = Infinity;
    for (let k = 0; k <= 20; k += 1) {
      const t = orb.homeT + ((orb.arriveT - orb.homeT) * k) / 20;
      const distance = dist3(sample.debug.orbAt(orb, t).world, orb.sink);
      if (distance > prev + 1e-9) whipOk = false;
      prev = distance;
    }
    const endDistance = dist3(sample.debug.orbAt(orb, orb.arriveT).world, orb.sink);
    const returned = dist3(sample.debug.orbAt(orb, orb.arriveT - 0.06).world, orb.sink);
    if (!(drift < 1.6 && hovered < 1e-9)) hoverOk = false;
    if (!(returned > drift * 2 && endDistance <= 1e-12)) endOk = false;
  }
  h.check(hoverOk, `[${id}] 七颗血球先悬停（home 前 60ms 位移 <1.6 世界单位，位置 == 解析悬停点）`);
  h.check(whipOk, `[${id}] 回吸段到 caster 世界点的距离严格递减（每颗 21 个采样点）`);
  h.check(endOk, `[${id}] 回吸末点逐位 == 捕获的 caster.hit（≤1e-12）且末段位移远大于悬停抖动`);

  // (4) phases over the timeline: all seven burst, then all done; done orbs disappear after 0.2 s
  const early = sample.debug.orbsAt(0.2, { anchors, seed });
  h.check(early.length === 7 && early.every((orb) => orb.state.phase === "burst"), `[${id}] 0.2s 七颗血球都在迸出/悬停段`);
  const late = sample.debug.orbsAt(1.4, { anchors, seed });
  h.check(late.length === 7 && late.every((orb) => orb.state.phase === "done"), `[${id}] 1.4s 七颗血球全部回吸完成`);
  const vanished = host.plan(sample, 1.4, { seed }).items.all.filter((item) => /^life-steal-orb-\d$/.test(String(item.id)));
  h.check(vanished.length === 0, `[${id}] 1.4s 回吸完成后血球绘制项消失（彗尾已被吞没）`);

  // (5) caster crimson flush: per-pixel takeover through the host capability, and a fallback without it
  const blood = new Set(sample.debug.palette);
  const chest = project(anchors.orbs[0].sink);
  const tintCountAt = (t) => {
    const frame = host.render(sample, t, { seed });
    let count = 0;
    for (const fill of frame.fills) {
      if (!blood.has(fill.color)) continue;
      if ((fill.alpha ?? 1) < 0.2) continue;
      if (Math.hypot(fill.x + fill.w / 2 - chest.x, fill.y + fill.h / 2 - chest.y) > 34) continue;
      count += 1;
    }
    return count;
  };
  const flushItem = (() => {
    const plan = host.plan(sample, 1.2, { seed });
    return plan.items.all.find((item) => item.id === "life-steal-flush") ?? null;
  })();
  const tintHigh = tintCountAt(1.2);
  const tintLow = tintCountAt(0.3);
  h.check(Math.abs(sample.debug.flushAt(1.2) - 1) < 1e-9 && sample.debug.flushAt(0.3) === 0, `[${id}] flush 曲线：1.2s 满值 1.0 / 0.3s 尚未回吸 (0)`);
  h.check(!!flushItem && flushItem.source === "characterPixels" && flushItem.actor === "caster", `[${id}] 泛红项通过 characterPixels 逐像素接管 caster 精灵（source=${flushItem?.source}）`);
  h.check(tintHigh > 120 && tintLow === 0, `[${id}] 施法者泛红像素存在：1.2s 血色谱像素 ${tintHigh} 个（0.3s ${tintLow} 个）`);
  const fallbackItems = sample.frameAt(1.2, { seed, facing: DEFAULT_FACING, resolveAnchor: query });
  const fallbackFlush = fallbackItems.find((item) => item.id === "life-steal-flush");
  const fallbackCtx = createFakeCtx({ width: 320, height: 180 });
  for (const item of fallbackItems) item.draw(fallbackCtx, host.api.project);
  h.check(
    !!fallbackFlush && fallbackFlush.source === "fallback" && fallbackCtx.calls.filter((call) => call.op === "fillRect").length > 0,
    `[${id}] 无 characterPixels 能力时降级为红色光环且仍能绘制（source=fallback）`,
  );

  // (6) blood drops fall under gravity, land on the floor and leave stains that dry
  const dropsEarly = sample.debug.dropsFrom(anchors.wound, seed, 0.05);
  const dropsMid = sample.debug.dropsFrom(anchors.wound, seed, 0.6);
  const dropsLate = sample.debug.dropsFrom(anchors.wound, seed, 2.0);
  let dropOk = dropsEarly.length === timeline.dropCount;
  let landed = 0;
  for (const drop of dropsMid) {
    if (drop.falling) continue;
    landed += 1;
    if (Math.abs(drop.land.z) > EPS || drop.land.y === anchors.wound.y) dropOk = false;
  }
  let zOk = true;
  for (const drop of dropsEarly) if (drop.world.z < -EPS) zOk = false;
  h.check(dropOk && landed > 0 && zOk, `[${id}] ${dropsEarly.length} 滴血滴真实弹道：z≥0、落地 z=0（0.6s 已落地 ${landed} 滴）`);
  h.check(dropsLate.length === 0, `[${id}] 血渍在 2.0s 前干涸清理（残留 ${dropsLate.length} 滴）`);

  // (7) wound beat precision + floor stains are ground layer
  h.check(!!itemById(host.plan(sample, 0.01, { seed }), "life-steal-wound"), `[${id}] 0.01s 迸发帧存在创口/血滴绘制项`);
  h.check(!itemById(host.plan(sample, 0.005, { seed }), "life-steal-wound"), `[${id}] 命中拍精确：0.005s 还没有创口项`);
  const groundPlan = host.plan(sample, 0.6, { seed });
  const stainEntry = groundPlan.ground.find((entry) => entry.id === "life-steal-blood-ground");
  h.check(!!stainEntry && Math.abs(stainEntry.groundPoint.x - anchors.targetFeet.x) < EPS && Math.abs(stainEntry.groundPoint.y - anchors.targetFeet.y) < EPS, `[${id}] 血渍/创口池是 ground 层且对齐 target.feet@0.01s`);

  // (8) tail stays alive, duration cleanly empty
  const bg = backgroundFills(host, lifeSteal);
  const tailTrace = host.render(sample, d - 1e-3, { seed });
  h.check(!!itemById(host.plan(sample, d - 1e-3, { seed }), "life-steal-embers") && tailTrace.fills.length > bg + 5, `[${id}] duration-1e-3 仍有回吸余烬（${tailTrace.fills.length} vs 纯背景 ${bg} fills）`);
  h.check(sample.frameAt(d, { seed, facing: DEFAULT_FACING, resolveAnchor: query }).length === 0, `[${id}] duration 时刻清空`);

  // (9) real target pixels vs the captured wound anchor
  checkTargetPixelAlignment(h, host, sample, [timeline.hitT], "汲取创口");
}

// ---- soul-drain: soul funnel loop ---------------------------------------------------------------

function checkSoulDrain(h, host) {
  const sample = soulDrain;
  const id = sample.id;
  const d = sample.duration;
  const seed = sample.defaultSeed;
  const { timeline } = sample.debug;
  const project = (point) => host.api.project(point);
  const query = resolverFor(sample);
  h.section(`[${id}] acceptance: four souls dragged into the crystal`);

  // (1) upstream duration / loop / soul timing
  h.check(d === 3.2 && sample.loop === true, `[${id}] 上游 3.2s 循环保留 (duration=${d}, loop=true)`);
  h.check(timeline.durationMs === 3200 && timeline.soulCount === 4 && timeline.travelMs === 1450, `[${id}] 4 条灵魂 / 每条旅行 1.45s（上游 TRAVEL）`);

  // (2) soul birth phases are whole milliseconds and strictly derived from the loop phase
  let phaseOk = true;
  const borns = [0, 1, 2, 3].map((j) => sample.debug.soulBornMs(j, seed));
  h.check(borns.every((born) => born >= 0 && born < timeline.durationMs && born % 1 === 0), `[${id}] 灵魂出生时刻为整数毫秒 (${borns.join(",")}ms)`);
  let soulProbeMin = Infinity;
  let activeCounts = [];
  for (let i = 0; i < 160; i += 1) {
    const t = (i / 160) * d + 0.003;
    const { ms } = sample.debug.loopTime(t);
    const souls = sample.debug.soulsAt(t, { resolveAnchor: query, facing: DEFAULT_FACING, seed });
    if (souls.length !== 4) phaseOk = false;
    for (let j = 0; j < 4; j += 1) {
      if (souls[j].born !== borns[j]) phaseOk = false;
      if (souls[j].ageMs !== (ms - borns[j] + 3200) % 3200) phaseOk = false;
      if (!Number.isInteger(souls[j].ageMs)) phaseOk = false;
    }
    const active = souls.filter((soul) => soul.active);
    activeCounts.push(active.length);
    soulProbeMin = Math.min(soulProbeMin, active.length);
  }
  h.check(phaseOk, `[${id}] 4 条灵魂相位严格为 (ms - born + D) mod D 的整数毫秒（160 帧扫描）`);
  h.check(soulProbeMin >= 1, `[${id}] 任意帧至少 1 条灵魂在被抽取（最小 ${soulProbeMin}，最大 ${Math.max(...activeCounts)}）`);

  // (3) funnel geometry: 11 world streamlines from around the target chest into the vessel mouth
  const anchors = sample.debug.anchorsAt(query, DEFAULT_FACING);
  const lines = sample.debug.lineSpecs(anchors, seed);
  h.check(lines.length === timeline.lineCount && lines.length === 11, `[${id}] 漏斗由 ${lines.length} 条世界空间贝塞尔流线组成（上游 LINES=11）`);
  let lineOk = true;
  let spread = 0;
  for (const line of lines) {
    if (dist3(sample.debug.alongAt(line, 1), { x: anchors.vessel.x, y: anchors.vessel.y, z: anchors.vessel.z - 4 }) > EPS) lineOk = false;
    if (dist3(sample.debug.alongAt(line, 0), line.start) > EPS) lineOk = false;
    spread = Math.max(spread, dist3(line.start, anchors.source));
    if (dist3(line.start, anchors.source) > 60) lineOk = false;
  }
  h.check(lineOk && spread > 20, `[${id}] 流线从目标胸口附近散开（最远 ${spread.toFixed(1)} 世界单位）并精确收束到容器口`);
  const vesselOk = Math.abs(anchors.vessel.x - (anchors.casterChest.x + DEFAULT_FACING.x * timeline.vesselForward)) < EPS && Math.abs(anchors.vessel.z - (anchors.casterChest.z + timeline.vesselZ)) < EPS;
  h.check(vesselOk, `[${id}] 水晶容器是固定世界对象：caster.hit@0 前方 ${timeline.vesselForward} / 上方 ${timeline.vesselZ}（捕获于 t=0）`);

  // (4) each soul world point is exactly on its own streamline at u = (age/TRAVEL)^1.8
  let soulPathOk = true;
  for (let i = 0; i < 40; i += 1) {
    const t = (i / 40) * d + 0.005;
    for (const soul of sample.debug.soulsAt(t, { resolveAnchor: query, facing: DEFAULT_FACING, seed })) {
      if (!soul.active) continue;
      const expected = sample.debug.alongAt(soul.line, Math.pow(soul.ageMs / 1450, 1.8));
      if (dist3(soul.world, expected) > 1e-12) soulPathOk = false;
    }
  }
  h.check(soulPathOk, `[${id}] 每条灵魂世界点 == 自己流线上的 u=(age/TRAVEL)^1.8 处（40 帧 × 4 条）`);

  // (5) vessel flare is synchronised with each soul landing
  let pulseOk = true;
  const pulseDetails = [];
  for (let j = 0; j < 4; j += 1) {
    const landingMs = (borns[j] + timeline.travelMs) % timeline.durationMs;
    const atLanding = sample.debug.pulseAt(landingMs / 1000, seed);
    const before = sample.debug.pulseAt((landingMs - 50) / 1000, seed);
    const landings = sample.debug.landingsAt(landingMs / 1000, seed);
    pulseDetails.push(`${landingMs}ms:${atLanding.toFixed(2)}/${before.toFixed(2)}`);
    if (!(atLanding > 0.95 && before < 0.2 && landings[j].since === 0)) pulseOk = false;
  }
  h.check(pulseOk, `[${id}] 容器脉冲与灵魂落地同步：每次落地脉冲≈1、落地前 50ms≈0（${pulseDetails.join(",")}）`);
  const vesselWhite = (t) => {
    const { vessel } = sample.debug.anchorsAt(query, DEFAULT_FACING);
    const vesselPx = project(vessel);
    const frame = host.render(sample, t, { seed });
    let white = 0;
    for (const fill of frame.fills) {
      if (fill.color !== "#ffffff") continue;
      if (Math.hypot(fill.x + 0.5 - vesselPx.x, fill.y + 0.5 - vesselPx.y) < 16) white += 1;
    }
    return white;
  };
  const landing0 = ((borns[0] + timeline.travelMs) % timeline.durationMs) / 1000;
  const whiteAtLanding = vesselWhite(landing0);
  const whiteBefore = vesselWhite(landing0 - 0.05);
  h.check(whiteAtLanding > whiteBefore * 3 && whiteAtLanding > 20, `[${id}] 落地瞬间容器白热像素 ${whiteAtLanding} 个 > 落地前 ${whiteBefore} 个的 3 倍（逐次泛紫可在帧上检出）`);

  // (6) seam: five groups bit-identical on the effect trace, boundary neighbours non-empty, negative time normalised
  const seamBad = [];
  for (const t of [0, d * 0.23, d * 0.5, d * 0.83, d - 0.001]) {
    const a = effectHash(host, sample, t);
    const b = effectHash(host, sample, t + d);
    const c = effectHash(host, sample, t + 2 * d);
    if (!(a === b && b === c)) seamBad.push(t.toFixed(3));
  }
  h.check(seamBad.length === 0, `[${id}] 循环接缝 hash(t)==hash(t+D)==hash(t+2D) 5/5 组${seamBad.length ? ` (异常 ${seamBad.join(",")})` : ""}`);
  h.check(effectHash(host, sample, -0.31) === effectHash(host, sample, d - 0.31), `[${id}] 负时间归一到同一循环相位`);
  const seamBefore = effectTrace(host, sample, d - 2e-3);
  const seamAfter = effectTrace(host, sample, 2e-3);
  const ratio = Math.abs(seamBefore.pixels - seamAfter.pixels) / Math.max(seamBefore.pixels, seamAfter.pixels);
  h.check(seamBefore.pixels > 0 && seamAfter.pixels > 0 && ratio < 0.1, `[${id}] 接缝两侧无空白且像素数几乎不变（${seamBefore.pixels}/${seamAfter.pixels}，差 ${(ratio * 100).toFixed(1)}%）`);

  // (7) eight directions: the vessel/funnel rotate with facing while the souls' source stays fixed
  let facingOk = true;
  const vesselOffsets = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const facingQuery = resolverFor(sample, facing);
    const facingAnchors = sample.debug.anchorsAt(facingQuery, facing);
    const chest = facingAnchors.casterChest;
    const dx = facingAnchors.vessel.x - chest.x;
    const dy = facingAnchors.vessel.y - chest.y;
    if (Math.abs(dx - facing.x * timeline.vesselForward) > EPS || Math.abs(dy - facing.y * timeline.vesselForward) > EPS) facingOk = false;
    if (dist3(facingAnchors.source, query("target", "hit", 0)) > EPS) facingOk = false;
    vesselOffsets.add(`${round6(dx / timeline.vesselForward)},${round6(dy / timeline.vesselForward)}`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingOk && vesselOffsets.size >= 6, `[${id}] 八方向下容器沿着 facing 绕施法者旋转（${vesselOffsets.size} 个不同偏移），灵魂源头仍固定在 target.hit@0`);

  // (8) real target pixels vs the souls' source anchor
  checkTargetPixelAlignment(h, host, sample, [0], "灵魂抽取源");
}

// ---- runner -------------------------------------------------------------------------------------

export async function run(h) {
  const host = createSceneHost();
  for (const sample of ONCE_SAMPLES) await checkGenericOnce(h, host, sample);
  for (const sample of LOOP_SAMPLES) await checkGenericLoop(h, host, sample);
  checkIceLance(h, host);
  checkArcaneMissiles(h, host);
  checkLifeSteal(h, host);
  checkSoulDrain(h, host);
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