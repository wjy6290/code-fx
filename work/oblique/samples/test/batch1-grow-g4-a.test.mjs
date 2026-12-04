// Grow-C G4-a acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g4-a.test.mjs
//
// Covers the four G4 "moves" samples through the *real* gallery scene host (work/oblique/scene):
//   * dash-strike (pixelfx moves/dash-strike): a real 40-unit facing-relative dash (0 -> 0.16 s), a world-space
//     sword crescent at 0.16 s and a critical star at the captured target chest at 0.22 s, a 12-unit facing-relative
//     knock-back, three frozen after-images, and a hop back to the exact start by 1.74 s;
//   * earth-stomp (moves/earth-stomp): the caster really stomps at 0.06 s, a world-space crack front runs from the
//     captured slam feet to the captured target feet and arrives exactly at 0.49 s, three faceted stone spikes with
//     real world-z height erupt at the captured feet, the target is knocked back along the facing; 3.46 -> 2.4 s
//     compressed tail (beat unchanged);
//   * ground-pound (moves/ground-pound): a real world-z leap 0 -> 44 -> 0 that lands at 0.62 s, two shock-front
//     radii pinned to the captured target feet at 0.76 / 1.06 s, the target thrown up by each front, ballistic
//     rocks that bounce and rest; 3.82 -> 2.6 s compressed tail (beats unchanged);
//   * holy-smite (moves/holy-smite): a warning sigil on the captured target feet from 0.10 s, a light hammer falling
//     from z+120 and a world-space light pillar whose bottom is exactly the captured target chest at 0.47 s, white
//     flash + scorch + blanched target, afterglow to 2.8 s.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 / GROW-C-SPEC.md §7 (interface, determinism,
// jump-to-time, 8 directions, integer pixels, one-shot lifecycle, reference player, performance) and real target
// chest pixels vs the hit anchors for all eight facings.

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
import * as dash from "../fx/dash-strike.mjs";
import * as earth from "../fx/earth-stomp.mjs";
import * as pound from "../fx/ground-pound.mjs";
import * as smite from "../fx/holy-smite.mjs";

export const title = "grow-c g4-a moves: dash-strike + earth-stomp + ground-pound + holy-smite";

const EPS = 1e-9;
const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

// ---- shared helpers -----------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const near2 = (a, b, eps = EPS) => Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
const itemById = (plan, id) => plan.items.all.find((item) => item.id === id) ?? null;
const planItems = (plan) => plan.items.all;
function actorFoot(plan, id = "caster") {
  const entry = plan.entries.find((item) => item.kind === "actor" && item.label === id);
  return entry ? { x: entry.anchorX, y: entry.sortY } : null;
}
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
function effectFrame(host, sample, t, options = {}) {
  return host.render(sample, t, { seed: sample.defaultSeed, facing: { ...DEFAULT_FACING }, ...options });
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

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) -------------------------------------------
async function checkGeneric(h, host, sample) {
  const id = sample.id;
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
  h.check(Array.isArray(sample.frameAt(-1, { facing: DEFAULT_FACING, resolveAnchor: fallback })), `[${id}] 负时间容错`);

  // seed sensitivity (all four samples carry seeded dust/spark details)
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

// ---- dash-strike specific acceptance ------------------------------------------------------------
function checkDashStrike(h, host) {
  const id = dash.id;
  const tl = dash.debug.timeline;
  const seed = dash.defaultSeed;
  h.section(`[${id}] acceptance: facing-relative dash + frozen crescent/crit`);

  h.check(tl.cutT === 0.16 && tl.critHitT === 0.22, `[${id}] upstream 突进斩 0.16s / 暴击 0.22s 不变`);
  h.check(tl.duration === 2.3 && dash.duration === 2.3, `[${id}] upstream 总时长 2.3s 保留`);
  h.check(tl.dashDistance === 40 && tl.targetGap === 26 && tl.knockback === 12, `[${id}] 冲刺 40 / 目标间距 26 / 击退 12 世界单位`);

  const query = resolverFor(dash);
  const cap = dash.debug.castAnchors(query);
  h.check(near2(cap.dashFeet, { x: -30, y: 34 }, 1e-9) && cap.dashFeet.z === 0, `[${id}] 朝东冲刺落点 == (-30,34)（起点 +x 40）`);
  h.check(near2(cap.critFeet, { x: -4, y: 34 }, 1e-9) && cap.critFeet.z === 0, `[${id}] 暴击时刻目标脚点 == 冲刺落点前 26 (-4,34)`);
  h.check(near2(cap.hopFeet, { x: -70, y: 34 }, 1e-9) && cap.hopFeet.z === 0, `[${id}] 回跳落点 == 起点 (-70,34), z=0`);

  // 1) dash is strictly along the selected facing and lands exactly at 0.16 s
  let dashOk = true;
  let hopOk = true;
  const dashDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(dash, f);
    const start = facingQuery("caster", "feet", 0);
    const cut = facingQuery("caster", "feet", 0.16);
    const disp = { x: cut.x - start.x, y: cut.y - start.y };
    if (Math.abs(disp.x - f.x * tl.dashDistance) > EPS || Math.abs(disp.y - f.y * tl.dashDistance) > EPS || Math.abs(cut.z) > EPS) dashOk = false;
    // the body stays on the facing ray at every intermediate time (perpendicular drift ~0)
    for (const t of [0.04, 0.08, 0.12, 0.15]) {
      const p = facingQuery("caster", "feet", t);
      const d = { x: p.x - start.x, y: p.y - start.y };
      const along = d.x * f.x + d.y * f.y;
      const perp = Math.abs(d.x * f.y - d.y * f.x);
      if (perp > EPS || along < -EPS || along > tl.dashDistance + EPS) dashOk = false;
    }
    // it holds the landing point until the hop, then lands back exactly on the start
    const hold = facingQuery("caster", "feet", 1.4);
    if (!near2(hold, cut, EPS) || hold.z !== 0) hopOk = false;
    const end = facingQuery("caster", "feet", 1.74);
    if (!near2(end, start, EPS) || end.z !== 0) hopOk = false;
    const mid = facingQuery("caster", "feet", 1.57);
    if (!(mid.z > 18 && mid.z <= tl.hopZ + EPS)) hopOk = false;
    for (const t of [1.8, 2.3]) {
      const rest = facingQuery("caster", "feet", t);
      if (!near2(rest, start, EPS) || rest.z !== 0) hopOk = false;
    }
    dashDetails.push(`${direction.id}→(${cut.x.toFixed(1)},${cut.y.toFixed(1)})`);
  }
  h.check(dashOk, `[${id}] 八方向冲刺位移严格 == facing×40 世界单位、无侧向漂移 (1e-9; ${dashDetails.join(", ")})`);
  h.check(hopOk, `[${id}] 八方向 1.40s 仍停冲刺落点、1.57s 腾空 z>18、1.74s 与结束后回跳起点 z=0 (1e-9)`);

  // 2) target staged on the facing ray and knocked back along it
  let stagingOk = true;
  let knockOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const stage = dash.debug.targetMoveAt(0, { facing: f });
    const rel = { x: stage.x - (-70), y: stage.y - 34 };
    const gap = Math.hypot(rel.x, rel.y);
    const cos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    if (!(Math.abs(gap - (tl.dashDistance + tl.targetGap)) <= EPS && Math.abs(cos - 1) <= EPS && Math.abs(stage.z) <= EPS)) stagingOk = false;
    const end = dash.debug.targetMoveAt(dash.duration, { facing: f });
    if (Math.abs(end.x - stage.x - f.x * tl.knockback) > EPS || Math.abs(end.y - stage.y - f.y * tl.knockback) > EPS || Math.abs(end.z) > EPS) knockOk = false;
  }
  h.check(stagingOk, `[${id}] 八方向目标站在冲刺落点正前方 facing 方向 26 世界单位（整段 66 单位外）`);
  h.check(knockOk, `[${id}] 八方向整段沿 facing 击退 12 世界单位且 z=0 (1e-9)`);

  // 3) three after-images captured at fixed dash times and left frozen in the world
  const images = dash.debug.afterimages(query);
  h.check(images.length === 3 && images.map((image) => image.t).join(",") === "0.035,0.085,0.13", `[${id}] 3 个固定时刻残影捕获 (${images.map((image) => image.t).join(",")})`);
  let imagesExact = true;
  for (const image of images) if (dist3(image.feet, query("caster", "feet", image.t)) > EPS) imagesExact = false;
  h.check(imagesExact, `[${id}] 每个残影 == resolveAnchor(caster,feet,固定时刻) (1e-9)`);
  const ghostPlan = host.plan(dash, 0.18, { seed });
  const ghostItems = planItems(ghostPlan).filter((item) => String(item.id).startsWith("dash-strike-ghost-"));
  const ghostsMatch = ghostItems.length === 3 && images.every((image, index) => {
    const item = ghostItems.find((entry) => entry.id === `dash-strike-ghost-${index}`);
    return !!item && near2(item.groundPoint, image.feet, EPS);
  });
  h.check(ghostsMatch, `[${id}] 0.18s 帧含 3 个残影项且 groundPoint == 固定时刻脚点 (1e-9)`);

  // 4) the slash crescent is centred on the captured cut hand and passes through the captured chest
  const arc = dash.debug.slashArc(query);
  h.check(dist3(arc.center, cap.handCut) < EPS, `[${id}] 斩击弧圆心 == resolveAnchor(caster,hand,0.16) (1e-9)`);
  const arcHit = { x: arc.center.x + arc.u.x * arc.R * Math.cos(arc.hitTheta), y: arc.center.y + arc.u.y * arc.R * Math.cos(arc.hitTheta), z: arc.center.z + arc.R * Math.sin(arc.hitTheta) };
  h.check(Math.abs(arcHit.x - cap.hitCut.x) < 1e-6 && Math.abs(arcHit.y - cap.hitCut.y) < 1e-6 && Math.abs(arcHit.z - cap.hitCut.z) < 1e-6, `[${id}] 斩击弧经过 resolveAnchor(target,hit,0.16) 的投影平面交点 (1e-6)`);
  const slashPlan = host.plan(dash, 0.16, { seed });
  const slashItem = itemById(slashPlan, "dash-strike-slash");
  h.check(!!slashItem && near2(slashItem.groundPoint, cap.hitCut, EPS), `[${id}] 0.16s 帧有 dash-strike-slash，锚点 == 捕获受击点`);

  // 5) crit star lands exactly on target.hit@0.22 and creates the white flash; absent before the beat
  const beats = dash.debug.hitBeats(query);
  h.check(beats.length === 2 && beats[0].t === 0.16 && beats[1].t === 0.22, `[${id}] 2 个命中拍 0.16/0.22 严格有序`);
  let beatsExact = true;
  for (const beat of beats) if (dist3(beat.point, query("target", "hit", beat.t)) > EPS) beatsExact = false;
  h.check(beatsExact, `[${id}] 每个命中拍 == resolveAnchor(target,hit,beatTime) (1e-9)`);
  const critPlan = host.plan(dash, 0.22, { seed });
  const critItem = itemById(critPlan, "dash-strike-crit");
  h.check(!!critItem && dist3(critItem.hitWorld, query("target", "hit", 0.22)) < EPS, `[${id}] 暴击项 hitWorld == resolveAnchor(target,hit,0.22) (1e-9)`);
  h.check(!itemById(host.plan(dash, 0.21, { seed }), "dash-strike-crit"), `[${id}] 0.21s 暴击项尚未出现（命中拍精确）`);
  h.check(!itemById(host.plan(dash, 0.9, { seed }), "dash-strike-crit"), `[${id}] 0.9s 暴击项已消失`);
  const critScreen = host.api.project(cap.critHit);
  const critFrame = effectFrame(host, dash, 0.22);
  const beforeFrame = effectFrame(host, dash, 0.18);
  const critWhite = whitePixelCount(critFrame, critScreen, 10);
  h.check(critWhite >= 20 && critWhite > whitePixelCount(beforeFrame, critScreen, 10) * 2, `[${id}] 0.22s 受击点 10px 内白闪 ${critWhite}px（命中前 ${whitePixelCount(beforeFrame, critScreen, 10)}px）`);

  // 6) eight directions: every crit frame carries the rotated captured chest anchor, and the slash arc rotates too
  let facingFramesOk = true;
  let facingArcOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const facingQuery = resolverFor(dash, f);
    const facingCap = dash.debug.castAnchors(facingQuery);
    const facingArc = dash.debug.slashArc(facingQuery, f);
    const facingHit = facingQuery("target", "hit", 0.22);
    if (dist3(facingArc.center, facingCap.handCut) > EPS) facingArcOk = false;
    const item = itemById(host.plan(dash, 0.22, { seed, facing: f }), "dash-strike-crit");
    if (!item || dist3(item.hitWorld, facingHit) > EPS) facingFramesOk = false;
    const frame = host.render(dash, 0.22, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingFramesOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingFramesOk, `[${id}] 八方向暴击帧 hitWorld 均等于该方向固定时刻受击挂点、像素整数`);
  h.check(facingArcOk, `[${id}] 八方向斩击弧都以该方向捕获手部为圆心`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向暴击帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // 7) moving-caster invariance: late body motion must not bend the committed early geometry
  const variant = {
    ...dash,
    scene: {
      caster: {
        moveAt(t, context) {
          const p = dash.debug.moveAt(t, context);
          const extra = t > 1.0 ? 40 * Math.min(1, (t - 1.0) / 0.2) : 0;
          return { x: p.x + extra, y: p.y + (t > 1.0 ? 14 * Math.min(1, (t - 1.0) / 0.2) : 0), z: p.z };
        },
      },
      target: dash.scene.target,
    },
  };
  const variantQuery = resolverFor(variant);
  const baselinePlan = host.plan(dash, 0.18, { seed });
  const variantPlan = host.plan(variant, 0.18, { seed });
  const baselineGhosts = planItems(baselinePlan).filter((item) => String(item.id).startsWith("dash-strike-ghost-"));
  const variantGhosts = planItems(variantPlan).filter((item) => String(item.id).startsWith("dash-strike-ghost-"));
  let frozenOk = baselineGhosts.length === 3 && variantGhosts.length === 3;
  for (const ghost of baselineGhosts) {
    const twin = variantGhosts.find((entry) => entry.id === ghost.id);
    if (!twin || !near2(twin.groundPoint, ghost.groundPoint, EPS)) frozenOk = false;
  }
  const variantBeats = dash.debug.hitBeats(variantQuery);
  const beatsUnchanged = beats.every((beat, index) => dist3(beat.point, variantBeats[index].point) < EPS);
  const variantFoot = host.plan(variant, 1.9, { seed });
  const variantCaster = planAnchor(variantFoot, "caster", "feet");
  const baselineCaster = planAnchor(host.plan(dash, 1.9, { seed }), "caster", "feet");
  h.check(Math.hypot(variantCaster.x - baselineCaster.x, variantCaster.y - baselineCaster.y) > 20, `[${id}] 变体场景在 1.9s 确实移到别处（后段位置被改变）`);
  h.check(frozenOk, `[${id}] 跳到早段帧：残影几何不随后段位置变化（固定时刻捕获冻结）`);
  h.check(beatsUnchanged, `[${id}] 后段位移改变后，早段 hit beat 世界点仍逐点相等 (1e-9)`);

  // real target pixels vs the captured crit chest anchor, all eight facings
  checkTargetPixelAlignment(h, host, dash, 0.22, "暴击命中");
}

// ---- earth-stomp specific acceptance ------------------------------------------------------------
function checkEarthStomp(h, host) {
  const id = earth.id;
  const tl = earth.debug.timeline;
  const seed = earth.defaultSeed;
  h.section(`[${id}] acceptance: stomp -> travelling crack front -> stone spike ram`);

  h.check(tl.stompT === 0.06 && tl.ramT === 0.49, `[${id}] upstream 跺地 0.06s / 石刺 0.49s 不变`);
  h.check(tl.duration === 2.4 && earth.duration === 2.4 && tl.upstreamDuration === 3.46, `[${id}] 上游 3.46s 压缩到 2.4s 且命中拍不变`);
  h.check(tl.gap === 88 && tl.knockback === 10 && tl.spikeHeight === 56, `[${id}] 目标间距 88 / 击退 10 / 主石刺高度 56 世界单位`);

  const query = resolverFor(earth);
  const cap = earth.debug.castAnchors(query);
  h.check(near2(cap.stompFeet, { x: -70, y: 34 }, EPS) && cap.stompFeet.z === 0, `[${id}] 朝东跺地脚点 == 起点 (-70,34), z=0 (0.06s)`);
  h.check(near2(cap.targetFeetAtRam, { x: 18, y: 34 }, 1e-9), `[${id}] RAM 时刻目标脚点 == (-70+88,34) = (18,34)`);

  // 1) the crack front travels from the captured slam feet to the captured target feet, exactly along facing
  let frontOk = true;
  let alongFacingOk = true;
  const frontDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const rq = resolverFor(earth, f);
    const trace = earth.debug.waveTrace(rq, f);
    const feetAtStomp = rq("caster", "feet", 0.06);
    const feetAtRam = rq("target", "feet", 0.49);
    if (dist3(trace.from, feetAtStomp) > EPS || dist3(trace.to, feetAtRam) > EPS) frontOk = false;
    const start = earth.debug.frontAt(rq, 0.06, f);
    const mid = earth.debug.frontAt(rq, 0.28, f);
    const ram = earth.debug.frontAt(rq, 0.49, f);
    if (!(start.distance === 0 && near2(start.front, feetAtStomp, EPS))) frontOk = false;
    if (!(ram.reached && ram.remaining === 0 && near2(ram.front, feetAtRam, EPS))) frontOk = false;
    if (!(mid.distance > 0 && mid.distance < ram.total && mid.progress > 0 && mid.progress < 1)) frontOk = false;
    // every sampled front point stays on the facing ray through the stomp foot
    for (const t of [0.1, 0.2, 0.3, 0.4]) {
      const front = earth.debug.frontAt(rq, t, f);
      const d = { x: front.front.x - trace.from.x, y: front.front.y - trace.from.y };
      const along = d.x * f.x + d.y * f.y;
      const perp = Math.abs(d.x * f.y - d.y * f.x);
      if (perp > EPS || along < -EPS || along > trace.total + EPS) alongFacingOk = false;
    }
    const dotEnd = (trace.to.x - trace.from.x) * f.x + (trace.to.y - trace.from.y) * f.y;
    if (Math.abs(dotEnd - trace.total) > EPS) alongFacingOk = false;
    frontDetails.push(`${direction.id}:${ram.total.toFixed(1)}→${ram.distance.toFixed(1)}`);
  }
  h.check(frontOk, `[${id}] 八方向裂纹波 0.06s 起于跺地脚点、0.49s 精确抵达目标脚点 (1e-9; ${frontDetails.join(", ")})`);
  h.check(alongFacingOk, `[${id}] 八方向裂纹波全程沿 facing 射线推进（侧向偏移 ≈0）`);

  // 2) the stone spikes erupt from the captured target feet with real world-z height
  const spike = earth.debug.spikeGeometry(query);
  h.check(dist3(spike.base, cap.targetFeetAtRam) < EPS && spike.height === 56 && spike.apex.z === 56, `[${id}] 石刺基座 == 捕获目标脚点、主刺 z 高度 56`);
  h.check(spike.sides.length === 2 && spike.sides.every((side) => side.height < spike.height), `[${id}] 两根侧刺低于主刺（主 ${spike.height} / 侧 ${spike.sides.map((side) => side.height).join(",")})`);
  const spikePlan = host.plan(earth, 0.49 + 0.12, { seed });
  const spikeItem = itemById(spikePlan, "earth-stomp-spikes");
  h.check(!!spikeItem && spikeItem.layer === "world" && near2(spikeItem.groundPoint, spike.base, EPS), `[${id}] 0.61s 帧含 world 层石刺且 groundPoint == 捕获脚点`);
  h.check(!!spikeItem && spikeItem.spike.height === 56 && spikeItem.spike.apex.z === 56, `[${id}] 石刺项带世界 z 高度（apex.z=56）`);
  h.check(!itemById(host.plan(earth, 0.45, { seed }), "earth-stomp-spikes"), `[${id}] 0.45s 石刺尚未出现（RAM 拍精确）`);
  const ramPlan = host.plan(earth, 0.49, { seed });
  const ramItem = itemById(ramPlan, "earth-stomp-ram-impact");
  h.check(!!ramItem && dist3(ramItem.hitWorld, query("target", "hit", 0.49)) < EPS, `[${id}] RAM 帧命中项 hitWorld == resolveAnchor(target,hit,0.49) (1e-9)`);

  // 3) the caster stomp: small world-z lift that comes back down exactly on the slam, ring on the captured feet
  let stompOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const up = earth.debug.moveAt(0.03, { facing: f });
    const slam = earth.debug.moveAt(0.06, { facing: f });
    const rest = earth.debug.moveAt(0.7, { facing: f });
    if (!(up.z > 1 && slam.z === 0 && rest.z === 0)) stompOk = false;
    if (!near2(slam, { x: -70, y: 34 }, EPS) || dist3(slam, up) < 1) stompOk = false;
  }
  h.check(stompOk, `[${id}] 八方向跺地是原地世界 z 起落：0.03s z>1、0.06s 精确落回 z=0 的起点`);
  const slamPlan = host.plan(earth, 0.1, { seed });
  const slamItem = itemById(slamPlan, "earth-stomp-slam");
  h.check(!!slamItem && near2(slamItem.groundPoint, query("caster", "feet", 0.06), EPS), `[${id}] 跺地尘环 groundPoint == resolveAnchor(caster,feet,0.06)`);
  h.check(!itemById(host.plan(earth, 0.03, { seed }), "earth-stomp-slam"), `[${id}] 0.03s 跺地前没有尘环（拍点精确）`);

  // 4) target staging / knock-back / lift
  let targetOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const stage = earth.debug.targetMoveAt(0, { facing: f });
    const rel = { x: stage.x + 70, y: stage.y - 34 };
    const gap = Math.hypot(rel.x, rel.y);
    const cos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    const atRam = earth.debug.targetMoveAt(0.49, { facing: f });
    const end = earth.debug.targetMoveAt(earth.duration, { facing: f });
    if (!(Math.abs(gap - tl.gap) <= EPS && Math.abs(cos - 1) <= EPS && Math.abs(atRam.z) <= EPS)) targetOk = false;
    if (Math.abs(end.x - stage.x - f.x * tl.knockback) > EPS || Math.abs(end.y - stage.y - f.y * tl.knockback) > EPS || Math.abs(end.z) > EPS) targetOk = false;
    if (!(earth.debug.targetMoveAt(0.49 + 0.2, { facing: f }).z > 3)) targetOk = false;
  }
  h.check(targetOk, `[${id}] 八方向目标站在正前 88 世界单位、RAM 时刻 z=0、被沿 facing 击退 10 并抛起`);

  // 5) eight directions: frame items carry the rotated fixed anchors, crisp pixels
  let facingFramesOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const rq = resolverFor(earth, f);
    const facingCap = earth.debug.castAnchors(rq);
    const frame = host.render(earth, 0.61, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingFramesOk = false;
    const plan = host.plan(earth, 0.61, { seed, facing: f });
    const item = itemById(plan, "earth-stomp-spikes");
    if (!item || !near2(item.spike.base, facingCap.targetFeetAtRam, EPS)) facingFramesOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingFramesOk, `[${id}] 八方向石刺帧非空、整数像素且基座随朝向旋转`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // 6) moving-caster invariance: the committed wave + crater do not chase a moving caster
  const variant = {
    ...earth,
    scene: {
      caster: {
        moveAt(t, context) {
          const p = earth.debug.moveAt(t, context);
          const extra = t > 0.8 ? 35 * Math.min(1, (t - 0.8) / 0.2) : 0;
          return { x: p.x + extra, y: p.y, z: p.z };
        },
      },
      target: earth.scene.target,
    },
  };
  const variantQuery = resolverFor(variant);
  const variantTrace = earth.debug.waveTrace(variantQuery);
  const baselineTrace = earth.debug.waveTrace(query);
  const variantBeats = earth.debug.hitBeats(variantQuery);
  const beats = earth.debug.hitBeats(query);
  h.check(near2(variantTrace.from, baselineTrace.from, EPS) && near2(variantTrace.to, baselineTrace.to, EPS), `[${id}] 后段移动施法者：已捕获的裂纹波端点完全不变 (1e-9)`);
  h.check(beats.every((beat, index) => dist3(beat.point, variantBeats[index].point) < EPS), `[${id}] 后段移动施法者：早段 hit beat 世界点逐点相等 (1e-9)`);
  const variantCaster = planAnchor(host.plan(variant, 1.6, { seed }), "caster", "feet");
  const baselineCaster = planAnchor(host.plan(earth, 1.6, { seed }), "caster", "feet");
  h.check(Math.hypot(variantCaster.x - baselineCaster.x, variantCaster.y - baselineCaster.y) > 20, `[${id}] 变体场景在 1.6s 确实移到别处`);

  checkTargetPixelAlignment(h, host, earth, 0.49, "石刺命中");
}

// ---- ground-pound specific acceptance ----------------------------------------------------------
function checkGroundPound(h, host) {
  const id = pound.id;
  const tl = pound.debug.timeline;
  const seed = pound.defaultSeed;
  h.section(`[${id}] acceptance: leap -> landing -> two shock fronts`);

  h.check(tl.landT === 0.62 && tl.wave1T === 0.76 && tl.wave2T === 1.06, `[${id}] 上游落地 0.62s / 两道波 0.76s / 1.06s 不变`);
  h.check(tl.duration === 2.6 && pound.duration === 2.6 && tl.upstreamDuration === 3.82, `[${id}] 上游 3.82s 压缩到 2.6s 且命中拍不变`);
  h.check(tl.gap === 30 && tl.knockback === 12 && tl.peakZ === 44, `[${id}] 目标间距 30 / 总击退 12 / 腾空峰值 44 世界单位`);

  const query = resolverFor(pound);
  const cap = pound.debug.castAnchors(query);
  h.check(near2(cap.landing, { x: -70, y: 34 }, EPS) && cap.landing.z === 0, `[${id}] 朝东落地脚点 == 起点 (-70,34), z=0`);
  h.check(near2(cap.targetFeetAtWave1, { x: -40, y: 34 }, 1e-9) && near2(cap.targetFeetAtWave2, { x: -34, y: 34 }, 1e-9), `[${id}] 两道波命中时刻目标脚点 == (-40,34) / (-34,34)`);

  // 1) the leap is a real world-z parabola that touches down exactly at 0.62 s and stops
  let airOk = true;
  const zs = [];
  for (let i = 0; i <= 24; i++) {
    const t = (pound.duration * i) / 24;
    const z = pound.debug.moveAt(t, { facing: DEFAULT_FACING }).z;
    zs.push(z);
    if (!(z >= 0 && z <= tl.peakZ + 1e-6)) airOk = false;
  }
  for (let i = 1; i <= 24; i++) {
    const t = (pound.duration * i) / 24;
    if (t <= tl.takeoffT || t >= tl.landT) {
      if (Math.abs(zs[i]) > EPS) airOk = false;
    }
  }
  const apex = pound.debug.moveAt((tl.takeoffT + tl.landT) / 2, { facing: DEFAULT_FACING });
  h.check(airOk && Math.abs(pound.debug.moveAt(0.03, { facing: DEFAULT_FACING }).z) < EPS && Math.abs(pound.debug.moveAt(0.62, { facing: DEFAULT_FACING }).z) < EPS, `[${id}] 起跳前/落地后 z=0，全程 0 ≤ z ≤ 44（真实高度曲线，落地急停）`);
  h.check(Math.abs(apex.z - tl.peakZ) < 1e-6 && Math.abs(apex.x + 70) < EPS && Math.abs(apex.y - 34) < EPS, `[${id}] 腾空最高点 z=44 位于 caster 正上方（无横向漂移）`);
  let riseFallOk = true;
  for (let i = 1; i <= 12; i++) {
    const t0 = tl.takeoffT + ((tl.landT - tl.takeoffT) * (i - 1)) / 12;
    const t1 = tl.takeoffT + ((tl.landT - tl.takeoffT) * i) / 12;
    const z0 = pound.debug.moveAt(t0, { facing: DEFAULT_FACING }).z;
    const z1 = pound.debug.moveAt(t1, { facing: DEFAULT_FACING }).z;
    if (i <= 6 && z1 < z0 - 1e-9) riseFallOk = false;
    if (i > 6 && z1 > z0 + 1e-9) riseFallOk = false;
  }
  h.check(riseFallOk, `[${id}] 腾空 z 曲线先单调上升后单调下降`);

  // 2) the two shock-front radii are pinned to the captured target feet at the wave beats
  let radiusOk = true;
  let radiusMonotonic = true;
  const radiusDetails = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const rq = resolverFor(pound, f);
    const reach = pound.debug.waveReach(rq, f);
    if (Math.abs(pound.debug.waveRadius(1, 0.76, reach) - reach.reach1) > 1e-9) radiusOk = false;
    if (Math.abs(pound.debug.waveRadius(2, 1.06, reach) - reach.reach2) > 1e-9) radiusOk = false;
    if (!(pound.debug.waveRadius(1, 0.75, reach) < reach.reach1)) radiusOk = false;
    if (!(pound.debug.waveRadius(2, 1.05, reach) < reach.reach2)) radiusOk = false;
    let prev = -Infinity;
    for (const t of [0.62, 0.66, 0.7, 0.74, 0.76, 0.8, 0.9, 1.0, 1.06, 1.1]) {
      const r = pound.debug.waveRadius(1, t, reach);
      if (r < prev - 1e-9) radiusMonotonic = false;
      prev = r;
    }
    prev = -Infinity;
    for (const t of [0.62, 0.7, 0.8, 0.9, 1.0, 1.06, 1.1, 1.2]) {
      const r = pound.debug.waveRadius(2, t, reach);
      if (r < prev - 1e-9) radiusMonotonic = false;
      prev = r;
    }
    if (Math.abs(reach.reach1 - tl.gap) > 1e-9 || reach.reach2 <= reach.reach1) radiusOk = false;
    radiusDetails.push(`${direction.id}:r1@.76=${reach.reach1.toFixed(1)}, r2@1.06=${reach.reach2.toFixed(1)}`);
  }
  h.check(radiusOk, `[${id}] 八方向波 1@0.76s / 波 2@1.06s 半径精确等于捕获目标脚点距离（此前更小; ${radiusDetails.join(", ")}）`);
  h.check(radiusMonotonic, `[${id}] 落地后两道波环半径都随时间单调递增`);

  // 3) target thrown up by each front, shoved along the facing, never lifted at the capture beats
  let targetOk = true;
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const stage = pound.debug.targetMoveAt(0, { facing: f });
    const rel = { x: stage.x + 70, y: stage.y - 34 };
    const gap = Math.hypot(rel.x, rel.y);
    const cos = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    const at1 = pound.debug.targetMoveAt(0.76, { facing: f });
    const at2 = pound.debug.targetMoveAt(1.06, { facing: f });
    const end = pound.debug.targetMoveAt(pound.duration, { facing: f });
    if (!(Math.abs(gap - tl.gap) <= EPS && Math.abs(cos - 1) <= EPS)) targetOk = false;
    if (!(Math.abs(at1.z) <= EPS && Math.abs(at2.z) <= EPS)) targetOk = false;
    if (!(pound.debug.targetMoveAt(0.86, { facing: f }).z > 3 && pound.debug.targetMoveAt(1.16, { facing: f }).z > 2)) targetOk = false;
    if (Math.abs(end.x - stage.x - f.x * tl.knockback) > EPS || Math.abs(end.y - stage.y - f.y * tl.knockback) > EPS || Math.abs(end.z) > EPS) targetOk = false;
    if (!(Math.abs(pound.debug.targetMoveAt(1.0, { facing: f }).z) > 1)) targetOk = false;
  }
  h.check(targetOk, `[${id}] 八方向目标站在正前 30 世界单位，两道波时刻 z=0、波后抛起、整段沿 facing 击退 12`);

  // 4) landing crater + wave hits are committed to the fixed captures; absent before the beats
  const craterPlan = host.plan(pound, 0.63, { seed });
  const craterItem = itemById(craterPlan, "ground-pound-crater");
  h.check(!!craterItem && near2(craterItem.groundPoint, cap.landing, EPS), `[${id}] 落地帧 crater groundPoint == resolveAnchor(caster,feet,0.62)`);
  h.check(!itemById(host.plan(pound, 0.61, { seed }), "ground-pound-crater"), `[${id}] 落地前一帧没有震击地面（0.62s 拍点精确）`);
  let hitItemsOk = true;
  for (const wave of [
    { id: "ground-pound-hit-1", t: 0.76, point: cap.targetHitAtWave1 },
    { id: "ground-pound-hit-2", t: 1.06, point: cap.targetHitAtWave2 },
  ]) {
    const item = itemById(host.plan(pound, wave.t, { seed }), wave.id);
    if (!item || dist3(item.hitWorld, wave.point) > EPS) hitItemsOk = false;
    if (!item || !near2(item.groundPoint, wave.point, EPS)) hitItemsOk = false;
  }
  h.check(hitItemsOk, `[${id}] 两道波命中帧 hitWorld/groundPoint == 该波时刻捕获的受击挂点 (1e-9)`);

  // 5) rocks: real world-z flight, bounce/rest on the floor, seeded
  const rocks = pound.debug.rocksOf(query, DEFAULT_FACING, seed);
  h.check(rocks.length === 12, `[${id}] 12 块碎石从落地点抛起 (${rocks.length})`);
  const airborne = rocks.filter((rock) => rock.zAt(0.62 + 0.12) > 1).length;
  const resting = rocks.every((rock) => rock.zAt(2.5) === 0);
  h.check(airborne >= 10, `[${id}] 落地 0.12s 后 ${airborne}/12 块碎石带世界 z 高度在空中`);
  h.check(resting, `[${id}] 2.5s 时全部碎石落回 z=0（重力 + 弹跳落定）`);
  const rocksSeed = pound.debug.rocksOf(query, DEFAULT_FACING, seed + 31);
  h.check(rocks.some((rock, index) => Math.abs(rock.vz - rocksSeed[index].vz) > 1e-9), `[${id}] 碎石弹道由 seed 决定（换 seed 改变随机细节）`);

  // 6) eight directions: both hit frames carry the rotated captured anchors, crisp pixels
  let facingFramesOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const rq = resolverFor(pound, f);
    const facingCap = pound.debug.castAnchors(rq);
    const frame = host.render(pound, 0.9, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingFramesOk = false;
    const item1 = itemById(host.plan(pound, 0.8, { seed, facing: f }), "ground-pound-hit-1");
    if (!item1 || dist3(item1.hitWorld, facingCap.targetHitAtWave1) > EPS) facingFramesOk = false;
    const item2 = itemById(host.plan(pound, 1.1, { seed, facing: f }), "ground-pound-hit-2");
    if (!item2 || dist3(item2.hitWorld, facingCap.targetHitAtWave2) > EPS) facingFramesOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingFramesOk, `[${id}] 八方向两道波命中帧 hitWorld 均等于该方向固定时刻受击挂点、像素整数`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // 7) moving-caster invariance: the landing crater / wave radii are frozen after the fixed captures
  const variant = {
    ...pound,
    scene: {
      caster: {
        moveAt(t, context) {
          const p = pound.debug.moveAt(t, context);
          const extra = t > 1.4 ? 30 * Math.min(1, (t - 1.4) / 0.2) : 0;
          return { x: p.x + extra, y: p.y, z: p.z };
        },
      },
      target: pound.scene.target,
    },
  };
  const variantQuery = resolverFor(variant);
  const variantReach = pound.debug.waveReach(variantQuery);
  const baselineReach = pound.debug.waveReach(query);
  h.check(near2(variantReach.landing, baselineReach.landing, EPS) && Math.abs(variantReach.reach1 - baselineReach.reach1) < EPS && Math.abs(variantReach.reach2 - baselineReach.reach2) < EPS, `[${id}] 后段移动施法者：已捕获落地点与两道波半径完全不变 (1e-9)`);
  const variantCrater = itemById(host.plan(variant, 0.9, { seed }), "ground-pound-crater");
  h.check(!!variantCrater && near2(variantCrater.groundPoint, cap.landing, EPS), `[${id}] 后段移动施法者：落地点 crater 仍留在固定捕获点`);
  const variantCaster = planAnchor(host.plan(variant, 1.9, { seed }), "caster", "feet");
  const baselineCaster = planAnchor(host.plan(pound, 1.9, { seed }), "caster", "feet");
  h.check(Math.hypot(variantCaster.x - baselineCaster.x, variantCaster.y - baselineCaster.y) > 20, `[${id}] 变体场景在 1.9s 确实移到别处`);

  checkTargetPixelAlignment(h, host, pound, 0.76, "第一道波命中");
  checkTargetPixelAlignment(h, host, pound, 1.06, "第二道波命中");
}

// ---- holy-smite specific acceptance ------------------------------------------------------------
function checkHolySmite(h, host) {
  const id = smite.id;
  const tl = smite.debug.timeline;
  const seed = smite.defaultSeed;
  h.section(`[${id}] acceptance: warning sigil -> sky hammer -> world-space light pillar`);

  h.check(tl.markT === 0.1 && tl.hammerT === 0.4 && tl.boltT === 0.47, `[${id}] 预警 0.10s / 光锤下落 0.40s / 命中 0.47s 不变`);
  h.check(tl.duration === 2.8 && smite.duration === 2.8 && tl.upstreamDuration === 2.8, `[${id}] upstream 总时长 2.8s 保留`);
  h.check(tl.pillarTopZ === 120, `[${id}] 光柱世界高度 120 单位`);

  const query = resolverFor(smite);
  const cap = smite.debug.castAnchors(query);
  const hit = cap.hit;
  h.check(dist3(hit, query("target", "hit", 0.47)) < EPS, `[${id}] 命中锚点 == resolveAnchor(target,hit,0.47) (1e-9)`);
  h.check(near2(cap.feet, query("target", "feet", 0.47), EPS), `[${id}] 地面预警/焦痕锚点 == resolveAnchor(target,feet,0.47)`);

  // 1) the pillar is a real world-space vertical beam from the captured chest, top z >= 100
  const pillar = smite.debug.pillar(query);
  h.check(dist3(pillar.bottom, hit) < EPS, `[${id}] 光柱底端 == 捕获受击点 (1e-9)`);
  h.check(pillar.top.z >= 100 && Math.abs(pillar.top.z - hit.z - 120) < 1e-9, `[${id}] 光柱顶端世界 z=${pillar.top.z.toFixed(2)} ≥ 100（底端 +120）`);
  h.check(Math.abs(pillar.top.x - pillar.bottom.x) < EPS && Math.abs(pillar.top.y - pillar.bottom.y) < EPS, `[${id}] 光柱是垂直世界光柱（top.x/y == bottom.x/y）`);
  const topPx = host.api.project(pillar.top);
  const bottomPx = host.api.project(pillar.bottom);
  h.check(Math.abs(topPx.x - bottomPx.x) < 1e-9 && bottomPx.y - topPx.y >= 90, `[${id}] 投影后光柱竖直且屏幕高度 ${(bottomPx.y - topPx.y).toFixed(1)}px ≥ 90px`);
  const pillarPlan = host.plan(smite, 0.47, { seed });
  const pillarItem = itemById(pillarPlan, "holy-smite-pillar");
  h.check(!!pillarItem && dist3(pillarItem.pillar.bottom, hit) < EPS && pillarItem.pillar.top.z >= 100, `[${id}] 0.47s 帧光柱项底端 == 捕获受击点、顶端 z≥100`);
  h.check(!pillarItem?.hitWorld, `[${id}] 光柱项不做角色贴身（由 impact 项承担命中反馈）`);

  // 2) warning sigil on the captured target feet appears before the bolt and vanishes on the beat
  h.check(!!itemById(host.plan(smite, 0.15, { seed }), "holy-smite-mark"), `[${id}] 0.15s 预警符已出现`);
  const markPlan = host.plan(smite, 0.46, { seed });
  const markItem = itemById(markPlan, "holy-smite-mark");
  h.check(!!markItem && near2(markItem.groundPoint, cap.feet, EPS), `[${id}] 0.46s 预警符 groundPoint == 捕获目标脚点`);
  h.check(!itemById(host.plan(smite, 0.05, { seed }), "holy-smite-mark"), `[${id}] 0.05s 预警符尚未出现`);
  h.check(!itemById(host.plan(smite, 0.47, { seed }), "holy-smite-mark"), `[${id}] 0.47s 命中瞬间预警符消失（被光柱取代）`);
  h.check(smite.debug.markRadius(0.15) > 20 && smite.debug.markRadius(0.46) < smite.debug.markRadius(0.15) && smite.debug.markRadius(0.46) <= 8 + 1e-9, `[${id}] 预警光环从外圈收拢（r(0.15)=${smite.debug.markRadius(0.15).toFixed(1)} → r(0.46)=${smite.debug.markRadius(0.46).toFixed(1)}）`);

  // 3) hammer falls from the sky and the impact flash appears exactly on the bolt beat
  const falls = smite.debug.fallSamples();
  h.check(falls[0].z > falls[1].z && falls[1].z > falls[2].z && falls[0].z >= 100, `[${id}] 光锤从 z=${falls[0].z.toFixed(1)} 连续下落 (${falls.map((s) => s.z.toFixed(1)).join(" → ")})`);
  const hitScreen = host.api.project(hit);
  const atBolt = effectFrame(host, smite, 0.47);
  const beforeBolt = effectFrame(host, smite, 0.44);
  const whiteAtBolt = whitePixelCount(atBolt, hitScreen, 12);
  h.check(whiteAtBolt > 30, `[${id}] 0.47s 捕获受击点 12px 内白闪 ${whiteAtBolt}px > 30`);
  h.check(whitePixelCount(beforeBolt, hitScreen, 12) === 0, `[${id}] 0.44s 受击点附近尚无白闪（命中拍精确）`);
  const impactItem = itemById(host.plan(smite, 0.47, { seed }), "holy-smite-impact");
  h.check(!!impactItem && dist3(impactItem.hitWorld, hit) < EPS && impactItem.layer === "world" && impactItem.actor === "target", `[${id}] 命中项贴 target 且 hitWorld == 捕获受击点 (1e-9)`);
  h.check(!itemById(host.plan(smite, 1.12, { seed }), "holy-smite-impact"), `[${id}] 命中爆发在 0.65s 后清理`);
  h.check(!!itemById(host.plan(smite, 2.799, { seed }), "holy-smite-scorch"), `[${id}] 结束前焦痕项仍在（一次性尾段）`);

  // 4) charge follows the current raised hand (pre-impact) and rotates with the facing
  const chargePlan = host.plan(smite, 0.3, { seed });
  const chargeItem = itemById(chargePlan, "holy-smite-charge");
  h.check(!!chargeItem && chargeItem.actor === "caster" && chargeItem.relativeOrder === 1, `[${id}] 0.3s 蓄力光贴 caster +1 层`);
  h.check(!itemById(host.plan(smite, 0.05, { seed }), "holy-smite-charge"), `[${id}] 0.05s 蓄力光尚未出现`);
  let facingHandsOk = true;
  const handKeys = new Set();
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const rq = resolverFor(smite, f);
    const facingCap = smite.debug.castAnchors(rq);
    const chargeHand = smite.debug.chargeHand(rq, 0.3, f);
    if (dist3(chargeHand, rq("caster", "hand", 0.3)) > EPS) facingHandsOk = false;
    const offset = smite.debug.handOffsets(rq, f);
    handKeys.add(`${offset.x.toFixed(2)},${offset.y.toFixed(2)}`);
    // the hit anchor itself is the static built-in target, so each direction's frame still differs by the hands
    const frame = host.render(smite, 0.3, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) facingHandsOk = false;
    if (!facingCap.hit) facingHandsOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(facingHandsOk, `[${id}] 八方向蓄力跟随当前手部锚点、帧非空且整数像素`);
  h.check(handKeys.size >= 6, `[${id}] 八方向举起的手部偏移随朝向旋转 (${handKeys.size} 个不同偏移)`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向蓄力帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // 5) the aftermath keeps the captured hit but lets the pillar/threat fade out
  h.check(!itemById(host.plan(smite, 1.12, { seed }), "holy-smite-pillar"), `[${id}] 1.12s 光柱已消散`);
  const frameLate = effectFrame(host, smite, 2.0);
  h.check(!!frameLate.pixels, `[${id}] 2.0s 余波帧仍有内容`);
  h.check(smite.debug.pillar(query).top.z >= 100, `[${id}] 光柱几何保持世界坐标（跳帧不改变）`);

  // 6) moving caster invariance: the sky strike is committed to the target capture, not to the caster's position
  const variant = {
    ...smite,
    scene: {
      caster: {
        moveAt(t) {
          const extra = t > 0.6 ? 40 * Math.min(1, (t - 0.6) / 0.2) : 0;
          return { x: -70 + extra, y: 34, z: 0 };
        },
      },
    },
  };
  const variantQuery = resolverFor(variant);
  const variantPillar = smite.debug.pillar(variantQuery);
  h.check(dist3(variantPillar.bottom, pillar.bottom) < EPS && dist3(variantPillar.top, pillar.top) < EPS, `[${id}] 后段移动施法者：光柱两端仍等于固定捕获受击点 (1e-9)`);
  const variantImpact = itemById(host.plan(variant, 0.47, { seed }), "holy-smite-impact");
  h.check(!!variantImpact && dist3(variantImpact.hitWorld, hit) < EPS, `[${id}] 后段移动施法者：命中项仍落在捕获受击点 (1e-9)`);
  const movedCaster = planAnchor(host.plan(variant, 1.0, { seed }), "caster", "feet");
  h.check(Math.hypot(movedCaster.x - (-70), movedCaster.y - 34) > 20, `[${id}] 变体场景在 1.0s 确实移到别处`);

  checkTargetPixelAlignment(h, host, smite, 0.47, "光锤命中");
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of [dash, earth, pound, smite]) await checkGeneric(h, host, sample);
  checkDashStrike(h, host);
  checkEarthStomp(h, host);
  checkGroundPound(h, host);
  checkHolySmite(h, host);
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