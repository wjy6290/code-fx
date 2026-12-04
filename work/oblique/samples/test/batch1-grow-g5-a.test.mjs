// GROW-C / G5 part A acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g5-a.test.mjs
//
// Covers the three melee slash samples rebuilt for the fixed-camera oblique prototype (all one-shot):
//   * dagger-flurry (pixelfx melee/dagger-flurry): eight crescents on the upstream 0.055s cadence (seven small
//     cuts at 0.05 .. 0.38s + the 0.43s finisher), a target staged 26 world units ahead on the selected facing and
//     shoved 8 units in total, every strike anchored on its own fixed-time capture, alternating down/rising arcs;
//   * double-slash (pixelfx melee/double-slash): a down cut at 0.06s and an up cut at 0.16s whose world-space arcs
//     both pass exactly through the same captured crossing point (a true X), the closing white flash, the target
//     staged 30 units ahead and shoved 4 units in total;
//   * sword-slash (pixelfx melee/sword-slash): one tilted crescent whipped out in two frames (0.06s), the upstream
//     0.14s hit-stop freeze, white -> deep-blue cooling, tip glint + sparks, target staged 28 units ahead and
//     shoved 5 units.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, 8 directions,
// integer pixels, one-shot tail, reference player, performance) and real-character-pixel alignment for all three.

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
import {
  createActorRegistry,
  CHARACTER_PALETTES,
  recordCharacterPixels,
  resolveAnchor as resolveSceneAnchor,
} from "../../scene/index.mjs";
import * as dagger from "../fx/dagger-flurry.mjs";
import * as doubleSlash from "../fx/double-slash.mjs";
import * as swordSlash from "../fx/sword-slash.mjs";

export const title =
  "GROW-C G5-A melee: dagger-flurry (8-strike flurry) + double-slash (world-space X) + sword-slash (two-frame crescent)";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

// ---- helpers ------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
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
      if (entry && entry.color === "#ffffff" && (entry.alpha ?? 1) > 0.5) count++;
    }
  }
  return count;
}
/** Count pixels of an exact colour set inside a screen-space disc. */
function palettePixelCount(frame, center, radius, colors) {
  const map = paintMap(frame.fills);
  const set = new Set(colors);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const entry = map.get(`${Math.round(center.x) + dx},${Math.round(center.y) + dy}`);
      if (entry && set.has(entry.color) && (entry.alpha ?? 1) > 0.35) count++;
    }
  }
  return count;
}
/** Count pixels of an exact colour set in the whole frame. */
function frameColorCount(frame, colors) {
  const set = new Set(colors);
  const map = paintMap(frame.fills);
  let count = 0;
  for (const entry of map.values()) if (set.has(entry.color)) count++;
  return count;
}
/**
 * Fraction of sampled projected arc points that are covered by the sample's own palette (or white) within a small
 * screen radius. Proves the world-space crescent actually reaches the canvas (not just the item list).
 */
function arcCoverage(host, frame, sampleDebug, arc, p0, p1, tolerance = 2) {
  const palette = new Set([...(sampleDebug.palettes.slash ?? []), "#ffffff"]);
  const map = paintMap(frame.fills);
  const samples = 21;
  let matched = 0;
  for (let i = 0; i <= samples; i++) {
    const p = p0 + ((p1 - p0) * i) / samples;
    const q = host.api.project(sampleDebug.arcPoint(arc, sampleDebug.angleAt(arc, p)));
    const cx = Math.round(q.x);
    const cy = Math.round(q.y);
    let found = false;
    for (let dy = -tolerance; dy <= tolerance && !found; dy++) {
      for (let dx = -tolerance; dx <= tolerance; dx++) {
        const entry = map.get(`${cx + dx},${cy + dy}`);
        if (entry && palette.has(entry.color) && (entry.alpha ?? 1) > 0.2) {
          found = true;
          break;
        }
      }
    }
    if (found) matched++;
  }
  return matched / (samples + 1);
}
/** Squared/point distance from a projected point to the nearest sample of a projected polyline. */
function distToPolyline(point, points) {
  let best = Infinity;
  for (const p of points) best = Math.min(best, dist2(point, p));
  return best;
}

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) -------------------------------------------
async function checkGeneric(h, host, sample) {
  host.setFacing(DEFAULT_FACING);
  const id = sample.id;
  h.section(`[${id}] generic contract`);
  h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
  h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空 (${sample.name})`);
  h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId ?? ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
  h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
  h.check(typeof sample.loop === "boolean", `[${id}] loop 标记是布尔`);
  h.check(sample.loop === false, `[${id}] G5 melee group is one-shot (loop=false)`);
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

// ---- real target pixels vs the captured hit anchor (scene facing vs sprite facing separation) -----
function checkTargetPixelAlignment(h, host, sample, t, label) {
  const id = sample.id;
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", t, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sample, t, { seed: sample.defaultSeed, facing });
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
    // characterPixels snapshot must be in the same frame position as the drawn sprite / hit anchor.
    const caster = resolveSceneAnchor("caster", "feet", t, { facing, registry });
    const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const snapshot = recordCharacterPixels({
      actorId: "target",
      facing: { x: dir.x / len, y: dir.y / len },
      sceneFacing: facing,
      time: t,
      registry,
    });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 1.5, `[${id}] ${label}: 八方向真实目标胸口像素与 resolveAnchor(target,hit,${t}s) 对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤1.5px）`);
  h.check(snapshotOk, `[${id}] ${label}: 八方向 characterPixels 快照与同一帧命中挂点一致（≤2.5px）`);
}

// ---- dagger-flurry acceptance -------------------------------------------------------------------
function checkDaggerFlurry(h, host) {
  const id = "dagger-flurry";
  const { timeline } = dagger.debug;
  const seed = dagger.defaultSeed;
  h.section(`[${id}] acceptance: eight-strike world-space flurry + staged target knock-back`);

  // ---- upstream cadence preserved: 8 arcs, seven small cuts every 0.055s + 0.43s finisher ----------
  h.check(timeline.strokeCount === 8 && timeline.smallHits.length === 7, `[${id}] 八段弧：7 道小斩 + 1 大斩收尾 (${timeline.smallHits.length}+1)`);
  h.check(timeline.firstHit === 0.05 && Math.abs(timeline.every - 0.055) < EPS, `[${id}] 上游 EVERY=0.055s、首斩 0.05s`);
  let cadenceOk = true;
  for (let i = 1; i < timeline.smallHits.length; i++) if (Math.abs(timeline.smallHits[i] - timeline.smallHits[i - 1] - 0.055) > 1e-9) cadenceOk = false;
  h.check(cadenceOk, `[${id}] 小斩间距严格 0.055s (${timeline.smallHits.map((t) => t.toFixed(3)).join(", ")})`);
  h.check(
    timeline.upstreamHits.length === 6 && timeline.upstreamHits.every((t, i) => Math.abs(t - timeline.smallHits[i]) < EPS),
    `[${id}] 上游 6 个命中拍 0.05/0.105/0.16/0.215/0.27/0.325 原样保留`,
  );
  h.check(Math.abs(timeline.bigHit - 0.43) < EPS && Math.abs(dagger.duration - 0.95) < EPS, `[${id}] 大斩 0.43s、总时长 0.95s`);

  const query = resolverFor(dagger);
  // ---- fixed-time captures: every beat equals resolveAnchor(target,"hit",beat) exactly ------------
  const beats = dagger.debug.hitBeats(query);
  h.check(beats.length === 8, `[${id}] 8 个命中拍 (${beats.length})`);
  let ordered = true;
  for (let i = 1; i < beats.length; i++) if (!(beats[i].t > beats[i - 1].t)) ordered = false;
  h.check(ordered, `[${id}] 命中拍严格有序 (${beats.map((b) => b.t.toFixed(3)).join(" < ")})`);
  const caps = dagger.debug.captureStrokes(query);
  let anchorsExact = true;
  let handsExact = true;
  for (const beat of beats) {
    const expected = query(beat.sourceActor, beat.sourceHook, beat.t);
    if (dist3(beat.point, expected) > EPS) anchorsExact = false;
    const cap = caps.find((entry) => entry.id === beat.id);
    if (!cap || dist3(cap.hit, expected) > EPS) anchorsExact = false;
    if (dist3(cap.hand, query("caster", "hand", beat.t)) > EPS) handsExact = false;
  }
  h.check(anchorsExact, `[${id}] 8 个 hit beat 均等于 resolveAnchor("target","hit",beatTime) (1e-9)`);
  h.check(handsExact, `[${id}] 8 个挥击手部锚点均等于 resolveAnchor("caster","hand",beatTime) (1e-9)`);

  // ---- hit flashes land exactly on the captures and appear exactly on their beat -------------------
  let itemsExact = true;
  let lifecycleOk = true;
  for (const cap of caps) {
    const itemId = cap.big ? "dagger-flurry-finisher-impact" : `dagger-flurry-impact-${cap.id}`;
    const plan = host.plan(dagger, cap.t, { seed });
    const item = itemById(plan, itemId);
    if (!item || !item.hitWorld || dist3(item.hitWorld, cap.hit) > EPS) itemsExact = false;
    if (!item || item.actor !== "target" || item.relativeOrder !== 1) itemsExact = false;
    const before = host.plan(dagger, Math.max(0, cap.t - 2e-3), { seed });
    if (itemById(before, itemId)) lifecycleOk = false;
    const after = host.plan(dagger, Math.min(dagger.duration - 1e-3, cap.t + 4e-3), { seed });
    if (!itemById(after, itemId)) lifecycleOk = false;
  }
  h.check(itemsExact, `[${id}] 命中帧冲击项 hitWorld == 固定时刻捕获点，且为 target 贴身 relativeOrder=+1 (1e-9)`);
  h.check(lifecycleOk, `[${id}] 每个上游 hit 时刻前冲击项不存在、之后出现（逐拍生命周期）`);

  // ---- world-space arc geometry: centre = captured hand, radius = |hit-hand|, arc passes the strike ----
  const geoms = dagger.debug.arcGeometry(query, DEFAULT_FACING, host.api.project);
  let arcsExact = true;
  let minLength = Infinity;
  let minCoverage = 1;
  for (let i = 0; i < caps.length; i++) {
    const geo = geoms[i];
    const cap = caps[i];
    if (dist3(geo.arc.center, cap.hand) > EPS) arcsExact = false;
    if (Math.abs(geo.arc.R - dist3(cap.hit, cap.hand)) > EPS) arcsExact = false;
    if (dist3(dagger.debug.arcPoint(geo.arc, geo.arc.hitTheta), cap.hit) > EPS) arcsExact = false;
    minLength = Math.min(minLength, geo.screenLength);
    const frame = host.render(dagger, cap.t, { seed });
    minCoverage = Math.min(minCoverage, arcCoverage(host, frame, dagger.debug, geo.arc, 0.12, 0.88));
  }
  h.check(arcsExact, `[${id}] 8 道弧都以捕获手部为圆心、半径 |hit-hand| 且精确穿过该拍命中点 (1e-9)`);
  h.check(minLength > 15, `[${id}] 8 道弧投影屏长均 > 15px（最短 ${minLength.toFixed(1)}px）`);
  h.check(minCoverage >= 0.65, `[${id}] 命中帧弧线真实落像素（21 采样点最小覆盖率 ${(minCoverage * 100).toFixed(0)}%）`);

  // ---- alternating down / rising cuts actually read on screen (all eight facings) -------------------
  let directionOk = true;
  let minDeltaDown = Infinity;
  let minDeltaUp = Infinity;
  const facingHashes = new Set();
  const facingBrd = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(dagger, f);
    const facingGeoms = dagger.debug.arcGeometry(facingQuery, f, host.api.project);
    for (const geo of facingGeoms) {
      if (geo.dir < 0 || geo.big) {
        // down cut: starts overhead, ends lower on screen
        if (!(geo.deltaY < 0)) directionOk = false;
        minDeltaDown = Math.min(minDeltaDown, -geo.deltaY);
      } else {
        // rising cut: starts near the floor, ends higher on screen
        if (!(geo.deltaY > 0)) directionOk = false;
        minDeltaUp = Math.min(minDeltaUp, geo.deltaY);
      }
    }
    const frame = host.render(dagger, timeline.bigHit, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) directionOk = false;
    facingBrd.push(`${direction.id}:${facingGeoms.filter((g) => g.dir < 0).length}↓/${facingGeoms.filter((g) => g.dir > 0).length}↑`);
  }
  host.setFacing(DEFAULT_FACING);
  h.check(
    directionOk,
    `[${id}] 八方向挥砍方向正确：下劈弧起点屏幕 Y 高于终点、上撩弧相反（下劈最小落差 ${minDeltaDown.toFixed(1)}px、上撩 ${minDeltaUp.toFixed(1)}px; ${facingBrd.join(", ")}）`,
  );
  h.check(minDeltaDown >= 10 && minDeltaUp >= 6, `[${id}] 八方向屏幕落差均可用（下劈 ≥10px、上撩 ≥6px）`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向大斩帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- staging + knock-back: 26 world units ahead, 8 units of shove along the facing --------------
  h.check(
    typeof dagger.scene?.target?.moveAt === "function" && typeof dagger.scene?.caster?.moveAt === "function",
    `[${id}] export scene.caster/target.moveAt（facing 相对位移能力）`,
  );
  let stagingOk = true;
  let knockOk = true;
  const targetDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(dagger, f);
    const startPlan = host.plan(dagger, 0, { seed, facing: f });
    const casterStart = planAnchor(startPlan, "caster", "feet");
    const targetStart = planAnchor(startPlan, "target", "feet");
    const rel = { x: targetStart.x - casterStart.x, y: targetStart.y - casterStart.y };
    const gap = Math.hypot(rel.x, rel.y);
    const gapCos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    if (!(Math.abs(gap - timeline.targetGap) <= EPS && Math.abs(gapCos - 1) <= EPS && Math.abs(targetStart.z) <= EPS)) stagingOk = false;
    if (dist3(targetStart, dagger.debug.targetMoveAt(0, { facing: f })) > EPS) stagingOk = false;
    const targetEnd = planAnchor(host.plan(dagger, dagger.duration, { seed, facing: f }), "target", "feet");
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * timeline.knockback) > EPS || Math.abs(knock.y - f.y * timeline.knockback) > EPS) knockOk = false;
    if (dist3(targetEnd, dagger.debug.targetMoveAt(dagger.duration, { facing: f })) > EPS) knockOk = false;
    if (dist3(targetEnd, facingQuery("target", "feet", dagger.duration)) > EPS) knockOk = false;
    targetDetails.push(`${direction.id}:gap ${gap.toFixed(1)}, knock ${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标都站在施法者正前方 facing ${timeline.targetGap} 世界单位、z=0 处`);
  h.check(knockOk, `[${id}] 八方向目标整段沿 facing 累计击退 ${timeline.knockback} 世界单位 (1e-9; ${targetDetails.join(", ")})`);
  h.check(Math.abs(dagger.debug.knockbackAt(dagger.duration) - 8) < EPS, `[${id}] 多次小击退累计 8 世界单位（上游 push 总量重建）`);
  let monotonic = true;
  let prevKnock = -Infinity;
  for (let t = 0; t <= dagger.duration + 1e-9; t += 0.01) {
    const knock = dagger.debug.knockbackAt(t);
    if (knock < prevKnock - EPS) monotonic = false;
    prevKnock = knock;
  }
  h.check(monotonic, `[${id}] 击退位移沿时间单调不减（逐帧跳帧不会回弹）`);

  // ---- flash pixels: white-hot at each strike, absent before the first strike ---------------------
  host.setFacing(DEFAULT_FACING);
  const firstScreen = host.api.project(caps[0].hit);
  const beforeFrame = host.render(dagger, timeline.firstHit - 2e-3, { seed });
  const atFrame = host.render(dagger, timeline.firstHit, { seed });
  const beforeWhite = whitePixelCount(beforeFrame, firstScreen, 6);
  const hitWhite = whitePixelCount(atFrame, firstScreen, 8);
  h.check(beforeWhite === 0, `[${id}] 首斩前一帧命中点没有白闪（${beforeWhite} px）`);
  h.check(hitWhite > 25, `[${id}] 首斩命中帧白热闪光可见（${hitWhite} px 半径 8）`);
  const finisherScreen = host.api.project(caps[caps.length - 1].hit);
  const bigFrame = host.render(dagger, timeline.bigHit, { seed });
  h.check(whitePixelCount(bigFrame, finisherScreen, 12) > 45, `[${id}] 大斩收尾爆点白闪 (${whitePixelCount(bigFrame, finisherScreen, 12)} px 半径 12)`);

  // ---- moving-target / jump-frame invariance: late body motion cannot shift the captured geometry ----
  const variant = {
    ...dagger,
    scene: {
      caster: { moveAt: dagger.debug.moveAt },
      target: {
        moveAt(t, context) {
          const p = dagger.debug.targetMoveAt(t, context);
          const extra = t > 0.6 ? 30 * Math.min(1, (t - 0.6) / 0.2) : 0;
          return { x: p.x + extra, y: p.y, z: p.z };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantBeats = dagger.debug.hitBeats(variantQuery);
  const beatsFrozen = beats.every((beat, i) => dist3(beat.point, variantBeats[i].point) < EPS);
  h.check(beatsFrozen, `[${id}] 后段目标位置改变后，全部 8 个 hit beat 世界点仍逐点相等 (1e-9)`);
  const finisherGroundItem = itemById(host.plan(dagger, 0.8, { seed }), "dagger-flurry-finisher-ground");
  const variantPlan = host.plan(variant, 0.8, { seed });
  const variantGround = itemById(variantPlan, "dagger-flurry-finisher-ground");
  h.check(
    !!finisherGroundItem && !!variantGround && dist2(variantGround.groundPoint, finisherGroundItem.groundPoint) < EPS,
    `[${id}] 跳到后段帧：大斩地面焦痕仍是 0.43s 捕获的世界点（不跟随晚段位移）`,
  );
  let seekOk = true;
  const lateHash = host.render(dagger, 0.8, { seed }).hash;
  host.render(dagger, 0.1, { seed });
  if (host.render(dagger, 0.8, { seed }).hash !== lateHash) seekOk = false;
  h.check(seekOk, `[${id}] jump/seek 不变性：先播后段再回到同一时刻仍同一帧`);

  // ---- real target chest pixels vs the captured hit anchor (all eight facings) --------------------
  checkTargetPixelAlignment(h, host, dagger, timeline.firstHit, "首斩");
}

// ---- double-slash acceptance --------------------------------------------------------------------
function checkDoubleSlash(h, host) {
  const id = "double-slash";
  const { timeline } = doubleSlash.debug;
  const seed = doubleSlash.defaultSeed;
  h.section(`[${id}] acceptance: world-space X crossing (down 0.06s + up 0.16s)`);

  // ---- upstream beats preserved -------------------------------------------------------------------
  h.check(timeline.downHit === 0.06 && timeline.upHit === 0.16, `[${id}] 上游下颌 0.06s / 上撩 0.16s`);
  h.check(timeline.cross === 0.16 && Math.abs(doubleSlash.duration - 0.8) < EPS, `[${id}] X 合拢 0.16s、总时长 0.8s`);
  h.check(timeline.downStop === 0.05 && timeline.upStop === 0.14, `[${id}] 上游 hit-stop 0.05s / 0.14s`);
  h.check(Math.abs(timeline.sweep - 0.06) < EPS, `[${id}] 上游两道斩 sweep 0.06s（两帧）`);

  const query = resolverFor(doubleSlash);
  const cap = doubleSlash.debug.capture(query);
  // ---- both arcs pass exactly through the shared captured X point --------------------------------
  const swings = doubleSlash.debug.buildSwings(cap, DEFAULT_FACING);
  h.check(swings.length === 2, `[${id}] 两段挥砍 (${swings.map((s) => s.id).join("/")})`);
  let crossExact = true;
  for (const swing of swings) {
    // the X needs off-centre circles (a hand-centred circle has a fixed tangent at the strike, so two of them
    // could only overlap): each centre sits |centreShift| from its captured hand, the other way for the up cut.
    if (dist3(swing.arc.hand, swing.id === "down" ? cap.downHand : cap.upHand) > EPS) crossExact = false;
    if (Math.abs(dist3(swing.arc.center, swing.arc.hand) - Math.abs(swing.arc.centreShift)) > 1e-9) crossExact = false;
    if (swing.arc.centreShift === 0) crossExact = false;
    if (swing.id === "down" ? !(swing.arc.centreShift > 0) : !(swing.arc.centreShift < 0)) crossExact = false;
    if (Math.abs(swing.arc.R - dist3(cap.cross, swing.arc.center)) > EPS) crossExact = false;
    if (dist3(doubleSlash.debug.arcPoint(swing.arc, swing.arc.hitTheta), cap.cross) > EPS) crossExact = false;
  }
  h.check(
    crossExact,
    `[${id}] 两道弧圆心由捕获手部沿弧平面法向偏移 ±${Math.abs(swings[0].arc.centreShift)}（上游 through 构造），半径 = |X-圆心|，并精确穿过同一 X 交点 (1e-9)`,
  );
  const projected = doubleSlash.debug.projectedArcs(query, DEFAULT_FACING, host.api.project);
  const crossPx = host.api.project(cap.cross);
  const downNear = distToPolyline(crossPx, projected[0].points);
  const upNear = distToPolyline(crossPx, projected[1].points);
  let minPair = Infinity;
  for (const a of projected[0].points) for (const b of projected[1].points) minPair = Math.min(minPair, dist2(a, b));
  h.check(downNear < 2.5 && upNear < 2.5 && minPair < 2.5, `[${id}] 投影后两弧在 X 交点处相交（下弧 ${downNear.toFixed(2)}px / 上弧 ${upNear.toFixed(2)}px / 最近 ${minPair.toFixed(2)}px）`);
  const crossing = doubleSlash.debug.crossingGeometry(query, DEFAULT_FACING, host.api.project);
  h.check(crossing.angleDeg > 25, `[${id}] X 交点处两道弧的投影切线夹角 ${crossing.angleDeg.toFixed(1)}° > 25°（真交叉，不是同圆重叠）`);

  // ---- both arcs coexist after the X closes -------------------------------------------------------
  const atCross = host.plan(doubleSlash, timeline.cross + 0.01, { seed });
  h.check(
    !!itemById(atCross, "double-slash-arc-down") && !!itemById(atCross, "double-slash-arc-up"),
    `[${id}] 0.17s 两道弧同时存在（X 已成）`,
  );
  const earlyPlan = host.plan(doubleSlash, 0.05, { seed });
  h.check(!!itemById(earlyPlan, "double-slash-arc-down") && !itemById(earlyPlan, "double-slash-arc-up"), `[${id}] 0.05s 只有下劈弧（上撩 0.10s 才起手）`);

  // ---- down cut starts high / up cut starts low (all eight facings) ------------------------------
  let directionOk = true;
  let minDown = Infinity;
  let minUp = Infinity;
  let minCrossAngle = Infinity;
  let sharpDirections = 0;
  const facingAngles = [];
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(doubleSlash, f);
    const shots = doubleSlash.debug.arcGeometry(facingQuery, f, host.api.project);
    if (!(shots.down.deltaY < 0)) directionOk = false;
    if (!(shots.up.deltaY > 0)) directionOk = false;
    minDown = Math.min(minDown, -shots.down.deltaY);
    minUp = Math.min(minUp, shots.up.deltaY);
    const facingCrossing = doubleSlash.debug.crossingGeometry(facingQuery, f, host.api.project);
    if (facingCrossing.angleDeg > 20) sharpDirections += 1;
    else minCrossAngle = Math.min(minCrossAngle, facingCrossing.angleDeg);
    facingAngles.push(`${direction.id}:${facingCrossing.angleDeg.toFixed(0)}°`);
    const frame = host.render(doubleSlash, timeline.cross + 0.02, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) directionOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(directionOk, `[${id}] 八方向下劈弧起点屏幕 Y 高于终点、上撩弧相反（下劈 ≥${minDown.toFixed(1)}px、上撩 ≥${minUp.toFixed(1)}px）`);
  // For a facing pointing straight into / out of the camera the world vertical plane (facing x up) projects onto a
  // vertical screen line, so the two arms of the X collapse in projection there; the other six directions keep a
  // wide crossing (the geometric X itself is exact in world space for all eight).
  h.check(
    sharpDirections >= 6,
    `[${id}] X 交点处两弧投影切线夹角在 ${sharpDirections}/8 个方向 > 20°（${facingAngles.join(", ")}; 正南/正北因 facing×up 平面投影退化为竖线）`,
  );
  h.check(facingHashes.size >= 6, `[${id}] 八方向 X 帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- fixed-time impacts: down flash at 0.06 chest, X burst at 0.16 chest -----------------------
  const beats = doubleSlash.debug.hitBeats(query);
  let beatExact = true;
  for (const beat of beats) {
    const expected = query(beat.sourceActor, beat.sourceHook, beat.t);
    if (dist3(beat.point, expected) > EPS) beatExact = false;
  }
  h.check(beatExact, `[${id}] 下劈 / 上撩 / X 合拢命中点均等于 resolveAnchor("target","hit",beatTime) (1e-9)`);
  const downPlan = host.plan(doubleSlash, timeline.downHit, { seed });
  const downItem = itemById(downPlan, "double-slash-impact-down");
  h.check(
    !!downItem && !!downItem.hitWorld && dist3(downItem.hitWorld, cap.downHit) < EPS && doubleSlash.debug.capture(query).downHit && dist3(cap.downHit, query("target", "hit", timeline.downHit)) < EPS,
    `[${id}] 0.06s 下颌冲击项 hitWorld == target.hit@0.06s 捕获点 (1e-9)`,
  );
  const crossPlan = host.plan(doubleSlash, timeline.cross, { seed });
  const crossItem = itemById(crossPlan, "double-slash-impact-cross");
  h.check(
    !!crossItem && !!crossItem.hitWorld && dist3(crossItem.hitWorld, cap.cross) < EPS,
    `[${id}] 0.16s X 合拢冲击项 hitWorld == target.hit@0.16s 捕获点 (1e-9)`,
  );
  h.check(!itemById(host.plan(doubleSlash, timeline.cross - 2e-3, { seed }), "double-slash-impact-cross"), `[${id}] 0.158s 时 X 爆点尚未出现（命中拍精确）`);

  // ---- the X flashes white at 0.16s, then cools to the magenta residue --------------------------
  const crossScreen = host.api.project(cap.cross);
  const beforeCross = host.render(doubleSlash, timeline.cross - 0.01, { seed });
  const atCrossFrame = host.render(doubleSlash, timeline.cross + 0.02, { seed });
  const lateFrame = host.render(doubleSlash, 0.5, { seed });
  const whiteBefore = whitePixelCount(beforeCross, crossScreen, 10);
  const whiteAt = whitePixelCount(atCrossFrame, crossScreen, 10);
  const whiteLate = whitePixelCount(lateFrame, crossScreen, 10);
  h.check(whiteAt > whiteBefore + 30, `[${id}] 0.16s 两道白光/X 爆闪（前 ${whiteBefore}px → 后 ${whiteAt}px）`);
  h.check(whiteLate <= 2, `[${id}] 0.5s 后 X 交点白闪已冷却（${whiteLate}px）`);
  const state = doubleSlash.debug.crossState(timeline.cross);
  h.check(
    state.active && !doubleSlash.debug.crossState(timeline.cross - 1e-6).active && !doubleSlash.debug.crossState(timeline.cross + 0.08).active,
    `[${id}] 双弧白闪窗口 [0.16, 0.23)s`,
  );
  // the lingering dotted X reaches the end of the sample and then clears
  const tracePlan = host.plan(doubleSlash, 0.7, { seed });
  h.check(!!itemById(tracePlan, "double-slash-x-trace"), `[${id}] 0.7s 仍有点状 X 余痕`);
  const traceFrame = host.render(doubleSlash, 0.7, { seed });
  h.check(frameColorCount(traceFrame, [doubleSlash.debug.palettes.slash[1], doubleSlash.debug.palettes.slash[2], doubleSlash.debug.palettes.slash[3]]) > 20, `[${id}] 冷却后的洋红点状 X 真实落像素 (>20)`);
  h.check(doubleSlash.frameAt(doubleSlash.duration, { seed, facing: DEFAULT_FACING, resolveAnchor: query }).length === 0, `[${id}] 0.8s 清空`);

  // ---- staging 30 + 4 knock-back along the facing -------------------------------------------------
  let stagingOk = true;
  let knockOk = true;
  const details = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(doubleSlash, f);
    const startPlan = host.plan(doubleSlash, 0, { seed, facing: f });
    const casterStart = planAnchor(startPlan, "caster", "feet");
    const targetStart = planAnchor(startPlan, "target", "feet");
    const rel = { x: targetStart.x - casterStart.x, y: targetStart.y - casterStart.y };
    const gap = Math.hypot(rel.x, rel.y);
    const gapCos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    if (!(Math.abs(gap - timeline.targetGap) <= EPS && Math.abs(gapCos - 1) <= EPS)) stagingOk = false;
    const targetEnd = planAnchor(host.plan(doubleSlash, doubleSlash.duration, { seed, facing: f }), "target", "feet");
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * timeline.knockback) > EPS || Math.abs(knock.y - f.y * timeline.knockback) > EPS) knockOk = false;
    details.push(`${direction.id}:gap ${gap.toFixed(1)}, knock ${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标都站在施法者正前方 facing ${timeline.targetGap} 世界单位处`);
  h.check(knockOk, `[${id}] 八方向目标两次斩击共沿 facing 击退 ${timeline.knockback} 世界单位 (1e-9; ${details.join(", ")})`);

  // ---- fixed captures survive later body motion ---------------------------------------------------
  const variant = {
    ...doubleSlash,
    scene: {
      caster: { moveAt: doubleSlash.debug.moveAt },
      target: {
        moveAt(t, context) {
          const p = doubleSlash.debug.targetMoveAt(t, context);
          const extra = t > 0.5 ? 26 * Math.min(1, (t - 0.5) / 0.2) : 0;
          return { x: p.x + extra, y: p.y, z: p.z };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantBeats = doubleSlash.debug.hitBeats(variantQuery);
  h.check(beats.every((beat, i) => dist3(beat.point, variantBeats[i].point) < EPS), `[${id}] 后段位移改变后早段 3 个命中点仍逐点相等 (1e-9)`);
  const baseTrace = itemById(host.plan(doubleSlash, 0.7, { seed }), "double-slash-x-trace");
  const variantTrace = itemById(host.plan(variant, 0.7, { seed }), "double-slash-x-trace");
  h.check(!!baseTrace && !!variantTrace && dist2(baseTrace.groundPoint, variantTrace.groundPoint) < EPS, `[${id}] X 余痕锚点为固定捕获点（不随后段位移漂移）`);

  // ---- real target chest pixels vs the captured X point ------------------------------------------
  checkTargetPixelAlignment(h, host, doubleSlash, timeline.cross, "X 合拢");
}

// ---- sword-slash acceptance ---------------------------------------------------------------------
function checkSwordSlash(h, host) {
  const id = "sword-slash";
  const { timeline } = swordSlash.debug;
  const seed = swordSlash.defaultSeed;
  h.section(`[${id}] acceptance: two-frame crescent + 0.14s hit-stop + white→deep-blue cooling`);

  // ---- upstream beats preserved -------------------------------------------------------------------
  h.check(timeline.hit === 0.06 && Math.abs(timeline.sweep - 0.06) < EPS, `[${id}] 上游命中 0.06s / sweep 0.06s`);
  h.check(timeline.hitStop === 0.14 && Math.abs(swordSlash.duration - 0.75) < EPS, `[${id}] 上游 hit-stop 0.14s、总时长 0.75s 不变`);
  h.check(timeline.trail === 0.24 && timeline.hold === 0.06, `[${id}] 上游 hold 0.06s / trail 0.24s`);

  // ---- two-frame whip: the head sweeps the whole arc inside 0.06s (= two 30fps frames) ------------
  h.check(swordSlash.debug.headProgress(0) === 0, `[${id}] 0s 时弧头进度 0`);
  const midHead = swordSlash.debug.headProgress(0.03);
  h.check(midHead > 0.15 && midHead < 0.999, `[${id}] 0.03s 弧头已甩出一半以上但未到位 (head=${midHead.toFixed(3)})`);
  h.check(swordSlash.debug.headProgress(0.0599) > 0.99 && swordSlash.debug.headProgress(0.06) === 1, `[${id}] 0.06s（≤2 帧）弧头精确到位 (head=1)`);
  h.check(timeline.sweep <= 2 / 30 + 1e-6, `[${id}] 甩出用时 ${timeline.sweep}s ≤ 2 帧 (2/30=${(2 / 30).toFixed(3)}s)`);

  // ---- hit-stop: geometry frozen for the upstream 0.14s -------------------------------------------
  h.check(
    swordSlash.debug.motionTime(0.1) === 0.06 && swordSlash.debug.motionTime(0.199) === 0.06 && Math.abs(swordSlash.debug.motionTime(0.21) - 0.07) < EPS,
    `[${id}] hit-stop 期间运动时钟冻结在 0.06s，[0.06,0.20) 后恢复`,
  );
  h.check(
    swordSlash.debug.headProgress(0.06) === 1 && swordSlash.debug.headProgress(0.19) === 1 && swordSlash.debug.headProgress(0.3) === 1,
    `[${id}] 命中后弧头冻结在尖端（0.06/0.19s 均为 1）`,
  );
  h.check(swordSlash.debug.tailProgress(0.06) === 0 && swordSlash.debug.tailProgress(0.19) === 0 && swordSlash.debug.tailProgress(0.21) > 0, `[${id}] 尾迹在 hit-stop 内不动，0.20s 后才开始收尾`);

  // ---- arc geometry: centre = captured hand, radius = |hit-hand|, arc ends on the captured hit -----
  const query = resolverFor(swordSlash);
  const cap = swordSlash.debug.capture(query);
  const geo = swordSlash.debug.arcGeometry(query, DEFAULT_FACING, host.api.project);
  h.check(dist3(geo.arc.center, cap.hand) < EPS && Math.abs(geo.arc.R - dist3(cap.hit, cap.hand)) < EPS, `[${id}] 弧圆心 == 捕获手部、半径 == |hit-hand| (1e-9)`);
  h.check(dist3(swordSlash.debug.arcPoint(geo.arc, geo.arc.hitTheta), cap.hit) < EPS, `[${id}] 弧精确穿过 resolveAnchor(target,hit,0.06s) 捕获点 (1e-9)`);
  h.check(geo.screenLength > 20, `[${id}] 投影弧长 ${geo.screenLength.toFixed(1)}px > 20px`);
  const arcFrame = host.render(swordSlash, timeline.hit + 0.01, { seed });
  const coverage = arcCoverage(host, arcFrame, swordSlash.debug, geo.arc, 0.12, 0.88);
  h.check(coverage >= 0.7, `[${id}] 命中帧弧线真实落像素（覆盖率 ${(coverage * 100).toFixed(0)}%）`);

  // ---- down cut reads on screen for all eight facings ---------------------------------------------
  let directionOk = true;
  let minDelta = Infinity;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(swordSlash, f);
    const facingGeo = swordSlash.debug.arcGeometry(facingQuery, f, host.api.project);
    if (!(facingGeo.deltaY < 0)) directionOk = false;
    minDelta = Math.min(minDelta, -facingGeo.deltaY);
    const frame = host.render(swordSlash, 0.1, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) directionOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(directionOk, `[${id}] 八方向下劈弧起点屏幕 Y 均高于终点（最小落差 ${minDelta.toFixed(1)}px）`);
  h.check(minDelta >= 6, `[${id}] 八方向屏幕落差均可用（≥6px）`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向冷却帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // ---- white-hot tip flash, then white -> deep blue cooling ---------------------------------------
  const hitScreen = host.api.project(cap.hit);
  const beforeHit = host.render(swordSlash, 0.02, { seed });
  const atHit = host.render(swordSlash, 0.07, { seed });
  const whiteBefore = whitePixelCount(beforeHit, hitScreen, 8);
  const whiteAt = whitePixelCount(atHit, hitScreen, 10);
  h.check(whiteBefore === 0, `[${id}] 命中前尖端没有白闪（${whiteBefore}px）`);
  h.check(whiteAt > 30, `[${id}] 命中帧尖端白热闪光 + 白闪 (${whiteAt}px 半径 10)`);
  const blue = [swordSlash.debug.palettes.slash[1], swordSlash.debug.palettes.slash[2]];
  const earlyBlue = frameColorCount(atHit, blue);
  const lateFrame = host.render(swordSlash, 0.45, { seed });
  const lateBlue = frameColorCount(lateFrame, blue);
  h.check(earlyBlue < 4, `[${id}] 命中初期弧体仍是白/浅蓝（深蓝像素 ${earlyBlue} < 4）`);
  h.check(lateBlue > 12, `[${id}] 0.45s 冷却为深蓝点状残痕（深蓝像素 ${lateBlue} > 12）`);
  const sparks = [swordSlash.debug.palettes.sparks[1], swordSlash.debug.palettes.sparks[2], swordSlash.debug.palettes.sparks[3]];
  let sparkPeak = 0;
  for (const t of [0.13, 0.18, 0.22, 0.26]) {
    const sparkFrame = host.render(swordSlash, t, { seed });
    sparkPeak = Math.max(sparkPeak, palettePixelCount(sparkFrame, hitScreen, 30, sparks));
  }
  h.check(sparkPeak > 2, `[${id}] 命中后金色火花飞散（命中点 30px 内火花像素峰值 ${sparkPeak}）`);

  // ---- staging 28 + 5 knock-back along the facing -------------------------------------------------
  let stagingOk = true;
  let knockOk = true;
  const details = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(swordSlash, f);
    const startPlan = host.plan(swordSlash, 0, { seed, facing: f });
    const casterStart = planAnchor(startPlan, "caster", "feet");
    const targetStart = planAnchor(startPlan, "target", "feet");
    const rel = { x: targetStart.x - casterStart.x, y: targetStart.y - casterStart.y };
    const gap = Math.hypot(rel.x, rel.y);
    const gapCos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    if (!(Math.abs(gap - timeline.targetGap) <= EPS && Math.abs(gapCos - 1) <= EPS)) stagingOk = false;
    const targetEnd = planAnchor(host.plan(swordSlash, swordSlash.duration, { seed, facing: f }), "target", "feet");
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * timeline.knockback) > EPS || Math.abs(knock.y - f.y * timeline.knockback) > EPS) knockOk = false;
    if (dist3(targetEnd, facingQuery("target", "feet", swordSlash.duration)) > EPS) knockOk = false;
    details.push(`${direction.id}:gap ${gap.toFixed(1)}, knock ${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标都站在施法者正前方 facing ${timeline.targetGap} 世界单位处`);
  h.check(knockOk, `[${id}] 八方向目标沿 facing 击退 ${timeline.knockback} 世界单位 (1e-9; ${details.join(", ")})`);

  // ---- fixed-time captures: impact item == capture, before/after the beat -------------------------
  host.setFacing(DEFAULT_FACING);
  const beats = swordSlash.debug.hitBeats(query);
  h.check(beats.length === 1 && dist3(beats[0].point, query("target", "hit", timeline.hit)) < EPS, `[${id}] 唯一命中拍 == resolveAnchor(target,hit,0.06s) (1e-9)`);
  const impactPlan = host.plan(swordSlash, timeline.hit, { seed });
  const impactItem = itemById(impactPlan, "sword-slash-impact");
  h.check(
    !!impactItem && !!impactItem.hitWorld && dist3(impactItem.hitWorld, cap.hit) < EPS && impactItem.actor === "target" && impactItem.relativeOrder === 1,
    `[${id}] 命中帧冲击项 hitWorld == 捕获点、贴合 target relativeOrder=+1 (1e-9)`,
  );
  h.check(!itemById(host.plan(swordSlash, timeline.hit - 2e-3, { seed }), "sword-slash-impact"), `[${id}] 0.058s 时冲击项尚未出现（命中拍精确）`);

  // ---- moving-target / jump-frame invariance ------------------------------------------------------
  const variant = {
    ...swordSlash,
    scene: {
      caster: { moveAt: swordSlash.debug.moveAt },
      target: {
        moveAt(t, context) {
          const p = swordSlash.debug.targetMoveAt(t, context);
          const extra = t > 0.4 ? 24 * Math.min(1, (t - 0.4) / 0.2) : 0;
          return { x: p.x + extra, y: p.y, z: p.z };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantBeat = swordSlash.debug.hitBeats(variantQuery);
  h.check(dist3(variantBeat[0].point, beats[0].point) < EPS, `[${id}] 后段位移改变后命中捕获点不变 (1e-9)`);
  const baseScorch = itemById(host.plan(swordSlash, 0.4, { seed }), "sword-slash-scorch");
  const variantScorch = itemById(host.plan(variant, 0.4, { seed }), "sword-slash-scorch");
  h.check(!!baseScorch && !!variantScorch && dist2(baseScorch.groundPoint, variantScorch.groundPoint) < EPS, `[${id}] 地面焦痕锚点为 0.06s 固定捕获（不随后段位移漂移）`);
  const lateHash = host.render(swordSlash, 0.4, { seed }).hash;
  host.render(swordSlash, 0.05, { seed });
  h.check(host.render(swordSlash, 0.4, { seed }).hash === lateHash, `[${id}] jump/seek 不变性：乱序跳帧回到同一时刻仍同一帧`);

  // ---- lifecycle: residual trace right before the end, cleared at the duration --------------------
  const tailPlan = host.plan(swordSlash, swordSlash.duration - 1e-3, { seed });
  h.check(!!itemById(tailPlan, "sword-slash-trace") && !!itemById(tailPlan, "sword-slash-scorch"), `[${id}] duration-ε 仍有深蓝点状残痕 + 地面焦痕（收尾非空）`);

  // ---- real target chest pixels vs the captured hit anchor (all eight facings) --------------------
  checkTargetPixelAlignment(h, host, swordSlash, timeline.hit, "单斩命中");
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [dagger, doubleSlash, swordSlash]) {
    await checkGeneric(h, host, sample);
  }
  host.setFacing(DEFAULT_FACING);
  checkDaggerFlurry(h, host);
  host.setFacing(DEFAULT_FACING);
  checkDoubleSlash(h, host);
  host.setFacing(DEFAULT_FACING);
  checkSwordSlash(h, host);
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