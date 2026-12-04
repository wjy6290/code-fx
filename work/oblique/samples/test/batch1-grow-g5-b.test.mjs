// Grow-C G5-b acceptance suite — standalone, zero npm dependencies:
//
//   node work/oblique/samples/test/batch1-grow-g5-b.test.mjs
//
// Covers the three heavy one-shot melee adaptations of the pixelfx melee family through the *real* gallery scene
// host (work/oblique/scene):
//   * hammer-smash (pixelfx melee/hammer-smash): 0.15 s floor slam; the hammer path is a world-space vertical-plane
//     arc centred on the captured hand and passing exactly through the captured floor contact (target.feet@0.15,
//     z forced to 0); the force dome is world layer while the dent/cracks are ground layer (independent sorting);
//     3 big rocks rise/fall/rest with z = 0 afterwards; the target is staged GAP=28 ahead and shoved 10 along facing.
//   * heavy-cleave (pixelfx melee/heavy-cleave): glint over the head at 0.2 s, 0.335 s floor slam; the arc starts
//     high over the head (start z >> 0) and ends exactly on the captured floor contact (z = 0); glowing cracks,
//     debris and rising embers live on until the end.
//   * scythe-reap (pixelfx melee/scythe-reap): 0.08 s set-off, 0.14 s hit, 0.42 s hang, 0.56-1.11 s tear into wisps
//     + cold mist; the giant world arc passes exactly through the captured chest point at the hit beat; the target
//     is staged GAP=34 ahead and shoved 9 along facing.
//
// Plus the generic delivery floor from BATCH1-CONTRACT.md §10 (interface, determinism, jump-to-time, 8 directions,
// integer pixels, one-shot tail, reference player, performance) for every sample.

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
import * as hammer from "../fx/hammer-smash.mjs";
import * as cleave from "../fx/heavy-cleave.mjs";
import * as scythe from "../fx/scythe-reap.mjs";

export const title = "grow-C G5-b: hammer-smash / heavy-cleave / scythe-reap (heavy melee, world-space arcs)";

const EPS = 1e-9;
const DEFAULT_FACING = { x: 1, y: 0 };
const SAMPLES = [hammer, cleave, scythe];
/** The hit-star item each sample owns (target-attached world item). */
const IMPACT_ID = Object.freeze({ "hammer-smash": "hammer-smash-impact", "heavy-cleave": "heavy-cleave-impact", "scythe-reap": "scythe-reap-impact" });
/** Ground/world residue items that must survive to duration - 1e-3. */
const RESIDUE_IDS = Object.freeze({
  "hammer-smash": ["hammer-smash-ground"],
  "heavy-cleave": ["heavy-cleave-ground", "heavy-cleave-embers"],
  "scythe-reap": ["scythe-reap-mist", "scythe-reap-ground"],
});

// ---- helpers --------------------------------------------------------------------------------------
/** The real host anchor resolver for a sample's declared scene (same registry/facing the scene host builds). */
function resolverFor(sample, facing = DEFAULT_FACING) {
  const registry = createActorRegistry(sample.scene ?? {});
  return (actor, hook, time = 0) => resolveSceneAnchor(actor, hook, time, { facing, registry });
}
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
/** The raw frameAt item with that id (plan.items.all keeps the sample-authored item fields). */
function itemById(plan, id) {
  return plan.items.all.find((item) => item.id === id) ?? null;
}
/** The fixed world anchor from a plan snapshot (resolveAnchor as the host evaluated it for that plan). */
function planAnchor(plan, actor, hook) {
  const anchor = plan.anchors.find((item) => item.actor === actor && item.hook === hook);
  return anchor ? anchor.world : null;
}
/** Ids present in the sorted ground layer of a plan. */
function groundIdsOf(plan) {
  return plan.ground.map((entry) => entry.id);
}
/** Ids present in the sorted world layer of a plan (attached items get their label suffix). */
function worldIdsOf(plan) {
  return plan.entries.map((entry) => entry.id ?? entry.label).filter(Boolean);
}
/** Whether either depth layer contains a frameAt item with that id (attached items lose their plain id in labels). */
function frameHas(plan, id) {
  if (itemById(plan, id)) return true;
  if (plan.ground.some((entry) => entry.id === id)) return true;
  return plan.entries.some((entry) => typeof entry.label === "string" && entry.label.startsWith(`${id}(`));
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
const sum3 = (p) => Math.hypot(p.x, p.y, p.z ?? 0);

// ---- generic delivery floor (BATCH1-CONTRACT.md §10) ---------------------------------------------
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
  const times = sampleTimes(sample.duration, 6);
  for (const t of times) host.render(sample, t, { seed: sample.defaultSeed });
  const perFrame = (nowMs() - started) / times.length;
  h.check(perFrame < 40, `[${id}] 单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);
}

// ---- shared acceptance: fixed capture / 8 directions / staging / knockback / pixels / jump-to-time ----------
function checkCommonAcceptance(h, host, sample) {
  const id = sample.id;
  const { timeline } = sample.debug;
  const hitT = timeline.hit;
  const seed = sample.defaultSeed;
  const impactId = IMPACT_ID[id];

  // (1) the upstream hit beat is a fixed-time capture of the target's chest anchor + the floor contact
  h.section(`[${id}] acceptance: fixed-time capture / direction / staging / knockback`);
  const query = resolverFor(sample);
  const cap = sample.debug.capture(query, DEFAULT_FACING);
  const expectedHit = query("target", "hit", hitT);
  const expectedFeet = query("target", "feet", hitT);
  h.check(dist3(cap.hit, expectedHit) <= EPS, `[${id}] 命中点 == resolveAnchor(target,hit,${hitT}s) (1e-9)`);
  h.check(
    Math.abs(cap.ground.z) <= EPS && Math.abs(cap.ground.x - expectedFeet.x) <= EPS && Math.abs(cap.ground.y - expectedFeet.y) <= EPS,
    `[${id}] 地面接触点 == resolveAnchor(target,feet,${hitT}s) 且 z=0`,
  );
  h.check(Math.abs(cap.hand.z - query("caster", "hand", hitT).z) <= EPS, `[${id}] 手部锚点为固定时刻查询 (z=${cap.hand.z.toFixed(2)})`);

  // (2) the world arc is centred on the hand, has radius |strike - hand| and passes exactly through the strike
  const swing = sample.debug.buildSwing(cap, DEFAULT_FACING);
  const strike = id === "scythe-reap" ? cap.hit : cap.ground;
  h.check(dist3(swing.arc.center, cap.hand) <= EPS, `[${id}] 世界弧圆心 == resolveAnchor(caster,hand,${hitT}s) (1e-9)`);
  h.check(Math.abs(swing.arc.R - sum3({ x: strike.x - cap.hand.x, y: strike.y - cap.hand.y, z: (strike.z ?? 0) - cap.hand.z })) <= EPS, `[${id}] 世界弧半径 == |捕获打击点 - 手部| (${swing.arc.R.toFixed(3)})`);
  h.check(dist3(sample.debug.arcPoint(swing.arc, swing.arc.hitTheta), strike) <= EPS, `[${id}] 世界弧在 hitTheta 处精确穿过捕获的打击点 (1e-9)`);

  // (3) hit frame carries the captured world point on a target-attached item (relativeOrder +1)
  const hitPlan = host.plan(sample, hitT, { seed, facing: DEFAULT_FACING });
  const hitItem = itemById(hitPlan, impactId);
  h.check(!!hitItem && !!hitItem.hitWorld && dist3(hitItem.hitWorld, expectedHit) <= EPS, `[${id}] 命中帧 ${impactId}.hitWorld == 受击胸口挂点 (1e-9)`);
  h.check(!!hitItem && hitItem.actor === "target" && hitItem.relativeOrder === 1 && hitItem.layer === "world", `[${id}] 命中星爆贴合 target（world 层 relativeOrder=+1）`);

  // (4) all eight facings: capture exact, frames crisp and direction sensitive
  let captureOk = true;
  let frameOk = true;
  let renderOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const fq = resolverFor(sample, f);
    const c = sample.debug.capture(fq, f);
    const ehit = fq("target", "hit", hitT);
    if (dist3(c.hit, ehit) > EPS) captureOk = false;
    const sw = sample.debug.buildSwing(c, f);
    const st = id === "scythe-reap" ? c.hit : c.ground;
    if (Math.abs(sw.arc.R - sum3({ x: st.x - c.hand.x, y: st.y - c.hand.y, z: (st.z ?? 0) - c.hand.z })) > EPS) captureOk = false;
    if (dist3(sw.arc.center, c.hand) > EPS) captureOk = false;
    if (dist3(sample.debug.arcPoint(sw.arc, sw.arc.hitTheta), st) > EPS) captureOk = false;
    const plan = host.plan(sample, hitT, { seed, facing: f });
    const item = itemById(plan, impactId);
    if (!item || !item.hitWorld || dist3(item.hitWorld, ehit) > EPS || item.actor !== "target" || item.relativeOrder !== 1) frameOk = false;
    const frame = host.render(sample, hitT, { seed, facing: f });
    facingHashes.add(frame.hash);
    if (!frame.pixels || nonIntegerFills(frame).length) renderOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(captureOk, `[${id}] 八方向命中点/弧心/半径/穿过点均为该方向固定时刻捕获 (1e-9)`);
  h.check(frameOk, `[${id}] 八方向命中帧冲击项 hitWorld 均等于该方向受击挂点 (1e-9)`);
  h.check(renderOk, `[${id}] 八方向命中帧都非空且全部落在整数像素`);
  h.check(facingHashes.size >= 6, `[${id}] 八方向命中帧方向敏感 (${facingHashes.size} 个不同帧)`);

  // (5) staging + knock-back on all eight facings (facing-relative real displacement)
  let stagingOk = true;
  let knockOk = true;
  let liftOk = true;
  const details = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const f = direction.facing;
    const plan0 = host.plan(sample, 0, { seed, facing: f });
    const casterStart = planAnchor(plan0, "caster", "feet");
    const targetStart = planAnchor(plan0, "target", "feet");
    const rel = { x: targetStart.x - casterStart.x, y: targetStart.y - casterStart.y };
    const gap = Math.hypot(rel.x, rel.y);
    const alignment = gap > EPS ? (rel.x * f.x + rel.y * f.y) / gap : -1;
    if (Math.abs(gap - timeline.targetGap) > EPS || Math.abs(alignment - 1) > EPS || Math.abs(targetStart.z) > EPS) stagingOk = false;
    if (dist3(targetStart, sample.debug.targetMoveAt(0, { facing: f })) > EPS) stagingOk = false;
    const planEnd = host.plan(sample, sample.duration, { seed, facing: f });
    const targetEnd = planAnchor(planEnd, "target", "feet");
    const knock = { x: targetEnd.x - targetStart.x, y: targetEnd.y - targetStart.y };
    if (Math.abs(knock.x - f.x * timeline.knockback) > EPS || Math.abs(knock.y - f.y * timeline.knockback) > EPS) knockOk = false;
    if (dist3(targetEnd, sample.debug.targetMoveAt(sample.duration, { facing: f })) > EPS) knockOk = false;
    if (Math.abs(targetEnd.z) > EPS) knockOk = false;
    const liftMid = sample.debug.targetMoveAt(hitT + 0.3, { facing: f }).z;
    if (!(liftMid > 2)) liftOk = false;
    details.push(`${direction.id}:gap ${gap.toFixed(1)}, knock ${Math.hypot(knock.x, knock.y).toFixed(1)}`);
  }
  h.check(stagingOk, `[${id}] 八方向目标站在施法者正前方 facing 方向 ${timeline.targetGap} 世界单位处（随朝向旋转）`);
  h.check(knockOk, `[${id}] 八方向目标整段沿 facing 击退 ${timeline.knockback} 世界单位、结尾 z=0 (1e-9; ${details.join(", ")})`);
  h.check(liftOk, `[${id}] 目标击退带小抛起（命中后中段 z > 2，结尾回到地面）`);

  // (6) real target chest pixels vs the captured hit anchor (scene facing vs sprite facing separation)
  const registry = createActorRegistry(sample.scene ?? {});
  let worst = 0;
  let worstDir = "";
  let snapshotOk = true;
  let east = null;
  for (const direction of EIGHT_DIRECTIONS) {
    const facing = direction.facing;
    const hit = resolveSceneAnchor("target", "hit", hitT, { facing, registry });
    const hitPx = host.api.project(hit);
    const frame = host.render(sample, hitT, { seed, facing });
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
    const caster = resolveSceneAnchor("caster", "feet", hitT, { facing, registry });
    const dir = { x: caster.x - hit.x, y: caster.y - hit.y };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const snapshot = recordCharacterPixels({ actorId: "target", facing: { x: dir.x / len, y: dir.y / len }, sceneFacing: facing, time: hitT, registry });
    const chestPixel = snapshot.pixels.find((pixel) => pixel.color === CHARACTER_PALETTES.target.chest);
    if (!chestPixel) snapshotOk = false;
    else if (Math.hypot(chestPixel.x + 0.5 - hitPx.x, chestPixel.y + 0.5 - hitPx.y) > 2.5) snapshotOk = false;
  }
  host.setFacing(DEFAULT_FACING);
  h.check(worst <= 2.5, `[${id}] 八方向真实目标胸口像素与命中挂点对齐（最差 ${worstDir} ${worst.toFixed(2)}px ≤2.5px）`);
  h.check(snapshotOk, `[${id}] 八方向 characterPixels 像素快照与同一帧受击挂点一致（≤2.5px）`);
  h.check(east && east.best <= 1.5, `[${id}] 复跑朝东命中帧：目标胸口像素距受击挂点 ${east ? east.best.toFixed(2) : "∞"}px ≤1.5px`);

  // (7) impact-star lifecycle (exact hit beat) + tail residue at duration - 1e-3
  const beforeHit = host.plan(sample, hitT - 0.02, { seed });
  h.check(!frameHas(beforeHit, impactId), `[${id}] 命中前一帧没有命中星爆（命中拍精确）`);
  const atHit = host.plan(sample, hitT, { seed });
  h.check(frameHas(atHit, impactId), `[${id}] 命中拍出现命中星爆`);
  const afterHit = host.plan(sample, hitT + 1.0, { seed });
  h.check(!frameHas(afterHit, impactId), `[${id}] 命中 1s 后命中星爆已清理`);
  const residuePlan = host.plan(sample, sample.duration - 1e-3, { seed });
  const missing = (RESIDUE_IDS[id] ?? []).filter((residueId) => !frameHas(residuePlan, residueId));
  h.check(missing.length === 0, `[${id}] duration-1e-3 仍有尘/余烬残留项 (${(RESIDUE_IDS[id] ?? []).join(", ")})`);
  const residueFrame = host.render(sample, sample.duration - 1e-3, { seed });
  h.check(residueFrame.fills.length > 0, `[${id}] duration-1e-3 仍绘制像素 (${residueFrame.fills.length} fills)`);

  // (8) moving-target + jump/seek invariance: captures stay frozen once the hit beat has passed
  const baseCapture = sample.debug.capture(resolverFor(sample), DEFAULT_FACING);
  const lateShift = hitT + 0.8;
  const variant = Object.freeze({
    ...sample,
    scene: Object.freeze({
      ...(sample.scene ?? {}),
      target: Object.freeze({
        moveAt(t, context) {
          const p = sample.debug.targetMoveAt(t, context);
          const k = t > lateShift ? Math.min(1, (t - lateShift) / 0.2) : 0;
          return { x: p.x + k * 30, y: p.y + k * 18, z: p.z };
        },
      }),
    }),
  });
  const variantCapture = sample.debug.capture(resolverFor(variant), DEFAULT_FACING);
  h.check(dist3(baseCapture.hit, variantCapture.hit) <= EPS && dist3(baseCapture.ground, variantCapture.ground) <= EPS, `[${id}] 后段目标位移改变后，命中/地面固定捕获点仍逐点相等 (1e-9)`);
  const lateBase = host.render(sample, sample.duration - 0.1, { seed }).hash;
  const lateVariant = host.render(variant, sample.duration - 0.1, { seed }).hash;
  h.check(lateBase !== lateVariant, `[${id}] 变体场景在收尾帧确实移到别处（后段位置确实被改变）`);
  const hitHash = host.render(sample, hitT, { seed }).hash;
  host.render(sample, sample.duration - 0.2, { seed });
  host.render(sample, 0.02, { seed });
  h.check(host.render(sample, hitT, { seed }).hash === hitHash, `[${id}] 乱序跳帧后回到命中拍仍是同一帧（无帧间状态）`);
}

// ---- hammer-smash specific acceptance -------------------------------------------------------------
function checkHammer(h, host) {
  const id = "hammer-smash";
  const { timeline } = hammer.debug;
  const seed = hammer.defaultSeed;
  const hitT = timeline.hit;
  h.section(`[${id}] acceptance: floor slam / force dome vs ground cracks / debris`);

  // upstream beats and the captured geometry
  h.check(timeline.duration === 2.0 && hammer.duration === 2.0, `[${id}] upstream 总时长 2.0s 不变`);
  h.check(timeline.hit === 0.15 && timeline.drop === 0.15, `[${id}] upstream 落锤拍 0.15s 不变`);
  h.check(timeline.stop === 0.2, `[${id}] upstream hit-stop 0.2s 保留`);
  const query = resolverFor(hammer);
  const cap = hammer.debug.capture(query);
  const geo = hammer.debug.arcGeometry(query);
  h.check(geo.start.z > 30 && Math.abs(geo.end.z) <= EPS && geo.start.z > geo.end.z, `[${id}] 锤路弧从过顶向下砸到地面（起点 z=${geo.start.z.toFixed(1)} > 终点 z=${Math.abs(geo.end.z) < 1e-9 ? "0" : geo.end.z.toFixed(1)}）`);
  h.check(Math.abs(geo.strike.z) <= EPS && Math.abs(geo.strike.x - cap.targetFeet.x) <= EPS, `[${id}] 砸点 == target.feet@0.15s 投影的地面点 (z=0)`);
  h.check(geo.hitPoint.z > 12, `[${id}] 命中星爆在胸口高度 (z=${geo.hitPoint.z.toFixed(1)} > 12)`);

  // force dome = world layer, dent/cracks = ground layer, both anchored on the slam point (independent sorting)
  const domeT = hitT + 0.2;
  const plan = host.plan(hammer, domeT, { seed });
  const domeItem = itemById(plan, "hammer-smash-dome");
  const groundItem = itemById(plan, "hammer-smash-ground");
  h.check(!!domeItem && domeItem.layer === "world", `[${id}] 力场圆顶是 world 层独立绘制项（有真实高度 z）`);
  h.check(!!groundItem && groundItem.layer === "ground", `[${id}] 地面凹坑/裂纹是 ground 层独立绘制项`);
  h.check(domeItem && groundItem && Math.abs(domeItem.groundPoint.x - cap.ground.x) <= EPS && Math.abs(domeItem.groundPoint.y - cap.ground.y) <= EPS && Math.abs(groundItem.groundPoint.x - cap.ground.x) <= EPS, `[${id}] 圆顶与地面裂纹共用同一个 z=0 砸点 groundPoint`);
  const domeEntry = plan.entries.find((entry) => entry.id === "hammer-smash-dome");
  const groundEntry = plan.ground.find((entry) => entry.id === "hammer-smash-ground");
  h.check(!!domeEntry && !!groundEntry, `[${id}] 圆顶排进 world 层、裂纹排进 ground 层（两个数组各自排序，互不嵌套）`);
  const projectedSlam = host.api.project(cap.ground);
  h.check(!!domeEntry && Math.abs(domeEntry.sortY - projectedSlam.y) <= EPS, `[${id}] 圆顶 world 深度槽按自己的地面接触投影 Y 排序`);
  h.check(!!groundEntry && Math.abs(groundEntry.sortY - projectedSlam.y) <= EPS, `[${id}] 裂纹 ground 层按自己的 groundPoint 投影 Y 排序`);
  const groundSorted = plan.ground.every((entry, i, list) => i === 0 || !entry.hasDepth || list[i - 1].sortY <= entry.sortY + EPS);
  h.check(groundSorted, `[${id}] ground 层自身按投影 Y 远→近排序`);
  h.check(!!domeItem && domeItem.domeRadius > 12 && domeItem.domeRadius < 45, `[${id}] 力场圆顶半径在展开 (${domeItem ? domeItem.domeRadius.toFixed(1) : "?"} 世界单位)`);
  const lateDomePlan = host.plan(hammer, timeline.domeEnd + 0.1, { seed });
  h.check(!itemById(lateDomePlan, "hammer-smash-dome"), `[${id}] 圆顶在 0.595s 后消散（生命周期精确）`);

  // 3 big debris: rise, fall, rest with z = 0 exactly and never sink below the floor
  const debris = hammer.debug.debrisOf(query, DEFAULT_FACING, seed);
  const big = debris.filter((spec) => spec.big);
  h.check(big.length === 3, `[${id}] 命中抛出 3 块大碎石（共 ${debris.length} 块）`);
  let debrisOk = true;
  let floorOk = true;
  for (const spec of big) {
    const flight = spec.landT - spec.spawnT;
    const peak = spec.zAt(spec.spawnT + flight * 0.45);
    const beforeLand = spec.zAt(spec.landT - 0.02);
    if (!(spec.peakZ > 8 && spec.zAt(spec.spawnT + flight * 0.1) > 2 && peak > 8 && beforeLand > 0)) debrisOk = false;
    if (spec.zAt(spec.landT) !== 0 || spec.zAt(spec.landT + 0.2) !== 0 || spec.zAt(spec.landT + 0.6) !== 0) floorOk = false;
    if (dist3(spec.groundAt(spec.landT + 0.2), spec.groundAt(spec.landT + 0.8)) > EPS) floorOk = false;
    if (dist3(spec.groundAt(spec.landT + 0.2), spec.groundAt(hammer.duration)) > EPS) floorOk = false;
  }
  h.check(debrisOk, `[${id}] 3 块大碎石先升后落（峰值 z ${big.map((s) => s.peakZ.toFixed(1)).join("/")} > 8，落地前仍悬空）`);
  h.check(floorOk, `[${id}] 碎石落地后 z 恒为 0 且地面坐标冻结（不穿地、不漂移）`);
  let neverBelow = true;
  for (const spec of debris) for (let t = spec.spawnT; t <= hammer.duration; t += 0.01) if (spec.zAt(t) < -EPS) neverBelow = false;
  h.check(neverBelow, `[${id}] 全部碎石在整段内 z >= 0（不穿地）`);
  const debrisPlan = host.plan(hammer, hammer.duration - 0.2, { seed });
  const debrisFrameIds = debris.map((spec) => `hammer-smash-debris-${spec.i}`);
  h.check(debrisFrameIds.every((debrisId) => frameHas(debrisPlan, debrisId)), `[${id}] 收尾帧仍有 14 块碎石绘制项（落定后保留）`);

  // hit beat precision: slam/dome/ground absent before it, present after
  const before = host.plan(hammer, hitT - 0.02, { seed });
  h.check(!frameHas(before, "hammer-smash-slam") && !frameHas(before, "hammer-smash-ground") && !frameHas(before, "hammer-smash-dome"), `[${id}] 0.15s 前没有砸地白闪/裂纹/圆顶`);
  const at = host.plan(hammer, hitT + 0.01, { seed });
  h.check(frameHas(at, "hammer-smash-slam") && frameHas(at, "hammer-smash-ground"), `[${id}] 0.15s 命中拍出现白色砸击 + 地面凹坑裂纹`);
  const raysPlan = host.plan(hammer, hitT + 0.05, { seed });
  h.check(frameHas(raysPlan, "hammer-smash-rays"), `[${id}] 命中后出现向上射线（world 层）`);

  // target knock-back with lift, end on the floor
  h.check(Math.abs(hammer.debug.targetMoveAt(hammer.duration, { facing: DEFAULT_FACING }).z) <= EPS, `[${id}] 收尾时目标回到地面 z=0`);
  const midLift = hammer.debug.targetMoveAt(hitT + 0.3, { facing: DEFAULT_FACING }).z;
  h.check(midLift > 4 && midLift < 7, `[${id}] 命中后目标抛起峰值约 ${midLift.toFixed(1)} 世界单位（上游 hits.y 保留）`);
}

// ---- heavy-cleave specific acceptance -------------------------------------------------------------
function checkCleave(h, host) {
  const id = "heavy-cleave";
  const { timeline } = cleave.debug;
  const seed = cleave.defaultSeed;
  const hitT = timeline.hit;
  h.section(`[${id}] acceptance: overhead glint / thick ember arc / glowing cracks / debris / embers`);

  h.check(timeline.duration === 1.9 && cleave.duration === 1.9, `[${id}] upstream 总时长 1.9s 不变`);
  h.check(timeline.hit === 0.335 && timeline.raise === 0.2 && timeline.swing === 0.135, `[${id}] upstream 劈地拍 0.335s = RAISE 0.2 + SWING 0.135 不变`);
  h.check(timeline.stop === 0.2 && timeline.trail === 0.22, `[${id}] upstream hit-stop 0.2s / 拖尾 0.22s 保留`);
  const query = resolverFor(cleave);
  const cap = cleave.debug.capture(query);
  const geo = cleave.debug.arcGeometry(query);
  h.check(geo.start.z > 20 && geo.start.z > geo.end.z, `[${id}] 弧起点高过头顶 z=${geo.start.z.toFixed(1)} 且 > 终点 z=${geo.end.z.toFixed(1)}`);
  h.check(Math.abs(geo.end.z) <= EPS, `[${id}] 弧终点精确落在地面 z=0`);
  h.check(dist3(geo.end, cap.ground) <= EPS, `[${id}] 弧终点 == 捕获的砸地接触点 target.feet@0.335s(z=0)`);
  h.check(geo.glint.z > geo.hitPoint.z + 15, `[${id}] 头顶寒光在命中胸口上方 (glint z=${geo.glint.z.toFixed(1)} > hit z=${geo.hitPoint.z.toFixed(1)})`);

  // glint lifecycle: overhead flash before the swing, gone after the hit
  const glintPlan = host.plan(cleave, timeline.raise + 0.01, { seed });
  const glintItem = itemById(glintPlan, "heavy-cleave-glint");
  h.check(!!glintItem && dist3(glintItem.glintWorld, geo.glint) <= EPS, `[${id}] 0.21s 头顶寒光项存在且 glintWorld == 弧起点 (1e-9)`);
  const glintFrame = host.render(cleave, timeline.raise + 0.01, { seed });
  h.check(whitePixelCount(glintFrame, host.api.project(geo.glint), 14) > 6, `[${id}] 头顶寒光有白色闪烁像素`);
  const afterSwing = host.plan(cleave, hitT + 0.1, { seed });
  h.check(!frameHas(afterSwing, "heavy-cleave-glint"), `[${id}] 劈地后头顶寒光已清理`);

  // independent layers: floor star/cracks ground vs grit/embers/debris world
  const plan = host.plan(cleave, hitT + 0.2, { seed });
  const groundId = "heavy-cleave-ground";
  const gritItem = itemById(plan, "heavy-cleave-grit");
  const emberItem = itemById(plan, "heavy-cleave-embers");
  const debrisItem = itemById(plan, "heavy-cleave-debris-0");
  h.check(frameHas(plan, groundId) && frameHas(plan, "heavy-cleave-slam") && frameHas(plan, "heavy-cleave-shock") && frameHas(plan, "heavy-cleave-dust"), `[${id}] 劈地帧含发光裂纹 + 白砸星 + 冲击环 + 双向尘浪（ground 层）`);
  h.check(!!gritItem && gritItem.layer === "world" && !!emberItem && emberItem.layer === "world" && !!debrisItem && debrisItem.layer === "world", `[${id}] 砂砾/余烬/石块均为 world 层（有高度 z，独立于 ground 排序）`);
  h.check(itemById(plan, groundId)?.groundPoint && Math.abs(itemById(plan, groundId).groundPoint.x - cap.ground.x) <= EPS, `[${id}] 裂纹组 groundPoint == 捕获的地面接触点`);

  // debris: 3 big chunks rise / fall / rest, floor respected
  const debris = cleave.debug.debrisOf(query, DEFAULT_FACING, seed);
  const big = debris.filter((spec) => spec.big);
  h.check(big.length === 3, `[${id}] 命中抛出 3 块大碎石（共 ${debris.length} 块）`);
  let debrisOk = true;
  for (const spec of big) {
    const flight = spec.landT - spec.spawnT;
    if (!(spec.peakZ > 8 && spec.zAt(spec.spawnT + flight * 0.45) > 8 && spec.zAt(spec.landT - 0.02) > 0)) debrisOk = false;
    if (spec.zAt(spec.landT) !== 0 || spec.zAt(spec.landT + 0.3) !== 0) debrisOk = false;
    if (dist3(spec.groundAt(spec.landT + 0.2), spec.groundAt(cleave.duration)) > EPS) debrisOk = false;
  }
  h.check(debrisOk, `[${id}] 3 块大碎石先升后落、落地后 z=0 且地面坐标冻结（峰值 ${big.map((s) => s.peakZ.toFixed(1)).join("/")}）`);

  // embers keep breathing until the very end (acceptance tail)
  const embers = cleave.debug.embersOf(query, DEFAULT_FACING, seed);
  const aliveAtEnd = embers.filter((ember) => ember.birth + ember.life > cleave.duration - 1e-3 && ember.birth < cleave.duration);
  h.check(aliveAtEnd.length >= 2, `[${id}] duration-1e-3 仍有 ${aliveAtEnd.length} 颗上升余烬存活（余烬残留）`);
  const endPlan = host.plan(cleave, cleave.duration - 1e-3, { seed });
  h.check(frameHas(endPlan, "heavy-cleave-embers") && frameHas(endPlan, "heavy-cleave-ground"), `[${id}] 收尾帧仍有余烬 + 冷却裂纹绘制项`);

  // hit beat precision: floor content absent before it
  const before = host.plan(cleave, hitT - 0.02, { seed });
  h.check(!frameHas(before, "heavy-cleave-slam") && !frameHas(before, "heavy-cleave-ground"), `[${id}] 0.335s 前没有白砸/裂纹`);
  const at = host.plan(cleave, hitT + 0.01, { seed });
  h.check(frameHas(at, "heavy-cleave-slam") && frameHas(at, "heavy-cleave-ground"), `[${id}] 0.335s 命中拍出现白砸星 + 发光裂纹`);
}

// ---- scythe-reap specific acceptance --------------------------------------------------------------
function checkScythe(h, host) {
  const id = "scythe-reap";
  const { timeline } = scythe.debug;
  const seed = scythe.defaultSeed;
  const hitT = timeline.hit;
  h.section(`[${id}] acceptance: giant dark crescent / hit beat / hang / tear into wisps + cold mist`);

  h.check(timeline.duration === 2.1 && scythe.duration === 2.1, `[${id}] upstream 总时长 2.1s 不变`);
  h.check(timeline.wind === 0.08 && timeline.hit === 0.14 && timeline.hang === 0.14 && timeline.tear === 0.55, `[${id}] upstream 节拍 0.08 起挥 / 0.14 命中 / 0.14 悬停 / 0.55 撕裂 不变`);
  h.check(Math.abs(timeline.t1 - 0.42) <= EPS && Math.abs(timeline.t2 - 0.56) <= EPS && Math.abs(timeline.t3 - 1.11) <= EPS, `[${id}] 扫掠终点 0.42 / 悬停结束 0.56 / 撕裂结束 1.11 不变`);
  const query = resolverFor(scythe);
  const cap = scythe.debug.capture(query);
  const geo = scythe.debug.arcGeometry(query);
  h.check(dist3(geo.passThroughHit, cap.hit) <= EPS, `[${id}] 巨型世界弧在 hitTheta 处精确穿过捕获的胸口命中点 (1e-9)`);
  h.check(dist3(geo.center, cap.hand) <= EPS, `[${id}] 巨型世界弧圆心 == hand@0.14s (1e-9)`);
  h.check(geo.radius > 20 && geo.start.z > 20, `[${id}] 巨型弧半径 ${geo.radius.toFixed(1)}，起手在头顶上方 z=${geo.start.z.toFixed(1)}`);
  // the edge is at the captured chest exactly on the hit beat
  h.check(Math.abs(geo.headThetaAtHit - geo.hitTheta) <= 1e-9, `[${id}] 0.14s 命中时弧头角度 == hitTheta（刃口正落在目标胸口）`);
  h.check(geo.headAtHit > 0.25 && geo.headAtHit < 0.7, `[${id}] 命中发生在扫掠中段 (head=${geo.headAtHit.toFixed(3)})`);

  // phase machine: set-off / hit / hang / tear, exactly as the upstream file
  const pWind = scythe.debug.phaseAt(0.04);
  const pHit = scythe.debug.phaseAt(hitT);
  const pHang = scythe.debug.phaseAt(timeline.t2 - 1e-6);
  const pMidTear = scythe.debug.phaseAt(0.8);
  const pTorn = scythe.debug.phaseAt(timeline.t3);
  h.check(pWind.head === 0 && pHit.head > 0.25 && pHit.head < 0.7, `[${id}] 0.04s 起挥前弧头 0；0.14s 命中时弧头 ${pHit.head.toFixed(3)}`);
  h.check(pHang.head === 1 && pHang.tail === 0 && pHang.fade === 1, `[${id}] 悬停段 (0.42-0.56s) 整条新月静止：head=1, tail=0`);
  h.check(pMidTear.tail > 0.1 && pMidTear.tail < 0.95 && pMidTear.head === 1, `[${id}] 0.8s 撕裂中：弧尾追至 ${pMidTear.tail.toFixed(3)}，弧头仍为 1`);
  h.check(pTorn.tail === 1 && pTorn.tearing === 1, `[${id}] 1.11s 撕裂完成，新月散尽`);

  // tear wisps: fixed anchors on the captured arc, spawn strictly ordered, present only after T2
  const wisps = scythe.debug.wispsOf(query, DEFAULT_FACING, seed);
  let wispOk = wisps.length >= 12;
  let anchorsOk = true;
  for (const wisp of wisps) {
    const expected = scythe.debug.arcPoint(scythe.debug.buildSwing(cap, DEFAULT_FACING).arc, scythe.debug.angleAt(scythe.debug.buildSwing(cap, DEFAULT_FACING).arc, wisp.q));
    if (dist3(wisp.anchor, expected) > EPS) anchorsOk = false;
    if (!(wisp.spawnT >= timeline.t2 - EPS && wisp.spawnT <= timeline.t3 + EPS && wisp.life > 0.3)) wispOk = false;
  }
  for (let i = 1; i < wisps.length; i += 1) if (!(wisps[i].spawnT > wisps[i - 1].spawnT)) wispOk = false;
  h.check(wispOk, `[${id}] 16 条卷须锚在捕获弧上、出生时刻严格递增且落在 [0.56,1.11]s`);
  h.check(anchorsOk, `[${id}] 每条卷须的世界锚点 == 捕获弧上对应位置 (1e-9)`);
  const hangPlan = host.plan(scythe, 0.5, { seed });
  h.check(!frameHas(hangPlan, "scythe-reap-wisps"), `[${id}] 撕裂开始前 (0.5s) 没有卷须项`);
  const tearPlan = host.plan(scythe, 0.9, { seed });
  h.check(frameHas(tearPlan, "scythe-reap-wisps"), `[${id}] 撕裂中 (0.9s) 有卷须项`);
  const tornPlan = host.plan(scythe, timeline.t3 + 0.1, { seed });
  h.check(!frameHas(tornPlan, "scythe-reap-blade") && frameHas(tornPlan, "scythe-reap-mist"), `[${id}] 1.21s 新月已散尽、只剩冷雾`);
  const hangBlade = host.plan(scythe, 0.5, { seed });
  h.check(frameHas(hangBlade, "scythe-reap-blade"), `[${id}] 悬停段仍有完整暗色新月`);

  // cold mist tail: alive puffs at duration - 1e-3, ground mark on the captured feet
  const mist = scythe.debug.mistOf(query, DEFAULT_FACING, seed);
  const aliveAtEnd = mist.filter((puff) => puff.birth + puff.life > scythe.duration - 1e-3 && puff.birth < scythe.duration);
  h.check(aliveAtEnd.length >= 2, `[${id}] duration-1e-3 仍有 ${aliveAtEnd.length} 团冷雾存活（余雾残留）`);
  const endPlan = host.plan(scythe, scythe.duration - 1e-3, { seed });
  h.check(frameHas(endPlan, "scythe-reap-mist") && frameHas(endPlan, "scythe-reap-ground"), `[${id}] 收尾帧仍有冷雾 + 地面冷痕绘制项`);
  const groundItem = itemById(endPlan, "scythe-reap-ground");
  h.check(!!groundItem && groundItem.layer === "ground" && Math.abs(groundItem.groundPoint.x - cap.ground.x) <= EPS, `[${id}] 地面冷痕 groundPoint == target.feet@0.14s 捕获点`);

  // hit beat precision: pale ghost impact + blade present at the hit, impact cleared later
  const before = host.plan(scythe, hitT - 0.02, { seed });
  h.check(!frameHas(before, "scythe-reap-impact"), `[${id}] 0.14s 前没有命中星爆`);
  const at = host.plan(scythe, hitT + 0.02, { seed });
  h.check(frameHas(at, "scythe-reap-impact") && frameHas(at, "scythe-reap-blade"), `[${id}] 命中拍出现苍白鬼边命中星爆 + 新月`);
}

// ---- runner -------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();
  for (const sample of SAMPLES) await checkGeneric(h, host, sample);
  for (const sample of SAMPLES) checkCommonAcceptance(h, host, sample);
  checkHammer(h, host);
  checkCleave(h, host);
  checkScythe(h, host);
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