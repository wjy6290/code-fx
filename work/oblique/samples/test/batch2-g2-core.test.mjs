#!/usr/bin/env node
// grow-G2 line — representative acceptance suite (standalone):
//   fire/fire-ring            -> sample `fire-ring`            (ground nova around the caster's feet)
//   explosions/barrel-explosion -> sample `barrel-explosion`   (ground blast at the target's hit anchor)
//
//   node work/oblique/samples/test/batch2-g2-core.test.mjs
//
// Drives the real gallery scene host (work/oblique/scene) through ./g2-support.mjs: every frame below is a real
// buildPlan + renderPlan, so projection, depth sorting, the scene actors and the integer pixel contract are exactly
// what the gallery plays. The generic delivery floor (interface / determinism / jump-to-time / 8 directions /
// integer pixels / lifecycle / scene-host integration / performance / horizontal reference player) is shared with
// every other G2 suite via `checkGeneric`; the case-specific assertions below are the ones that would catch this
// sample's own regressions, and each is reported in the line hand-off.

import { createHarness, nowMs } from "./harness.mjs";
import {
  checkGeneric,
  checkReferencePlayer,
  createSceneHost,
  effectTrace,
  hostFrame,
  makeResolver,
  paintMap,
  pixelAt,
  runSuite,
  drawItems,
  geometryHash,
  anchorOfHost,
  approx,
  DIRECTIONS,
} from "./g2-support.mjs";
import { luma } from "../lib/math.mjs";
import * as fireRing from "../fx/fire-ring.mjs";
import * as barrelExplosion from "../fx/barrel-explosion.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const project = host.api.project;

const vec = (p) => ({ x: p.x, y: p.y, z: p.z ?? 0 });
const same = (a, b, eps = 1e-9) => approx(a.x, b.x, eps) && approx(a.y, b.y, eps) && approx(a.z ?? 0, b.z ?? 0, eps);
const fillsOf = (trace) => trace.fills;
const bbox = (fills) => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const f of fills) {
    minX = Math.min(minX, Math.round(f.x));
    maxX = Math.max(maxX, Math.round(f.x) + Math.max(1, Math.round(f.w)) - 1);
    minY = Math.min(minY, Math.round(f.y));
    maxY = Math.max(maxY, Math.round(f.y) + Math.max(1, Math.round(f.h)) - 1);
  }
  return { minX, maxX, minY, maxY };
};
const itemIds = (plan) => plan.items.all.map((item) => item.id);
const hasItem = (plan, id) => itemIds(plan).some((x) => x === id || x.startsWith(`${id}-`));
const effectPixel = (trace, sx, sy) => paintMap(trace.fills).get(`${Math.round(sx)},${Math.round(sy)}`) ?? null;
/** Brightest pixel in the (2*radius+1)^2 neighbourhood of a projected point (flash cores dither/bloom). */
const maxLumaNear = (trace, sx, sy, radius = 3) => {
  const map = paintMap(trace.fills);
  let best = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const cell = map.get(`${Math.round(sx) + dx},${Math.round(sy) + dy}`);
      if (cell) best = Math.max(best, luma(cell.color));
    }
  }
  return best;
};

// ---- fire/ring -------------------------------------------------------------------------------------------------
async function checkFireRing() {
  const tag = "[fire-ring]";
  h.section("fire-ring — case assertions");
  const resolver = makeResolver(host);
  const anchorFeet = host.api.resolveAnchor("caster", "feet", 0);

  // The nova centre is the committed world anchor: caster.feet@0.
  const center = fireRing.debug.centerOf(resolver);
  h.check(same(center, anchorFeet), `${tag} 火环圆心 == 施法者 feet@0 场景锚点 (${center.x.toFixed(2)},${center.y.toFixed(2)}) vs (${anchorFeet.x.toFixed(2)},${anchorFeet.y.toFixed(2)})`);
  const directFrame = fireRing.frameAt(1.0, { seed: 6, resolveAnchor: resolver });
  const rings = directFrame.filter((item) => item.id === "fire-ring-band" || item.id === "fire-ring-scorch");
  h.check(rings.length >= 1 && rings.every((item) => same(vec({ ...item.groundPoint, z: 0 }), vec({ ...anchorFeet, z: 0 }))), `${tag} 贴地环/焦痕都以真实 feet@0 为地面挂点`);

  // Front radius is a pure outCubic function with an analytic inverse (equal-distance ring arrival).
  const tl = fireRing.debug.timeline;
  h.check(fireRing.debug.frontRadius(tl.charge) === 0, `${tag} 释放时刻前缘半径 0`);
  h.check(approx(fireRing.debug.frontRadius(tl.charge + tl.spread), tl.reach, 1e-9), `${tag} 扩散结束前缘半径 == REACH ${tl.reach}`);
  let mono = true;
  let prev = -1;
  for (let t = tl.charge; t <= tl.charge + tl.spread; t += 0.02) {
    const r = fireRing.debug.frontRadius(t);
    if (r < prev) mono = false;
    prev = r;
  }
  h.check(mono, `${tag} 前缘半径随时间单调递增`);
  let inverseOk = true;
  for (const f of [0.1, 0.25, 0.5, 0.75, 0.95]) {
    const t = tl.charge + tl.spread * f;
    if (!approx(fireRing.debug.arrivalTime(fireRing.debug.frontRadius(t)), t, 1e-9)) inverseOk = false;
  }
  h.check(inverseOk, `${tag} 到达时刻解析反函数与时间一致（等距地面点同一时刻被扫过）`);
  // The eight ground directions are swept at exactly the same moment for the same distance (radial invariance).
  const distances = [24, 48, 72];
  const arrivals = distances.map((d) => fireRing.debug.arrivalTime(d));
  h.check(arrivals.every((t) => t > tl.charge && t < tl.charge + tl.spread), `${tag} 三层距离的到达时刻都落在扩散窗口内 (${arrivals.map((t) => t.toFixed(3)).join("/")})`);

  // Flame sites: planted at fixed ground coordinates; ignition strictly follows ground distance.
  const sites = fireRing.debug.sitesOf(6);
  h.check(sites.length >= 120, `${tag} 火焰位点数量足够（${sites.length}）`);
  h.check(sites.every((s) => Math.hypot(s.x, s.y) <= tl.reach + 3.01), `${tag} 所有火舌扎根在 REACH 内`);
  h.check(sites.every((s) => s.h > 4 && s.h < 32 && s.w > 1), `${tag} 火舌有真实高度与宽度（h ${Math.min(...sites.map((s) => s.h)).toFixed(1)}..${Math.max(...sites.map((s) => s.h)).toFixed(1)}，w>1）`);
  const sortedByR = [...sites].sort((a, b) => a.r - b.r);
  let igniteOrder = true;
  for (let i = 1; i < sortedByR.length; i += 1) if (sortedByR[i].t0 < sortedByR[i - 1].t0 - 0.05) igniteOrder = false;
  h.check(igniteOrder, `${tag} 火舌点燃顺序沿地面距离递增（由解析到达时刻驱动的可读顺序）`);
  const inner = sites.filter((s) => s.q < 0.3);
  const rim = sites.filter((s) => s.q > 0.85);
  const avg = (list) => list.reduce((sum, s) => sum + s.life, 0) / Math.max(1, list.length);
  h.check(avg(rim) > avg(inner) * 1.8, `${tag} 外圈（前缘停住处）燃烧时间明显长于内圈（${avg(rim).toFixed(2)}s vs ${avg(inner).toFixed(2)}s）`);

  // Beat order: no flames before the release, flames while the front runs, gone before the tail.
  const noFlames = ["fire-ring-flames-0", "fire-ring-flames-1", "fire-ring-flames-2", "fire-ring-flames-3"].every((id) => !hasItem(host.api.buildPlan(fireRing, 0.3, { seed: 6 }), id));
  h.check(noFlames, `${tag} 释放前没有火焰（0.3s）`);
  const flamesMid = ["fire-ring-flames-0", "fire-ring-flames-1", "fire-ring-flames-2", "fire-ring-flames-3"].some((id) => hasItem(host.api.buildPlan(fireRing, 0.95, { seed: 6 }), id));
  h.check(flamesMid, `${tag} 前缘扫过时火焰已燃（0.95s）`);
  const noFlamesLate = ["fire-ring-flames-0", "fire-ring-flames-1", "fire-ring-flames-2", "fire-ring-flames-3"].every((id) => !hasItem(host.api.buildPlan(fireRing, 2.75, { seed: 6 }), id));
  h.check(noFlamesLate, `${tag} 2.75s 火焰已烧尽（只剩焦痕）`);

  // The release flash sits on the ground at the feet, not floating in screen space.
  const flashTrace = effectTrace(host, fireRing, tl.charge + 0.03);
  const flashGroundItem = host.api.buildPlan(fireRing, tl.charge + 0.03, { seed: 6 }).items.all.find((item) => item.id === "fire-ring-flash-ground");
  h.check(!!flashGroundItem && same({ ...flashGroundItem.groundPoint, z: 0 }, { ...anchorFeet, z: 0 }), `${tag} 白闪是贴地项且圆心 == feet@0`);
  const flashPx = effectPixel(flashTrace, project(anchorFeet).x, project(anchorFeet).y);
  const flashLuma = maxLumaNear(flashTrace, project(anchorFeet).x, project(anchorFeet).y, 3);
  h.check(flashLuma > 0.95, `${tag} 释放帧在角色脚点邻域出现白色闪光（最亮 luma ${flashLuma.toFixed(2)}）`);
  void flashPx;

  // Depth buckets: the tongues are split by ground depth so the host sorts them around the actor.
  const midPlan = host.api.buildPlan(fireRing, 0.95, { seed: 6 });
  const flameBands = midPlan.items.all.filter((item) => String(item.id).startsWith("fire-ring-flames-"));
  h.check(flameBands.length >= 3, `${tag} 火舌按地面深度分桶（${flameBands.length} 桶）`);
  const ys = flameBands.map((item) => item.groundPoint.y);
  h.check(ys.every((y, i) => i === 0 || y >= ys[i - 1]), `${tag} 火舌桶按地面 y 由远到近排列`);
  const targetIdx = midPlan.order.indexOf("target");
  const casterIdx = midPlan.order.indexOf("caster");
  h.check(targetIdx >= 0 && casterIdx >= 0, `${tag} 场景角色参与同一深度排序（order: ${midPlan.order.join(" < ")}）`);

  // Anchoring is a pure world translation: shifting the resolver shifts every painted pixel by the projection delta.
  const baseTrace = effectTrace(host, fireRing, 1.1);
  const SHIFT = { x: 40, y: 20 };
  const shiftedResolver = (actor, hook, time = 0) => {
    const p = resolver(actor, hook, time);
    return { x: p.x + SHIFT.x, y: p.y + SHIFT.y, z: p.z ?? 0 };
  };
  const shiftedFrame = fireRing.frameAt(1.1, { seed: 6, facing: { x: 1, y: 0 }, resolveAnchor: shiftedResolver });
  const shiftedTrace = drawItems(shiftedFrame, project);
  const b0 = bbox(baseTrace.fills);
  const b1 = bbox(shiftedTrace.fills);
  h.check(
    b1.minX - b0.minX === SHIFT.x && b1.maxX - b0.maxX === SHIFT.x && b1.minY - b0.minY === Math.round(SHIFT.y * 0.55) && b1.maxY - b0.maxY === Math.round(SHIFT.y * 0.55),
    `${tag} 锚点平移 (${SHIFT.x},${SHIFT.y}) 使全部像素按投影平移 (${b1.minX - b0.minX},${b1.minY - b0.minY})`,
  );
  h.check(geometryHash(shiftedTrace.fills) !== geometryHash(baseTrace.fills), `${tag} 平移后几何确实改变（世界坐标而非固定屏幕坐标）`);

  // The scorch is a ground item at the centre and is the last content before the empty end frame.
  const latePlan = host.api.buildPlan(fireRing, tl.duration - 0.02, { seed: 6 });
  h.check(hasItem(latePlan, "fire-ring-scorch"), `${tag} 结束前最后一帧仍有焦痕贴地项`);
  h.check(latePlan.items.all.every((item) => item.id === "fire-ring-scorch" || item.layer === "ground"), `${tag} 收尾只剩地面层内容`);
  h.check(fireRing.frameAt(tl.duration, { seed: 6, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  // Reference player + generic floor.
  await checkReferencePlayer(h, fireRing);
}

// ---- explosions/barrel-explosion -------------------------------------------------------------------------------
async function checkBarrelExplosion() {
  const tag = "[barrel-explosion]";
  h.section("barrel-explosion — case assertions");
  const resolver = makeResolver(host);
  const tl = barrelExplosion.debug.timeline;
  const site = barrelExplosion.debug.siteOf(resolver);
  const burst = barrelExplosion.debug.burstOf(resolver);
  const anchorGround = host.api.resolveAnchor("target", "feet", tl.blow);
  const anchorHit = host.api.resolveAnchor("target", "hit", tl.blow);

  // Anchors: the drum stands on the target feet@BLOW ground point; the burst is the target hit@BLOW anchor.
  h.check(same(site, anchorGround), `${tag} 木桶地面点 == 目标 feet@blow (${site.x.toFixed(2)},${site.y.toFixed(2)}) vs (${anchorGround.x.toFixed(2)},${anchorGround.y.toFixed(2)})`);
  h.check(same(burst, anchorHit), `${tag} 爆心 == 目标 hit@blow (${burst.x.toFixed(2)},${burst.y.toFixed(2)},${burst.z.toFixed(2)}) vs (${anchorHit.x.toFixed(2)},${anchorHit.y.toFixed(2)},${anchorHit.z.toFixed(2)})`);
  h.check(burst.z > 8 && burst.z < 20, `${tag} 爆心在地面以上（z=${burst.z}），不是地面点`);
  // Same anchor through the plan: property queries must use the fixed blow time, not the render time.
  const plan = host.api.buildPlan(barrelExplosion, 0.81, { seed: 8 });
  const flashItem = plan.items.all.find((item) => item.id === "barrel-flash");
  h.check(!!flashItem && same({ ...flashItem.groundPoint, z: 0 }, { x: burst.x, y: burst.y, z: 0 }), `${tag} 爆闪项的地面排序锚点 == 爆心地面投影`);

  // Beat order: barrel only before the blow, no debris; blast + debris after.
  const pre40 = host.api.buildPlan(barrelExplosion, 0.4, { seed: 8 });
  h.check(host.api.buildPlan(barrelExplosion, 0.79, { seed: 8 }).items.all.some((item) => item.id === "barrel-prop"), `${tag} 0.79s 木桶仍在`);
  h.check(!pre40.items.all.some((item) => /barrel-(flash|fire|sparks|staves|lid|blazes)/.test(String(item.id))), `${tag} 爆炸前没有火球/碎片项（0.4s）`);
  h.check(pre40.counts.effectGround === 0, `${tag} 爆炸前没有地面层内容（木桶立在地面点上）`);
  const post81 = host.api.buildPlan(barrelExplosion, 0.81, { seed: 8 });
  h.check(!post81.items.all.some((item) => item.id === "barrel-prop"), `${tag} 0.81s 木桶已消失`);
  h.check(post81.items.all.some((item) => item.id === "barrel-flash"), `${tag} 0.81s 爆闪出现`);
  h.check(post81.items.all.some((item) => item.id === "barrel-scorch"), `${tag} 0.81s 焦痕贴地项出现`);

  // The drum is actually drawn at the anchor (dark barrel pixel at mid height) before it blows.
  const drumTrace = effectTrace(host, barrelExplosion, 0.5);
  const midDrum = project({ x: site.x, y: site.y, z: 11 });
  const drumPx = effectPixel(drumTrace, midDrum.x, midDrum.y);
  h.check(!!drumPx, `${tag} 桶身像素画在木桶锚点上（${Math.round(midDrum.x)},${Math.round(midDrum.y)}）`);
  const topPx = project({ x: site.x, y: site.y, z: 0 });
  const footPx = effectPixel(drumTrace, topPx.x, Math.round(topPx.y) - 1);
  h.check(!!footPx, `${tag} 桶底像素落在目标脚点地面投影上`);

  // The burst flash covers the hit anchor pixel (real character chest position) in the blow frame.
  const blowTrace = effectTrace(host, barrelExplosion, tl.blow + 0.02);
  const chestPx = effectPixel(blowTrace, project(burst).x, project(burst).y);
  const chestLuma = maxLumaNear(blowTrace, project(burst).x, project(burst).y, 3);
  h.check(chestLuma > 0.95, `${tag} 爆炸帧在目标胸口挂点邻域是白色爆闪（最亮 luma ${chestLuma.toFixed(2)}${chestPx ? `，该点 ${chestPx.color}` : ""}）`);

  // Shock radius: pure closed-form, monotonic, ends at the remapped ground radius.
  h.check(barrelExplosion.debug.shockRadius(tl.blow) === 0, `${tag} 爆炸前冲击半径 0`);
  let shockMono = true;
  let prevR = -1;
  for (let t = tl.blow; t <= tl.blow + 0.5; t += 0.02) {
    const r = barrelExplosion.debug.shockRadius(t);
    if (r < prevR) shockMono = false;
    prevR = r;
  }
  h.check(shockMono && approx(barrelExplosion.debug.shockRadius(tl.blow + 0.45), tl.shockRadius, 1e-9), `${tag} 冲击环半径单调增至 ${tl.shockRadius}`);
  const shockItem = host.api.buildPlan(barrelExplosion, tl.blow + 0.1, { seed: 8 }).items.all.find((item) => item.id === "barrel-shock");
  h.check(!!shockItem && same({ ...shockItem.groundPoint, z: 0 }, { x: site.x, y: site.y, z: 0 }), `${tag} 冲击环以木桶地面点为圆心`);

  // Closed-form debris bodies: born at the blow, land, freeze at their landing point (no per-frame simulation).
  const brands = barrelExplosion.debug.brandsOf(site, burst, 8);
  const staves = barrelExplosion.debug.stavesOf(site, burst, 8);
  const lid = barrelExplosion.debug.lidOf(site, 8);
  h.check(brands.length >= 8 && brands.every((b) => b.landT > tl.blow && b.landT < tl.blow + 1.6), `${tag} 燃烧燃料在 0.8-2.4s 内全部落地（${brands.length} 块）`);
  h.check(brands.every((b) => b.body.zAt(b.landT + 1e-6) === 0), `${tag} 燃料落地后高度严格为 0`);
  h.check(brands.every((b) => Math.hypot(b.rest.x - site.x, b.rest.y - site.y) < 260), `${tag} 燃料落点分散但有限`);
  h.check(staves.length === 9 && staves.every((s) => s.rest && s.size >= 2), `${tag} 9 块桶板都有落定位置`);
  h.check(lid.peakZ >= 30, `${tag} 桶盖被抛到真实高度（峰值 z=${lid.peakZ.toFixed(1)}）`);
  h.check(lid.body.zAt(lid.landT + 1.5) === 0 && lid.landT < tl.blow + 2.2, `${tag} 桶盖在 ${lid.landT.toFixed(2)}s 落定并停稳（z=0）`);
  const allStaveLand = Math.max(...staves.map((s) => s.landT));
  h.check(allStaveLand < 3.1, `${tag} 全部桶板在 3.1s 前落定（最晚 ${allStaveLand.toFixed(2)}s）`);
  // airborne vs settled at concrete frames
  h.check(staves.some((s) => s.body.zAt(1.3) > 0.5), `${tag} 1.3s 有桶板仍在空中`);
  h.check(staves.every((s) => s.body.zAt(3.0) === 0), `${tag} 3.0s 桶板全部落地`);

  // Burning fuel keeps burning after landing (the upstream `brands` -> blaze behaviour).
  const blazePlan = host.api.buildPlan(barrelExplosion, 1.8, { seed: 8 });
  h.check(hasItem(blazePlan, "barrel-blazes"), `${tag} 落地燃料在 1.8s 仍有火焰项`);
  const blazeTrace = effectTrace(host, barrelExplosion, 1.8);
  h.check(blazeTrace.fills.length > 0, `${tag} 落地燃料火焰实际绘制出内容`);
  const poolPlan = host.api.buildPlan(barrelExplosion, 1.2, { seed: 8 });
  h.check(hasItem(poolPlan, "barrel-pools"), `${tag} 抛洒燃料的油洼贴地项存在`);
  h.check(!hasItem(host.api.buildPlan(barrelExplosion, 4.9, { seed: 8 }), "barrel-pools"), `${tag} 4.9s 油洼已烧尽（收尾只剩焦痕/地面层）`);

  // Debris depth partitions: staves behind the target sort before it, staves in front sort after it.
  const partPlan = host.api.buildPlan(barrelExplosion, 1.3, { seed: 8 });
  const staveEntries = partPlan.entries.filter((entry) => String(entry.label).startsWith("barrel-staves-"));
  h.check(staveEntries.length >= 3, `${tag} 桶板按地面深度分成 ${staveEntries.length} 个排序桶`);
  const targetEntry = partPlan.entries.find((entry) => entry.label === "target");
  const targetSortY = targetEntry ? targetEntry.sortY : null;
  h.check(
    targetSortY !== null && staveEntries.some((entry) => entry.sortY < targetSortY) && staveEntries.some((entry) => entry.sortY > targetSortY),
    `${tag} 桶板既有在目标之后层也有在其之前层（upstream drawBack/draw 拆分在斜俯视里的深度排序等价）`,
  );

  // Scorch is anchored at the barrel ground point and is the last content before the empty end frame.
  const latePlan = host.api.buildPlan(barrelExplosion, tl.duration - 0.02, { seed: 8 });
  const scorchItem = latePlan.items.all.find((item) => item.id === "barrel-scorch");
  h.check(!!scorchItem && same({ ...scorchItem.groundPoint, z: 0 }, { x: site.x, y: site.y, z: 0 }), `${tag} 收尾焦痕仍以木桶地面点为锚点`);
  h.check(barrelExplosion.frameAt(tl.duration, { seed: 8, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, barrelExplosion);
}

// ---- run -------------------------------------------------------------------------------------------------------
try {
  checkGeneric(h, host, fireRing, { directionSensitive: false });
} catch (error) {
  h.fail(`[fire-ring] generic checks threw: ${error && error.stack ? error.stack : error}`);
}
try {
  checkGeneric(h, host, barrelExplosion, { directionSensitive: false });
} catch (error) {
  h.fail(`[barrel-explosion] generic checks threw: ${error && error.stack ? error.stack : error}`);
}
try {
  await checkFireRing();
} catch (error) {
  h.fail(`[fire-ring] case checks threw: ${error && error.stack ? error.stack : error}`);
}
try {
  await checkBarrelExplosion();
} catch (error) {
  h.fail(`[barrel-explosion] case checks threw: ${error && error.stack ? error.stack : error}`);
}

runSuite(h, startedAt);
void DIRECTIONS;
void anchorOfHost;
void hostFrame;
void fillsOf;
void vec;