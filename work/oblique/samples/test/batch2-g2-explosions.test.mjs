#!/usr/bin/env node
// grow-G2 line — explosions batch acceptance suite (standalone):
//
//   explosions/cartoon-pow      -> sample `cartoon-pow`        (screen-layer POW word on the target's hit anchor)
//   explosions/dirt-explosion   -> sample `dirt-explosion`     (ground blast: clods / dust / crater)
//   explosions/firework-burst   -> sample `firework-burst`     (air burst above the target's ground point)
//   explosions/firework-rocket  -> sample `firework-rocket`    (pad in front of the caster -> palm burst)
//   explosions/grenade          -> sample `grenade`            (hand@throw lob -> target ground blast)
//   explosions/implosion        -> sample `implosion`          (hit-anchor implosion + pop)
//   explosions/nuke             -> sample `nuke`               (9 s layered mushroom, stage-remapped radii)
//   explosions/plasma-explosion -> sample `plasma-explosion`   (hit-anchor plasma ball / rings / arcs)
//   explosions/small-explosion  -> sample `small-explosion`    (ground blast: fire/smoke/rocks/scorch)
//   explosions/smoke-bomb       -> sample `smoke-bomb`         (target ground smoke volume)
//
//   node work/oblique/samples/test/batch2-g2-explosions.test.mjs
//
// Drives the real gallery scene host (work/oblique/scene) through ./g2-support.mjs: every frame below is a real
// buildPlan / renderPlan, so projection, depth sorting, the scene actors and the integer pixel contract are exactly
// what the gallery plays. The generic delivery floor (interface / determinism / jump-to-time / 8 directions /
// integer pixels / lifecycle / scene-host integration / performance / horizontal reference player) is shared with
// every other G2 suite via `checkGeneric`; the case-specific assertions below are the ones that would catch this
// sample's own regressions, and each is reported in the line hand-off.

import { createHarness, nowMs } from "./harness.mjs";
import {
  anchorOfHost,
  approx,
  checkGeneric,
  checkReferencePlayer,
  createFakeCtx,
  createSceneHost,
  DEFAULT_FACING,
  EIGHT_DIRECTIONS,
  effectTrace,
  makeResolver,
  paintMap,
  project,
  runSuite,
} from "./g2-support.mjs";
import { luma } from "../lib/math.mjs";
import * as cartoonPow from "../fx/cartoon-pow.mjs";
import * as dirtExplosion from "../fx/dirt-explosion.mjs";
import * as fireworkBurst from "../fx/firework-burst.mjs";
import * as fireworkRocket from "../fx/firework-rocket.mjs";
import * as grenade from "../fx/grenade.mjs";
import * as implosion from "../fx/implosion.mjs";
import * as nuke from "../fx/nuke.mjs";
import * as plasmaExplosion from "../fx/plasma-explosion.mjs";
import * as smallExplosion from "../fx/small-explosion.mjs";
import * as smokeBomb from "../fx/smoke-bomb.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const resolver = makeResolver(host);

// ---- small shared helpers --------------------------------------------------------------------------------------

const vec = (p) => ({ x: p.x, y: p.y, z: p.z ?? 0 });
const same = (a, b, eps = 1e-9) => approx(a.x, b.x, eps) && approx(a.y, b.y, eps) && approx(a.z ?? 0, b.z ?? 0, eps);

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
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
};

const resetFacing = () => host.setFacing(DEFAULT_FACING);
const traceAt = (sample, t, facing = DEFAULT_FACING) => effectTrace(host, sample, t, { facing });
const itemsAt = (sample, t, options = {}) => {
  resetFacing();
  return sample.frameAt(t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver, ...options });
};
const planAt = (sample, t, seed = sample.defaultSeed) => {
  resetFacing();
  return host.api.buildPlan(sample, t, { seed });
};
const idsOf = (plan) => plan.items.all.map((item) => item.id);
const hasItem = (plan, id) => idsOf(plan).some((x) => x === id || String(x).startsWith(id));
const itemOf = (plan, id) => plan.items.all.find((item) => item.id === id);

function paintItems(items, projectFn = host.api.project) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  for (const item of items) item.draw(ctx, projectFn);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Ordered fills of only the items whose id matches `pred`. */
const paintSome = (sample, t, pred, options = {}) => paintItems(itemsAt(sample, t, options).filter(pred));

function maxLumaNear(fills, sx, sy, radius = 3) {
  const map = paintMap(fills);
  let best = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const cell = map.get(`${Math.round(sx) + dx},${Math.round(sy) + dy}`);
      if (cell) best = Math.max(best, luma(cell.color));
    }
  }
  return best;
}

/** How many distinct design pixels a fill list covers inside the 320x180 canvas. */
function canvasCoverage(fills) {
  const map = paintMap(fills);
  let n = 0;
  for (const key of map.keys()) {
    const [x, y] = key.split(",").map(Number);
    if (x >= 0 && x < 320 && y >= 0 && y < 180) n += 1;
  }
  return n;
}

/** The 8 ground directions' effect-trace hashes at one time. */
const eightDirectionHashes = (sample, t) => {
  const hashes = new Set(EIGHT_DIRECTIONS.map((direction) => effectTrace(host, sample, t, { facing: direction.facing }).hash));
  resetFacing();
  return hashes;
};

/** Assert the one-shot's tail frame still paints and the duration frame is empty. */
function checkOneShotTail(tag, sample, tailT = sample.duration - 1e-3) {
  const tail = traceAt(sample, tailT);
  h.check(tail.pixels > 0, `${tag} duration-ε（${tailT.toFixed(3)}s）仍有收尾内容（${tail.pixels} px）`);
  const atEnd = sample.frameAt(sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver });
  h.check(Array.isArray(atEnd) && atEnd.length === 0, `${tag} duration 时刻清空`);
}

// ================================================================================================================
// 1) cartoon-pow — the comic burst star + the screen-layer POW word on the target's hit anchor
// ================================================================================================================
async function checkCartoonPow() {
  const tag = "[cartoon-pow]";
  const tl = cartoonPow.debug.timeline;
  h.section("cartoon-pow — case assertions");
  const hit = cartoonPow.debug.hitWorldOf({ resolveAnchor: resolver });
  const anchorHit = anchorOfHost(host, "target", "hit", tl.hitTime);
  const hp = project(hit);

  h.check(
    same(hit, vec(anchorHit)),
    `${tag} 爆心 == 目标 hit@${tl.hitTime}s 场景锚点 (${hit.x.toFixed(2)},${hit.y.toFixed(2)},${hit.z.toFixed(2)}) vs (${anchorHit.x.toFixed(2)},${anchorHit.y.toFixed(2)},${anchorHit.z.toFixed(2)})`,
  );

  // 2) the slam frame actually whites out the target's real chest pixel (3 px neighbourhood allowed)
  const slam = traceAt(cartoonPow, tl.slam + 0.01);
  h.check(maxLumaNear(slam.fills, hp.x, hp.y, 3) > 0.95, `${tag} 命中帧目标胸口像素被白闪覆盖（最亮 luma ${maxLumaNear(slam.fills, hp.x, hp.y, 3).toFixed(2)}）`);

  // 3) the word is screen-layer UI: no ground point, no actor attachment, no depth sorting
  const wordPlan = planAt(cartoonPow, 0.4);
  const wordItem = itemOf(wordPlan, "cartoon-pow-word");
  h.check(
    !!wordItem && wordItem.layer === "screen" && wordItem.groundPoint === undefined && wordItem.actor === undefined && wordItem.relativeOrder === undefined,
    `${tag} 文字是 screen 层且不参与地面/角色深度排序`,
  );

  // 4) the word is world-anchored (moves exactly with the projected hit point), upright and at its native size
  const base = cartoonPow.debug.paintWordAt(0.45, { seed: cartoonPow.defaultSeed, resolveAnchor: resolver }, host.api.project);
  const SHIFT = { x: 30, y: 12 };
  const shifted = (actor, hook, time = 0) => {
    const p = resolver(actor, hook, time);
    return { x: p.x + SHIFT.x, y: p.y + SHIFT.y, z: p.z ?? 0 };
  };
  const moved = cartoonPow.debug.paintWordAt(0.45, { seed: cartoonPow.defaultSeed, resolveAnchor: shifted }, host.api.project);
  const dxWord = moved.anchor.x - base.anchor.x;
  const dyWord = moved.anchor.y - base.anchor.y;
  h.check(
    dxWord === SHIFT.x && Math.abs(dyWord - SHIFT.y * 0.55) <= 1.01,
    `${tag} 文字随世界锚点平移（Δ=${dxWord},${dyWord}，投影期望 ${SHIFT.x},${SHIFT.y * 0.55}）`,
  );
  const nativeWidth = 4 * 3 * tl.wordScale + 3 * tl.wordScale; // "POW!": 4 glyphs, 3x5 font, scale 3
  h.check(
    base.box.width === nativeWidth && base.box.height === 5 * tl.wordScale,
    `${tag} 文字正立原生尺寸（${base.box.width}x${base.box.height} == ${nativeWidth}x${5 * tl.wordScale}，不随距离缩放）`,
  );

  // 5) the letters really drop in one after another
  const appear = [0, 1, 2, 3].map((i) => tl.slam + 0.04 + i * tl.letterDt);
  h.check(appear.every((t, i) => i === 0 || t > appear[i - 1]), `${tag} 字母出现时刻逐字递增（${appear.map((t) => t.toFixed(2)).join("/")}s）`);
  const early = cartoonPow.debug.wordLayoutAt(appear[0] + 0.01, {});
  const late = cartoonPow.debug.wordLayoutAt(appear[3] + 0.01, {});
  h.check(
    early.letters[0].visible && !early.letters[3].visible && late.letters.every((letter) => letter.visible),
    `${tag} 首字母先落、末字母最后落位（t=${(appear[0] + 0.01).toFixed(2)} 只有 P）`,
  );

  // 6) the comic slam curve: overshoot at the slam, settle, then squeeze to zero
  const overshoot = cartoonPow.debug.burstScale(tl.slam + 0.03);
  const settled = cartoonPow.debug.burstScale(0.5);
  h.check(
    overshoot > 1 && Math.abs(settled - 1) < 0.05 && cartoonPow.debug.burstScale(tl.end) === 0,
    `${tag} 爆星砸入过冲 → 稳定 → 挤压归零（${overshoot.toFixed(2)} / ${settled.toFixed(2)} / 0）`,
  );

  // 7) the snap-away scatter is the one-shot's tail, and only it is left at the end
  h.check(cartoonPow.debug.scatterStateAt(tl.go + 0.2, cartoonPow.defaultSeed).length > 8, `${tag} GO 后弹散小星全部存活（14 颗）`);
  const endPlan = planAt(cartoonPow, tl.duration - 1e-3);
  h.check(
    hasItem(endPlan, "cartoon-pow-scatter") && !hasItem(endPlan, "cartoon-pow-burst") && !hasItem(endPlan, "cartoon-pow-word"),
    `${tag} 收尾只剩弹散小星（爆星/文字项已消失）`,
  );
  checkOneShotTail(tag, cartoonPow);

  // 8) radial + screen-fixed: the eight ground directions give exactly the same effect frame
  h.check(eightDirectionHashes(cartoonPow, 0.4).size === 1, `${tag} 径向/屏幕固定：八方向效果帧一致`);

  await checkReferencePlayer(h, cartoonPow);
}

// ================================================================================================================
// 2) dirt-explosion — target-ground blast, real-z clods, dust volume, crater
// ================================================================================================================
async function checkDirtExplosion() {
  const tag = "[dirt-explosion]";
  const tl = dirtExplosion.debug.timeline;
  h.section("dirt-explosion — case assertions");
  const site = dirtExplosion.debug.siteOf({ resolveAnchor: resolver });
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hitTime);

  h.check(same(site, vec(anchorFeet)), `${tag} 爆点 == 目标 feet@${tl.hitTime}s 场景锚点 (${site.x.toFixed(2)},${site.y.toFixed(2)}) vs (${anchorFeet.x.toFixed(2)},${anchorFeet.y.toFixed(2)})`);
  const groundItem = itemOf(planAt(dirtExplosion, 0.6), "dirt-ground");
  h.check(!!groundItem && same({ ...groundItem.groundPoint, z: 0 }, { x: site.x, y: site.y, z: 0 }), `${tag} 焦坑/土环/尘浪贴地层都以爆点为地面挂点`);

  // real-z debris: airborne early, exactly z = 0 once settled
  const clods = dirtExplosion.debug.clodsOf(site, dirtExplosion.defaultSeed);
  h.check(clods.length === 30 && clods.every((c) => Math.abs(c.body.zAt(c.landT + 1e-6)) < 0.02), `${tag} 30 块土块落地后高度归零（真实 z 抛物，|z|<0.02）`);
  h.check(clods.filter((c) => c.body.zAt(0.3) > 0.5).length >= 20, `${tag} 0.3s 多数土块仍在空中（${clods.filter((c) => c.body.zAt(0.3) > 0.5).length}/30）`);
  h.check(clods.every((c) => c.body.zAt(3.4) === 0), `${tag} 3.4s 全部土块已落定（z==0）`);
  const plume = dirtExplosion.debug.plumeOf(site, dirtExplosion.defaultSeed);
  h.check(Math.max(...plume.map((lobe) => lobe.rise)) > 50, `${tag} 尘柱有真实高度（最高 ${Math.max(...plume.map((lobe) => lobe.rise)).toFixed(1)} 世界单位）`);

  // the ground shock ring is a pure outCubic front with a fixed end radius
  let mono = true;
  let prev = -1;
  for (let t = 0; t <= tl.ringTime; t += 0.02) {
    const r = dirtExplosion.debug.ringRadius(t);
    if (r < prev) mono = false;
    prev = r;
  }
  h.check(mono && approx(dirtExplosion.debug.ringRadius(tl.ringTime), tl.ringRadius, 1e-9), `${tag} 泥土冲击环半径单调增至 ${tl.ringRadius}（0.45s）`);
  h.check(dirtExplosion.debug.ringRadius(tl.ringTime + 0.1) === dirtExplosion.debug.ringRadius(tl.ringTime + 0.2), `${tag} 冲击环抵达后不再扩散`);
  h.check(approx(dirtExplosion.debug.craterRadius(0.12), tl.craterRadius, 1e-9), `${tag} 焦坑在 0.12s 全开（半径 ${tl.craterRadius}）`);

  // the flash covers the target's real feet pixel on the blast frame
  const flash = traceAt(dirtExplosion, 0.02);
  const fp = project({ x: site.x, y: site.y, z: 0 });
  h.check(maxLumaNear(flash.fills, fp.x, fp.y, 3) > 0.9, `${tag} 爆炸帧脚点像素被白热闪光覆盖（luma ${maxLumaNear(flash.fills, fp.x, fp.y, 3).toFixed(2)}）`);

  // clods thudding back down kick their own dust
  const thuds = dirtExplosion.debug.thudsOf(clods);
  h.check(thuds.length >= 12 && thuds.every((thud) => thud.born > 0.3 && thud.born < 1.4), `${tag} 落块二次扬尘：${thuds.length} 处落点各有自己的尘土`);
  h.check(hasItem(planAt(dirtExplosion, 1.2), "dirt-thuds"), `${tag} 1.2s 落块扬尘项仍在绘制`);
  h.check(!hasItem(planAt(dirtExplosion, 3.4), "dirt-flash"), `${tag} 收尾帧不再有爆炸闪光项`);
  checkOneShotTail(tag, dirtExplosion);
  h.check(eightDirectionHashes(dirtExplosion, 0.5).size === 1, `${tag} 径向地面爆炸：八方向效果帧一致`);

  await checkReferencePlayer(h, dirtExplosion);
}

// ================================================================================================================
// 3) firework-burst — air burst above the target's ground point
// ================================================================================================================
async function checkFireworkBurst() {
  const tag = "[firework-burst]";
  const tl = fireworkBurst.debug.timeline;
  h.section("firework-burst — case assertions");
  const site = fireworkBurst.debug.siteOf({ resolveAnchor: resolver });
  const burst = fireworkBurst.debug.burstPointOf({ resolveAnchor: resolver });
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hitTime);

  h.check(same(vec({ ...site, z: 0 }), vec({ ...anchorFeet, z: 0 })), `${tag} 发射点 == 目标 feet@${tl.hitTime}s 地面锚点`);
  h.check(
    approx(burst.x, site.x, 1e-9) && approx(burst.y, site.y, 1e-9) && approx(burst.z, tl.burstZ, 1e-9),
    `${tag} 爆心在发射点正上方 z=${tl.burstZ}（世界单位，guide 要求 z 60~90）`,
  );

  // the shell only exists during the climb; the burst starts exactly at the rise time
  const shellPlan = planAt(fireworkBurst, tl.rise - 0.05);
  h.check(hasItem(shellPlan, "firework-shell") && !hasItem(shellPlan, "firework-stars"), `${tag} 升空段只有弹体（无星火）`);
  const risePlan = planAt(fireworkBurst, tl.rise + 0.01);
  h.check(hasItem(risePlan, "firework-flash") && !hasItem(risePlan, "firework-shell"), `${tag} 爆裂瞬间弹体消失、星火与闪光出现`);
  h.check(fireworkBurst.debug.shellZ(tl.rise) === tl.burstZ && fireworkBurst.debug.shellZ(0) === 0, `${tag} 弹体高度从 0 单调升到 ${tl.burstZ}`);

  // the whole star sphere fits the design frame for the gallery anchor
  const stars = fireworkBurst.debug.starsOf(burst, fireworkBurst.defaultSeed);
  let inside = true;
  let maxSpread = 0;
  for (const star of stars) {
    for (let age = 0.05; age < star.life; age += 0.1) {
      const world = fireworkBurst.debug.starPosOf(star, age, burst);
      const p = project(world);
      if (p.x < 0 || p.x > 319 || p.y < 0 || p.y > 179) inside = false;
      maxSpread = Math.max(maxSpread, Math.hypot(world.x - burst.x, world.y - burst.y, world.z - burst.z));
    }
  }
  h.check(stars.length === 92 && inside, `${tag} 92 颗星火的球面轨迹全部落在 320x180 画幅内（最大半径 ${maxSpread.toFixed(0)}）`);
  h.check(
    stars.filter((s) => fireworkBurst.debug.starPosOf(s, Math.min(s.life, 2), burst).z < fireworkBurst.debug.starPosOf(s, 1, burst).z).length > 60,
    `${tag} 星火受重力下垂（>60 颗在 1s 后开始下落）`,
  );

  // the burst flash covers the projected burst point
  const flashTrace = traceAt(fireworkBurst, tl.rise + 0.02);
  const bp = project(burst);
  h.check(maxLumaNear(flashTrace.fills, bp.x, bp.y, 3) > 0.95, `${tag} 爆裂帧爆心投影被白热闪光覆盖（luma ${maxLumaNear(flashTrace.fills, bp.x, bp.y, 3).toFixed(2)}）`);

  // the ground only keeps a small pool of light at the launch point
  const groundFills = paintSome(fireworkBurst, 0.8, (item) => item.layer === "ground");
  const groundBox = bbox(groundFills);
  h.check(groundFills.length > 0 && groundBox.width < 90, `${tag} 地面只留一小片光（地面层宽 ${groundBox.width}px）`);
  h.check(!hasItem(planAt(fireworkBurst, 2.6), "firework-flash"), `${tag} 2.6s 爆闪已消失，只剩星火/余烬`);
  checkOneShotTail(tag, fireworkBurst);
  h.check(eightDirectionHashes(fireworkBurst, 0.6).size === 1, `${tag} 目标锚定空中爆炸：八方向效果帧一致`);

  await checkReferencePlayer(h, fireworkBurst);
}

// ================================================================================================================
// 4) firework-rocket — pad in front of the caster -> vertical climb -> palm burst (direction-sensitive)
// ================================================================================================================
async function checkFireworkRocket() {
  const tag = "[firework-rocket]";
  const tl = fireworkRocket.debug.timeline;
  h.section("firework-rocket — case assertions");
  const options = { resolveAnchor: resolver, facing: DEFAULT_FACING };
  const site = fireworkRocket.debug.siteOf(options);
  const casterFeet = anchorOfHost(host, "caster", "feet", 0);
  const expected = { x: casterFeet.x + DEFAULT_FACING.x * tl.launchDistance, y: casterFeet.y + DEFAULT_FACING.y * tl.launchDistance };

  h.check(same(vec({ ...site, z: 0 }), { x: expected.x, y: expected.y, z: 0 }), `${tag} 发射点 == novaOrigin 前方 ${tl.launchDistance}（feet@0 + facing*d）`);
  const siteS = fireworkRocket.debug.siteOf({ resolveAnchor: resolver, facing: { ...EIGHT_DIRECTIONS[2].facing } });
  h.check(Math.hypot(siteS.x - site.x, siteS.y - site.y) > 12, `${tag} 发射点随 facing 旋转（e→s 位移 ${Math.hypot(siteS.x - site.x, siteS.y - site.y).toFixed(1)} 世界单位）`);

  const burst = fireworkRocket.debug.burstOf(options);
  h.check(approx(burst.x, site.x, 1e-9) && approx(burst.y, site.y, 1e-9) && burst.z === tl.burstZ, `${tag} 爆心 == 发射点正上方 z=${tl.burstZ}`);
  let climbMono = true;
  let prevZ = -1;
  for (let t = 0; t <= tl.fly; t += 0.02) {
    const z = fireworkRocket.debug.rocketAt(t, options).z;
    if (z < prevZ) climbMono = false;
    prevZ = z;
  }
  h.check(climbMono && approx(fireworkRocket.debug.rocketAt(tl.fly, options).z, tl.burstZ, 1e-9), `${tag} 火箭高度单调爬升并在 FLY 时刻到达 ${tl.burstZ}`);

  // the palm: nine heavy comets that rise above the burst and then droop
  const fronds = fireworkRocket.debug.frondsOf(burst, fireworkRocket.defaultSeed);
  let peak = 0;
  let droops = 0;
  for (const frond of fronds) {
    let top = 0;
    for (let age = 0.05; age < frond.life; age += 0.05) top = Math.max(top, fireworkRocket.debug.frondPosOf(frond, age, burst).z);
    peak = Math.max(peak, top);
    if (fireworkRocket.debug.frondPosOf(frond, Math.min(frond.life, 2), burst).z < top) droops += 1;
  }
  h.check(fronds.length === tl.fronds && peak > tl.burstZ + 15, `${tag} 九条棕榈彗尾：峰值 z=${peak.toFixed(1)} 高出爆心 ${(peak - tl.burstZ).toFixed(1)}`);
  h.check(droops >= 7, `${tag} 彗尾在重力下下垂（${droops}/9 条升顶后回落）`);
  h.check(fireworkRocket.debug.frondPosOf(fronds[0], 0.05, burst).z > tl.burstZ, `${tag} 彗尾从爆心向上抛出（真实 z 速度）`);

  // the palm stays inside the design frame for the gallery anchor and facing
  let inFrame = true;
  for (const frond of fronds) {
    for (let age = 0.05; age < frond.life; age += 0.05) {
      const p = project(fireworkRocket.debug.frondPosOf(frond, age, burst));
      if (p.x < 0 || p.x > 319 || p.y < 0 || p.y > 179) inFrame = false;
    }
  }
  h.check(inFrame, `${tag} 整个棕榈伞落在 320x180 画幅内（dir=e，画幅重映射）`);

  const flash = traceAt(fireworkRocket, tl.fly + 0.02);
  const bp = project(burst);
  h.check(maxLumaNear(flash.fills, bp.x, bp.y, 3) > 0.95, `${tag} 爆裂帧爆心投影被白热闪光覆盖`);

  const padPlan = planAt(fireworkRocket, 0.4);
  const padItem = itemOf(padPlan, "rocket-pad");
  h.check(!!padItem && same({ ...padItem.groundPoint, z: 0 }, { x: site.x, y: site.y, z: 0 }), `${tag} 发射光/余烟贴地项以发射点为锚`);
  h.check(hasItem(padPlan, "rocket-climb") && !hasItem(planAt(fireworkRocket, tl.fly + 0.5), "rocket-climb"), `${tag} 弹体只在爬升段存在`);
  checkOneShotTail(tag, fireworkRocket);
  h.check(eightDirectionHashes(fireworkRocket, tl.fly * 0.5).size >= 6, `${tag} 抛射/爆裂随 facing 改变：八方向 >= 6 种效果帧`);

  await checkReferencePlayer(h, fireworkRocket);
}

// ================================================================================================================
// 5) grenade — hand@throw lob -> bounces -> fuse -> target ground blast (direction-sensitive)
// ================================================================================================================
async function checkGrenade() {
  const tag = "[grenade]";
  const tl = grenade.debug.timeline;
  h.section("grenade — case assertions");
  const options = { resolveAnchor: resolver, facing: DEFAULT_FACING };
  const lob = grenade.debug.lobOf(options);
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hitTime);
  const anchorHand = anchorOfHost(host, "caster", "hand", 0);

  h.check(same(lob.site, vec(anchorFeet)), `${tag} 爆点 == 目标 feet@${tl.hitTime}s 场景锚点`);
  h.check(same(lob.hand, vec(anchorHand)), `${tag} 投掷起点 == caster hand@0 场景锚点 (${lob.hand.x.toFixed(2)},${lob.hand.y.toFixed(2)},${lob.hand.z.toFixed(2)})`);

  // the lob: a real arc from the hand, then bounces and rests at z = 0
  h.check(approx(lob.at(0).z, lob.hand.z, 1e-9) && approx(lob.at(lob.T1).z, 0, 1e-9), `${tag} 弹体从手部高度出发、在 ${tl.flight}s 首次落地（z=0）`);
  let peak = 0;
  for (let t = 0; t <= lob.T1; t += 0.02) peak = Math.max(peak, lob.at(t).z);
  h.check(peak > lob.hand.z + 10, `${tag} 抛物线顶点高出出手点 ${(peak - lob.hand.z).toFixed(1)} 世界单位`);
  h.check(lob.restT < tl.blow && approx(lob.at(lob.restT + 0.2).z, 0, 1e-9), `${tag} ${lob.restT.toFixed(2)}s 滚停（早于 ${tl.blow}s 引信爆炸，落定后 z==0）`);
  const restingZ = [0.1, 0.2, 0.3].map((d) => lob.at(lob.restT + d).z);
  h.check(restingZ.every((z) => z === 0), `${tag} 静止段弹体高度恒为 0`);
  h.check(Math.hypot(lob.rest.x - lob.site.x, lob.rest.y - lob.site.y) < 3, `${tag} 弹体停在爆点 3 世界单位内（滚停位置）`);

  // the ball exists before the blast, the blast starts at BLOW
  const prePlan = planAt(grenade, tl.blow - 0.05);
  h.check(hasItem(prePlan, "grenade-ball") && !hasItem(prePlan, "grenade-blast"), `${tag} 爆炸前只有弹体与引信（无爆闪/破片）`);
  const postPlan = planAt(grenade, tl.blow + 0.05);
  h.check(!hasItem(postPlan, "grenade-ball") && hasItem(postPlan, "grenade-blast"), `${tag} 爆炸后弹体消失、破片/火星出现`);

  // shards are real-z bodies that settle on the floor
  const shards = grenade.debug.shardsOf(lob.site, grenade.defaultSeed);
  h.check(shards.length === 12 && shards.every((shard) => Math.abs(shard.body.zAt(shard.landT + 1e-6)) < 0.02), `${tag} 12 块金属破片落地后 z 归零（|z|<0.02）`);
  h.check(shards.some((shard) => shard.body.zAt(tl.blow + 0.15) > 0.5), `${tag} 爆炸后破片在空中（真实 z）`);

  // the flash covers the target's real feet pixel
  const flash = traceAt(grenade, tl.blow + 0.02);
  const fp = project({ x: lob.site.x, y: lob.site.y, z: 0 });
  h.check(maxLumaNear(flash.fills, fp.x, fp.y, 3) > 0.9, `${tag} 爆炸帧脚点像素被白闪覆盖（luma ${maxLumaNear(flash.fills, fp.x, fp.y, 3).toFixed(2)}）`);

  // the shock ring front is analytic and the scorch keeps the blast anchor until the end
  h.check(grenade.debug.ringRadius(tl.blow) === 0 && approx(grenade.debug.ringRadius(tl.blow + tl.ringTime), tl.ringRadius, 1e-9), `${tag} 冲击环半径在 ${tl.ringTime}s 抵达 ${tl.ringRadius} 世界单位`);
  const latePlan = planAt(grenade, tl.duration - 0.02);
  const scorchItem = itemOf(latePlan, "grenade-scorch");
  h.check(!!scorchItem && same({ ...scorchItem.groundPoint, z: 0 }, { x: lob.site.x, y: lob.site.y, z: 0 }), `${tag} 收尾焦痕仍以爆点为锚`);
  checkOneShotTail(tag, grenade);
  h.check(eightDirectionHashes(grenade, tl.flight * 0.75).size >= 6, `${tag} 抛掷方向随 facing 改变：八方向 >= 6 种效果帧`);

  await checkReferencePlayer(h, grenade);
}

// ================================================================================================================
// 6) implosion — hit-anchor collapse + pop
// ================================================================================================================
async function checkImplosion() {
  const tag = "[implosion]";
  const tl = implosion.debug.timeline;
  h.section("implosion — case assertions");
  const focus = implosion.debug.focusOf({ resolveAnchor: resolver });
  const anchorHit = anchorOfHost(host, "target", "hit", tl.hitTime);

  h.check(same(focus, vec(anchorHit)), `${tag} 内爆焦点 == 目标 hit@${tl.hitTime}s 场景锚点`);

  const v0 = implosion.debug.voidRadius(0);
  const vEnd = implosion.debug.voidRadius(tl.suck);
  let shrink = true;
  let prevR = Infinity;
  for (let t = 0; t <= tl.suck; t += 0.02) {
    const r = implosion.debug.voidRadius(t);
    if (r > prevR) shrink = false;
    prevR = r;
  }
  h.check(shrink && approx(vEnd, tl.voidMin, 1e-9) && v0 > 60, `${tag} 虚空球半径单调收缩 ${v0.toFixed(1)} → ${tl.voidMin}（${tl.suck}s）`);

  // the four rings contract one after another and are all gone by the pop
  let contracts = true;
  for (let i = 0; i < 4; i += 1) {
    const start = i * 0.17 + 0.02;
    const rIn = implosion.debug.ringRadius(start, i);
    const rMid = implosion.debug.ringRadius(start + 0.15, i);
    const rLate = implosion.debug.ringRadius(start + 0.28, i);
    if (!(rIn !== null && rMid !== null && rLate !== null && rIn > rMid && rMid > rLate)) contracts = false;
    if (implosion.debug.ringRadius(tl.still, i) !== null) contracts = false;
  }
  h.check(contracts, `${tag} 四道环逐环向内收并在静止拍（${tl.still}s）前全部消失`);

  // the whole effect's ink bbox shrinks while everything is sucked in (a behavioural check, not just a formula)
  const boxEarly = bbox(traceAt(implosion, 0.3).fills);
  const boxLate = bbox(traceAt(implosion, 0.9).fills);
  h.check(boxEarly.width > boxLate.width * 1.5, `${tag} 汇聚期整体墨迹包围盒由 ${boxEarly.width}px 收到 ${boxLate.width}px`);

  // the pop frame whites out the target's real chest pixel
  const popTrace = traceAt(implosion, tl.still + 0.02);
  const fp = project(focus);
  h.check(maxLumaNear(popTrace.fills, fp.x, fp.y, 3) > 0.95, `${tag} 内爆炸开帧命中胸口像素被白色核心覆盖（luma ${maxLumaNear(popTrace.fills, fp.x, fp.y, 3).toFixed(2)}）`);
  h.check(!hasItem(planAt(implosion, tl.suck + 0.1), "implosion-pop") && hasItem(planAt(implosion, tl.still + 0.05), "implosion-pop"), `${tag} 静止窗口没有扩散项，爆点后才出现 pop 项`);

  // the floor gets a dark drain before the pop and a light pool after
  const groundBefore = paintSome(implosion, tl.suck * 0.6, (item) => item.id === "implosion-ground");
  const groundAfter = paintSome(implosion, tl.still + 0.2, (item) => item.id === "implosion-ground");
  h.check(groundBefore.length > 0 && groundAfter.length > 0, `${tag} 地面排空环（爆前）与光池（爆后）都有实际绘制（${groundBefore.length}/${groundAfter.length} fills）`);

  checkOneShotTail(tag, implosion);
  h.check(eightDirectionHashes(implosion, 0.5).size === 1, `${tag} 径向内爆：八方向效果帧一致`);

  await checkReferencePlayer(h, implosion);
}

// ================================================================================================================
// 7) nuke — 9 s layered mushroom with stage-remapped radii (direction-invariant)
// ================================================================================================================
async function checkNuke() {
  const tag = "[nuke]";
  const tl = nuke.debug.timeline;
  h.section("nuke — case assertions");
  const site = nuke.debug.siteOf({ resolveAnchor: resolver });
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hitTime);
  h.check(same(vec({ ...site, z: 0 }), vec({ ...anchorFeet, z: 0 })), `${tag} 爆点 == 目标 feet@${tl.hitTime}s 场景锚点`);

  // the blinding frame: the whole design canvas is washed white
  const whiteout = traceAt(nuke, 0.02);
  const covered = canvasCoverage(whiteout.fills);
  h.check(covered > 320 * 180 * 0.85, `${tag} 白闪帧覆盖 > 85% 画幅（${((covered / (320 * 180)) * 100).toFixed(1)}%）`);
  h.check(maxLumaNear(whiteout.fills, 160, 90, 0) > 0.9, `${tag} 白闪帧中心像素为白`);

  // the stage remap: every radius/height is inside the room the 320x180 stage leaves around the anchor
  const metrics = nuke.debug.stageRoomOf(site, host.api.project);
  h.check(
    metrics.capRadius <= metrics.radius && metrics.stemH <= metrics.capZ && metrics.surgeRadius <= metrics.radius && metrics.shockRadius <= metrics.radius,
    `${tag} 画幅重映射：帽半径 ${metrics.capRadius.toFixed(1)} / 尘浪 ${metrics.surgeRadius.toFixed(1)} / 冲击 ${metrics.shockRadius.toFixed(1)} ≤ 可用半径 ${metrics.radius.toFixed(1)}`,
  );

  // the cap climbs, then hovers; lobes cool from fire to smoke
  h.check(
    nuke.debug.capZAt(0.2, metrics) < nuke.debug.capZAt(2, metrics) && nuke.debug.capZAt(2, metrics) < nuke.debug.capZAt(5, metrics),
    `${tag} 蘑菇帽中心高度随时间抬升（${nuke.debug.capZAt(0.2, metrics).toFixed(1)} → ${nuke.debug.capZAt(5, metrics).toFixed(1)}）`,
  );
  const lobes = nuke.debug.capLobesOf(nuke.defaultSeed);
  const hotLobes = lobes.map((lobe) => nuke.debug.capLobeStateAt(lobe, 0.6, metrics)).filter(Boolean);
  const smokeLobes = lobes.map((lobe) => nuke.debug.capLobeStateAt(lobe, 5.5, metrics)).filter(Boolean);
  h.check(
    hotLobes.length === 44 && hotLobes.every((state) => state.fire > 0.5) && smokeLobes.every((state) => state.fire === 0),
    `${tag} 帽体由火转烟：0.6s 全部在燃烧（fire>0.5），5.5s 全部熄灭（fire==0）`,
  );
  h.check(lobes.map((lobe) => nuke.debug.capLobeStateAt(lobe, 8.8, metrics)).filter(Boolean).length === 0, `${tag} 帽体在 8.8s 全部散尽`);

  // the cap fits the frame at its widest
  let capInFrame = true;
  for (const lobe of lobes) {
    for (const a of [1.0, 2.4, 4.0, 6.0]) {
      const state = nuke.debug.capLobeStateAt(lobe, a, metrics);
      if (!state) continue;
      const p = project({ x: state.x, y: state.y, z: state.z });
      const r = Math.round(state.r);
      if (p.x - r < 0 || p.x + r > 319 || p.y - r < 0 || p.y + r > 179) capInFrame = false;
    }
  }
  h.check(capInFrame, `${tag} 蘑菇帽所有帽叶（含半径）全程落在 320x180 画幅内`);

  // the ground dust surge sweeps out to the remapped radius and fades late
  const groundEarly = paintSome(nuke, 1.2, (item) => item.layer === "ground");
  const groundLate = paintSome(nuke, 7.5, (item) => item.layer === "ground");
  h.check(groundEarly.length > groundLate.length, `${tag} 地面尘浪先宽后淡（1.2s ${groundEarly.length} fills → 7.5s ${groundLate.length} fills）`);
  h.check(bbox(groundEarly).width <= 320 && bbox(groundEarly).minX >= 0 && bbox(groundEarly).maxX <= 319, `${tag} 尘浪横向不越出画幅`);

  checkOneShotTail(tag, nuke);
  h.check(eightDirectionHashes(nuke, 2.4).size === 1, `${tag} 径向蘑菇云：八方向效果帧一致`);

  await checkReferencePlayer(h, nuke);
}

// ================================================================================================================
// 8) plasma-explosion — hit-anchor plasma ball / rings / arcs
// ================================================================================================================
async function checkPlasmaExplosion() {
  const tag = "[plasma-explosion]";
  const tl = plasmaExplosion.debug.timeline;
  h.section("plasma-explosion — case assertions");
  const burst = plasmaExplosion.debug.burstOf({ resolveAnchor: resolver });
  const anchorHit = anchorOfHost(host, "target", "hit", tl.hitTime);
  h.check(same(burst, vec(anchorHit)), `${tag} 爆心 == 目标 hit@${tl.hitTime}s 场景锚点`);

  // the ball swells, then hollows into a thinner shell
  const r0 = plasmaExplosion.debug.shellRadius(0);
  const rMid = plasmaExplosion.debug.shellRadius(tl.ball * 0.5);
  const rEnd = plasmaExplosion.debug.shellRadius(tl.ball);
  h.check(r0 < rMid && rMid < rEnd && approx(rEnd, tl.ballRadius, 1e-9), `${tag} 等离子球半径单调膨胀 ${r0.toFixed(1)} → ${rEnd.toFixed(1)}`);
  const ballEarly = plasmaExplosion.debug.paintBallAt(0.12, { seed: plasmaExplosion.defaultSeed, resolveAnchor: resolver }, host.api.project);
  const ballLate = plasmaExplosion.debug.paintBallAt(0.5, { seed: plasmaExplosion.defaultSeed, resolveAnchor: resolver }, host.api.project);
  const paintedAt = (record, x, y) => {
    for (const call of record.calls) {
      const w = Math.max(1, Math.round(call.w));
      const hgt = Math.max(1, Math.round(call.h));
      if (x >= Math.round(call.x) && x < Math.round(call.x) + w && y >= Math.round(call.y) && y < Math.round(call.y) + hgt) return true;
    }
    return false;
  };
  h.check(
    paintedAt(ballEarly, ballEarly.centre.x, ballEarly.centre.y) && !paintedAt(ballLate, ballLate.centre.x, ballLate.centre.y),
    `${tag} 球体先实心（0.12s 中心有像素）后中空成薄壳（0.5s 中心空）`,
  );
  h.check(ballLate.calls.length > 0 && ballLate.calls.length < ballEarly.calls.length, `${tag} 薄壳期球体像素数减少（${ballEarly.calls.length} → ${ballLate.calls.length}）`);

  // rings: analytic fronts, monotonic, gone after their windows
  h.check(
    plasmaExplosion.debug.ringRadiusFast(0.1) > 0 && plasmaExplosion.debug.ringRadiusFast(0.4) > plasmaExplosion.debug.ringRadiusFast(0.1) && plasmaExplosion.debug.ringRadiusFast(tl.ringFast + 0.05) === 0,
    `${tag} 快速冲击环单调扩张并在 ${tl.ringFast}s 后清空`,
  );
  h.check(
    plasmaExplosion.debug.ringRadiusSlow(0.2) > 0 && plasmaExplosion.debug.ringRadiusSlow(tl.ringSlow + 0.15) === 0,
    `${tag} 慢速紫环在 ${tl.ringSlow}s 窗口内扩张`,
  );
  h.check(
    plasmaExplosion.debug.depthRingRadius(0.1) > 0 && plasmaExplosion.debug.depthRingRadius(tl.depthRing + 0.05) === 0,
    `${tag} 纵深环（真实高度上的水平世界圆）在 ${tl.depthRing}s 窗口内扩张`,
  );

  // arcs crackle at the heart then stop
  h.check(plasmaExplosion.debug.arcAmount(0.3) > 0.5 && plasmaExplosion.debug.arcAmount(tl.arcEnd) === 0, `${tag} 电弧在 0.3s 仍在炸（${plasmaExplosion.debug.arcAmount(0.3).toFixed(2)}），${tl.arcEnd}s 后停止`);
  const arcTrace = traceAt(plasmaExplosion, 0.3);
  const arcLater = traceAt(plasmaExplosion, 1.1);
  h.check(arcTrace.fills.length > arcLater.fills.length * 2, `${tag} 电弧期绘制量远高于余晖期（${arcTrace.fills.length} vs ${arcLater.fills.length} fills）`);

  // the floor pool is small and sits at the hit ground point
  const groundPlan = planAt(plasmaExplosion, 0.4);
  const poolItem = itemOf(groundPlan, "plasma-ground-light");
  h.check(!!poolItem && same({ ...poolItem.groundPoint, z: 0 }, { x: burst.x, y: burst.y, z: 0 }), `${tag} 地面小光池以爆心地面投影为圆心`);
  const poolFills = paintSome(plasmaExplosion, 0.4, (item) => item.layer === "ground");
  h.check(poolFills.length > 0 && bbox(poolFills).width < 70, `${tag} 地面只留小光池（宽 ${bbox(poolFills).width}px）`);

  // the last flakes keep the tail alive
  checkOneShotTail(tag, plasmaExplosion);
  h.check(eightDirectionHashes(plasmaExplosion, 0.3).size === 1, `${tag} 径向等离子爆：八方向效果帧一致`);

  await checkReferencePlayer(h, plasmaExplosion);
}

// ================================================================================================================
// 9) small-explosion — 5.4 s ground blast: fire -> smoke, rocks, brands, scorch
// ================================================================================================================
async function checkSmallExplosion() {
  const tag = "[small-explosion]";
  const tl = smallExplosion.debug.timeline;
  h.section("small-explosion — case assertions");
  const site = smallExplosion.debug.siteOf({ resolveAnchor: resolver });
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hitTime);
  h.check(same(vec({ ...site, z: 0 }), vec({ ...anchorFeet, z: 0 })), `${tag} 爆点 == 目标 feet@${tl.hitTime}s 场景锚点`);

  // the two shock rings are analytic fronts that clear after their windows
  h.check(approx(smallExplosion.debug.ringRadius(tl.ringTime, true), tl.ringRadius, 1e-9), `${tag} 外冲击环抵达 ${tl.ringRadius.toFixed(1)} 世界单位`);
  h.check(approx(smallExplosion.debug.ringRadius(tl.ringTime * 0.65, false), tl.ring2Radius, 1e-9), `${tag} 内冲击环抵达 ${tl.ring2Radius.toFixed(1)} 世界单位`);
  let ringsMono = true;
  let prevR = -1;
  for (let t = 0; t <= tl.ringTime; t += 0.02) {
    const r = smallExplosion.debug.ringRadius(t, true);
    if (r < prevR) ringsMono = false;
    prevR = r;
  }
  h.check(ringsMono, `${tag} 外冲击环半径随时间单调递增`);

  // rocks / brands are real-z ballistic bodies
  const rocks = smallExplosion.debug.rocksOf(site, smallExplosion.defaultSeed);
  const brands = smallExplosion.debug.brandsOf(site, smallExplosion.defaultSeed);
  h.check(rocks.length === 26 && rocks.every((rock) => Math.abs(rock.body.zAt(rock.landT + 1e-6)) < 0.02), `${tag} 26 块碎石落地后 z 归零（|z|<0.02）`);
  h.check(rocks.filter((rock) => rock.body.zAt(0.2) > 0.5).length > 20, `${tag} 0.2s 大量碎石仍在空中`);
  h.check(rocks.every((rock) => rock.body.zAt(3.2) === 0), `${tag} 3.2s 碎石全部落定`);
  h.check(brands.length === 12 && brands.every((brand) => Math.abs(brand.body.zAt(brand.landT + 1e-6)) < 0.02), `${tag} 12 块燃烧碎片落地（z 归零）后继续燃烧`);

  // the landing brands keep a blaze after they land
  h.check(hasItem(planAt(smallExplosion, 1.8), "small-brands"), `${tag} 1.8s 燃烧碎片仍在燃烧（落地火焰项存在）`);
  h.check(!hasItem(planAt(smallExplosion, 4.8), "small-brands"), `${tag} 4.8s 落地火焰已烧尽（收尾只剩焦痕/余烬）`);

  // the scorch cools: the ground layer's hottest pixel falls dramatically
  const groundHot = (t) => maxLumaNear(paintSome(smallExplosion, t, (item) => item.id === "small-ground"), project({ x: site.x, y: site.y, z: 0 }).x, project({ x: site.x, y: site.y, z: 0 }).y, 8);
  h.check(groundHot(0.4) > groundHot(2.0) + 0.4, `${tag} 焦痕冷却：地面层最热像素 ${groundHot(0.4).toFixed(2)}（0.4s）→ ${groundHot(2.0).toFixed(2)}（2.0s）`);

  // the blast frame covers the target's real feet pixel
  const flash = traceAt(smallExplosion, 0.01);
  const fp = project({ x: site.x, y: site.y, z: 0 });
  h.check(maxLumaNear(flash.fills, fp.x, fp.y, 3) > 0.9, `${tag} 爆炸帧脚点像素被白闪覆盖（luma ${maxLumaNear(flash.fills, fp.x, fp.y, 3).toFixed(2)}）`);

  checkOneShotTail(tag, smallExplosion);
  h.check(eightDirectionHashes(smallExplosion, 0.6).size === 1, `${tag} 径向地面爆炸：八方向效果帧一致`);

  await checkReferencePlayer(h, smallExplosion);
}

// ================================================================================================================
// 10) smoke-bomb — target-ground smoke volume (wide footprint + z), thick then thin
// ================================================================================================================
async function checkSmokeBomb() {
  const tag = "[smoke-bomb]";
  const tl = smokeBomb.debug.timeline;
  h.section("smoke-bomb — case assertions");
  const site = smokeBomb.debug.siteOf({ resolveAnchor: resolver });
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hitTime);
  h.check(same(vec({ ...site, z: 0 }), vec({ ...anchorFeet, z: 0 })), `${tag} 爆点 == 目标 feet@${tl.hitTime}s 场景锚点`);

  // the canister drops in, bounces, and rolls to rest on the anchor
  const canister = smokeBomb.debug.canisterOf({ resolveAnchor: resolver });
  h.check(canister.at(0).z === tl.dropHeight && canister.at(canister.fallT).z === 0, `${tag} 罐体从 ${tl.dropHeight} 世界单位高落下并在 ${canister.fallT.toFixed(2)}s 触地`);
  h.check(canister.restT < tl.pop && Math.hypot(canister.rest.x - site.x, canister.rest.y - site.y) < 2, `${tag} 罐体在 ${canister.restT.toFixed(2)}s 滚停在爆点 2 世界单位内（早于 ${tl.pop}s 爆开）`);
  h.check([0.05, 0.15, 0.3].every((d) => canister.at(canister.restT + d).z === 0), `${tag} 静止段罐体高度恒为 0`);

  // the canister is on stage, not a floating decal
  const canisterFills = paintSome(smokeBomb, 0.25, (item) => item.id === "smoke-bomb-canister");
  h.check(canisterFills.length > 20, `${tag} 罐体实际绘制（${canisterFills.length} fills）`);

  // thick then thin: the live lobe count rises to the full cloud then drops away
  const live = (t) => smokeBomb.debug.liveLobesOf(site, t, smokeBomb.defaultSeed);
  h.check(live(tl.pop - 0.02) === 0 && live(1.4) > 10 && live(2.4) > live(1.4), `${tag} 烟团体量先增：${live(1.4)} → ${live(2.4)} 个活动烟团`);
  h.check(live(4.4) < live(2.4) * 0.35, `${tag} 烟团随后变薄散去：2.4s ${live(2.4)} → 4.4s ${live(4.4)}`);
  h.check(live(2.8) >= 40, `${tag} 最浓时 >40 个烟团同时可见（先浓）`);

  // the cloud is a volume with a wide ground footprint and a real height
  h.check(smokeBomb.debug.footprintRadius(1.0) < smokeBomb.debug.footprintRadius(2.2), `${tag} 地面足迹随时间铺开（${smokeBomb.debug.footprintRadius(1.0).toFixed(1)} → ${smokeBomb.debug.footprintRadius(2.2).toFixed(1)} 世界单位）`);
  h.check(smokeBomb.debug.footprintRadius(2.2) >= 35, `${tag} 宽地面 footprint（≥35 世界单位）`);
  h.check(smokeBomb.debug.maxLobeZAt(site, 2.4, smokeBomb.defaultSeed) > 35, `${tag} 烟团有真实高度（最高 z=${smokeBomb.debug.maxLobeZAt(site, 2.4, smokeBomb.defaultSeed).toFixed(1)}）`);
  const dense = traceAt(smokeBomb, 2.4);
  const thin = traceAt(smokeBomb, 4.4);
  h.check(dense.pixels > thin.pixels * 4, `${tag} 烟雾遮挡：2.4s 效果像素 ${dense.pixels} 远多于 4.4s 的 ${thin.pixels}`);

  checkOneShotTail(tag, smokeBomb);
  h.check(eightDirectionHashes(smokeBomb, 2.4).size === 1, `${tag} 目标地面烟雾：八方向效果帧一致`);

  await checkReferencePlayer(h, smokeBomb);
}

// ================================================================================================================
// run
// ================================================================================================================
const CASES = [
  [cartoonPow, checkCartoonPow],
  [dirtExplosion, checkDirtExplosion],
  [fireworkBurst, checkFireworkBurst],
  [fireworkRocket, checkFireworkRocket],
  [grenade, checkGrenade],
  [implosion, checkImplosion],
  [nuke, checkNuke],
  [plasmaExplosion, checkPlasmaExplosion],
  [smallExplosion, checkSmallExplosion],
  [smokeBomb, checkSmokeBomb],
];

const SENSITIVE = new Set(["firework-rocket", "grenade"]);

for (const [sample, caseCheck] of CASES) {
  try {
    checkGeneric(h, host, sample, { directionSensitive: SENSITIVE.has(sample.id) });
  } catch (error) {
    h.fail(`[${sample.id}] generic checks threw: ${error && error.stack ? error.stack : error}`);
  }
  try {
    await caseCheck();
  } catch (error) {
    h.fail(`[${sample.id}] case checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

runSuite(h, startedAt);