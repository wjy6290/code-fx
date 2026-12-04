#!/usr/bin/env node
// grow-G2 line — arcane (3) + spawn (2) acceptance suite (standalone):
//   arcane/magic-circle-cast -> sample `magic-circle-cast` (ground rune circle + real-z light column at caster feet@0)
//   arcane/mana-burst        -> sample `mana-burst`        (ground sigil + short energy burst at caster feet@0)
//   arcane/star-fall         -> sample `star-fall`         (per-star z fall onto the target's ground footprint)
//   spawn/spawn-portal       -> sample `spawn-portal`      (rift field + rising z monolith + rubble at caster feet@0)
//   spawn/summon-rise        -> sample `summon-rise`       (big rune circle + summoned silhouette rising in z + rubble)
//
//   node work/oblique/samples/test/batch2-g2-arcane.test.mjs
//
// Drives the real gallery scene host (work/oblique/scene) through ./g2-support.mjs: every frame below is a real
// buildPlan + renderPlan, so projection, depth sorting, the scene actors and the integer pixel contract are exactly
// what the gallery plays. `checkGeneric` covers the shared delivery floor; the case assertions below are the ones
// that would catch each sample's own regressions, and every one of them is reported in the line hand-off.

import { createHarness, nowMs } from "./harness.mjs";
import {
  checkGeneric,
  checkReferencePlayer,
  createSceneHost,
  effectTrace,
  makeResolver,
  paintMap,
  runSuite,
  drawItems,
  anchorOfHost,
  approx,
  EIGHT_DIRECTIONS,
} from "./g2-support.mjs";
import { luma } from "../lib/math.mjs";
import * as magicCircle from "../fx/magic-circle-cast.mjs";
import * as manaBurst from "../fx/mana-burst.mjs";
import * as starFall from "../fx/star-fall.mjs";
import * as spawnPortal from "../fx/spawn-portal.mjs";
import * as summonRise from "../fx/summon-rise.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const project = host.api.project;

const vec = (p) => ({ x: p.x, y: p.y, z: p.z ?? 0 });
const same = (a, b, eps = 1e-9) => approx(a.x, b.x, eps) && approx(a.y, b.y, eps) && approx(a.z ?? 0, b.z ?? 0, eps);
const groundItemsOf = (plan) => plan.items.all.filter((item) => item.layer === "ground");
const hasItem = (plan, id) => plan.items.all.some((item) => item.id === id || String(item.id).startsWith(`${id}-`));
const itemOf = (plan, id) => plan.items.all.find((item) => item.id === id) ?? null;

/** Brightest luma in the (2*radius+1)^2 neighbourhood of a projected point (flash cores dither/bloom). */
function maxLumaNear(trace, sx, sy, radius = 3) {
  const map = paintMap(trace.fills);
  let best = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const cell = map.get(`${Math.round(sx) + dx},${Math.round(sy) + dy}`);
      if (cell) best = Math.max(best, luma(cell.color) * (cell.alpha ?? 1));
    }
  }
  return best;
}

/** Number of painted design pixels within `radius` of a projected point. */
function pixelsNear(trace, sx, sy, radius = 4) {
  const map = paintMap(trace.fills);
  let count = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (map.get(`${Math.round(sx) + dx},${Math.round(sy) + dy}`)) count += 1;
    }
  }
  return count;
}

/** Distinct effect-trace hashes across the eight ground directions (1 = rotation-invariant effect). */
function directionHashCount(sample, t) {
  const hashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) hashes.add(effectTrace(host, sample, t, { facing: direction.facing }).hash);
  return hashes.size;
}

/**
 * World translation of the anchor must translate every painted pixel by the projection delta. The bbox edges snap
 * to whole design pixels (a 1-px rounding slack is expected: the same fill can round differently after a shift).
 */
function bboxShiftFor(sample, t, resolver, shift = { x: 40, y: 20 }) {
  const bb = (fills) => {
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
  const base = drawItems(sample.frameAt(t, { seed: sample.defaultSeed, facing: { x: 1, y: 0 }, resolveAnchor: resolver }), project);
  const shiftedResolver = (actor, hook, time = 0) => {
    const p = resolver(actor, hook, time);
    return { x: p.x + shift.x, y: p.y + shift.y, z: p.z ?? 0 };
  };
  const moved = drawItems(sample.frameAt(t, { seed: sample.defaultSeed, facing: { x: 1, y: 0 }, resolveAnchor: shiftedResolver }), project);
  const a = bb(base.fills);
  const b = bb(moved.fills);
  const dy = Math.round(shift.y * host.projection.depthY);
  const ok = (actual, expected) => Math.abs(actual - expected) <= 1;
  return {
    ok: ok(b.minX - a.minX, shift.x) && ok(b.maxX - a.maxX, shift.x) && ok(b.minY - a.minY, dy) && ok(b.maxY - a.maxY, dy),
    dx: b.minX - a.minX,
    dy: b.minY - a.minY,
    expect: { dx: shift.x, dy },
  };
}

// ---- arcane/magic-circle-cast -----------------------------------------------------------------------------------
async function checkMagicCircle() {
  const tag = "[magic-circle-cast]";
  h.section("magic-circle-cast — case assertions");
  const resolver = makeResolver(host);
  const tl = magicCircle.debug.timeline;
  const anchorFeet = anchorOfHost(host, "caster", "feet", 0);
  const groundScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: 0 });

  // The whole cast is committed to the caster's feet@0 anchor.
  const center = magicCircle.debug.centerOf(resolver);
  h.check(same(center, anchorFeet), `${tag} 法阵圆心 == 施法者 feet@0 场景锚点 (${center.x.toFixed(2)},${center.y.toFixed(2)}) vs (${anchorFeet.x.toFixed(2)},${anchorFeet.y.toFixed(2)})`);
  const midPlan = host.api.buildPlan(magicCircle, 0.9, { seed: 6 });
  const grounded = groundItemsOf(midPlan);
  h.check(
    grounded.length >= 1 && grounded.every((item) => item.groundPoint && same({ ...item.groundPoint, z: 0 }, { x: anchorFeet.x, y: anchorFeet.y, z: 0 })),
    `${tag} 所有贴地项都以真实 feet@0 为地面挂点（${grounded.length} 项）`,
  );

  // The circle is *drawn* on: the pen coverage is a pure monotonic function of time.
  let mono = true;
  let prev = -1;
  for (let t = 0; t <= tl.pen[1] + 0.05; t += 0.01) {
    const f = magicCircle.debug.outerDrawn(t);
    if (f < prev - 1e-9) mono = false;
    prev = f;
  }
  h.check(
    magicCircle.debug.outerDrawn(0.02) === 0 && mono && approx(magicCircle.debug.outerDrawn(tl.pen[1] + 1e-6), 1, 1e-9),
    `${tag} 外环描边进度单调：0.02s=0 → ${tl.pen[1]}s 全环闭合（法阵随时间画出）`,
  );

  // Eight runes stand on the rim at the fixed rune radius and light one by one.
  const runes = magicCircle.debug.runeSites(6);
  const onRim = runes.every((rune) => approx(Math.hypot(rune.x, rune.y), tl.runeRadius, 1e-9));
  const litAscending = runes.every((rune, i) => i === 0 || rune.lit > runes[i - 1].lit);
  h.check(runes.length === tl.runeCount && onRim && litAscending, `${tag} 8 枚符文扎根在半径 ${tl.runeRadius} 的符文圈上且点亮时刻递增`);
  const riseOk = runes.every((rune) => {
    const st = magicCircle.debug.runeState(rune.k, rune.lit + 0.25);
    return st.visible && st.z > 2 && st.z < 8;
  });
  const outOk = runes.every((rune) => !magicCircle.debug.runeState(rune.k, rune.out + 0.3).visible);
  h.check(riseOk && outOk, `${tag} 符文点亮后从地面升起真实 z（2<z<8 世界单位）并在熄灭后消失`);
  const runePlan = host.api.buildPlan(magicCircle, 1.2, { seed: 6 });
  const runeItem = runePlan.items.all.find((item) => item.id === "magic-circle-rune-3");
  const site3 = runes[3];
  h.check(
    !!runeItem && same({ ...runeItem.groundPoint, z: 0 }, { x: anchorFeet.x + site3.x, y: anchorFeet.y + site3.y, z: 0 }),
    `${tag} 符文项是 world 层且地面挂点 == 圆心 + 符文偏移`,
  );

  // The light column is real z: its projected top is well clear of the floor and still inside the frame.
  const topZ = magicCircle.debug.columnTopZ(tl.flash + 0.1);
  const topScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: topZ });
  h.check(
    approx(topZ, tl.columnTop, 1e-6) && topScreen.y <= groundScreen.y - 60 && topScreen.y >= 0 && topScreen.y <= 180,
    `${tag} 光柱是真实 z：顶端 z=${topZ.toFixed(1)}，投影比地面高 ${(groundScreen.y - topScreen.y).toFixed(1)}px 且仍在画面内 (y=${topScreen.y.toFixed(1)})`,
  );
  h.check(
    magicCircle.debug.columnTopZ(tl.flash - 0.23) === 0 && hasItem(host.api.buildPlan(magicCircle, tl.flash + 0.2, { seed: 6 }), "magic-circle-column") && !hasItem(host.api.buildPlan(magicCircle, tl.break + 0.7, { seed: 6 }), "magic-circle-column"),
    `${tag} 光柱在爆发前 0 高度、爆发后出现、2.42s 炸散后移除`,
  );

  // The release flashes the floor white at the circle centre.
  const flashLuma = maxLumaNear(effectTrace(host, magicCircle, tl.flash + 0.02), groundScreen.x, groundScreen.y, 3);
  h.check(flashLuma > 0.95, `${tag} 爆发帧法阵圆心邻域是白色闪光（最亮 luma ${flashLuma.toFixed(2)}）`);

  // Two ground shock rings run out from the centre, and the shock item is gone after the window.
  const ringsEarly = magicCircle.debug.shockRings(tl.flash + 0.1);
  const ringsLate = magicCircle.debug.shockRings(tl.flash + 0.3);
  h.check(
    ringsEarly.length === 2 && ringsLate.length === 2 && ringsLate[0].radius > ringsEarly[0].radius && ringsEarly.every((ring) => same({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })),
    `${tag} 释放有 2 道地面冲击环且半径随时间扩张（${ringsEarly[0].radius.toFixed(1)} → ${ringsLate[0].radius.toFixed(1)}）`,
  );
  h.check(
    hasItem(host.api.buildPlan(magicCircle, tl.flash + 0.1, { seed: 6 }), "magic-circle-shock") && !hasItem(host.api.buildPlan(magicCircle, tl.flash + 0.6, { seed: 6 }), "magic-circle-shock"),
    `${tag} 冲击环贴地项只在 1.52-2.02s 窗口内存在`,
  );

  // One-shot tail: residual embers are the last content, then the frame is empty.
  const tailTrace = effectTrace(host, magicCircle, tl.duration - 1e-3);
  h.check(tailTrace.fills.length > 0 && hasItem(host.api.buildPlan(magicCircle, tl.duration - 1e-3, { seed: 6 }), "magic-circle-floor"), `${tag} 结束前一帧仍有贴地余烬内容（${tailTrace.fills.length} fills）`);
  h.check(magicCircle.frameAt(tl.duration, { seed: 6, resolveAnchor: resolver }).length === 0 && magicCircle.frameAt(-1, { seed: 6, resolveAnchor: resolver }).length > 0, `${tag} duration 时刻清空、负时间钳到首帧`);

  // Eight directions paint the identical effect (radial effect, rotation-invariant).
  h.check(directionHashCount(magicCircle, 1.9) === 1, `${tag} 八方向效果轨迹哈希一致（径向法阵旋转不变）`);

  // Anchoring is a pure world translation.
  const shift = bboxShiftFor(magicCircle, 1.1, resolver);
  h.check(shift.ok, `${tag} 锚点平移 (40,20) 使全部像素按投影平移 (${shift.dx},${shift.dy}) ±1px 舍入`);

  await checkReferencePlayer(h, magicCircle);
}

// ---- arcane/mana-burst ------------------------------------------------------------------------------------------
async function checkManaBurst() {
  const tag = "[mana-burst]";
  h.section("mana-burst — case assertions");
  const resolver = makeResolver(host);
  const tl = manaBurst.debug.timeline;
  const anchorFeet = anchorOfHost(host, "caster", "feet", 0);
  const groundScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: 0 });

  const center = manaBurst.debug.centerOf(resolver);
  h.check(same(center, anchorFeet), `${tag} 法阵圆心 == 施法者 feet@0 场景锚点`);
  const plan = host.api.buildPlan(manaBurst, 0.12, { seed: 9 });
  const grounded = groundItemsOf(plan);
  h.check(grounded.length >= 1 && grounded.every((item) => same({ ...item.groundPoint, z: 0 }, { x: anchorFeet.x, y: anchorFeet.y, z: 0 })), `${tag} 贴地项（法阵/尾迹）都以 feet@0 为挂点`);

  // The burst itself is above the floor: real z, not a ground point.
  const burst = manaBurst.debug.burstPoint(resolver);
  const burstScreen = project(burst);
  h.check(
    approx(burst.z, tl.burstZ, 1e-9) && burst.z > 8 && burstScreen.y <= groundScreen.y - 12,
    `${tag} 聚能/爆点在地面之上：z=${burst.z}，投影高 ${(groundScreen.y - burstScreen.y).toFixed(1)}px`,
  );

  // The floor sigil is written in quickly and holds until the release.
  h.check(manaBurst.debug.sigilRadiusAt(0) === 0 && approx(manaBurst.debug.sigilRadiusAt(0.14), tl.sigilRadius, 1e-9), `${tag} 法阵半径 0 → ${tl.sigilRadius}（0.14s 画出）`);
  let sigilMono = true;
  let prevSig = -1;
  for (let t = 0; t <= 0.14; t += 0.005) {
    const r = manaBurst.debug.sigilRadiusAt(t);
    if (r < prevSig) sigilMono = false;
    prevSig = r;
  }
  h.check(sigilMono, `${tag} 法阵半径随时间单调增长`);

  // The burst rings expand monotonically on the ground and stay inside the frame.
  const rings = [tl.gather + 0.01, tl.gather + 0.2, tl.gather + 0.45].map((t) => [manaBurst.debug.ringRadiusAt(t, 0), manaBurst.debug.ringRadiusAt(t, 1)]);
  h.check(
    rings[0][0] >= 4 - 1e-9 && rings[2][0] > rings[1][0] && rings[1][0] > rings[0][0] && rings[2][1] > rings[1][1] && rings[2][0] <= tl.sigilRadius * 2.4,
    `${tag} 地面爆发环半径单调扩张（${rings[0][0].toFixed(1)} → ${rings[1][0].toFixed(1)} → ${rings[2][0].toFixed(1)}）`,
  );
  h.check(hasItem(host.api.buildPlan(manaBurst, tl.gather + 0.2, { seed: 9 }), "mana-burst-rings") && !hasItem(host.api.buildPlan(manaBurst, tl.flashEnd + 0.01, { seed: 9 }), "mana-burst-rings"), `${tag} 冲击环贴地项只在爆发窗口内存在`);

  // Nine runes fly out on independent closed-form arcs and pop one after another.
  const runes = manaBurst.debug.runesOf(center, 9);
  const pops = runes.map((rune) => rune.pop);
  const ascending = pops.every((pop, i) => (i === 0 ? pop > tl.gather + 0.4 : pop > pops[i - 1]));
  const distances = runes.map((rune) => Math.hypot(rune.at(rune.pop).x - center.x, rune.at(rune.pop).y - center.y));
  const heights = runes.map((rune) => rune.at(rune.pop).z);
  h.check(
    runes.length === tl.runeCount && ascending && pops.every((pop) => pop > tl.gather + 0.4 && pop < tl.gather + 1.0) && distances.every((d) => d > 6) && heights.every((z) => z > 0.5),
    `${tag} 9 枚符文各有独立爆裂时刻（${pops[0].toFixed(2)}..${pops[8].toFixed(2)}s），飞出 ${Math.min(...distances).toFixed(1)}+ 世界单位、爆裂时仍在空中（z>0.5）`,
  );
  h.check(hasItem(host.api.buildPlan(manaBurst, tl.gather + 0.2, { seed: 9 }), "mana-burst-runes") && effectTrace(host, manaBurst, tl.gather + 0.2).fills.length > 0, `${tag} 飞行符文是 world 层内容并实际绘制`);
  h.check(hasItem(host.api.buildPlan(manaBurst, 1.0, { seed: 9 }), "mana-burst-marks") && !hasItem(host.api.buildPlan(manaBurst, 1.6, { seed: 9 }), "mana-burst-marks"), `${tag} 符文爆裂在地面留下冷却光斑（0.4s 后移除）`);

  // The release flash is white at the burst point.
  const flashLuma = maxLumaNear(effectTrace(host, manaBurst, tl.gather + 0.02), burstScreen.x, burstScreen.y, 3);
  h.check(flashLuma > 0.95, `${tag} 爆发帧爆点邻域白色闪光（最亮 luma ${flashLuma.toFixed(2)}）`);

  // Lifecycle + rotation invariance.
  h.check(effectTrace(host, manaBurst, tl.duration - 1e-3).fills.length > 0 && manaBurst.frameAt(tl.duration, { seed: 9, resolveAnchor: resolver }).length === 0, `${tag} 结束前一帧仍有余烬、duration 时刻清空`);
  h.check(directionHashCount(manaBurst, 0.5) === 1, `${tag} 八方向效果轨迹哈希一致（径向爆发旋转不变）`);
  const shift = bboxShiftFor(manaBurst, 0.5, resolver);
  h.check(shift.ok, `${tag} 锚点平移使全部像素按投影平移 (${shift.dx},${shift.dy}) ±1px 舍入`);

  await checkReferencePlayer(h, manaBurst);
}

// ---- arcane/star-fall -------------------------------------------------------------------------------------------
async function checkStarFall() {
  const tag = "[star-fall]";
  h.section("star-fall — case assertions");
  const resolver = makeResolver(host);
  const tl = starFall.debug.timeline;
  const anchorTarget = anchorOfHost(host, "target", "feet", tl.refTime);
  const groundScreen = project({ x: anchorTarget.x, y: anchorTarget.y, z: 0 });
  const center = starFall.debug.centerOf(resolver);
  h.check(same(center, anchorTarget), `${tag} 落星区域圆心 == 目标 feet@${tl.refTime}s 场景锚点 (${center.x.toFixed(2)},${center.y.toFixed(2)})`);
  const plan = host.api.buildPlan(starFall, 1.0, { seed: 13 });
  const grounded = groundItemsOf(plan);
  h.check(grounded.length >= 1 && grounded.every((item) => same({ ...item.groundPoint, z: 0 }, { x: anchorTarget.x, y: anchorTarget.y, z: 0 })), `${tag} 地面区域/落点光斑以目标地面点为挂点`);

  // Eleven stars, each with its own birth/landing time.
  const stars = starFall.debug.starsOf(center, 13);
  const birthsAscending = stars.every((star, i) => i === 0 || star.t0 > stars[i - 1].t0);
  const landTimes = stars.map((star) => star.landT);
  const distinctLandings = new Set(landTimes.map((t) => t.toFixed(6))).size === stars.length;
  h.check(
    stars.length === tl.starCount && birthsAscending && distinctLandings && landTimes.every((t) => t > 0.3 && t < 1.7),
    `${tag} 11 颗星出生时刻递增、落地时刻互不相同且都在 0.3-1.7s 内（${landTimes[0].toFixed(2)}..${landTimes[stars.length - 1].toFixed(2)}s）`,
  );

  // The fall starts high above the frame with real z and lands exactly on the floor.
  const startHigh = stars.every((star) => approx(star.zAt(star.t0), tl.fallHeight, 1e-9) && project(star.start).y < 0);
  const landsFlat = stars.every((star) => approx(star.zAt(star.landT), 0, 1e-6) && star.zAt(star.landT - 0.02) > 0.5);
  h.check(startHigh && landsFlat, `${tag} 下落路径从画面外上方（z=${tl.fallHeight}，投影 y<0）开始、落地时刻 z 严格为 0`);
  const lateStar = stars[stars.length - 1];
  const before = host.api.buildPlan(starFall, lateStar.landT - 0.01, { seed: 13 });
  const after = host.api.buildPlan(starFall, lateStar.landT + 0.001, { seed: 13 });
  h.check(hasItem(before, `star-fall-star-${lateStar.i}`) && !hasItem(after, `star-fall-star-${lateStar.i}`), `${tag} 星在落地帧消失（坠落体项不再绘制）`);

  // Each landing kicks a ground ring at the real landing point, growing then gone.
  const ring0 = starFall.debug.ringRadiusOf(lateStar, lateStar.landT);
  const ringMid = starFall.debug.ringRadiusOf(lateStar, lateStar.landT + 0.2);
  const ringEnd = starFall.debug.ringRadiusOf(lateStar, lateStar.landT + tl.ringLife + 1e-6);
  const landingScreen = project({ x: lateStar.x, y: lateStar.y, z: 0.4 });
  const landingTrace = effectTrace(host, starFall, lateStar.landT + 0.03);
  h.check(
    ring0 < 5 && ringMid > 5 && ringEnd === 0 && pixelsNear(landingTrace, landingScreen.x, landingScreen.y, 5) > 0,
    `${tag} 落地在地面真实落点生成环（${ring0.toFixed(1)} → ${ringMid.toFixed(1)} → 0，落点邻域 ${pixelsNear(landingTrace, landingScreen.x, landingScreen.y, 5)} px）`,
  );
  h.check(hasItem(host.api.buildPlan(starFall, 0.6, { seed: 13 }), "star-fall-landings"), `${tag} 落点环/光斑是贴地项`);

  // The lit area and the cooling marks: the tail is still visible before the duration, then empty.
  h.check(effectTrace(host, starFall, 0.2).fills.length > 0 && hasItem(host.api.buildPlan(starFall, 0.2, { seed: 13 }), "star-fall-area"), `${tag} 落星过程中区域地面被点亮`);
  h.check(effectTrace(host, starFall, tl.duration - 1e-3).fills.length > 0 && starFall.frameAt(tl.duration, { seed: 13, resolveAnchor: resolver }).length === 0, `${tag} 结束前一帧仍有冷却光斑、duration 时刻清空`);
  h.check(directionHashCount(starFall, 1.0) === 1, `${tag} 八方向效果轨迹哈希一致（固定地面区域旋转不变）`);
  const shift = bboxShiftFor(starFall, 1.0, resolver);
  h.check(shift.ok, `${tag} 锚点平移使全部像素按投影平移 (${shift.dx},${shift.dy}) ±1px 舍入`);
  void groundScreen;

  await checkReferencePlayer(h, starFall);
}

// ---- spawn/spawn-portal -----------------------------------------------------------------------------------------
async function checkSpawnPortal() {
  const tag = "[spawn-portal]";
  h.section("spawn-portal — case assertions");
  const resolver = makeResolver(host);
  const tl = spawnPortal.debug.timeline;
  const anchorFeet = anchorOfHost(host, "caster", "feet", 0);
  const center = spawnPortal.debug.centerOf(resolver);
  h.check(same(center, anchorFeet), `${tag} 裂隙圆心 == 施法者 feet@0 场景锚点`);
  const plan = host.api.buildPlan(spawnPortal, 0.6, { seed: 6 });
  const grounded = groundItemsOf(plan);
  h.check(grounded.length >= 1 && grounded.every((item) => same({ ...item.groundPoint, z: 0 }, { x: anchorFeet.x, y: anchorFeet.y, z: 0 })), `${tag} 裂隙/符文圈/冲击环都是贴地项且以 feet@0 为挂点`);

  // The rift tears open past round (outBack overshoot), settles, and collapses to nothing at the pop.
  let riseMono = true;
  let prev = -1;
  for (let t = 0; t <= tl.open * 0.5; t += 0.005) {
    const r = spawnPortal.debug.riftRadiusAt(t);
    if (r < prev - 1e-9) riseMono = false;
    prev = r;
  }
  let peak = 0;
  for (let t = 0; t <= tl.open; t += 0.01) peak = Math.max(peak, spawnPortal.debug.riftRadiusAt(t));
  const riftOpen = spawnPortal.debug.riftRadiusAt(tl.open);
  h.check(
    spawnPortal.debug.riftRadiusAt(0) === 0 && riseMono && peak >= tl.riftRadius && riftOpen > tl.riftRadius * 0.9 && riftOpen < tl.riftRadius * 1.2,
    `${tag} 裂隙半径 0 → 过冲 ${peak.toFixed(1)} → ${riftOpen.toFixed(1)}（${tl.open}s 撕开，前段单调）`,
  );
  h.check(
    spawnPortal.debug.riftRadiusAt((tl.shut + tl.pop) / 2) < tl.riftRadius * 1.1 && spawnPortal.debug.riftRadiusAt(tl.pop) === 0 && spawnPortal.debug.riftRadiusAt(tl.pop + 0.1) === 0,
    `${tag} 裂隙在拧紧阶段收缩、${tl.pop}s 收口为 0`,
  );
  h.check(hasItem(host.api.buildPlan(spawnPortal, 0.6, { seed: 6 }), "spawn-portal-rift") && !hasItem(host.api.buildPlan(spawnPortal, tl.pop + 0.05, { seed: 6 }), "spawn-portal-rift"), `${tag} 裂隙贴地项在收口后移除（余下焦痕清尾）`);

  // The spawned outline heaves up in real z and sinks back.
  const riseH = spawnPortal.debug.silhouetteZ(tl.burst + 0.3);
  const topScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: spawnPortal.debug.silhouetteZ(tl.burst + 0.5) });
  const groundScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: 0 });
  h.check(
    spawnPortal.debug.silhouetteZ(tl.burst - 0.01) === 0 && riseH > tl.stoneHeight * 0.8 && spawnPortal.debug.silhouetteZ(tl.pop + 0.01) === 0,
    `${tag} 升起轮廓高度包络：爆发前 0 → 爆发后 ${riseH.toFixed(1)} → 收口时 0（沉回裂隙）`,
  );
  h.check(
    topScreen.y <= groundScreen.y - 24 && topScreen.y >= 0,
    `${tag} 升起轮廓顶端的投影比地面高 ${(groundScreen.y - topScreen.y).toFixed(1)}px（>24px 真实 z 高度）`,
  );
  h.check(hasItem(host.api.buildPlan(spawnPortal, tl.burst + 0.3, { seed: 6 }), "spawn-portal-emerge") && !hasItem(host.api.buildPlan(spawnPortal, tl.pop + 0.05, { seed: 6 }), "spawn-portal-emerge"), `${tag} 轮廓 world 项随高度包络出现/消失`);

  // Rubble: closed-form z bodies that land back on the floor, depth-bucketed.
  const rocks = spawnPortal.debug.rocksOf(center, 6);
  const airborne = rocks.all.filter((rock) => rock.body.zAt(tl.burst + 0.25) > 0.5).length;
  h.check(rocks.all.length >= 20, `${tag} 瓦砾数量 ${rocks.all.length} 块（爆发 14 + 收口 8）`);
  h.check(
    airborne >= 4 && rocks.all.every((rock) => rock.body.zAt(rock.landT + 0.6) < 0.6) && rocks.all.every((rock) => rock.landT > tl.burst && rock.landT < tl.burst + 2.6),
    `${tag} 瓦砾有真实 z（${airborne} 块在空中）且全部在 ${tl.burst}-${(tl.burst + 2.6).toFixed(1)}s 内落回地面（z<0.6）`,
  );
  const rockBuckets = host.api.buildPlan(spawnPortal, 1.4, { seed: 6 }).items.all.filter((item) => String(item.id).startsWith("spawn-portal-rocks-"));
  h.check(rockBuckets.length >= 2, `${tag} 瓦砾按地面深度分桶参与排序（${rockBuckets.length} 桶）`);

  // Wisps arc up out of the rift and burst.
  const wisps = spawnPortal.debug.wispsOf(center, 6);
  h.check(
    wisps.length === 5 && wisps.every((wisp) => wisp.peakZ > 25 && wisp.endT <= tl.burst + 1.05) && hasItem(host.api.buildPlan(spawnPortal, tl.burst + 0.2, { seed: 6 }), "spawn-portal-wisps"),
    `${tag} 5 条世界空间光尾从裂隙升起（峰值 z ${Math.min(...wisps.map((w) => w.peakZ)).toFixed(0)}+）并在爆发后 1s 内炸开`,
  );

  // Ground rings at the open / eruption / pop.
  const ringPlan = host.api.buildPlan(spawnPortal, tl.pop + 0.05, { seed: 6 });
  h.check(hasItem(ringPlan, "spawn-portal-rings") && effectTrace(host, spawnPortal, tl.pop + 0.05).fills.length > 0, `${tag} 收口时仍有地面冲击环内容`);
  h.check(spawnPortal.debug.ringEvents.length === 4 && spawnPortal.debug.ringEvents.every((ring) => ring.r1 > ring.r0), `${tag} 冲击环节拍表完整（开/爆/二段/收口）`);

  // Lifecycle + rotation invariance + translation.
  h.check(effectTrace(host, spawnPortal, tl.duration - 1e-3).fills.length > 0 && spawnPortal.frameAt(tl.duration, { seed: 6, resolveAnchor: resolver }).length === 0, `${tag} 结束前一帧仍有裂隙焦痕/微光、duration 时刻清空`);
  h.check(directionHashCount(spawnPortal, 1.4) === 1, `${tag} 八方向效果轨迹哈希一致（垂直裂隙旋转不变）`);
  const shift = bboxShiftFor(spawnPortal, 1.4, resolver);
  h.check(shift.ok, `${tag} 锚点平移使全部像素按投影平移 (${shift.dx},${shift.dy}) ±1px 舍入`);

  await checkReferencePlayer(h, spawnPortal);
}

// ---- spawn/summon-rise ------------------------------------------------------------------------------------------
async function checkSummonRise() {
  const tag = "[summon-rise]";
  h.section("summon-rise — case assertions");
  const resolver = makeResolver(host);
  const tl = summonRise.debug.timeline;
  const anchorFeet = anchorOfHost(host, "caster", "feet", 0);
  const groundScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: 0 });
  const center = summonRise.debug.centerOf(resolver);
  h.check(same(center, anchorFeet), `${tag} 符文阵圆心 == 施法者 feet@0 场景锚点`);
  const plan = host.api.buildPlan(summonRise, 0.6, { seed: 9 });
  const grounded = groundItemsOf(plan);
  h.check(grounded.length >= 1 && grounded.every((item) => same({ ...item.groundPoint, z: 0 }, { x: anchorFeet.x, y: anchorFeet.y, z: 0 })), `${tag} 符文阵/焦痕贴地项以 feet@0 为挂点`);

  // The rune rings burn in from the front round to the back.
  let revealMono = true;
  let prev = -1;
  for (let t = 0; t <= tl.ign; t += 0.01) {
    const r = summonRise.debug.ringReveal(t);
    if (r < prev - 1e-9) revealMono = false;
    prev = r;
  }
  h.check(summonRise.debug.ringReveal(0) === 0 && approx(summonRise.debug.ringReveal(tl.ign), 1, 1e-9) && revealMono, `${tag} 双环烧入进度 0 → 1 单调（${tl.ign}s 烧满）`);

  // Twelve rune glyphs sit on the ground between the two rings and ignite in order.
  const runes = summonRise.debug.runeSites(9);
  const mid = (tl.innerRing + tl.outerRing) / 2;
  const onRim = runes.every((rune) => approx(rune.mid, mid, 1e-9));
  h.check(
    runes.length === 12 && onRim && runes.every((rune, i) => i === 0 || rune.lit >= runes[i - 1].lit - 0.035) && runes.every((rune) => rune.lit >= tl.runes && rune.lit <= tl.runes + 0.3),
    `${tag} 12 枚符文位于内/外环之间（半径 ${mid}）并在 ${tl.runes}s 后依序点亮`,
  );

  // The summoned silhouette heaves up in real z: two heaves with a sag between, then holds.
  let sagSeen = false;
  let prevRise = summonRise.debug.riseAt(tl.break + 0.4);
  for (let t = tl.break + 0.41; t <= tl.break + 0.72; t += 0.01) {
    const r = summonRise.debug.riseAt(t);
    if (r < prevRise - 1e-6) sagSeen = true;
    prevRise = r;
  }
  const envelope = summonRise.debug.heightEnvelope(tl.eyes);
  const head = summonRise.debug.headPoint(resolver, tl.eyes);
  const headScreen = project(head);
  const topZ = summonRise.debug.rowZ(tl.eyes, 0);
  const topScreen = project({ x: anchorFeet.x, y: anchorFeet.y, z: topZ });
  h.check(
    summonRise.debug.riseAt(tl.break - 0.001) === 0 && summonRise.debug.riseAt(tl.break + 0.4) > 0.5 && sagSeen && summonRise.debug.riseAt(tl.eyes) > 0.99,
    `${tag} 升起高度包络：0 → 两次顶出（中间有下沉 sag）→ 站定（rise=${summonRise.debug.riseAt(tl.eyes).toFixed(3)}）`,
  );
  h.check(
    summonRise.debug.visibleRows(tl.break) === 0 && summonRise.debug.visibleRows(tl.break + 0.15) < tl.beastHeight * 0.55 && summonRise.debug.visibleRows(tl.eyes) === tl.beastHeight && envelope.z >= 40,
    `${tag} 轮廓从地板下顶出：可见行 0 → 部分（${summonRise.debug.visibleRows(tl.break + 0.15)} 行）→ 全高 ${tl.beastHeight}px（可见高度 z=${envelope.z.toFixed(1)} 世界单位）`,
  );
  h.check(
    head !== null && head.z > 30 && topZ > 40 && topScreen.y <= groundScreen.y - 32 && topScreen.y >= 0,
    `${tag} 轮廓是真实 z：顶行 z=${topZ.toFixed(1)}、头部 z=${head.z.toFixed(1)}，顶端投影比地面高 ${(groundScreen.y - topScreen.y).toFixed(1)}px 且在画面内`,
  );

  // Rubble: real z bodies that land back on the floor, depth-bucketed.
  const rocks = summonRise.debug.rocksOf(center, 9);
  const airborne = rocks.all.filter((rock) => rock.body.zAt(tl.break + 0.3) > 0.5).length;
  h.check(
    rocks.all.length === 26 && airborne >= 6 && rocks.all.every((rock) => rock.body.zAt(rock.landT + 0.6) < 0.6) && rocks.all.every((rock) => rock.landT > tl.break && rock.landT < tl.break + 2.8),
    `${tag} 26 块碎石有真实 z（${airborne} 块在空中）且落回 z=0（${Math.min(...rocks.all.map((r) => r.landT)).toFixed(2)}..${Math.max(...rocks.all.map((r) => r.landT)).toFixed(2)}s）`,
  );
  const buckets = host.api.buildPlan(summonRise, tl.break + 0.5, { seed: 9 }).items.all.filter((item) => String(item.id).startsWith("summon-rise-rocks-"));
  h.check(buckets.length >= 2, `${tag} 碎石按地面深度分桶参与排序（${buckets.length} 桶）`);

  // The eyes flare at 2.3 s (bright white at the head) but only smoulder before.
  const flareLuma = maxLumaNear(effectTrace(host, summonRise, tl.eyes + 0.02), headScreen.x, headScreen.y, 4);
  const earlyHead = project(summonRise.debug.headPoint(resolver, 2.0));
  const smoulderLuma = maxLumaNear(effectTrace(host, summonRise, 2.0), earlyHead.x, earlyHead.y, 4);
  h.check(flareLuma > 0.8 && flareLuma > smoulderLuma + 0.15, `${tag} 2.3s 眼睛爆闪（头部邻域 luma ${flareLuma.toFixed(2)}）而 2.0s 前仅暗红余烬（${smoulderLuma.toFixed(2)}）`);

  // Fade: the body dissolves, the floor tail survives until the duration.
  const fullInk = effectTrace(host, summonRise, tl.fade - 0.1).fills.length;
  const fadedInk = effectTrace(host, summonRise, tl.fade + 1.0).fills.length;
  h.check(fullInk > fadedInk && fadedInk > 0 && effectTrace(host, summonRise, tl.duration - 1e-3).fills.length > 0, `${tag} 轮廓逐像素消散（fills ${fullInk} → ${fadedInk}），结束前一帧仍有焦痕/余烬`);
  h.check(summonRise.frameAt(tl.duration, { seed: 9, resolveAnchor: resolver }).length === 0 && summonRise.frameAt(-1, { seed: 9, resolveAnchor: resolver }).length > 0, `${tag} duration 时刻清空、负时间钳到首帧`);
  h.check(directionHashCount(summonRise, tl.eyes) === 1, `${tag} 八方向效果轨迹哈希一致（召唤阵旋转不变）`);
  const shift = bboxShiftFor(summonRise, tl.eyes, resolver);
  h.check(shift.ok, `${tag} 锚点平移使全部像素按投影平移 (${shift.dx},${shift.dy}) ±1px 舍入`);

  await checkReferencePlayer(h, summonRise);
}

// ---- run --------------------------------------------------------------------------------------------------------
const samples = [
  ["magic-circle-cast", magicCircle, checkMagicCircle],
  ["mana-burst", manaBurst, checkManaBurst],
  ["star-fall", starFall, checkStarFall],
  ["spawn-portal", spawnPortal, checkSpawnPortal],
  ["summon-rise", summonRise, checkSummonRise],
];

for (const [id, sample] of samples) {
  try {
    checkGeneric(h, host, sample, { directionSensitive: false });
  } catch (error) {
    h.fail(`[${id}] generic checks threw: ${error && error.stack ? error.stack : error}`);
  }
}
for (const [id, , caseChecks] of samples) {
  try {
    await caseChecks();
  } catch (error) {
    h.fail(`[${id}] case checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

runSuite(h, startedAt);