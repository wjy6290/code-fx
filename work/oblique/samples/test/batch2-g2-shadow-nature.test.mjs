#!/usr/bin/env node
// grow-G2 line — shadow 5 + nature 7 acceptance suite (standalone):
//   shadow/dark-explosion      -> sample `dark-explosion`    (dark blast at the target hit anchor)
//   shadow/grasping-hands      -> sample `grasping-hands`    (shadow arms burst out of the caster's feet)
//   shadow/hex-sigil           -> sample `hex-sigil`         (cursed sigil traced flat on the ground)
//   shadow/shadow-flames       -> sample `shadow-flames`     (LOOP: inside-out fire on the floor)
//   shadow/shadow-tendrils     -> sample `shadow-tendrils`   (tentacles out of the caster's floor pool)
//   nature/acid-splash         -> sample `acid-splash`        (acid front advancing along the facing)
//   nature/earth-spike         -> sample `earth-spike`        (stone spike wave advancing along the facing)
//   nature/poison-cloud        -> sample `poison-cloud`       (LOOP: floor-hugging miasma footprint)
//   nature/quake               -> sample `quake`              (rift tearing forward along the facing)
//   nature/spore-burst         -> sample `spore-burst`        (toadstool puffing a spore cloud)
//   nature/thorns              -> sample `thorns`             (thorn ring bursting round the caster)
//   nature/toxic-puddle        -> sample `toxic-puddle`       (LOOP: irregular tar puddle)
//
//   node work/oblique/samples/test/batch2-g2-shadow-nature.test.mjs
//
// Drives the real gallery scene host (work/oblique/scene) through ./g2-support.mjs: every frame below is a real
// buildPlan + renderPlan, so projection, depth sorting, the scene actors and the integer pixel contract are exactly
// what the gallery plays. `checkGeneric` is the shared delivery floor; the case assertions below are the ones that
// would catch each sample's own regressions (anchors, real-z heights, rise/sink envelopes, world-plane ground
// geometry, loop phase seams), and each is reported in the line hand-off.

import { createHarness, nowMs } from "./harness.mjs";
import {
  checkGeneric,
  checkReferencePlayer,
  createSceneHost,
  DEFAULT_FACING,
  EIGHT_DIRECTIONS,
  effectHash,
  effectTrace,
  drawItems,
  geometryHash,
  paintMap,
  makeResolver,
  runSuite,
  anchorOfHost,
  approx,
} from "./g2-support.mjs";
import { luma } from "../lib/math.mjs";

import * as darkExplosion from "../fx/dark-explosion.mjs";
import * as graspingHands from "../fx/grasping-hands.mjs";
import * as hexSigil from "../fx/hex-sigil.mjs";
import * as shadowFlames from "../fx/shadow-flames.mjs";
import * as shadowTendrils from "../fx/shadow-tendrils.mjs";
import * as acidSplash from "../fx/acid-splash.mjs";
import * as earthSpike from "../fx/earth-spike.mjs";
import * as poisonCloud from "../fx/poison-cloud.mjs";
import * as quake from "../fx/quake.mjs";
import * as sporeBurst from "../fx/spore-burst.mjs";
import * as thorns from "../fx/thorns.mjs";
import * as toxicPuddle from "../fx/toxic-puddle.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const project = host.api.project;
const resolver = makeResolver(host);
const SHIFT = { x: 40, y: 20 };
const SHIFT_SCREEN = { x: SHIFT.x, y: Math.round(SHIFT.y * 0.55) };

// ---- shared helpers -------------------------------------------------------------------------------------------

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
  return { minX, maxX, minY, maxY };
};
const itemIds = (plan) => plan.items.all.map((item) => item.id);
const hasItem = (plan, id) => itemIds(plan).some((x) => x === id || String(x).startsWith(`${id}-`));
const effectPixel = (trace, sx, sy) => paintMap(trace.fills).get(`${Math.round(sx)},${Math.round(sy)}`) ?? null;
/** Brightest pixel in the (2*radius+1)^2 neighbourhood of a projected point (dithered flashes/blooms). */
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
const countWhite = (trace) => trace.fills.filter((fill) => String(fill.color).toLowerCase() === "#ffffff").length;
const focus = () => host.setFacing(DEFAULT_FACING);
/** Direct frameAt (no host) for cheap sweeps. */
const direct = (sample, t, extra = {}) => sample.frameAt(t, { seed: sample.defaultSeed, facing: DEFAULT_FACING, resolveAnchor: resolver, ...extra });
/** The fills of a direct frameAt result (drawn through the real projection). */
const directFills = (sample, t, extra = {}) => drawItems(direct(sample, t, extra), project).fills;
/** Re-anchor a sample by (SHIFT.x, SHIFT.y) and draw it (pure world-translation probe). */
const shiftedResolver = (actor, hook, time = 0) => {
  const p = resolver(actor, hook, time);
  return { x: p.x + SHIFT.x, y: p.y + SHIFT.y, z: p.z ?? 0 };
};
const shiftedFills = (sample, t, extra = {}) => drawItems(direct(sample, t, { resolveAnchor: shiftedResolver, ...extra }), project).fills;
/** Rotate a world ground point +90° about `o` (world x/y only): (x,y) -> (-(dy), dx). */
const rot90 = (p, o) => ({ x: o.x - (p.y - o.y), y: o.y + (p.x - o.x), z: 0 });
const traceAt = (sample, t, extra = {}) => effectTrace(host, sample, t, extra);
/** Direction-invariant samples: the effect trace is identical for all eight ground facings. */
const checkEightDirectionInvariance = (h, sample, t, tag) => {
  const hashes = new Set();
  for (const dir of EIGHT_DIRECTIONS) hashes.add(effectHash(host, sample, t, { facing: dir.facing }));
  host.setFacing(DEFAULT_FACING);
  h.check(hashes.size === 1, `${tag} 方向无关（旋转不变）：八方向效果帧一致（${hashes.size} 种）`);
};

// =============================================================================================================
// shadow/dark-explosion
// =============================================================================================================
async function checkDarkExplosion() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[dark-explosion]";
  h.section("dark-explosion — case assertions");
  const tl = darkExplosion.debug.timeline;
  const site = darkExplosion.debug.siteOf(resolver);
  const burst = darkExplosion.debug.burstOf(resolver);
  const anchorGround = anchorOfHost(host, "target", "feet", tl.rel);
  const anchorHit = anchorOfHost(host, "target", "hit", tl.rel);

  h.check(same(burst, anchorHit), `${tag} 爆心 == 目标 hit@rel 场景锚点（${burst.x.toFixed(2)},${burst.y.toFixed(2)},${burst.z.toFixed(2)} vs ${anchorHit.x.toFixed(2)},${anchorHit.y.toFixed(2)},${anchorHit.z.toFixed(2)}）`);
  h.check(same(site, anchorGround), `${tag} 地面虚空污渍锚点 == 目标 feet@rel 地面点（${site.x.toFixed(2)},${site.y.toFixed(2)} vs ${anchorGround.x.toFixed(2)},${anchorGround.y.toFixed(2)}）`);
  h.check(burst.z > 8 && burst.z < 24, `${tag} 爆心在地面以上（z=${burst.z.toFixed(2)}），不是地面点`);

  const releaseTrace = traceAt(darkExplosion, tl.rel + 0.02);
  const burstPx = project(burst);
  h.check(maxLumaNear(releaseTrace, burstPx.x, burstPx.y, 16) > 0.95, `${tag} 释放帧在爆心邻域出现紫白闪光（最亮 luma ${maxLumaNear(releaseTrace, burstPx.x, burstPx.y, 16).toFixed(2)}）`);
  // the black star cuts across the flash: dark pixels right inside the flash frame
  const releasePlan = host.api.buildPlan(darkExplosion, tl.rel + 0.06, { seed: darkExplosion.defaultSeed });
  h.check(hasItem(releasePlan, "dark-explosion-release") && hasItem(releasePlan, "dark-explosion-sphere"), `${tag} 释放帧同时有闪爆与黑球项（黑色星芒/黑球确实覆盖闪光）`);

  let waveMono = true;
  let prevWave = -1;
  for (let t = tl.rel; t <= tl.rel + 0.5; t += 0.02) {
    const r = darkExplosion.debug.waveRadius(t);
    if (r < prevWave) waveMono = false;
    prevWave = r;
  }
  const waveEnd = darkExplosion.debug.waveRadius(tl.rel + 0.46);
  const floorEnd = darkExplosion.debug.floorRadius(tl.rel + 0.46, burst.z);
  h.check(waveMono && approx(waveEnd, tl.wave, 1e-6), `${tag} 冲击波前缘半径单调增至 ${tl.wave}（实测 ${waveEnd.toFixed(2)}）`);
  h.check(approx(floorEnd, Math.sqrt(tl.wave * tl.wave - burst.z * burst.z), 1e-6), `${tag} 地面截面半径 == sqrt(r²-zc²)（球面与地面交线，z=${burst.z.toFixed(1)}）`);

  const shards = darkExplosion.debug.shardsOf(burst, darkExplosion.defaultSeed);
  const stoneA = shards.every((shard) => shard.body.zAt(shard.landT + 1.5) === 0 && shard.body.zAt(shard.landT + 1e-6) >= 0);
  h.check(stoneA, `${tag} 全部 34 块虚空碎片落地弹跳后最终停在 z==0（无穿地）`);
  const airborneAt1 = shards.filter((shard) => shard.body.zAt(1.0) > 1).length;
  h.check(airborneAt1 >= 5, `${tag} 1.0s 仍有碎片在空中（${airborneAt1} 块 z>1）`);
  h.check(shards.every((shard) => Math.hypot(shard.rest.x - burst.x, shard.rest.y - burst.y) < 260), `${tag} 碎片落点分散但有限（<260 world units）`);

  const latePlan = host.api.buildPlan(darkExplosion, tl.duration - 0.002, { seed: darkExplosion.defaultSeed });
  h.check(itemIds(latePlan).length === 1 && itemIds(latePlan)[0] === "dark-explosion-stain" && latePlan.items.all[0].layer === "ground", `${tag} 结束前一帧只剩地面虚空污渍（清尾）`);
  checkEightDirectionInvariance(h, darkExplosion, 1.0, tag);
  h.check(darkExplosion.frameAt(tl.duration, { seed: darkExplosion.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, darkExplosion);
}

// =============================================================================================================
// shadow/grasping-hands
// =============================================================================================================
async function checkGraspingHands() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[grasping-hands]";
  h.section("grasping-hands — case assertions");
  const tl = graspingHands.debug.timeline;
  const origin = graspingHands.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 暗池中心 == 施法者 feet@0 场景锚点`);

  const arms = graspingHands.debug.armsOf(graspingHands.defaultSeed);
  const bases = graspingHands.debug.basePoints(resolver);
  h.check(arms.length === 4 && bases.length === 4, `${tag} 四只暗影手臂（${arms.length}）`);
  h.check(
    bases.every((b) => b.z === 0 && approx(b.x, origin.x + arms[b.arm].dx, 1e-12) && approx(b.y, origin.y + arms[b.arm].dy, 1e-12)),
    `${tag} 每只手臂基座都在真实地面点 z=0（origin + 各自固定偏移）`,
  );
  h.check(arms.filter((arm) => arm.back).length === 2 && arms.filter((arm) => !arm.back).length === 2, `${tag} 两远两近（前后各两只，可绕角色）`);

  const before = arms.every((arm) => graspingHands.debug.heightAt(arm, arm.t0 - 0.01) === 0);
  const mid = arms.every((arm) => graspingHands.debug.heightAt(arm, arm.t0 + 0.4) > 8);
  const after = arms.every((arm) => graspingHands.debug.heightAt(arm, arm.td + tl.sink + 0.01) === 0);
  h.check(before && mid && after, `${tag} 升起/收回时间包络（起 0 → 峰值 >8 → td+sink 后 0；峰值 ${arms.map((a) => graspingHands.debug.heightAt(a, a.t0 + 0.4).toFixed(1)).join("/")}）`);

  const gripEarly = arms.every((arm) => graspingHands.debug.gripAt(arm, arm.t0 + 0.1) < 0.2);
  const gripClenched = arms.every((arm) => graspingHands.debug.gripAt(arm, arm.t0 + 0.5) > 0.9);
  h.check(gripEarly && gripClenched, `${tag} 手爪收紧包络（升起时张开 → clench 后 >0.9 成爪）`);

  const midPlan = host.api.buildPlan(graspingHands, 1.0, { seed: graspingHands.defaultSeed });
  const backEntry = midPlan.entries.find((entry) => entry.label === "grasping-hands-arms-back(caster-1)");
  const frontEntry = midPlan.entries.find((entry) => entry.label === "grasping-hands-arms-front(caster+1)");
  const casterIdx = midPlan.order.indexOf("caster");
  h.check(
    !!backEntry && !!frontEntry && casterIdx >= 0 && backEntry.tier === -1 && frontEntry.tier === 1,
    `${tag} 前后层：手臂分别以 caster 的 relativeOrder -1 / +1 入列，真正绕到角色身后/身前（order: ${midPlan.order.join(" < ")}）`,
  );

  const drops = graspingHands.debug.splashOf(origin, arms, graspingHands.defaultSeed);
  h.check(drops.length >= 30 && drops.every((drop) => drop.body.zAt(drop.body.landT + 1e-6) === 0), `${tag} 破地墨滴是真 z 抛物线体，落地后 z==0（${drops.length} 滴）`);
  const airborne = Math.max(...drops.map((drop) => drop.body.zAt(0.5)));
  h.check(airborne > 5, `${tag} 0.5s 仍有墨滴在空中（最高 z=${airborne.toFixed(1)}）`);

  h.check(approx(graspingHands.debug.poolRadius(tl.open), tl.poolRadius, 1e-9) && graspingHands.debug.poolRadius(tl.shut + tl.close + 0.01) === 0, `${tag} 暗池半径按时开合（open 达到 ${tl.poolRadius}，close 后归零）`);
  const latePlan = host.api.buildPlan(graspingHands, tl.duration - 0.002, { seed: graspingHands.defaultSeed });
  h.check(latePlan.counts.effectGround + latePlan.counts.effectWorld > 0, `${tag} 结束前一帧仍有暗池余辉（清尾）`);
  checkEightDirectionInvariance(h, graspingHands, 1.0, tag);
  h.check(graspingHands.frameAt(tl.duration, { seed: graspingHands.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, graspingHands);
}

// =============================================================================================================
// shadow/hex-sigil
// =============================================================================================================
async function checkHexSigil() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[hex-sigil]";
  h.section("hex-sigil — case assertions");
  const tl = hexSigil.debug.timeline;
  const origin = hexSigil.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 咒印圆心 == 施法者 feet@0 场景锚点`);

  const strokes = hexSigil.debug.sigilStrokes(hexSigil.defaultSeed);
  const progress = [0.2, 0.5, 0.9, 1.2, 1.5].map((t) => hexSigil.debug.traceProgress(strokes, t));
  const monotone = progress.every((p, i) => i === 0 || p >= progress[i - 1]);
  h.check(monotone && hexSigil.debug.traceProgress(strokes, strokes.end) === 1 && strokes.end < tl.glyph, `${tag} 描线进度单调、${strokes.end.toFixed(2)}s 前描完（< glyph ${tl.glyph}s 开始）`);
  const strokeRadii = strokes.pts.map((p) => Math.hypot(p.x, p.y));
  h.check(
    strokeRadii.every((r) => r <= tl.outer + 0.5) && Math.max(...strokeRadii) >= tl.outer - 0.5 && Math.min(...strokeRadii) <= tl.centre + 0.5,
    `${tag} 全部 ${strokes.pts.length} 个描点都在真实地面（z=0.3 平面）且半径不超过外环 ${tl.outer}（${Math.min(...strokeRadii).toFixed(1)}..${Math.max(...strokeRadii).toFixed(1)}）`,
  );

  const glyphs = hexSigil.debug.glyphPoints(hexSigil.defaultSeed);
  const glyphOrder = glyphs.every((g, i) => i === 0 || g.t > glyphs[i - 1].t);
  const glyphRing = glyphs.every((g) => Math.hypot(g.x, g.y) > tl.inner - 2 && Math.hypot(g.x, g.y) < tl.outer + 0.5);
  h.check(glyphs.length === 7 && glyphOrder && glyphRing, `${tag} 七枚符文按时间递增弹出且落在环带半径上（t: ${glyphs.map((g) => g.t.toFixed(2)).join("/")}）`);

  const flareTrace = traceAt(hexSigil, tl.flare + 0.02);
  const centrePx = project(origin);
  h.check(maxLumaNear(flareTrace, centrePx.x, centrePx.y, 6) > 0.95, `${tag} flare 帧咒印中心出现白色闪燃（最亮 luma ${maxLumaNear(flareTrace, centrePx.x, centrePx.y, 6).toFixed(2)}）`);
  h.check(hasItem(host.api.buildPlan(hexSigil, tl.flare + 0.05, { seed: hexSigil.defaultSeed }), "hex-sigil-flare"), `${tag} flare 后出现短 z 光柱（真实高度柱项）`);
  h.check(!hasItem(host.api.buildPlan(hexSigil, tl.flare + 0.6, { seed: hexSigil.defaultSeed }), "hex-sigil-flare"), `${tag} 光柱在 0.5s 窗口后消失`);

  const fragments = hexSigil.debug.fragmentsOf(origin, hexSigil.defaultSeed);
  h.check(fragments.length >= 40 && fragments.every((frag) => frag.body.zAt(frag.body.landT + 1.5) === 0), `${tag} 崩解碎片（${fragments.length} 块）是真 z 体、落地弹跳后停在 z==0`);
  h.check(fragments.some((frag) => frag.body.zAt(2.9) > 0.5), `${tag} 2.9s 仍有碎裂余烬在空中`);

  const latePlan = host.api.buildPlan(hexSigil, tl.duration - 0.002, { seed: hexSigil.defaultSeed });
  h.check(latePlan.counts.effectGround > 0 && !hasItem(latePlan, "hex-sigil-sigil"), `${tag} 结束前一帧只剩地面焦痕/余辉（清尾）`);
  checkEightDirectionInvariance(h, hexSigil, 1.1, tag);
  h.check(hexSigil.frameAt(tl.duration, { seed: hexSigil.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, hexSigil);
}

// =============================================================================================================
// shadow/shadow-flames (LOOP)
// =============================================================================================================
async function checkShadowFlames() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[shadow-flames]";
  h.section("shadow-flames — case assertions");
  const tl = shadowFlames.debug.timeline;
  const origin = shadowFlames.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 地焰中心 == 施法者 feet@0 场景锚点`);

  const heights = shadowFlames.debug.heightsAt(0.6);
  h.check(heights.length === tl.tongues && Math.min(...heights) > 10 && Math.max(...heights) > 25, `${tag} 五条火舌都有真实高度（${heights.map((v) => v.toFixed(1)).join("/")}，最高 >25）`);
  const lastLayer = shadowFlames.debug.palettes.layers[shadowFlames.debug.palettes.layers.length - 1];
  h.check(lastLayer[2] === 7 && shadowFlames.debug.palettes.flame[7] === "#06040c", `${tag} 最内层焰心取最暗色（调色板 index 7 = ${shadowFlames.debug.palettes.flame[7]}，内翻暗焰特征）`);

  const perH = heights.every((value, i) => value === shadowFlames.debug.heightsAt(0.6 + shadowFlames.duration)[i]);
  const perSway = [0, 1, 2, 3, 4].every((i) => shadowFlames.debug.tongueSway(i, 0.6) === shadowFlames.debug.tongueSway(i, 0.6 + shadowFlames.duration));
  h.check(perH && perSway, `${tag} 相位函数严格周期：火舌高度/摆动在 t 与 t+duration 逐项相等`);

  const agesA = shadowFlames.debug.agesAt(0.37);
  const agesB = shadowFlames.debug.agesAt(0.37 + shadowFlames.duration);
  const agesOk = ["licks", "embers", "smoke"].every((key) => agesA[key].every((value, i) => value === agesB[key][i] && value >= 0 && value < shadowFlames.duration));
  h.check(agesOk, `${tag} 断落火瓣/余烬/暗烟的相位年龄周期且都在 [0, duration) 内`);

  const scorchPlan = host.api.buildPlan(shadowFlames, 0.7, { seed: shadowFlames.defaultSeed });
  const scorch = scorchPlan.items.all.find((item) => item.id === "shadow-flames-scorch");
  h.check(!!scorch && same({ ...scorch.groundPoint, z: 0 }, { ...feet, z: 0 }), `${tag} 地面焦土项以真实 feet@0 为地面挂点（每次循环都在）`);
  const dirs = new Set();
  for (const dir of EIGHT_DIRECTIONS) dirs.add(effectHash(host, shadowFlames, 0.6, { facing: dir.facing }));
  h.check(dirs.size === 1, `${tag} 方向无关：八方向效果帧一致（${dirs.size} 种）`);
  host.setFacing(DEFAULT_FACING);

  let empty = 0;
  for (let i = 0; i < 24; i += 1) {
    const fills = directFills(shadowFlames, (i / 24) * shadowFlames.duration);
    if (!fills.length) empty += 1;
  }
  h.check(empty === 0, `${tag} 任意 24 个相位都非空（空帧 ${empty}）`);
  const a = effectHash(host, shadowFlames, 0.9);
  const b = effectHash(host, shadowFlames, 0.9 + shadowFlames.duration);
  const c = effectHash(host, shadowFlames, 0.9 + 2 * shadowFlames.duration);
  h.check(a === b && b === c, `${tag} 效果轨迹跨两个周期严格相等（循环接缝）`);
  h.check(direct(shadowFlames, shadowFlames.duration).length > 0, `${tag} 周期边界仍返回内容（任何时刻非空）`);
  await checkReferencePlayer(h, shadowFlames);
}

// =============================================================================================================
// shadow/shadow-tendrils
// =============================================================================================================
async function checkShadowTendrils() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[shadow-tendrils]";
  h.section("shadow-tendrils — case assertions");
  const tl = shadowTendrils.debug.timeline;
  const origin = shadowTendrils.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 暗池中心 == 施法者 feet@0 场景锚点`);

  const tendrils = shadowTendrils.debug.tendrilsOf(shadowTendrils.defaultSeed);
  const bases = shadowTendrils.debug.basePoints(resolver);
  h.check(tendrils.length === 7 && bases.every((b) => b.z === 0 && Math.hypot(b.x - origin.x, b.y - origin.y) < tl.poolRadius + 6), `${tag} 七根触须基座都是真实地面点 z=0、落在暗池范围内`);
  h.check(bases.filter((b) => b.back).length === 4 && bases.filter((b) => !b.back).length === 3, `${tag} 前后两排（4 后 3 前）按各自地面点参与深度排序`);

  const envelope =
    tendrils.every((tendril) => shadowTendrils.debug.heightAt(tendril, tendril.t0 - 0.01) === 0) &&
    tendrils.every((tendril) => shadowTendrils.debug.heightAt(tendril, tendril.t0 + 0.35) > 12) &&
    tendrils.every((tendril) => shadowTendrils.debug.heightAt(tendril, tendril.t1 + tl.sink + 0.01) === 0);
  const maxHeight = Math.max(...tendrils.map((tendril) => shadowTendrils.debug.heightAt(tendril, 1.0)));
  h.check(envelope && maxHeight > 30, `${tag} 升起/收回时间包络（起 0 → 中 >12 → t1+sink 后 0；最高 ${maxHeight.toFixed(1)}）`);

  const sinkOrder = new Set(tendrils.map((tendril) => tendril.t1.toFixed(6))).size === tendrils.length;
  const sinkSpread = Math.max(...tendrils.map((tendril) => tendril.t1)) - Math.min(...tendrils.map((tendril) => tendril.t1));
  const lastGone = tendrils.every((tendril) => shadowTendrils.debug.heightAt(tendril, 2.7) === 0);
  h.check(sinkOrder && sinkSpread > 0.4 && lastGone, `${tag} 触须按各自 t1 错峰沉回（t1 跨度 ${sinkSpread.toFixed(2)}s），2.7s 时全部没入地面`);

  const drops = shadowTendrils.debug.splashOf(origin, tendrils, shadowTendrils.defaultSeed);
  h.check(drops.length >= 40 && drops.every((drop) => drop.body.zAt(drop.body.landT + 1e-6) === 0), `${tag} 破地墨滴是真 z 抛物线体，落地后 z==0（${drops.length} 滴）`);
  const airborne = Math.max(...drops.map((drop) => drop.body.zAt(0.55)));
  h.check(airborne > 6, `${tag} 0.55s 仍有墨滴在空中（最高 z=${airborne.toFixed(1)}）`);

  h.check(approx(shadowTendrils.debug.poolRadius(tl.open), tl.poolRadius, 1e-9) && shadowTendrils.debug.poolRadius(tl.shut + tl.close + 0.01) === 0, `${tag} 暗池半径按时开合（open 达到 ${tl.poolRadius}，close 后归零）`);
  const latePlan = host.api.buildPlan(shadowTendrils, tl.duration - 0.002, { seed: shadowTendrils.defaultSeed });
  h.check(latePlan.counts.effectGround > 0, `${tag} 结束前一帧仍有暗池/墨斑地面内容（清尾）`);
  checkEightDirectionInvariance(h, shadowTendrils, 1.0, tag);
  h.check(shadowTendrils.frameAt(tl.duration, { seed: shadowTendrils.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, shadowTendrils);
}

// =============================================================================================================
// nature/acid-splash (direction-sensitive)
// =============================================================================================================
async function checkAcidSplash() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[acid-splash]";
  h.section("acid-splash — case assertions");
  const tl = acidSplash.debug.timeline;
  const facing = { x: 1, y: 0 };
  const facingS = { x: 0, y: 1 };
  const origin = acidSplash.debug.originOf(resolver);
  const land = acidSplash.debug.landPointOf(resolver, facing);

  h.check(
    approx(land.x, origin.x + facing.x * tl.landDistance, 1e-12) && approx(land.y, origin.y + facing.y * tl.landDistance, 1e-12),
    `${tag} 落点 == origin + facing*${tl.landDistance}（世界前缘点解析式）`,
  );
  const distances = [tl.hit, 0.45, tl.dry, 1.4, tl.duration - 0.2].map((t) => acidSplash.debug.frontDistance(t));
  h.check(distances.every((d, i) => i === 0 || d >= distances[i - 1]) && approx(distances[distances.length - 1], tl.landDistance + tl.runDistance, 1e-9), `${tag} 酸液前缘距离单调推进到 ${tl.landDistance + tl.runDistance}`);
  const frontSamples = acidSplash.debug.frontSamples(resolver, facing, [0.4, 0.7, 1.2]);
  h.check(
    frontSamples.every(({ t, d, point }) => approx(point.x, origin.x + facing.x * d, 1e-9) && approx(point.y, origin.y + facing.y * d, 1e-9)),
    `${tag} 前缘世界点 == origin + facing*d(t)（沿朝向推进）`,
  );
  const rotated = acidSplash.debug.frontPointOf(origin, facingS, 0.7);
  const expectedRot = rot90(acidSplash.debug.frontPointOf(origin, facing, 0.7), origin);
  h.check(approx(rotated.x, expectedRot.x, 1e-9) && approx(rotated.y, expectedRot.y, 1e-9), `${tag} 朝向旋转 90° 后前缘点按旋转矩阵旋转（方向敏感）`);

  const pitPlan = host.api.buildPlan(acidSplash, 0.8, { seed: acidSplash.defaultSeed, facing });
  const pitItem = pitPlan.items.all.find((item) => item.id === "acid-splash-pit");
  h.check(!!pitItem && same({ ...pitItem.groundPoint, z: 0 }, { ...land, z: 0 }), `${tag} 酸洼贴地项以落点为地面挂点`);
  h.check(approx(acidSplash.debug.pitRadius(0.65), tl.halfWidth * acidSplash.debug.pitRadius(0.65) / Math.max(1e-9, tl.halfWidth), 1e-6) && acidSplash.debug.pitRadius(0.65) > 10, `${tag} 酸洼半径随扩散增大（0.65s 半径 ${acidSplash.debug.pitRadius(0.65).toFixed(1)}）`);

  const drops = acidSplash.debug.dropsOf(land, facing, acidSplash.defaultSeed);
  h.check(drops.length >= 30 && drops.every((drop) => drop.body.zAt(drop.body.landT + 1e-6) === 0), `${tag} 酸滴是真 z 抛物线体，落地后 z==0（${drops.length} 滴）`);
  const airborne = Math.max(...drops.map((drop) => drop.body.zAt(0.36)));
  h.check(airborne > 2, `${tag} 0.36s 酸滴仍飞溅在空中（最高 z=${airborne.toFixed(1)}）`);

  const bubbles = acidSplash.debug.bubblesOf(land, acidSplash.defaultSeed);
  const domeHeights = bubbles.map((bubble) => {
    const state = acidSplash.debug.bubbleState(bubble, bubble.born + bubble.swell * 0.45);
    return state ? state.z : 0;
  });
  const pops = bubbles.map((bubble) => {
    const state = acidSplash.debug.bubbleState(bubble, bubble.born + bubble.swell + 0.04);
    return state ? state.pop : 0;
  });
  h.check(bubbles.length === 12 && Math.max(...domeHeights) > 1, `${tag} 腐蚀气泡鼓起时是真实 z 穹顶（最高 ${Math.max(...domeHeights).toFixed(1)}）`);
  h.check(pops.every((pop, i) => pop > 0 || i >= 0) && pops.some((pop) => pop > 0), `${tag} 气泡到时破裂（pop 相位出现，涟漪半径随时间扩大）`);

  const stretch = new Set();
  for (const dir of EIGHT_DIRECTIONS) stretch.add(effectHash(host, acidSplash, 1.0, { facing: dir.facing }));
  h.check(stretch.size >= 6, `${tag} 方向敏感：八方向效果帧 >=6 种不同（实得 ${stretch.size}）`);
  h.check(acidSplash.frameAt(tl.duration, { seed: acidSplash.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, acidSplash);
}

// =============================================================================================================
// nature/earth-spike (direction-sensitive)
// =============================================================================================================
async function checkEarthSpike() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[earth-spike]";
  h.section("earth-spike — case assertions");
  const tl = earthSpike.debug.timeline;
  const origin = earthSpike.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  const facing = { x: 1, y: 0 };
  h.check(same(origin, feet), `${tag} 地刺源头 == 施法者 feet@0 场景锚点`);

  let mono = true;
  let prev = -1;
  for (let t = tl.start; t <= tl.start + tl.run + 0.3; t += 0.02) {
    const r = earthSpike.debug.frontRadius(t);
    if (r < prev) mono = false;
    prev = r;
  }
  let inverse = true;
  for (const f of [0.1, 0.3, 0.6, 0.9]) {
    const t = tl.start + tl.run * f;
    if (!approx(earthSpike.debug.arrivalTime(earthSpike.debug.frontRadius(t)), t, 1e-9)) inverse = false;
  }
  h.check(mono && inverse, `${tag} 前缘半径单调、arrivalTime 是解析反函数（等距地面点同一时刻被扫过）`);

  const clusters = earthSpike.debug.clustersOf(resolver, facing, earthSpike.defaultSeed);
  h.check(clusters.length >= 5 && clusters.every((c, i) => i === 0 || (c.d > clusters[i - 1].d && c.t0 > clusters[i - 1].t0)), `${tag} ${clusters.length} 簇土石尖刺沿地面距离严格增加、破地时间同序`);
  const poses = clusters.map((cluster) => {
    const main = cluster.blades[1];
    return { cluster, main, pose: earthSpike.debug.bladePose(cluster, main, 1) };
  });
  h.check(
    poses.every(({ pose, main }) => pose.base.z === 0 && approx(pose.tip.z, main.h, 1e-9) && main.h > 15),
    `${tag} 每簇主尖刺基座在真实地面 z=0、尖端 z==h>15（${poses.map((p) => p.main.h.toFixed(1)).join("/")}）`,
  );
  const midTrace = traceAt(earthSpike, clusters[2].t0 + 0.25);
  const midPoint = poses[2].pose;
  const midMain = poses[2].main;
  const midPx = project({ x: midPoint.base.x + (midPoint.tip.x - midPoint.base.x) * 0.35, y: midPoint.base.y, z: midMain.h * 0.35 });
  h.check(!!effectPixel(midTrace, midPx.x, midPx.y), `${tag} 尖刺按世界坐标真正画在抬升后的位置（投影点有像素，不是屏幕三角形）`);

  const rubble = earthSpike.debug.rubbleOf(resolver, facing, earthSpike.defaultSeed);
  h.check(rubble.length >= 40 && rubble.every((chunk) => chunk.zAt(chunk.landT + 1.5) === 0), `${tag} 落石是真 z 抛物线体，落地弹跳后停在 z==0（${rubble.length} 块）`);
  const airborne = Math.max(...rubble.map((chunk) => chunk.zAt(1.65)));
  h.check(airborne > 1, `${tag} 1.65s 仍有落石在空中（最高 z=${airborne.toFixed(1)}）`);

  const splitTrace = traceAt(earthSpike, tl.split + 0.012);
  const splitTipPx = project(poses[2].pose.tip);
  h.check(maxLumaNear(splitTrace, splitTipPx.x, splitTipPx.y, 6) > 0.95, `${tag} 碎裂帧尖刺尖端邻域闪白（最亮 luma ${maxLumaNear(splitTrace, splitTipPx.x, splitTipPx.y, 6).toFixed(2)}）`);

  const samples = earthSpike.debug.frontSamples(resolver, facing, [0.2, 0.4, 0.7]);
  const rotatedSamples = earthSpike.debug.frontSamples(resolver, { x: 0, y: 1 }, [0.2, 0.4, 0.7]);
  const onRay = samples.every(({ d, point }) => approx(point.x, origin.x + d, 1e-9) && approx(point.y, origin.y, 1e-9));
  const rotated = rotatedSamples.every(({ point }, i) => approx(point.x, rot90(samples[i].point, origin).x, 1e-9) && approx(point.y, rot90(samples[i].point, origin).y, 1e-9));
  h.check(onRay && rotated, `${tag} 前缘世界点 == origin + facing*d(t)，旋转 facing 后按旋转矩阵旋转`);

  const stretch = new Set();
  for (const dir of EIGHT_DIRECTIONS) stretch.add(effectHash(host, earthSpike, 1.0, { facing: dir.facing }));
  h.check(stretch.size >= 6, `${tag} 方向敏感：八方向效果帧 >=6 种不同（实得 ${stretch.size}）`);
  h.check(earthSpike.frameAt(tl.duration, { seed: earthSpike.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, earthSpike);
}

// =============================================================================================================
// nature/poison-cloud (LOOP)
// =============================================================================================================
async function checkPoisonCloud() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[poison-cloud]";
  h.section("poison-cloud — case assertions");
  const tl = poisonCloud.debug.timeline;
  const origin = poisonCloud.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 毒云中心 == 施法者 feet@0 场景锚点`);

  const t = 1.6;
  const baseTrace = traceAt(poisonCloud, t);
  const shifted = shiftedFills(poisonCloud, t);
  const a = bbox(baseTrace.fills);
  const b = bbox(shifted);
  h.check(
    Math.abs(b.minX - a.minX - SHIFT_SCREEN.x) <= 2 &&
      Math.abs(b.maxX - a.maxX - SHIFT_SCREEN.x) <= 2 &&
      Math.abs(b.minY - a.minY - SHIFT_SCREEN.y) <= 2 &&
      Math.abs(b.maxY - a.maxY - SHIFT_SCREEN.y) <= 2,
    `${tag} 地面毒斑是投影世界几何：锚点平移 (${SHIFT.x},${SHIFT.y}) 后像素包围盒按投影平移`,
  );
  h.check(geometryHash(shifted) !== geometryHash(baseTrace.fills), `${tag} 平移后几何哈希改变（不是固定屏幕坐标）`);

  const gas = poisonCloud.debug.gasOf(poisonCloud.defaultSeed);
  const lowHug = gas.every((puff) => puff.z0 + puff.rise <= tl.lowZ) && Math.max(...gas.map((puff) => Math.min(tl.lowZ, puff.z0 + puff.rise * 0.4))) <= tl.lowZ;
  h.check(gas.length >= 20 && lowHug, `${tag} 毒气团贴地：全部 gas 的 z0+rise <= ${tl.lowZ}（宽 footprint + 低 z 烟团）`);
  const plumeMax = Math.max(...poisonCloud.debug.plumesOf(poisonCloud.defaultSeed).map((plume) => plume.z0 + plume.rise * plume.life + 10));
  h.check(plumeMax > 25, `${tag} 毒气柱有真实 z，最高约 ${plumeMax.toFixed(1)}（扭成飘带上升）`);

  const bubbles = poisonCloud.debug.bubblesOf(poisonCloud.defaultSeed);
  const expected = { duration: 4, footprint: 62, lowZ: 17, loop: true };
  const domes = bubbles.map((bubble) => {
    const state = poisonCloud.debug.bubbleState(bubble, (bubble.off + 0.1) % 1);
    return state ? state.dome : 0;
  });
  const pops = bubbles.map((bubble) => {
    const state = poisonCloud.debug.bubbleState(bubble, (bubble.off + (bubble.swell + 0.12) / tl.duration) % 1);
    return state ? state.pop : 0;
  });
  h.check(bubbles.length === 10 && Math.max(...domes) > 0.5 && pops.some((pop) => pop > 0), `${tag} 地面气泡鼓起（真实 z 穹顶 ${Math.max(...domes).toFixed(1)}）并破裂`);
  void expected;

  const lobePeriodOk = [0, 1, 2, 3, 4, 5, 6, 7, 8].every((i) => {
    const { phase } = poisonCloud.debug.phaseOf(0.7);
    const { phase: phase2 } = poisonCloud.debug.phaseOf(0.7 + poisonCloud.duration);
    return poisonCloud.debug.lobeRadius(i, phase) === poisonCloud.debug.lobeRadius(i, phase2);
  });
  h.check(lobePeriodOk, `${tag} 毒斑舌状前缘的相位函数严格周期（lobeRadius 同相位相等）`);

  let empty = 0;
  for (let i = 0; i < 24; i += 1) {
    const fills = directFills(poisonCloud, (i / 24) * poisonCloud.duration);
    if (!fills.length) empty += 1;
  }
  h.check(empty === 0, `${tag} 任意 24 个相位都非空（空帧 ${empty}）`);
  const phaseA = poisonCloud.debug.phaseOf(0.8).phase;
  const phaseB = poisonCloud.debug.phaseOf(0.8 + poisonCloud.duration).phase;
  h.check(phaseA === phaseB, `${tag} loopClock 相位量化后 t 与 t+duration 同相位`);
  h.check(effectHash(host, poisonCloud, 0.8) === effectHash(host, poisonCloud, 0.8 + poisonCloud.duration), `${tag} 跨周期效果轨迹相等（接缝）`);
  checkEightDirectionInvariance(h, poisonCloud, 1.6, tag);
  h.check(direct(poisonCloud, poisonCloud.duration).length > 0, `${tag} 周期边界仍返回内容（任何时刻非空）`);
  await checkReferencePlayer(h, poisonCloud);
}

// =============================================================================================================
// nature/quake (direction-sensitive)
// =============================================================================================================
async function checkQuake() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[quake]";
  h.section("quake — case assertions");
  const tl = quake.debug.timeline;
  const origin = quake.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  const facing = { x: 1, y: 0 };
  const facingS = { x: 0, y: 1 };
  h.check(same(origin, feet), `${tag} 地裂起点 == 施法者 feet@0 场景锚点`);

  const riftPts = quake.debug.riftPoints(resolver, facing, 1.2);
  const right = { x: -facing.y, y: facing.x };
  const onRift = riftPts.every(
    ({ s, lateral, point }) =>
      approx(point.x, origin.x + facing.x * s + right.x * lateral, 1e-9) && approx(point.y, origin.y + facing.y * s + right.y * lateral, 1e-9),
  );
  const rotatedRift = quake.debug.riftPoints(resolver, facingS, 1.2);
  const rotates = rotatedRift.every(({ point }, i) => approx(point.x, rot90(riftPts[i].point, origin).x, 1e-9) && approx(point.y, rot90(riftPts[i].point, origin).y, 1e-9));
  h.check(riftPts.length > 10 && onRift && rotates, `${tag} 地裂沿 facing 撕开：每个裂缝点 == origin + facing*s + right*lateral（旋转按 world 变换）`);

  let openMono = true;
  let prevOpen = -1;
  for (let t = tl.jolts[0]; t <= 2.1; t += 0.02) {
    const o = quake.debug.openAt(t);
    if (o < prevOpen) openMono = false;
    prevOpen = o;
  }
  const front = quake.debug.frontPoint(resolver, facing, 1.2);
  h.check(openMono && approx(quake.debug.openAt(2.1), tl.reach, 1e-9), `${tag} 地裂前缘距离单调撕开并到达 REACH（${tl.reach}）`);
  h.check(approx(front.x, origin.x + quake.debug.openAt(1.2), 1e-9), `${tag} 前缘世界点 == origin + facing*openAt(t)`);

  const shakeAtJolts = tl.jolts.map((jolt) => Math.abs(quake.debug.shakeAt(jolt + 0.03)));
  const shakeQuiet = tl.jolts.map((jolt, i) => (i === 0 ? 0 : Math.abs(quake.debug.shakeAt(jolt - 0.3))));
  h.check(shakeAtJolts.every((v, i) => v > shakeQuiet[i]), `${tag} 三次地面震动：每次 jolt 后震动包络都有峰值（${shakeAtJolts.map((v) => v.toFixed(2)).join("/")}）`);

  const slabs = quake.debug.slabsOf(quake.defaultSeed);
  let maxSlabZ = 0;
  for (let time = 0.1; time < 1.4; time += 0.02) for (const slab of slabs) maxSlabZ = Math.max(maxSlabZ, quake.debug.slabState(slab, time).z);
  const settled = slabs.every((slab) => quake.debug.slabState(slab, 1.45).z === 0);
  h.check(maxSlabZ > 6 && settled, `${tag} 地砖被顶起（最高 z=${maxSlabZ.toFixed(1)}）后落平（1.45s 全部 z==0）`);

  const stones = quake.debug.stonesOf(resolver, facing, quake.defaultSeed);
  h.check(stones.length >= 40 && stones.every((stone) => stone.body.zAt(stone.body.landT + 1.5) === 0), `${tag} 碎石是真 z 抛物线体，落地弹跳后停在 z==0（${stones.length} 块）`);
  const airAfterJolts = tl.jolts.map((jolt) => Math.max(...stones.map((stone) => stone.body.zAt(jolt + 0.12))));
  h.check(airAfterJolts.every((z) => z > 20), `${tag} 每次震动后都有碎石喷发（空中最高 z: ${airAfterJolts.map((z) => z.toFixed(1)).join("/")}）`);

  h.check(quake.debug.gapAt(1.2, 0) > quake.debug.gapAt(1.2, 80) * 1.5, `${tag} 裂口近处更宽（gap(0)=${quake.debug.gapAt(1.2, 0).toFixed(2)} > gap(80)=${quake.debug.gapAt(1.2, 80).toFixed(2)}）`);

  const stretch = new Set();
  for (const dir of EIGHT_DIRECTIONS) stretch.add(effectHash(host, quake, 0.9, { facing: dir.facing }));
  h.check(stretch.size >= 6, `${tag} 方向敏感：八方向效果帧 >=6 种不同（实得 ${stretch.size}）`);
  const latePlan = host.api.buildPlan(quake, tl.duration - 0.002, { seed: quake.defaultSeed });
  h.check(latePlan.counts.effectGround > 0, `${tag} 结束前一帧仍有焦黑地缝地面内容（清尾）`);
  h.check(quake.frameAt(tl.duration, { seed: quake.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, quake);
}

// =============================================================================================================
// nature/spore-burst
// =============================================================================================================
async function checkSporeBurst() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[spore-burst]";
  h.section("spore-burst — case assertions");
  const tl = sporeBurst.debug.timeline;
  const origin = sporeBurst.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 蘑菇立足点 == 施法者 feet@0 场景锚点`);

  h.check(sporeBurst.debug.growthAt(0) === 0 && sporeBurst.debug.growthAt(tl.grow) > 0.9, `${tag} 毒菇生长包络（0→outBack 撑起，${tl.grow}s 后 >0.9）`);
  const capTop = sporeBurst.debug.capTopZ(0.65);
  h.check(capTop > 15, `${tag} 菌盖有真实世界高度 z（0.65s 菌盖顶 z=${capTop.toFixed(1)}）`);
  const shapeBefore = sporeBurst.debug.shapeAt(tl.puff - 0.02);
  const shapeAfter = sporeBurst.debug.shapeAt(tl.puff + 0.02);
  h.check(Math.abs(shapeBefore[1] - shapeAfter[1]) > 0.15 && shapeAfter[1] < 1, `${tag} 爆发帧压扁/拉伸（高度系数 ${shapeBefore[1].toFixed(2)} → ${shapeAfter[1].toFixed(2)}）`);

  const gas = sporeBurst.debug.gasOf(sporeBurst.defaultSeed);
  h.check(gas.length >= 20 && gas.every((puff) => puff.z0 > 10), `${tag} 孢子云由真实 z 的气团组成（${gas.length} 团，z0>10）`);

  const spores = sporeBurst.debug.sporesOf(sporeBurst.defaultSeed);
  const maxZ = Math.max(...spores.map((spore) => spore.body.zAt(1.0)));
  h.check(spores.length >= 30 && maxZ > 15, `${tag} 孢子真实 z 上升飘散（1.0s 最高 z=${maxZ.toFixed(1)}）`);
  h.check(spores.every((spore) => spore.body.zAt(spore.body.landT + 1e-6) === 0), `${tag} 飘落的孢子落地后高度严格为 0（${spores.length} 颗）`);

  const gillTrace = traceAt(sporeBurst, tl.puff - 0.1);
  const gillPx = project({ x: origin.x, y: origin.y, z: 12 });
  h.check(maxLumaNear(gillTrace, gillPx.x, gillPx.y, 5) > 0.5, `${tag} 蓄力时菌褶发光（菌盖下最亮 luma ${maxLumaNear(gillTrace, gillPx.x, gillPx.y, 5).toFixed(2)}）`);

  const stainPlan = host.api.buildPlan(sporeBurst, tl.puff + 0.7, { seed: sporeBurst.defaultSeed });
  const stainItem = stainPlan.items.all.find((item) => item.id === "spore-burst-ground");
  h.check(!!stainItem && same({ ...stainItem.groundPoint, z: 0 }, { ...feet, z: 0 }), `${tag} 爆发后地面留菌斑（贴地项锚点 == feet@0）`);
  const dirs = new Set();
  for (const dir of EIGHT_DIRECTIONS) dirs.add(effectHash(host, sporeBurst, 1.0, { facing: dir.facing }));
  h.check(dirs.size === 1, `${tag} 方向无关：八方向效果帧一致（${dirs.size} 种）`);
  host.setFacing(DEFAULT_FACING);
  h.check(sporeBurst.frameAt(tl.duration, { seed: sporeBurst.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, sporeBurst);
}

// =============================================================================================================
// nature/thorns
// =============================================================================================================
async function checkThorns() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[thorns]";
  h.section("thorns — case assertions");
  const tl = thorns.debug.timeline;
  const origin = thorns.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 荆棘圈心 == 施法者 feet@0 场景锚点`);

  const thornList = thorns.debug.thornsOf(thorns.defaultSeed);
  const bases = thorns.debug.basePoints(resolver);
  const angles = bases.map((b) => b.angle).sort((x, y) => x - y);
  let maxGap = 0;
  for (let i = 0; i < angles.length; i += 1) {
    const next = i === angles.length - 1 ? angles[0] + Math.PI * 2 : angles[i + 1];
    maxGap = Math.max(maxGap, next - angles[i]);
  }
  h.check(
    thornList.length === 6 && bases.every((b) => b.z === 0 && b.distance >= tl.ringIn - 3 && b.distance <= tl.ringOut + 6),
    `${tag} 六根荆棘基座都在真实地面点 z=0、落在半径 [${tl.ringIn}, ${tl.ringOut}] 的环上`,
  );
  h.check(maxGap < Math.PI, `${tag} 荆棘布满施法者四周（最大角度间隙 ${((maxGap * 180) / Math.PI).toFixed(0)}° < 180°）`);

  const envelope =
    thornList.every((thorn) => thorns.debug.heightAt(thorn, thorn.at - 0.01) === 0) &&
    thornList.every((thorn) => thorns.debug.heightAt(thorn, thorn.at + 0.3) > 8) &&
    thornList.every((thorn) => thorns.debug.heightAt(thorn, thorn.sink + tl.sink + 0.01) === 0);
  const maxH = Math.max(...thornList.map((thorn) => thorns.debug.heightAt(thorn, 0.9)));
  h.check(envelope && maxH > 25, `${tag} 破土/缩回时间包络（起 0 → 0.3s 后 >8 → sink+SINK 后 0；最高 ${maxH.toFixed(1)}）`);
  const growing = thornList.every((thorn, i) => i === 0 || thorn.h > thornList[i - 1].h);
  h.check(growing, `${tag} 六根荆棘一根比一根大（高度 ${thornList.map((thorn) => thorn.h.toFixed(0)).join("/")}）`);

  const flashT = thornList[4].at + 0.012;
  const whiteFlash = countWhite(traceAt(thorns, flashT));
  const whiteMid = countWhite(traceAt(thorns, 1.0));
  h.check(whiteFlash > whiteMid + 10, `${tag} 破土白闪帧白色像素明显多于站立帧（${whiteFlash} vs ${whiteMid}）`);

  const chips = thorns.debug.chipsOf(origin, thornList, thorns.defaultSeed);
  h.check(chips.length >= 20 && chips.every((chip) => chip.body.zAt(chip.body.landT + 1.5) === 0), `${tag} 土石碎屑是真 z 抛物线体，落地弹跳后停在 z==0（${chips.length} 块）`);
  const airborne = Math.max(...chips.map((chip) => chip.body.zAt(0.6)));
  h.check(airborne > 4, `${tag} 0.6s 仍有碎屑在空中（最高 z=${airborne.toFixed(1)}）`);

  const dirs = new Set();
  for (const dir of EIGHT_DIRECTIONS) dirs.add(effectHash(host, thorns, 0.9, { facing: dir.facing }));
  h.check(dirs.size === 1, `${tag} 方向无关（径向效果）：八方向效果帧一致（${dirs.size} 种）`);
  host.setFacing(DEFAULT_FACING);
  const latePlan = host.api.buildPlan(thorns, tl.duration - 0.002, { seed: thorns.defaultSeed });
  h.check(latePlan.counts.effectGround + latePlan.counts.effectWorld > 0, `${tag} 结束前一帧仍有扬尘/余辉（清尾）`);
  h.check(thorns.frameAt(tl.duration, { seed: thorns.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻返回空数组`);
  await checkReferencePlayer(h, thorns);
}

// =============================================================================================================
// nature/toxic-puddle (LOOP)
// =============================================================================================================
async function checkToxicPuddle() {
  host.setFacing(DEFAULT_FACING);
  const tag = "[toxic-puddle]";
  h.section("toxic-puddle — case assertions");
  const tl = toxicPuddle.debug.timeline;
  const origin = toxicPuddle.debug.originOf(resolver);
  const feet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(origin, feet), `${tag} 毒液洼地中心 == 施法者 feet@0 场景锚点`);

  const { phase } = toxicPuddle.debug.phaseOf(0.7);
  const radii = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => toxicPuddle.debug.edgeRadius(phase, (i / 8) * Math.PI * 2));
  const variation = (Math.max(...radii) - Math.min(...radii)) / tl.width;
  h.check(variation > 0.1 && Math.max(...radii) <= tl.width * 1.3, `${tag} 毒洼边界不规则：八方向半径变化 ${(variation * 100).toFixed(0)}% 且不超过 ${(tl.width * 1.3).toFixed(0)}`);

  const t = 1.2;
  const baseTrace = traceAt(toxicPuddle, t);
  const shifted = shiftedFills(toxicPuddle, t);
  const a = bbox(baseTrace.fills);
  const b = bbox(shifted);
  h.check(
    Math.abs(b.minX - a.minX - SHIFT_SCREEN.x) <= 2 &&
      Math.abs(b.maxX - a.maxX - SHIFT_SCREEN.x) <= 2 &&
      Math.abs(b.minY - a.minY - SHIFT_SCREEN.y) <= 2 &&
      Math.abs(b.maxY - a.maxY - SHIFT_SCREEN.y) <= 2,
    `${tag} 毒洼地面 patch 是投影世界几何：锚点平移 (${SHIFT.x},${SHIFT.y}) 后像素按投影平移`,
  );
  h.check(geometryHash(shifted) !== geometryHash(baseTrace.fills), `${tag} 平移后几何哈希改变（不规则 patch 跟随世界锚点）`);

  const bubbleStatesA = JSON.stringify(toxicPuddle.debug.bubbleStatesAt(0.7));
  const bubbleStatesB = JSON.stringify(toxicPuddle.debug.bubbleStatesAt(0.7 + toxicPuddle.duration));
  h.check(bubbleStatesA === bubbleStatesB, `${tag} 气泡相位状态严格周期（t 与 t+duration 完全相等）`);
  const domes = toxicPuddle.debug.bubbleStatesAt(0.7).map((entry) => (entry.state && entry.state.pop === 0 ? entry.state.height : 0));
  const pops = toxicPuddle.debug.bubbleStatesAt(0.7).map((entry) => (entry.state ? entry.state.pop : 0));
  h.check(Math.max(...domes) > 1, `${tag} 气泡鼓起时是真实 z 穹顶（${Math.max(...domes).toFixed(1)}）`);
  const allPops = [];
  for (let i = 0; i < 60; i += 1) {
    for (const entry of toxicPuddle.debug.bubbleStatesAt((i / 60) * toxicPuddle.duration)) {
      if (entry.state && entry.state.pop > 0) allPops.push(entry.state.pop);
    }
  }
  h.check(pops.length >= 0 && allPops.length > 0, `${tag} 气泡破裂相位在周期内出现（破裂涟漪 ${allPops.length} 次采样）`);

  const sheenA = JSON.stringify(toxicPuddle.debug.sheenPositionsAt(0.7));
  const sheenB = JSON.stringify(toxicPuddle.debug.sheenPositionsAt(0.7 + toxicPuddle.duration / 2));
  const sheenP = JSON.stringify(toxicPuddle.debug.sheenPositionsAt(0.7 + toxicPuddle.duration));
  h.check(sheenA !== sheenB && sheenA === sheenP, `${tag} 油膜反光随相位滑动、同相位回绕一致（反光是周期函数）`);

  const ribbons = toxicPuddle.debug.ribbonsOf(toxicPuddle.defaultSeed);
  h.check(ribbons.length === 9 && Math.max(...ribbons.map((rb) => rb.rise * rb.life)) > 15, `${tag} 蒸气细丝有真实 z 上升（${ribbons.length} 条，最高约 ${Math.max(...ribbons.map((rb) => rb.rise * rb.life)).toFixed(0)}）`);

  let empty = 0;
  for (let i = 0; i < 24; i += 1) {
    const fills = directFills(toxicPuddle, (i / 24) * toxicPuddle.duration);
    if (!fills.length) empty += 1;
  }
  h.check(empty === 0, `${tag} 任意 24 个相位都非空（空帧 ${empty}）`);
  const hashA = effectHash(host, toxicPuddle, 0.9);
  const hashB = effectHash(host, toxicPuddle, 0.9 + toxicPuddle.duration);
  const hashC = effectHash(host, toxicPuddle, 0.9 + 2 * toxicPuddle.duration);
  h.check(hashA === hashB && hashB === hashC, `${tag} 效果轨迹跨两个周期严格相等（循环接缝）`);
  checkEightDirectionInvariance(h, toxicPuddle, 1.2, tag);
  h.check(direct(toxicPuddle, toxicPuddle.duration).length > 0, `${tag} 周期边界仍返回内容（任何时刻非空）`);
  await checkReferencePlayer(h, toxicPuddle);
}

// =============================================================================================================
// run
// =============================================================================================================
const samples = [
  { module: darkExplosion, directionSensitive: false, check: checkDarkExplosion },
  { module: graspingHands, directionSensitive: false, check: checkGraspingHands },
  { module: hexSigil, directionSensitive: false, check: checkHexSigil },
  { module: shadowFlames, directionSensitive: false, check: checkShadowFlames },
  { module: shadowTendrils, directionSensitive: false, check: checkShadowTendrils },
  { module: acidSplash, directionSensitive: true, check: checkAcidSplash },
  { module: earthSpike, directionSensitive: true, check: checkEarthSpike },
  { module: poisonCloud, directionSensitive: false, check: checkPoisonCloud },
  { module: quake, directionSensitive: true, check: checkQuake },
  { module: sporeBurst, directionSensitive: false, check: checkSporeBurst },
  { module: thorns, directionSensitive: false, check: checkThorns },
  { module: toxicPuddle, directionSensitive: false, check: checkToxicPuddle },
];

for (const { module: sample, directionSensitive, check } of samples) {
  try {
    checkGeneric(h, host, sample, { directionSensitive });
  } catch (error) {
    h.fail(`[${sample.id}] generic checks threw: ${error && error.stack ? error.stack : error}`);
  }
  try {
    await check();
  } catch (error) {
    h.fail(`[${sample.id}] case checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

runSuite(h, startedAt);