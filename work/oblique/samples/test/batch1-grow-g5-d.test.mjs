// GROW-C / G5 part D acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g5-d.test.mjs
//
// Covers the four impacts of the pixelfx impacts family, rebuilt for the fixed-camera oblique pixel prototype
// (all one-shot; upstream UIDs are the vendored byte-identical modules under ../vendor/pixelfx/src/fx/impacts/):
//   * blunt-hit (pixelfx impacts/blunt-hit, 0.9s): the blow is committed to `resolveAnchor("target","hit",0.03)`;
//     a white-hot lumpy blob cools to cream, nine inked wedges jab out and snap back (upstream wedge windows
//     0.015..0.04 / 0.04..0.06 / 0.09..0.14s), a squashed dust ring swells along the floor, five clods are knocked
//     off at chest height and bounce once to rest; target staged GAP=28 ahead on the selected facing, shoved 7;
//   * bullet-impact (pixelfx impacts/bullet-impact, 1.4s): a hot half-star opens away from the "wall" (the target
//     chest point is the wall), the nine spikes pointing back into the wall are clipped to ~30 %, sparks spray back
//     in a cone and bounce, wall chips tumble down, the pock mark cools through white/yellow/orange to soot and
//     fades at 1.35s; target staged GAP=28, shoved 4;
//   * crit-hit (pixelfx impacts/crit-hit, 0.9s): the upstream star key frames are preserved exactly (scale
//     1 -> 1.3 overshoot -> 1.05 settle -> 1.22 -> gone at 0.125s), the ring swells and tears into seven flying
//     arcs (0.03..0.40s), a 64px lens flare blooms (0.04..0.32s), 36 streaking sparks and 10 tumbling shards fly,
//     all shards land and rest inside the sample; target staged GAP=28, shoved 8 with a small knock-up;
//   * hit-spark (pixelfx impacts/hit-spark, 0.5s): the lopsided cross (long ray along the blow 33..37, stub 8..10,
//     arms 15..18 / 10..12, diagonal 5..7) with the upstream three-stage timing (0..0.025 / ..0.058 / ..0.092) and
//     the white diamond core (r 4 -> 3), sparks along the blow and six hot chips that tick the floor and bounce;
//     target staged GAP=28, shoved 4.
//
// Generic delivery floor (BATCH1-CONTRACT.md §10) for all four: interface, determinism, jump-to-time, eight
// facings, integer pixels, one-shot tail/cleanup, reference player under the DOM stub, and performance. For every
// sample the suite also asserts the case-specific physics/telemetry described above, the real target chest pixels
// against the hit anchor for all eight facings, and fixed-time capture invariance against a moving target.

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
import * as blunt from "../fx/blunt-hit.mjs";
import * as bullet from "../fx/bullet-impact.mjs";
import * as crit from "../fx/crit-hit.mjs";
import * as spark from "../fx/hit-spark.mjs";

export const title = "GROW-C G5-D impacts: blunt-hit + bullet-impact + crit-hit + hit-spark (fixed hit capture, world debris)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });
const WHITE = "#ffffff";
const HIT = 0.03;
const ACTOR_COLORS = new Set([...Object.values(CHARACTER_PALETTES.caster), ...Object.values(CHARACTER_PALETTES.target)]);

// Per-sample acceptance configuration (everything the shared impact checks need).
const CFG = Object.freeze({
  "blunt-hit": Object.freeze({
    duration: 0.9,
    gap: 28,
    knockback: 7,
    burstId: "blunt-burst",
    groundId: "blunt-pool",
    preId: "blunt-preimpact",
    burstEnd: 0.19,
    ringLife: 0.55,
    colorProbeT: 0.05,
    colorProbeAge: 0.02,
    colors: Object.freeze({ white: Object.freeze(["#ffffff"]), yellow: Object.freeze(["#fff3a6"]), orange: Object.freeze(["#ffae5c"]) }),
    debrisFn: "clodsOf",
    debrisPrefix: "blunt-clod-",
    debrisMin: 5,
    midPhase: "flash",
  }),
  "bullet-impact": Object.freeze({
    duration: 1.4,
    gap: 28,
    knockback: 4,
    burstId: "bullet-burst",
    groundId: "bullet-ground",
    preId: "bullet-tracer",
    burstEnd: 0.34,
    ringLife: 0.18,
    colorProbeT: 0.04,
    colorProbeAge: 0.01,
    colors: Object.freeze({ white: Object.freeze(["#ffffff"]), yellow: Object.freeze(["#fff3a6", "#ffe26b"]), orange: Object.freeze(["#ff8a2a", "#f2561d"]) }),
    debrisFn: "chipsOf",
    debrisPrefix: "bullet-chip-",
    debrisMin: 8,
    midPhase: "flash",
  }),
  "crit-hit": Object.freeze({
    duration: 0.9,
    gap: 28,
    knockback: 8,
    burstId: "crit-burst",
    groundId: "crit-ground",
    preId: "crit-preimpact",
    burstEnd: 0.49,
    ringLife: 0.4,
    colorProbeT: 0.045,
    colorProbeAge: 0.015,
    colors: Object.freeze({ white: Object.freeze(["#ffffff"]), yellow: Object.freeze(["#fff09a", "#ffc23d"]), orange: Object.freeze(["#ff7a2a"]) }),
    debrisFn: "shardsOf",
    debrisPrefix: "crit-shard-",
    debrisMin: 10,
    midPhase: "flash",
  }),
  "hit-spark": Object.freeze({
    duration: 0.5,
    gap: 28,
    knockback: 4,
    burstId: "hit-spark-burst",
    groundId: "hit-spark-ground",
    preId: "hit-spark-preimpact",
    burstEnd: 0.14,
    ringLife: 0.16,
    colorProbeT: 0.035,
    colorProbeAge: 0.005,
    colors: Object.freeze({ white: Object.freeze(["#ffffff"]), yellow: Object.freeze(["#ffe26b"]), orange: Object.freeze(["#ff8a2a"]) }),
    debrisFn: "chipsOf",
    debrisPrefix: "hit-spark-chip-",
    debrisMin: 6,
    midPhase: "reach",
  }),
});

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

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) -------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(sample.loop === false, `[${id}] impacts group is one-shot (loop=false)`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
  h.check(typeof sample.description === "string" && sample.description.length > 8, `[${id}] description`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] keyframes 4–7 (${sample.keyframes?.length})`);
  const keyTimes = (sample.keyframes ?? []).map((key) => key.t);
  h.check(
    keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])),
    `[${id}] keyframes 严格递增且在 [0,${sample.duration}] 内`,
  );
  h.check(typeof sample.debug === "object" && sample.debug !== null && typeof sample.debug.timeline === "object", `[${id}] debug 遥测钩子（含 timeline）`);
  h.check(typeof sample.debug.hitCapture === "function" && typeof sample.debug.phaseAt === "function" && typeof sample.debug.stateAt === "function", `[${id}] debug.hitCapture/phaseAt/stateAt`);
  h.check(typeof sample.scene?.target?.moveAt === "function", `[${id}] export scene.target.moveAt（facing 相对位移）`);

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

// ---- shared impact acceptance: staging / fixed capture / debris / core lifecycle ----------------
/** Target staged GAP ahead of the caster along the selected facing and shoved KNOCKBACK along it. */
function checkStaging(h, host, sample, cfg) {
  const id = sample.id;
  const seed = sample.defaultSeed;
  const hitT = HIT;
  h.section(`[${id}] acceptance: facing-relative staging + knock-back`);
  let stagingOk = true;
  let preHitOk = true;
  let knockOk = true;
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
    if (!(Math.abs(gapLen - cfg.gap) <= 1e-6 && Math.abs(cos - 1) <= 1e-6 && Math.abs(targetStart.z) <= EPS)) stagingOk = false;
    if (dist3(targetStart, sample.debug.targetMoveAt(0, { facing: f })) > EPS) stagingOk = false;
    // the shove starts exactly at the hit beat: the target is still on its staged spot at hitT
    if (dist3(facingQuery("target", "feet", hitT), targetStart) > EPS) preHitOk = false;
    const targetEnd = facingQuery("target", "feet", sample.duration);
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * cfg.knockback) > 1e-6 || Math.abs(knock.y - f.y * cfg.knockback) > 1e-6) knockOk = false;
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
  h.check(stagingOk, `[${id}] 八方向目标都在施法者正前方 facing 方向 ${cfg.gap} 世界单位（随朝向旋转，贴地）`);
  h.check(preHitOk, `[${id}] 命中拍（${hitT}s）前目标仍在编近位置（击退从命中开始）`);
  h.check(knockOk, `[${id}] 八方向整段沿 facing 击退 ${cfg.knockback} 世界单位 (1e-6; ${details.join(", ")})`);
  h.check(forwardOk, `[${id}] 八方向击退沿 facing 单调推进`);
}

/** Fixed-time captures reach the frame unrounded and do not follow a moved body (moving-target invariance). */
function checkFixedCaptures(h, host, sample, cfg) {
  const id = sample.id;
  h.section(`[${id}] acceptance: fixed-time capture (moving target / jump-frame invariance)`);
  const seed = sample.defaultSeed;
  const query = resolverFor(sample);
  const cap = sample.debug.hitCapture(query);
  const hit = query("target", "hit", HIT);
  h.check(dist3(cap.hit, hit) < EPS && dist3(cap.targetFeet, query("target", "feet", HIT)) < EPS, `[${id}] hitCapture == resolveAnchor(target,hit/feet,0.03) (1e-9)`);
  const hitPlan = host.plan(sample, HIT, { seed });
  const item = itemById(hitPlan, cfg.burstId);
  h.check(!!item && !!item.hitWorld && dist3(item.hitWorld, hit) < EPS, `[${id}] 命中帧 ${cfg.burstId}.hitWorld == 捕获受击点 (1e-9)`);
  h.check(!!item && item.actor === "target" && item.relativeOrder === 1, `[${id}] ${cfg.burstId} 贴合 target（actor=target, relativeOrder=1）`);
  h.check(
    !!item && Math.abs(item.groundPoint.x - hit.x) < EPS && Math.abs(item.groundPoint.y - hit.y) < EPS,
    `[${id}] ${cfg.burstId}.groundPoint == 捕获受击点的地面投影 (1e-9)`,
  );
  const snapshotHit = planAnchor(hitPlan, "target", "hit");
  h.check(!!snapshotHit && dist3(snapshotHit, hit) < EPS, `[${id}] 场景 plan.anchors 的 target.hit == 样板固定时刻取点 (1e-9)`);

  // variant: the target body is moved *after* the capture beat; the captured geometry must not shift
  const moveAfter = 0.2;
  const moveAmount = 24;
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
  const baseFeet = query("target", "feet", sample.duration - 0.02);
  const variantFeet = variantQuery("target", "feet", sample.duration - 0.02);
  h.check(dist2(baseFeet, variantFeet) > 10, `[${id}] 变体场景在尾段确实把目标移到别处（位移 ${dist2(baseFeet, variantFeet).toFixed(1)} 世界单位）`);
  const variantPlan = host.plan(variant, HIT, { seed });
  const variantItem = itemById(variantPlan, cfg.burstId);
  h.check(!!variantItem && dist3(variantItem.hitWorld, hit) < EPS, `[${id}] 后段位移改变后，命中帧固定时刻捕获仍逐点相等 (1e-9)`);
  const baseGround = host.plan(sample, HIT + 0.02, { seed }).items.all.filter((entry) => entry.groundPoint);
  const variantGround = host.plan(variant, HIT + 0.02, { seed }).items.all.filter((entry) => entry.groundPoint);
  let groundFrozen = baseGround.length > 0 && baseGround.length === variantGround.length;
  for (let i = 0; i < baseGround.length && groundFrozen; i += 1) {
    if (Math.abs(baseGround[i].groundPoint.x - variantGround[i].groundPoint.x) > EPS) groundFrozen = false;
    if (Math.abs(baseGround[i].groundPoint.y - variantGround[i].groundPoint.y) > EPS) groundFrozen = false;
  }
  h.check(groundFrozen, `[${id}] 命中拍地面/空中项的 groundPoint 为固定时刻捕获，不追随后段位移`);
}

/** Debris bodies: real z arcs, one floor bounce, rest at z = 0 exactly, and their world items are drawn. */
function checkDebris(h, host, sample, cfg) {
  const id = sample.id;
  const seed = sample.defaultSeed;
  h.section(`[${id}] acceptance: debris ballistics (z up -> down, bounce, rest on the floor)`);
  const query = resolverFor(sample);
  const specs = sample.debug[cfg.debrisFn](query, DEFAULT_FACING, seed);
  h.check(specs.length >= cfg.debrisMin, `[${id}] ${cfg.debrisFn} 数量 ${specs.length} >= ${cfg.debrisMin}`);
  let rises = true;
  let descends = true;
  let onFloor = true;
  let landsInside = true;
  const details = [];
  for (const spec of specs) {
    const spawnZ = spec.zAt(spec.spawnT);
    if (!(spec.peakZ > spawnZ + 0.2)) rises = false;
    const justAfter = spec.zAt(spec.spawnT + 0.04);
    if (!(justAfter > spawnZ)) rises = false;
    let maxZ = -Infinity;
    let maxT = spec.spawnT;
    for (let t = spec.spawnT; t <= Math.min(sample.duration, spec.landT + 0.05); t += 0.01) {
      const z = spec.zAt(t);
      if (z < -EPS) onFloor = false;
      if (z > maxZ) {
        maxZ = z;
        maxT = t;
      }
    }
    if (!(maxT < spec.landT)) descends = false;
    if (Math.abs(spec.zAt(spec.landT + 0.03)) > EPS) onFloor = false;
    if (!(spec.landT <= sample.duration + EPS)) landsInside = false;
    details.push(`${spec.i}:${spawnZ.toFixed(1)}→${spec.peakZ.toFixed(1)}@${(spec.firstLandT - spec.spawnT).toFixed(2)}s`);
  }
  h.check(rises, `[${id}] 每个碎片都先被抛起（z 峰值 > 出生高度）`);
  h.check(descends, `[${id}] 每个碎片达到 z 峰值后下落（峰值时刻早于落地时刻）`);
  h.check(onFloor, `[${id}] 碎片全程 z >= 0、落定后 z 精确为 0（不穿地）`);
  h.check(landsInside, `[${id}] 全部碎片在样板时长内落地（最晚 ${Math.max(...specs.map((spec) => spec.landT)).toFixed(2)}s ≤ ${sample.duration}s）`);
  const plan = host.plan(sample, HIT + 0.1, { seed });
  const items = plan.items.all.filter((entry) => String(entry.id).startsWith(cfg.debrisPrefix));
  h.check(items.length === specs.length, `[${id}] 空中碎片各自是独立 world 项（${items.length} 项，逐项深度排序）`);
  let pointsOk = true;
  let moved = false;
  const resting = new Set();
  for (const entry of items) {
    if (!entry.groundPoint || !Number.isFinite(entry.groundPoint.x) || !Number.isFinite(entry.groundPoint.y)) pointsOk = false;
    const spec = specs.find((candidate) => entry.id === `${cfg.debrisPrefix}${candidate.i}`);
    if (spec) {
      if (spec.zAt(HIT + 0.1) > 0.3) moved = true;
      if (spec.zAt(sample.duration) <= EPS) resting.add(spec.i);
    }
  }
  h.check(pointsOk, `[${id}] 每个碎片项都带有限的 groundPoint（宿主可排序）`);
  h.check(moved, `[${id}] 命中后 0.1s 仍有碎片在空中（真实高度）`);
  h.check(resting.size === specs.length, `[${id}] 时长结束时全部碎片已落地（${resting.size}/${specs.length} 静止）`);
  h.check(new Set(details).size === specs.length, `[${id}] 碎片弹道遥测互不相同（每颗独立随机；${details.slice(0, 3).join(", ")} …）`);
}

/** Core impacts acceptance: hit anchor, burst lifecycle, colours, shock ring, ground point. */
function checkImpactCore(h, host, sample, cfg) {
  const id = sample.id;
  const seed = sample.defaultSeed;
  h.section(`[${id}] acceptance: hit capture / burst lifecycle / colour layers / shock ring`);
  // upstream duration must be preserved exactly
  h.check(sample.duration === cfg.duration && sample.debug.timeline.duration === cfg.duration, `[${id}] upstream 时长 ${cfg.duration}s 不变`);
  h.check(sample.debug.timeline.hit === HIT, `[${id}] 命中拍 0.03s（上游 hits/create 时刻）`);
  h.check(sample.debug.timeline.gap === cfg.gap && sample.debug.timeline.knockback === cfg.knockback, `[${id}] GAP=${cfg.gap} / 击退 ${cfg.knockback}（命中后沿 facing）`);

  const query = resolverFor(sample);
  const cap = sample.debug.hitCapture(query);
  const hit = query("target", "hit", HIT);
  h.check(dist3(cap.hit, hit) < EPS, `[${id}] hitCapture.hit == resolveAnchor(target,hit,0.03) (1e-9)`);
  const hitPx = host.api.project(cap.hit);

  // burst item lifecycle: absent before the hit, present at/after it, cleaned up after its life
  const before = host.plan(sample, HIT - 0.005, { seed });
  const atHit = host.plan(sample, HIT, { seed });
  const afterHit = host.plan(sample, HIT + 0.02, { seed });
  h.check(!itemById(before, cfg.burstId), `[${id}] HIT-5ms 没有爆发 item（预警项 ${cfg.preId} 存在）`);
  h.check(!!itemById(before, cfg.preId), `[${id}] HIT 前有极短预警项 ${cfg.preId}`);
  h.check(!!itemById(atHit, cfg.burstId), `[${id}] HIT 当帧爆发 item ${cfg.burstId} 出现`);
  h.check(!!itemById(afterHit, cfg.burstId), `[${id}] HIT+20ms 爆发仍在展开`);
  h.check(!itemById(host.plan(sample, HIT + cfg.burstEnd + 0.05, { seed }), cfg.burstId), `[${id}] ${(cfg.burstEnd + 0.05).toFixed(2)}s 后爆发项已清理`);
  h.check(!itemById(atHit, cfg.preId), `[${id}] HIT 当帧预警项已消失`);

  // lifecycle phases
  const phases = [sample.debug.phaseAt(HIT - 1e-4), sample.debug.phaseAt(HIT), sample.debug.phaseAt(HIT + 0.05), sample.debug.phaseAt(sample.duration)];
  h.check(
    phases[0] === "windup" && phases[1] === "flash" && phases[2] === cfg.midPhase && phases[3] === "done",
    `[${id}] phaseAt 阶段 windup→flash→${cfg.midPhase}→done (${phases.join("→")})`,
  );

  // white flash at the captured point: much stronger at the hit than just before it
  const hitFrame = host.render(sample, HIT + 0.01, { seed });
  const preFrame = host.render(sample, HIT - 0.012, { seed });
  const flash = whitePixelCount(hitFrame, hitPx, 14);
  const preFlash = whitePixelCount(preFrame, hitPx, 14);
  h.check(flash >= 12 && flash > preFlash + 8, `[${id}] 命中后受击点白闪 (${flash} px) 明显强于命中前 (${preFlash} px)`);

  // three colour tiers at the captured point (white / bright yellow / orange)
  const colorFrame = host.render(sample, cfg.colorProbeT, { seed });
  const whiteCount = countColorsNear(colorFrame, [hitPx], 26, new Set(cfg.colors.white));
  const yellowCount = countColorsNear(colorFrame, [hitPx], 26, new Set(cfg.colors.yellow));
  const orangeCount = countColorsNear(colorFrame, [hitPx], 26, new Set(cfg.colors.orange));
  h.check(whiteCount >= 3 && yellowCount >= 3 && orangeCount >= 1, `[${id}] 受击点附近颜色层次 白/亮黄/橙 同时存在 (white ${whiteCount} / yellow ${yellowCount} / orange ${orangeCount})`);

  // ground item pinned to the captured target feet
  const groundItem = itemById(atHit, cfg.groundId);
  h.check(
    !!groundItem && !!groundItem.groundPoint && Math.abs(groundItem.groundPoint.x - cap.targetFeet.x) < EPS && Math.abs(groundItem.groundPoint.y - cap.targetFeet.y) < EPS,
    `[${id}] 地面项 ${cfg.groundId}.groundPoint == 捕获 target.feet@0.03 (1e-9)`,
  );

  // shock ring grows with age and disappears after its life
  const early = sample.debug.shockRadius(0.005);
  const mid = sample.debug.shockRadius(0.08);
  h.check(mid > early && mid > 4, `[${id}] 冲击半径随 age 增大 (${early.toFixed(2)} → ${mid.toFixed(2)})`);
  h.check(sample.debug.shockRadius(cfg.ringLife + 1e-6) === 0, `[${id}] 冲击半径在 ${cfg.ringLife}s 后归零（消失）`);
  h.check(sample.debug.shockRadius(-0.01) === 0, `[${id}] 命中前冲击半径 0（未提前爆发）`);

  // telemetry state
  const state = sample.debug.stateAt({ resolveAnchor: query, t: HIT + 0.02, facing: DEFAULT_FACING });
  h.check(!!state && Math.abs(state.t - (HIT + 0.02)) < EPS && state.phase === "flash" && dist3(state.hit, hit) < EPS, `[${id}] stateAt 返回命中后的阶段与固定受击点`);

  checkDebris(h, host, sample, cfg);
}

/** Eight facings: the captured hit/feet anchors and the impact item rotate exactly with the scene facing. */
function checkEightDirections(h, host, sample, cfg) {
  const id = sample.id;
  const seed = sample.defaultSeed;
  h.section(`[${id}] acceptance: eight-direction capture, hitWorld and white flash`);
  let anchorsOk = true;
  let frameOk = true;
  let flashOk = true;
  let crispOk = true;
  const facingHashes = new Set();
  const details = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(sample, f);
    const hit = facingQuery("target", "hit", HIT);
    const feet = facingQuery("target", "feet", HIT);
    const feetNow = { x: feet.x, y: feet.y };
    const cap = sample.debug.hitCapture(facingQuery, f);
    if (dist3(cap.hit, hit) > EPS) anchorsOk = false;
    const plan = host.plan(sample, HIT, { seed, facing: f });
    const item = itemById(plan, cfg.burstId);
    if (!item || !item.hitWorld || dist3(item.hitWorld, hit) > EPS) frameOk = false;
    if (!item || Math.abs(item.groundPoint.x - hit.x) > EPS || Math.abs(item.groundPoint.y - hit.y) > EPS) frameOk = false;
    const snapshot = plan.anchors.find((entry) => entry.actor === "target" && entry.hook === "hit");
    if (!snapshot || dist3(snapshot.world, hit) > EPS) anchorsOk = false;
    const frame = host.render(sample, HIT + 0.01, { seed, facing: f });
    const preFrame = host.render(sample, HIT - 0.012, { seed, facing: f });
    const hitPx = host.api.project(hit);
    const flash = whitePixelCount(frame, hitPx, 14);
    const preFlash = whitePixelCount(preFrame, hitPx, 14);
    if (!(flash > preFlash && flash >= 12)) flashOk = false;
    if (nonIntegerFills(frame).length) crispOk = false;
    facingHashes.add(frame.hash);
    details.push(`${direction.id}:${flash}px`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(anchorsOk, `[${id}] 八方向 hitCapture/plan.anchors 都等于 resolveAnchor(target,hit,0.03) (1e-9)`);
  h.check(frameOk, `[${id}] 八方向命中帧 ${cfg.burstId}.hitWorld/groundPoint 均等于该方向捕获点 (1e-9)`);
  h.check(flashOk, `[${id}] 八方向命中后受击点都有白闪（且强于命中前）(${details.join(", ")})`);
  h.check(crispOk, `[${id}] 八方向命中帧全部落在整数像素`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);
  // the ground item also rotates with the facing
  const feetChecks = EIGHT_DIRECTIONS.map((direction) => {
    const facingQuery = resolverFor(sample, direction.facing);
    const feet = facingQuery("target", "feet", HIT);
    const plan = host.plan(sample, HIT, { seed, facing: direction.facing });
    const ground = itemById(plan, cfg.groundId);
    return !!ground && Math.abs(ground.groundPoint.x - feet.x) < EPS && Math.abs(ground.groundPoint.y - feet.y) < EPS;
  });
  h.check(feetChecks.every(Boolean), `[${id}] 八方向地面项 groundPoint == 该方向 target.feet@0.03 (1e-9)`);
}

// ---- real target pixels vs hit anchors (scene facing vs sprite facing separation) ----------------
function checkTargetPixelAlignment(h, host, sample) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  let east = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", HIT, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sample, HIT, { seed: sample.defaultSeed, facing });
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
    const caster = resolveSceneAnchor("caster", "feet", HIT, { facing, registry });
    const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: { x: dir.x / len, y: dir.y / len },
      sceneFacing: facing,
      time: HIT,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 1.5, `[${id}] 八方向真实目标胸口像素与 resolveAnchor(target,hit,0.03s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px）`);
  h.check(snapshotOk, `[${id}] 八方向 characterPixels 像素快照与同一帧精灵/命中挂点一致（≤2.5px）`);
  h.check(east && east.best <= 1.5, `[${id}] 朝东命中帧胸口像素距命中挂点 ${east ? east.best.toFixed(2) : "∞"}px`);
}

// ---- blunt-hit specific acceptance --------------------------------------------------------------
function checkBluntHit(h, host) {
  const id = "blunt-hit";
  const seed = blunt.defaultSeed;
  const { timeline } = blunt.debug;
  h.section(`[${id}] acceptance: white-hot lumpy blob -> cream, inked wedges, squashed dust ring, clods`);
  h.check(blunt.duration === 0.9 && timeline.duration === 0.9 && timeline.hit === HIT, `[${id}] 上游 0.9s / 命中 0.03s 不变`);
  h.check(timeline.blobCool === 0.09 && timeline.blobEnd === 0.11, `[${id}] 白热团冷却窗口 0.09s、最后奶油帧 0.11s（上游两帧 0.058s 略延展，见 description）`);

  // upstream wedge table: nine wedges, own jab/pace/snap-back per wedge
  const wedges = blunt.debug.wedgesOf(seed);
  const wedgeWindowsOk = wedges.length === 9 && wedges.every((wedge) => wedge.t0 >= 0.015 && wedge.t0 <= 0.04 && wedge.out >= 0.04 && wedge.out <= 0.06 && wedge.back >= 0.09 && wedge.back <= 0.14);
  h.check(wedgeWindowsOk, `[${id}] 九个楔形墨刺 t0 0.015~0.04s / 外戳 0.04~0.06s / 回弹 0.09~0.14s（上游 wedges 表）`);
  h.check(wedges.every((wedge, i) => i === 0 || wedge.angle !== wedges[i - 1].angle), `[${id}] 九刺角度互不相同（绕受击点分布）`);

  // the squashed dust ring: 30 rim puffs + five billowing off the top
  const puffs = blunt.debug.puffsOf(seed);
  h.check(puffs.length === 35 && puffs.filter((puff) => !puff.billow).length === 30 && puffs.filter((puff) => puff.billow).length === 5, `[${id}] 尘环 30 个外抛 puff + 5 个上卷 puff（共 ${puffs.length}）`);
  h.check(puffs.every((puff) => puff.life > 0.3 && puff.life < 0.9 && puff.t0 >= 0 && puff.t0 <= 0.07), `[${id}] 每个 puff 有独立 life/t0（膨胀后漂移淡出）`);

  // white-hot blob cools to cream: white at the hit, cream colours later
  const cap = blunt.debug.hitCapture(resolverFor(blunt));
  const hitPx = host.api.project(cap.hit);
  const hotFrame = host.render(blunt, HIT + 0.01, { seed });
  const coolFrame = host.render(blunt, HIT + 0.08, { seed });
  const whiteHot = countColorsNear(hotFrame, [hitPx], 18, new Set(["#ffffff"]));
  const cream = countColorsNear(coolFrame, [hitPx], 24, new Set(["#dccab4", "#f6ead2", "#b09c90"]));
  const whiteCool = countColorsNear(coolFrame, [hitPx], 24, new Set(["#ffffff"]));
  h.check(whiteHot >= 8, `[${id}] HIT+10ms 白热块状团有纯白核心 (${whiteHot} px)`);
  h.check(cream >= 10 && whiteCool < whiteHot * 3, `[${id}] HIT+80ms 冷却成奶油色 (cream ${cream} px, white ${whiteCool} px)`);

  // dust ring radius expands with age and stops
  const ringSamples = [0.005, 0.05, 0.15, 0.3, 0.5].map((age) => blunt.debug.shockRadius(age));
  h.check(ringSamples.every((value, i) => i === 0 || value >= ringSamples[i - 1] - 1e-9) && ringSamples[4] > 40, `[${id}] 压扁尘环半径随 age 单调扩张 (${ringSamples.map((value) => value.toFixed(1)).join(" → ")})`);
  h.check(blunt.debug.shockRadius(0.55) === 0 && blunt.debug.shockRadius(0.6) === 0, `[${id}] 0.55s 后尘环消失`);

  // clods: five ballistics at chest height, all land and rest flat before the end
  const clods = blunt.debug.clodsOf(resolverFor(blunt), DEFAULT_FACING, seed);
  h.check(clods.length === 5 && clods.every((spec) => spec.z0 > 13 && spec.landT <= 0.9), `[${id}] 5 个土块从胸口高度抛出且在 0.9s 内落定`);

  // hit before/after: the ground layer is painted from the hit on (soot scuff) but not before
  const preFrame = host.render(blunt, HIT - 0.012, { seed });
  h.check(whitePixelCount(preFrame, hitPx, 8) < whitePixelCount(hotFrame, hitPx, 8), `[${id}] 命中前只有短促预警（白闪远弱于命中帧）`);

  checkStaging(h, host, blunt, CFG["blunt-hit"]);
  checkFixedCaptures(h, host, blunt, CFG["blunt-hit"]);
  checkImpactCore(h, host, blunt, CFG["blunt-hit"]);
  checkEightDirections(h, host, blunt, CFG["blunt-hit"]);
  checkTargetPixelAlignment(h, host, blunt);
}

// ---- bullet-impact specific acceptance ----------------------------------------------------------
function checkBulletImpact(h, host) {
  const id = "bullet-impact";
  const seed = bullet.defaultSeed;
  const { timeline } = bullet.debug;
  h.section(`[${id}] acceptance: half star open away from the wall, backward spark cone, cooling pock`);
  h.check(bullet.duration === 1.4 && timeline.duration === 1.4 && timeline.hit === HIT, `[${id}] 上游 1.4s / 命中 0.03s 不变`);
  h.check(timeline.pockCool === 0.9 && timeline.pockFade[0] === 0.95 && timeline.pockFade[1] === 1.3, `[${id}] 弹孔冷却 0.9s / 尾段淡出 0.95~1.30s（上游 heatAt/fade 不变）`);

  // half star: nine spikes, the wallward ones clipped to ~30 %, the outward ones biased long
  const spikes = bullet.debug.spikesOf(seed);
  const wallward = spikes.filter((spike) => spike.wallward);
  const outward = spikes.filter((spike) => !spike.wallward);
  h.check(spikes.length === 9 && wallward.length >= 1 && outward.length >= 1, `[${id}] 9 根半星刺分为朝墙 ${wallward.length} / 朝外 ${outward.length}`);
  h.check(wallward.every((spike) => spike.len <= spike.baseLen * 0.43), `[${id}] 朝墙的刺被截短到 ≤43% 基准长（上游 s.len *= 0.3 + 前向偏置）`);
  h.check(outward.some((spike) => spike.len > spike.baseLen * 1.5), `[${id}] 朝外的刺受前向偏置拉长（>1.5× 基准）`);

  // sparks spray back off the wall: mean forward component along the blow is negative
  const cone = bullet.debug.sparkConeMean(resolverFor(bullet), DEFAULT_FACING, seed);
  h.check(cone < -50, `[${id}] 火花锥向后（沿 facing 平均速度分量 ${cone.toFixed(1)} < -50）`);
  h.check(bullet.debug.sparksOf(resolverFor(bullet), DEFAULT_FACING, seed).length === 18, `[${id}] 18 颗向后火花（上游 18）`);

  // pock mark cools white -> soot and fades at the very end
  h.check(bullet.debug.pockHeat(0.02) > 0.9 && bullet.debug.pockHeat(0.6) < 0.3, `[${id}] 弹孔热度随时间冷却 (${bullet.debug.pockHeat(0.02).toFixed(2)} → ${bullet.debug.pockHeat(0.6).toFixed(2)})`);
  h.check(bullet.debug.pockFade(0.02) > 0.99 && bullet.debug.pockFade(1.2) < 0.3 && bullet.debug.pockFade(1.35) === 0, `[${id}] 弹孔焦痕保留到 1.2s、1.35s 淡出（上游尾段）`);
  const latePlan = host.plan(bullet, 1.2, { seed });
  h.check(!!itemById(latePlan, "bullet-pock"), `[${id}] 1.2s 弹孔焦痕仍在（冷却成焦痕）`);

  // incoming tracer: closes on the wall and reaches it exactly at the hit beat
  const cap = bullet.debug.hitCapture(resolverFor(bullet));
  const headDist = (t) => Math.hypot(bullet.debug.tracerAt(t, cap).head.x - cap.hit.x, bullet.debug.tracerAt(t, cap).head.y - cap.hit.y, bullet.debug.tracerAt(t, cap).head.z - cap.hit.z);
  h.check(headDist(0) > 40 && headDist(0.015) < headDist(0) && headDist(HIT) < EPS, `[${id}] 弹道曳光逐帧接近并在 0.03s 精确到达受击点 (${headDist(0).toFixed(1)} → ${headDist(0.015).toFixed(1)} → ${headDist(HIT).toFixed(2)})`);
  h.check(!itemById(host.plan(bullet, HIT + 0.02, { seed }), "bullet-tracer"), `[${id}] 命中后曳光项消失`);

  // chips: stone-coloured wall chips tumble down, bounce and rest inside the sample
  const chips = bullet.debug.chipsOf(resolverFor(bullet), DEFAULT_FACING, seed);
  h.check(chips.length === 8 && chips.every((spec) => spec.landT <= bullet.duration), `[${id}] 8 块墙面碎屑都有真实弹道且在 1.4s 内落定`);
  h.check(bullet.debug.sparkConeMean(resolverFor(bullet), { x: 0, y: 1 }, seed) < -50, `[${id}] 朝南时火花锥同样向后（与朝向无关的世界空间锥）`);

  checkStaging(h, host, bullet, CFG["bullet-impact"]);
  checkFixedCaptures(h, host, bullet, CFG["bullet-impact"]);
  checkImpactCore(h, host, bullet, CFG["bullet-impact"]);
  checkEightDirections(h, host, bullet, CFG["bullet-impact"]);
  checkTargetPixelAlignment(h, host, bullet);
}

// ---- crit-hit specific acceptance ---------------------------------------------------------------
function checkCritHit(h, host) {
  const id = "crit-hit";
  const seed = crit.defaultSeed;
  const { timeline } = crit.debug;
  h.section(`[${id}] acceptance: upstream star key frames / broken ring / lens flare / shards`);
  h.check(crit.duration === 0.9 && timeline.duration === 0.9 && timeline.hit === HIT, `[${id}] 上游 0.9s / 命中 0.03s 不变`);
  h.check(crit.debug.starKeys.length === 5 && crit.debug.starKeys[4].length === 1 && crit.debug.starKeys[4][0] === 0.125, `[${id}] 上游 KEYS 5 个关键帧、星爆 0.125s 结束`);

  // the starburst slams in white, overshoots, settles, punches again, then breaks up
  const stageAt = (age) => crit.debug.starStage(age);
  const s0 = stageAt(0.01);
  const s1 = stageAt(0.03);
  const s2 = stageAt(0.07);
  const s3 = stageAt(0.1);
  h.check(!!s0 && s0.scale === 1 && s0.colors[3] === 7 && s0.colors[0] === 6, `[${id}] 第一帧白色砸入（scale 1，core 白、rim 近白）`);
  h.check(!!s1 && s1.scale === 1.3 && s1.scale > s0.scale, `[${id}] 0.03s 过冲 (scale ${s1.scale} > 1)`);
  h.check(!!s2 && s2.scale === 1.05 && s2.thick < s1.thick, `[${id}] 0.07s 回落到 1.05 并变薄 (thick ${s2.thick})`);
  h.check(!!s3 && s3.scale === 1.22 && s3.thick < 0.5, `[${id}] 0.10s 再次展开 1.22 但只剩细骨`);
  h.check(stageAt(0.13) === null, `[${id}] 0.125s 后星爆清除`);

  // the ring swells, then breaks into flying arcs that drift out and cool
  const r0 = crit.debug.ringState(0.06);
  const r1 = crit.debug.ringState(0.2);
  const r2 = crit.debug.ringState(0.35);
  h.check(r0.alive && r1.alive && r2.alive && r1.radius > r0.radius && r2.radius > r1.radius, `[${id}] 环半径随时间扩张 (${r0.radius.toFixed(1)} → ${r1.radius.toFixed(1)} → ${r2.radius.toFixed(1)})`);
  h.check(r0.brk < r1.brk && r1.brk > r0.brk && r2.brk >= 1, `[${id}] 环破碎成飞弧（brk ${r0.brk.toFixed(2)} → ${r1.brk.toFixed(2)} → ${r2.brk.toFixed(2)}）`);
  h.check(crit.debug.ringSegments(seed).length === 7 && crit.debug.ringSegments(seed).every((seg) => seg.gap > 0.5 && seg.dr > 0), `[${id}] 7 段弧各有 gap/dr（上游 brokenRing segs）`);
  h.check(crit.debug.ringState(0.41).alive === false, `[${id}] 0.40s 后环消失`);

  // lens flare blooms as the star collapses
  const f1 = crit.debug.flareLength(0.06);
  const f2 = crit.debug.flareLength(0.25);
  h.check(f1 > 40 && f2 < f1 && f2 > 0, `[${id}] 光晕随星爆收拢绽开又收束 (${f1.toFixed(1)} → ${f2.toFixed(1)})`);
  h.check(crit.debug.flareLength(0.03) === 0 && crit.debug.flareLength(0.32) === 0 && crit.debug.flareLength(0.4) === 0, `[${id}] 光晕只在 0.04~0.32s 存在`);

  // streaking sparks along the blow + tumbling shards that all land inside the sample
  const cone = crit.debug.sparkConeMean(resolverFor(crit), DEFAULT_FACING, seed);
  h.check(cone > 100, `[${id}] 拉丝火花沿打击方向（沿 facing 平均速度分量 ${cone.toFixed(1)} > 100）`);
  const shards = crit.debug.shardsOf(resolverFor(crit), DEFAULT_FACING, seed);
  h.check(shards.length === 10 && shards.every((spec) => spec.landT <= crit.duration), `[${id}] 10 块碎片全部在 0.9s 内落地（最晚 ${Math.max(...shards.map((spec) => spec.landT)).toFixed(2)}s）`);
  h.check(shards.every((spec) => spec.size >= 2 && spec.size <= 4.5), `[${id}] 碎片尺寸 2~4.5（上游 s 2..4.5）`);

  // the crit throws the target back with a small knock-up
  const midFeet = resolverFor(crit)("target", "feet", HIT + 0.21);
  const endFeet = resolverFor(crit)("target", "feet", crit.duration);
  h.check(midFeet.z > 2 && Math.abs(endFeet.z) < EPS, `[${id}] 目标被击退时短暂抛起 z=${midFeet.z.toFixed(2)}，收尾回到地面`);

  checkStaging(h, host, crit, CFG["crit-hit"]);
  checkFixedCaptures(h, host, crit, CFG["crit-hit"]);
  checkImpactCore(h, host, crit, CFG["crit-hit"]);
  checkEightDirections(h, host, crit, CFG["crit-hit"]);
  checkTargetPixelAlignment(h, host, crit);
}

// ---- hit-spark specific acceptance --------------------------------------------------------------
function checkHitSpark(h, host) {
  const id = "hit-spark";
  const seed = spark.defaultSeed;
  const { timeline } = spark.debug;
  h.section(`[${id}] acceptance: lopsided cross + white diamond + three-stage linger + spark cone`);
  h.check(spark.duration === 0.5 && timeline.duration === 0.5 && timeline.hit === HIT, `[${id}] 上游 0.5s / 命中 0.03s 不变`);

  // the upstream asymmetric ray table
  const rays = spark.debug.raysOf(seed);
  const byKey = Object.fromEntries(rays.map((ray) => [ray.key, ray]));
  const asymmetryOk =
    rays.length === 5 &&
    byKey.blow.len >= 33 && byKey.blow.len <= 37 &&
    byKey.back.len >= 8 && byKey.back.len <= 10 &&
    byKey.up.len >= 15 && byKey.up.len <= 18 &&
    byKey.down.len >= 10 && byKey.down.len <= 12 &&
    byKey.up.len > byKey.down.len &&
    byKey.blow.len > byKey.up.len &&
    byKey.glint.len >= 5 && byKey.glint.len <= 7 &&
    Math.abs(byKey.blow.rel) < 0.1;
  h.check(asymmetryOk, `[${id}] 不对称十字：长射线 33~37 / 反向 8~10 / 上臂 15~18 > 下臂 10~12 / 斜线 5~7`);
  h.check(byKey.blow.halfW === 2.2 && byKey.up.halfW === 2.6 && byKey.down.halfW === 2.3, `[${id}] 各射线粗细与上游一致（2.2 / 2.6 / 2.3）`);

  // the upstream three-stage timing: full cross -> reaching/thinning -> only the long ray
  h.check(spark.debug.crossStage(0.01) === 0 && spark.debug.activeRays(0.01) === 5 && spark.debug.diamondRadius(0.01) === 4, `[${id}] 0.01s 满十字 + 白菱形 core r=4（5 射线）`);
  h.check(spark.debug.crossStage(0.04) === 1 && spark.debug.activeRays(0.04) === 5 && spark.debug.diamondRadius(0.04) === 3, `[${id}] 0.04s 变长变细 + 菱形 r=3`);
  h.check(spark.debug.crossStage(0.07) === 2 && spark.debug.activeRays(0.07) === 1 && spark.debug.diamondRadius(0.07) === 0, `[${id}] 0.07s 只剩沿打击方向的长射线（1 条）且菱形消失`);
  h.check(spark.debug.crossStage(0.1) === null && spark.debug.activeRays(0.1) === 0, `[${id}] 0.092s 后十字完全清除`);

  // the shock ring rides out and is gone quickly
  const ringEarly = spark.debug.shockRadius(0.02);
  const ringLate = spark.debug.shockRadius(0.1);
  h.check(ringLate > ringEarly && ringEarly > 5, `[${id}] 冲击环随时间扩张 (${ringEarly.toFixed(1)} → ${ringLate.toFixed(1)})`);
  h.check(spark.debug.shockRadius(0.16) === 0, `[${id}] 0.16s 后冲击环消失`);

  // sparks spray along the blow; hot chips land and bounce before the end
  const cone = spark.debug.sparkConeMean(resolverFor(spark), DEFAULT_FACING, seed);
  h.check(cone > 100, `[${id}] 火花锥沿打击方向（沿 facing 平均速度分量 ${cone.toFixed(1)} > 100）`);
  const chips = spark.debug.chipsOf(resolverFor(spark), DEFAULT_FACING, seed);
  h.check(chips.length === 6 && chips.every((spec) => spec.landT <= spark.duration), `[${id}] 6 块热屑全部在 0.5s 内触地弹跳（最晚 ${Math.max(...chips.map((spec) => spec.landT)).toFixed(2)}s）`);

  // the long ray lingers visibly after the rest of the cross is gone
  const lingerPlan = host.plan(spark, HIT + 0.05, { seed });
  h.check(!!itemById(lingerPlan, "hit-spark-burst"), `[${id}] 0.08s 时爆发项仍在（只剩长射线阶段）`);
  const afterPlan = host.plan(spark, HIT + 0.12, { seed });
  h.check(!itemById(afterPlan, "hit-spark-burst") && !!itemById(afterPlan, "hit-spark-ground"), `[${id}] 0.15s 十字清理后仍有地面收尾项`);

  checkStaging(h, host, spark, CFG["hit-spark"]);
  checkFixedCaptures(h, host, spark, CFG["hit-spark"]);
  checkImpactCore(h, host, spark, CFG["hit-spark"]);
  checkEightDirections(h, host, spark, CFG["hit-spark"]);
  checkTargetPixelAlignment(h, host, spark);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [blunt, bullet, crit, spark]) await checkGeneric(h, host, sample);
  checkBluntHit(h, host);
  checkBulletImpact(h, host);
  checkCritHit(h, host);
  checkHitSpark(h, host);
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