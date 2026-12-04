#!/usr/bin/env node
// grow-G2 line — lightning / scifi / impacts / holy batch acceptance suite (standalone):
//   lightning/lightning-strike -> sample `lightning-strike` (sky-to-ground strike at the target's feet anchor)
//   lightning/thunderclap      -> sample `thunderclap`      (ground shock ring + floor arcs at the caster's feet)
//   lightning/zap-hit          -> sample `zap-hit`          (contact arc quad at the target's chest anchor)
//   scifi/emp-blast            -> sample `emp-blast`        (EMP rings / bubble at the caster's feet, no terrain)
//   scifi/force-field          -> sample `force-field`      (2.4 s loop, dome split behind/in front of the caster)
//   impacts/ground-slam        -> sample `ground-slam`      (cracks + shock rings + z debris at the caster's feet)
//   holy/smite                 -> sample `smite`            (light hammer from above onto the target's chest anchor)
//
//   node work/oblique/samples/test/batch2-g2-lightning.test.mjs
//
// Drives the real gallery scene host (work/oblique/scene) through ./g2-support.mjs: every frame below is a real
// buildPlan + renderPlan, so projection, depth sorting, the actor-relative layers and the integer pixel contract are
// exactly what the gallery plays. `checkGeneric` covers the shared delivery floor (interface / determinism /
// jump-to-time / 8 directions / integer pixels / lifecycle / scene-host integration / performance / horizontal
// reference player); the per-sample case assertions are the ones that would catch that sample's own regressions.
//
// Every sample here is radial or vertical: the effect pixels do not rotate with `facing`, so all seven use
// `directionSensitive: false` and the case assertions explicitly prove the eight ground directions render the very
// same effect frame (the host's character sprites still rotate, which is why the comparison uses `effectHash`).

import { createHarness, nowMs } from "./harness.mjs";
import {
  anchorOfHost,
  approx,
  checkGeneric,
  checkReferencePlayer,
  createFakeCtx,
  createSceneHost,
  DIRECTIONS,
  drawItems,
  effectHash,
  effectTrace,
  geometryHash,
  makeResolver,
  paintMap,
  runSuite,
} from "./g2-support.mjs";
import { luma } from "../lib/math.mjs";
import * as lightningStrike from "../fx/lightning-strike.mjs";
import * as thunderclap from "../fx/thunderclap.mjs";
import * as zapHit from "../fx/zap-hit.mjs";
import * as empBlast from "../fx/emp-blast.mjs";
import * as forceField from "../fx/force-field.mjs";
import * as groundSlam from "../fx/ground-slam.mjs";
import * as smite from "../fx/smite.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const project = host.api.project;

// ---- shared helpers -------------------------------------------------------------------------------------------

const vec = (p) => ({ x: p.x, y: p.y, z: p.z ?? 0 });
const same = (a, b, eps = 1e-9) => approx(a.x, b.x, eps) && approx(a.y, b.y, eps) && approx((a.z ?? 0), (b.z ?? 0), eps);
const delta = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs((a.z ?? 0) - (b.z ?? 0)));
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
/** True when at least one painted pixel lies within `radius` design pixels of (sx, sy). */
const covered = (trace, sx, sy, radius = 3) => {
  const map = paintMap(trace.fills);
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) if (map.has(`${Math.round(sx) + dx},${Math.round(sy) + dy}`)) return true;
  }
  return false;
};
/** Brightest pixel within the (2*radius+1)^2 neighbourhood of a projected point (flash cores dither/bloom). */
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
/** Alpha-weighted brightness: what the frame actually reads as (dim fading embers do not beat a fresh flash). */
const maxReadLumaNear = (trace, sx, sy, radius = 3) => {
  const map = paintMap(trace.fills);
  let best = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const cell = map.get(`${Math.round(sx) + dx},${Math.round(sy) + dy}`);
      if (cell) best = Math.max(best, luma(cell.color) * cell.alpha);
    }
  }
  return best;
};
const traceOf = (sample, t, options = {}) => effectTrace(host, sample, t, { seed: sample.defaultSeed, ...options });
const planOf = (sample, t, options = {}) => host.api.buildPlan(sample, t, { seed: sample.defaultSeed, ...options });
const idsOfPlan = (plan) => plan.items.all.map((item) => String(item.id));
const hasItem = (plan, id) => idsOfPlan(plan).some((x) => x === id || x.startsWith(`${id}-`));
const itemOf = (plan, id) => plan.items.all.find((item) => item.id === id);
const entryOf = (plan, labelOrId) => plan.entries.find((entry) => entry.label === labelOrId || entry.id === labelOrId);
const eightDirectionsEqual = (sample, t) => {
  const hashes = new Set(
    DIRECTIONS.map((dir) => effectHash(host, sample, t, { seed: sample.defaultSeed, facing: dir.facing })),
  );
  return { count: hashes.size, ok: hashes.size === 1, hashes };
};
const monotone = (values, tolerance = 0) => values.every((v, i) => i === 0 || v >= values[i - 1] - tolerance);

// ---------------------------------------------------------------------------------------------------------------
// lightning/lightning-strike — sky-to-ground strike on the target's feet anchor
// ---------------------------------------------------------------------------------------------------------------
async function checkLightningStrike() {
  const tag = "[lightning-strike]";
  h.section("lightning-strike — case assertions");
  const sample = lightningStrike;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);

  // 1) the strike point is the real host anchor of the target's feet at the hit instant.
  const site = sample.debug.siteOf(resolver);
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hit);
  h.check(same(site, anchorFeet), `${tag} 落点 == 目标 feet@hit 场景锚点（Δ=${delta(site, anchorFeet).toExponential(1)}，(${site.x.toFixed(2)},${site.y.toFixed(2)})）`);

  // 2) the bolt is a full-height world polyline: exact anchor at the floor, top projected off the canvas.
  const path = sample.debug.boltPathOf(site, sample.defaultSeed);
  const tip = path[path.length - 1];
  const top = path[0];
  const tipPx = project(tip);
  const topPx = project(top);
  h.check(delta(tip, site) === 0, `${tag} 主柱底端逐位等于落点（Δ=${delta(tip, site)}，z=${tip.z}）`);
  h.check(topPx.y < 0 && top.z > 100, `${tag} 主柱顶端出画（顶端世界 z=${top.z}，投影 y=${topPx.y.toFixed(1)} < 0）`);
  h.check(covered(traceOf(sample, tl.hit + 0.02), tipPx.x, tipPx.y, 1), `${tag} 命中帧落点投影中心确实有雷柱像素覆盖`);

  // 3) the stepped leader feels down from the sky and stops at the meeting height before the stroke.
  const zMid = sample.debug.leaderTip(resolver, 0.56).z;
  const zLate = sample.debug.leaderTip(resolver, 0.7).z;
  const zMeet = sample.debug.leaderTip(resolver, tl.hit - 1e-6).z;
  h.check(zMid > zLate && zLate > zMeet && approx(zMeet, tl.meetZ, 1e-9), `${tag} 先导逐级下降（0.56s z=${zMid.toFixed(1)} → 0.70s z=${zLate.toFixed(1)} → 命中前 z=${zMeet.toFixed(1)}）`);

  // 4) three strokes with the upstream flicker table (strength drops to 0 between strokes, re-fires on the next).
  h.check(tl.strokes.length === 3 && sample.debug.strokeLevel(0.77) > 0.6, `${tag} 三道落雷：首道命中帧强度 ${sample.debug.strokeLevel(0.77).toFixed(2)} > 0.6`);
  h.check(sample.debug.strokeLevel(1.0) === 0 && sample.debug.strokeLevel(1.05) > 0.5, `${tag} 两次落雷之间通道熄灭（1.0s=0）并在 1.04s 重新击发（1.05s=${sample.debug.strokeLevel(1.05).toFixed(2)}）`);

  // 5) the hit frame flashes white on the real anchor pixel (3 px tolerance).
  const hitTrace = traceOf(sample, tl.hit + 0.02);
  const hitLuma = maxLumaNear(hitTrace, tipPx.x, tipPx.y, 3);
  h.check(hitLuma > 0.9, `${tag} 命中帧落点邻域是白色雷击闪光（最亮 luma ${hitLuma.toFixed(2)} > 0.9）`);

  // 6) the thunder ring is a closed-form ground radius: zero before the hit, monotone, exactly REACH when done.
  const radii = [];
  for (let t = 0; t < tl.hit; t += 0.05) radii.push(sample.debug.shockRadius(t));
  let ringMono = true;
  let prev = -1;
  for (let t = tl.hit; t <= tl.hit + tl.spread + 0.01; t += 0.01) {
    const r = sample.debug.shockRadius(t);
    if (r < prev - 1e-12) ringMono = false;
    prev = r;
  }
  h.check(radii.every((r) => r === 0) && ringMono && approx(sample.debug.shockRadius(tl.hit + tl.spread), tl.reach, 1e-9), `${tag} 雷环半径命中前为 0、随后单调扩到 ${tl.reach}（真实地面环）`);

  // 7) sparks are closed-form bodies with a real height and an exact floor landing.
  const sparks = sample.debug.sparksOf(site, sample.defaultSeed);
  const airborne = sparks.filter((s) => s.body.zAt(tl.hit + 0.08) > 1).length;
  h.check(sparks.length >= 40 && airborne > 0, `${tag} 火花有真实 z（命中后 0.08s 仍有 ${airborne} 颗在空中）`);
  h.check(
    sparks.every((s) => s.body.zAt(s.landT + 1e-6) === 0 && s.landT > tl.hit && s.landT < tl.duration - 0.1),
    `${tag} 全部火花落地后 z 严格为 0（最晚 landT=${Math.max(...sparks.map((s) => s.landT)).toFixed(2)}s）`,
  );

  // 8) eight ground directions render the very same effect frame (radial / vertical effect).
  const dirs = eightDirectionsEqual(sample, 1.0);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  // 9) the tail: the scorch is the last content before the empty end frame.
  const late = planOf(sample, tl.duration - 1e-3);
  h.check(hasItem(late, "lightning-strike-scorch"), `${tag} 结束前一帧仍有焦痕贴地项`);
  h.check(sample.frameAt(tl.duration, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, sample);
}

// ---------------------------------------------------------------------------------------------------------------
// lightning/thunderclap — shock ring + crawling floor arcs around the caster's feet
// ---------------------------------------------------------------------------------------------------------------
async function checkThunderclap() {
  const tag = "[thunderclap]";
  h.section("thunderclap — case assertions");
  const sample = thunderclap;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);

  // 1) radial centre == caster feet@0 anchor.
  const center = sample.debug.centerOf(resolver);
  const anchorFeet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(center, anchorFeet), `${tag} 冲击环圆心 == 施法者 feet@0 场景锚点（Δ=${delta(center, anchorFeet).toExponential(1)}）`);

  // 2) the shock front is the upstream closed-form outCubic radius.
  h.check(sample.debug.frontRadius(tl.clap - 1e-9) === 0, `${tag} 雷鸣前冲击半径 0`);
  let frontMono = true;
  let prev = -1;
  for (let t = tl.clap; t <= tl.clap + tl.frontDur + 0.01; t += 0.01) {
    const r = sample.debug.frontRadius(t);
    if (r < prev - 1e-12) frontMono = false;
    prev = r;
  }
  h.check(frontMono && approx(sample.debug.frontRadius(tl.clap + tl.frontDur), tl.reach, 1e-9), `${tag} 冲击环半径单调增到 ${tl.reach}`);

  // 3) the four downward bolts end exactly on the floor at fixed world points inside the frame.
  const bolts = sample.debug.boltsOf(resolver, sample.defaultSeed);
  const down = bolts.filter((b) => b.down);
  h.check(down.length === 4 && down.every((b) => b.end.z === 0 && b.path[b.path.length - 1].z === 0), `${tag} 四道下劈雷击末端 z 严格为 0（钉在地面）`);
  h.check(
    down.every((b) => Math.abs(b.end.x - center.x) < 80 && Math.abs(b.end.y - center.y) < 50),
    `${tag} 落点都在施法者周围画幅内（x ${down.map((b) => (b.end.x - center.x).toFixed(0)).join("/")}）`,
  );

  // 4) the clap is a white flash at the caster's chest anchor (real pixel covered).
  const chest = sample.debug.chestOf(resolver);
  const chestPx = project(chest);
  const flashTrace = traceOf(sample, tl.clap + 0.01);
  const flashLuma = maxLumaNear(flashTrace, chestPx.x, chestPx.y, 3);
  h.check(flashLuma > 0.9 && covered(flashTrace, chestPx.x, chestPx.y, 3), `${tag} 雷鸣帧胸口锚点邻域是白色爆闪（最亮 luma ${flashLuma.toFixed(2)}）`);

  // 5) grit has a real height and lands exactly on the floor.
  const grit = sample.debug.gritOf(resolver, sample.defaultSeed);
  const airGrit = grit.filter((g) => g.body.zAt(tl.clap + 0.12) > 2).length;
  h.check(grit.length >= 30 && airGrit > 0, `${tag} 碎石有真实 z（雷鸣后 0.12s 仍有 ${airGrit} 颗粒在空中）`);
  h.check(
    grit.every((g) => g.body.zAt(g.body.landT + 1e-6) === 0 && g.body.landT > tl.clap + 0.1 && g.body.landT < tl.duration),
    `${tag} 全部碎石落地后 z 严格为 0`,
  );

  // 6) the ground crawling arcs run out to the ring reach and only after the clap.
  h.check(sample.debug.arcReach(tl.clap - 0.01) === 0 && approx(sample.debug.arcReach(tl.clap + 0.8), tl.reach, 1e-9), `${tag} 地面电弧自雷鸣起向外爬行到 ${tl.reach}`);
  let arcMono = true;
  prev = -1;
  for (let t = tl.clap; t <= tl.clap + 0.8; t += 0.02) {
    const r = sample.debug.arcReach(t);
    if (r < prev - 1e-12) arcMono = false;
    prev = r;
  }
  h.check(arcMono, `${tag} 地面电弧推进距离单调`);

  // 7) the ring item is a ground item anchored on the committed feet point.
  const ring = itemOf(planOf(sample, tl.clap + 0.1), "thunderclap-ring");
  h.check(!!ring && same({ ...ring.groundPoint, z: 0 }, { ...center, z: 0 }), `${tag} 冲击环贴地项圆心 == feet@0 锚点`);

  // 8) eight directions render the same effect frame.
  const dirs = eightDirectionsEqual(sample, 0.6);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  // 9) tail / end contract.
  h.check(sample.frameAt(tl.duration - 1e-3, { seed: sample.defaultSeed, resolveAnchor: resolver }).length > 0, `${tag} duration-ε 仍有内容（落尘收尾）`);
  h.check(sample.frameAt(tl.duration, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, sample);
}

// ---------------------------------------------------------------------------------------------------------------
// lightning/zap-hit — contact arc on the target's chest anchor
// ---------------------------------------------------------------------------------------------------------------
async function checkZapHit() {
  const tag = "[zap-hit]";
  h.section("zap-hit — case assertions");
  const sample = zapHit;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);
  const hit = sample.debug.hitPointOf(resolver);
  const hitPx = project(hit);

  // 1) the contact point is the real host anchor of the target's chest at the snap instant.
  const anchorHit = anchorOfHost(host, "target", "hit", tl.hit);
  h.check(same(hit, anchorHit), `${tag} 命中点 == 目标 hit@snap 场景锚点（Δ=${delta(hit, anchorHit).toExponential(1)}）`);

  // 2) the incoming arc starts screen-left of the contact and its tip ends exactly on the anchor.
  const arc = sample.debug.arcPointsAt(resolver, tl.hit, sample.defaultSeed);
  const arcTip = arc.pts[arc.pts.length - 1];
  h.check(same(arcTip, hit, 1e-6), `${tag} 电弧末端落在命中锚点（Δ=${delta(arcTip, hit).toExponential(1)}）`);
  h.check(arc.start.x < hit.x - 30, `${tag} 电弧自屏幕左侧弹入（起点 x=${arc.start.x.toFixed(1)} 在命中点 x=${hit.x.toFixed(1)} 左侧）`);

  // 3) the arc actually snaps in over the first two 30 Hz frames.
  h.check(approx(sample.debug.arcProgress(tl.snap * 0.5), 0.5, 1e-9) && approx(sample.debug.arcProgress(tl.snap), 1, 1e-9), `${tag} 电弧在 snap 前两帧内从 0 弹到 1`);
  const tipEarly = sample.debug.arcPointsAt(resolver, 0.02, sample.defaultSeed).pts;
  const tipLate = sample.debug.arcPointsAt(resolver, 0.045, sample.defaultSeed).pts;
  const distEarly = Math.hypot(project(tipEarly[tipEarly.length - 1]).x - hitPx.x, project(tipEarly[tipEarly.length - 1]).y - hitPx.y);
  const distLate = Math.hypot(project(tipLate[tipLate.length - 1]).x - hitPx.x, project(tipLate[tipLate.length - 1]).y - hitPx.y);
  h.check(distLate < distEarly, `${tag} 电弧尖端逐步逼近命中点（0.02s ${distEarly.toFixed(1)}px → 0.045s ${distLate.toFixed(1)}px）`);

  // 4) the hit frame is a white overload on the real chest pixel (3 px tolerance).
  const hitTrace = traceOf(sample, tl.hit + 0.01);
  const hitLuma = maxLumaNear(hitTrace, hitPx.x, hitPx.y, 3);
  h.check(hitLuma > 0.9 && covered(hitTrace, hitPx.x, hitPx.y, 3), `${tag} 命中帧胸口锚点邻域是白色过载闪光（最亮 luma ${hitLuma.toFixed(2)}）`);

  // 5) the effect item is world-anchored at the chest anchor's ground projection (real scene depth).
  const knot = itemOf(planOf(sample, 0.2), "zap-hit-knot");
  h.check(!!knot && same({ ...knot.groundPoint, z: 0 }, { x: hit.x, y: hit.y, z: 0 }), `${tag} 命中电弧项以命中点地面投影为深度锚点（非固定屏幕坐标）`);

  // 6) the burn mark races out then cools toward ash.
  const hotLuma = maxReadLumaNear(traceOf(sample, 0.08), hitPx.x, hitPx.y, 10);
  const coolLuma = maxReadLumaNear(traceOf(sample, 0.8), hitPx.x, hitPx.y, 10);
  h.check(hotLuma > coolLuma + 0.15, `${tag} 焦痕蕨纹由白热冷却成灰紫（0.08s luma ${hotLuma.toFixed(2)} > 0.8s luma ${coolLuma.toFixed(2)}）`);

  // 7) sparks are closed-form bodies with a real height and an exact floor landing.
  const sparks = sample.debug.sparksOf(resolver, sample.defaultSeed);
  const airborne = sparks.filter((s) => s.body.zAt(tl.hit + 0.1) > 1).length;
  h.check(sparks.length >= 16 && airborne > 0, `${tag} 火花有真实 z（命中后 0.1s 仍有 ${airborne} 颗在空中）`);
  h.check(
    sparks.every((s) => s.body.zAt(s.landT + 1e-6) === 0 && s.landT > tl.hit && s.landT < tl.duration),
    `${tag} 全部火花落地后 z 严格为 0 且在时长内落地`,
  );

  // 8) eight directions render the same effect frame.
  const dirs = eightDirectionsEqual(sample, 0.2);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  // 9) tail / end contract.
  h.check(planOf(sample, tl.duration - 1e-3).counts.effectGround + planOf(sample, tl.duration - 1e-3, { debug: true }).counts.effectWorld > 0, `${tag} duration-ε 仍有内容`);
  h.check(sample.frameAt(tl.duration, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, sample);
}

// ---------------------------------------------------------------------------------------------------------------
// scifi/emp-blast — caster-centred EMP burst, explicitly without terrain deformation
// ---------------------------------------------------------------------------------------------------------------
async function checkEmpBlast() {
  const tag = "[emp-blast]";
  h.section("emp-blast — case assertions");
  const sample = empBlast;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);

  // 1) emitter == caster feet@0 anchor.
  const center = sample.debug.centerOf(resolver);
  const anchorFeet = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(center, anchorFeet), `${tag} 爆发中心 == 施法者 feet@0 场景锚点（Δ=${delta(center, anchorFeet).toExponential(1)}）`);

  // 2) the bubble radius is the upstream closed-form expansion: 12 % at the pop, full radius after GROW.
  h.check(approx(sample.debug.radiusAt(tl.pop), tl.radius * 0.12, 1e-9), `${tag} 爆发瞬间护罩半径 = 12% × ${tl.radius}`);
  let radiusMono = true;
  let prev = -1;
  for (let t = tl.pop; t <= tl.pop + tl.grow + 0.2; t += 0.01) {
    const r = sample.debug.radiusAt(t);
    if (r < prev - 1e-12) radiusMono = false;
    prev = r;
  }
  h.check(radiusMono && approx(sample.debug.radiusAt(tl.pop + tl.grow), tl.radius, 1e-9), `${tag} 护罩半径单调涨到 ${tl.radius}`);

  // 3) beat order: charge -> pop/bubble -> break, no bubble outside [POP, BREAK).
  const bubbleAt = (t) => hasItem(planOf(sample, t), "emp-bubble-front");
  h.check(!bubbleAt(0.3) && bubbleAt(0.8) && !bubbleAt(1.7), `${tag} 护罩只在 [${tl.pop}, ${tl.break}) 内存在（0.3s 无 / 0.8s 有 / 1.7s 无）`);
  h.check(hasItem(planOf(sample, tl.break + 0.1), "emp-break"), `${tag} 1.68s 已进入崩解（死像素/短弧）阶段`);

  // 4) no terrain deformation: the floor only receives light; no crack/dent/crater/debris items ever appear.
  const allowed = new Set(["emp-charge-ground", "emp-floor", "emp-charge-mote", "emp-pop", "emp-bubble-back", "emp-bubble-front", "emp-break"]);
  const seen = new Set();
  for (const t of [0.1, 0.5, 0.9, 1.4, 1.7, 2.2, 2.9]) for (const id of idsOfPlan(planOf(sample, t))) seen.add(id);
  const unexpected = [...seen].filter((id) => !allowed.has(id));
  h.check(
    unexpected.length === 0 && ![...seen].some((id) => /crack|dent|crater|scorch|debris/.test(id)),
    `${tag} 无地形形变：只会出现光效/护罩/崩解项（${seen.size} 种，非法 ${unexpected.join("/") || "无"}）`,
  );

  // 5) the pop is a white flash at the emitter mote.
  const motePx = project({ x: center.x, y: center.y, z: tl.moteZ });
  const popLuma = maxLumaNear(traceOf(sample, tl.pop + 0.015), motePx.x, motePx.y, 3);
  h.check(popLuma > 0.9 && covered(traceOf(sample, tl.pop + 0.015), motePx.x, motePx.y, 3), `${tag} 白爆帧发射点邻域是白色闪光（最亮 luma ${popLuma.toFixed(2)}）`);

  // 6) the discharges are short world-space arcs with a real z.
  const arcs = sample.debug.arcsOf(sample.defaultSeed);
  const arcZ = arcs.flatMap((a) => [a.from.z, a.to.z]);
  h.check(arcs.length >= 12 && arcZ.every((z) => z >= 0.04) && arcZ.some((z) => z > 0.5), `${tag} 护罩电弧有真实 z（${arcZ.filter((z) => z > 0.5).length} 个端点 z>0.5，最小 ${Math.min(...arcZ).toFixed(2)}）`);
  h.check(arcs.every((a) => Math.abs(a.from.z - a.to.z) * tl.radius < 40), `${tag} 电弧 z 跨度短（都在护罩表面上，非跨地形长弧）`);

  // 7) the broken skin sheds dead pixels with real z and an exact floor landing.
  const dead = sample.debug.deadPixelsOf(sample.defaultSeed);
  const airDead = dead.filter((d) => d.body.zAt(tl.break + 0.15) > 3).length;
  h.check(dead.length >= 40 && airDead > 0, `${tag} 崩解死像素有真实 z（崩解后 0.15s 仍有 ${airDead} 个在空中下坠）`);
  h.check(
    dead.every((d) => d.body.zAt(d.body.landT + 1e-6) === 0 && d.body.landT > tl.break && d.body.landT < tl.duration),
    `${tag} 死像素落地后 z 严格为 0 且在时长内落地`,
  );

  // 8) the failing bubble really cuts out on some frames and is drawn on others.
  const strobes = [];
  for (let t = tl.strobe + 0.01; t < tl.break - 0.01; t += 1 / 30) strobes.push(sample.debug.strobeOff(t, sample.defaultSeed));
  h.check(strobes.some(Boolean) && strobes.some((v) => !v), `${tag} 频闪段既有关断帧也有亮帧（off ${strobes.filter(Boolean).length}/${strobes.length}）`);

  // 9) the bubble is split behind/in front of the caster (front/back depth layers).
  const bubblePlan = planOf(sample, 0.8);
  const order = bubblePlan.order;
  const iBack = order.indexOf("emp-bubble-back(caster-1)");
  const iCaster = order.indexOf("caster");
  const iFront = order.indexOf("emp-bubble-front(caster+1)");
  h.check(iBack >= 0 && iCaster >= 0 && iFront >= 0 && iBack < iCaster && iCaster < iFront, `${tag} 护罩后半在角色之前、前半在角色之后（${order.join(" < ")}）`);

  // 10) eight directions render the same effect frame.
  const dirs = eightDirectionsEqual(sample, 1.0);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  // 11) tail / end contract.
  h.check(sample.frameAt(tl.duration - 1e-3, { seed: sample.defaultSeed, resolveAnchor: resolver }).length > 0, `${tag} duration-ε 仍有内容（故障残光）`);
  h.check(sample.frameAt(tl.duration, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, sample);
}

// ---------------------------------------------------------------------------------------------------------------
// scifi/force-field — 2.4 s loop dome split behind/in front of the caster
// ---------------------------------------------------------------------------------------------------------------
async function checkForceField() {
  const tag = "[force-field]";
  h.section("force-field — case assertions");
  const sample = forceField;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);

  // 1) both relativeOrder directions exist as real caster-attached layers.
  const plan = planOf(sample, 0.8);
  const backEntry = plan.entries.find((entry) => entry.id === "force-field-back");
  const frontEntry = plan.entries.find((entry) => entry.id === "force-field-front");
  h.check(!!backEntry && backEntry.actor === "caster" && backEntry.relativeOrder === -1, `${tag} 后半穹顶是 actor:"caster"、relativeOrder:-1 的贴身项`);
  h.check(!!frontEntry && frontEntry.actor === "caster" && frontEntry.relativeOrder === 1, `${tag} 前半穹顶是 actor:"caster"、relativeOrder:+1 的贴身项`);

  // 2) plan.order really places the back segment before and the front segment after the character sprite.
  const order = plan.order;
  const iBack = order.indexOf("force-field-back(caster-1)");
  const iCaster = order.indexOf("caster");
  const iFront = order.indexOf("force-field-front(caster+1)");
  h.check(iBack >= 0 && iCaster >= 0 && iFront >= 0, `${tag} 前后半穹顶都在 plan.order 中（order: ${order.join(" < ")}）`);
  h.check(iBack === iCaster - 1 && iFront === iCaster + 1, `${tag} plan.order 中 back 紧贴角色之前、front 紧贴角色之后（back@${iBack} < caster@${iCaster} < front@${iFront}）`);

  // 3) strict periodicity: t, t+duration and t+2*duration are the same effect frame.
  const phases = [0.1, 0.6, 1.2, 1.9, 2.35];
  const seamMisses = [];
  for (const t of phases) {
    const a = effectHash(host, sample, t, { seed: sample.defaultSeed });
    const b = effectHash(host, sample, t + tl.duration, { seed: sample.defaultSeed });
    const c = effectHash(host, sample, t + 2 * tl.duration, { seed: sample.defaultSeed });
    if (!(a === b && b === c)) seamMisses.push(t);
  }
  h.check(seamMisses.length === 0, `${tag} 循环跨两周期相位严格一致（${phases.length} 个相位，失配 ${seamMisses.length}）`);
  h.check(
    sample.debug.phaseTime(tl.duration) === 0 && sample.debug.phaseTime(-0.5) === 1.9 && sample.debug.phaseTime(1.2 + tl.duration) === 1.2,
    `${tag} 循环相位量化正确（phase(2.4)=0，phase(-0.5)=1.9，phase(1.2+2.4)=1.2）`,
  );

  // 4) the dome is centred on the caster's live feet anchor and keeps a real centre height.
  const phase = sample.debug.phaseTime(0.8);
  const info = sample.debug.centerAt(resolver, 0.8);
  const anchorFeet = anchorOfHost(host, "caster", "feet", phase);
  h.check(same(info.feet, anchorFeet), `${tag} 穹顶地面中心 == 施法者 feet@phase 场景锚点（Δ=${delta(info.feet, anchorFeet).toExponential(1)}）`);
  h.check(same(info.center, { x: anchorFeet.x, y: anchorFeet.y, z: anchorFeet.z + tl.centerZ }), `${tag} 穹顶球心在脚点上方 ${tl.centerZ} 世界单位（z=${info.center.z.toFixed(2)}）`);

  // 5) both shots are committed to fixed world points exactly on the sphere.
  const impact0 = sample.debug.impactOf(resolver, 0);
  const center0 = sample.debug.centerAt(resolver, tl.shots[0].t).center;
  const onSphere = Math.hypot(impact0.x - center0.x, impact0.y - center0.y, impact0.z - center0.z);
  h.check(approx(onSphere, tl.radius, 1e-9) && impact0.z > center0.z, `${tag} 重击命中点在穹顶球面上（|impact-center|=${onSphere.toFixed(6)} == R=${tl.radius}）`);

  // 6) the heavy hit frame is a white flash on the projected sphere impact point.
  const impactPx = project(impact0);
  const shotTrace = traceOf(sample, tl.shots[0].t + 0.02);
  const shotLuma = maxLumaNear(shotTrace, impactPx.x, impactPx.y, 3);
  h.check(shotLuma > 0.9 && covered(shotTrace, impactPx.x, impactPx.y, 3), `${tag} 重击帧命中点邻域是白色冲击闪光（最亮 luma ${shotLuma.toFixed(2)}）`);

  // 7) the ripple across the plates grows from the hit and dies out before the loop seam.
  const rippleAges = [0, 0.1, 0.3, 0.6, 0.9];
  const rippleRadii = rippleAges.map((age) => sample.debug.rippleRadius(0, age));
  h.check(sample.debug.rippleRadius(0, -0.01) === 0 && monotone(rippleRadii, 1e-12) && sample.debug.rippleRadius(0, 1) === 0, `${tag} 涟漪自命中点向外扩散到 0.9s 后消失（r: ${rippleRadii.map((r) => r.toFixed(2)).join("/")}）`);

  // 8) the scan band climbs the dome once per loop with zero intensity at both seam ends.
  const scanLats = [];
  for (let p = 0.72; p <= 0.98 + 1e-9; p += 0.02) scanLats.push(sample.debug.scanBand(p).lat);
  h.check(
    sample.debug.scanBand(0.7).k === 0 && sample.debug.scanBand(0.72).k === 0 && sample.debug.scanBand(0.999).k < 0.01 && sample.debug.scanBand(0.85).k > 0.9,
    `${tag} 扫描光带每周期爬升一次且接缝两端强度为 0（0.85 相位 k=${sample.debug.scanBand(0.85).k.toFixed(2)}）`,
  );
  h.check(monotone(scanLats), `${tag} 扫描光带纬度单调爬升`);

  // 9) the glancing sparks are closed-form bodies with a real z and a floor landing.
  const sparks = sample.debug.glanceSparksOf(resolver, sample.defaultSeed);
  const airSparks = sparks.filter((s) => s.body.zAt(tl.shots[0].t + 0.15) > 1).length;
  h.check(sparks.length >= 30 && airSparks > 0, `${tag} 掠射火花有真实 z（重击后 0.15s 仍有 ${airSparks} 颗在空中）`);
  h.check(
    sparks.every((s) => s.body.zAt(s.body.landT + 1e-6) === 0 && s.body.landT < s.body.born + tl.duration),
    `${tag} 掠射火花落地后 z 严格为 0 且都在一个周期内落地`,
  );

  // 10) the dome silhouette is the right size and sits on the caster, above the feet.
  //     Only the two shell entries are drawn here: tracers/sparks are transient streaks far off the dome.
  const shellCtx = createFakeCtx({ width: 320, height: 180 });
  const shellPlan = planOf(sample, 1.0);
  for (const entry of shellPlan.entries) {
    if (entry.id === "force-field-back" || entry.id === "force-field-front") entry.draw(shellCtx, project);
  }
  const box = bbox(shellCtx.calls.filter((call) => call.op === "fillRect"));
  const centerPx = project(sample.debug.centerAt(resolver, 1.0).center);
  const feetPx = project(anchorOfHost(host, "caster", "feet", sample.debug.phaseTime(1.0)));
  h.check(box.maxX - box.minX > 30 && box.maxX - box.minX < 70, `${tag} 穹顶投影宽度合理（${box.maxX - box.minX}px ≈ 2R）`);
  h.check(Math.abs((box.minX + box.maxX) / 2 - centerPx.x) <= 4, `${tag} 穹顶水平居中在施法者上方（中心偏差 ${Math.abs((box.minX + box.maxX) / 2 - centerPx.x).toFixed(1)}px）`);
  h.check(box.minY < feetPx.y - 25, `${tag} 穹顶高出角色脚点（包络顶端 y=${box.minY} < 脚点 y=${feetPx.y}）`);

  // 11) a loop always returns content, including exactly at the cycle boundary.
  let nonEmpty = true;
  for (const t of [0, 0.4, 1.2, 2.0, tl.duration - 1e-3, tl.duration]) {
    if (sample.frameAt(t, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0) nonEmpty = false;
  }
  h.check(nonEmpty, `${tag} 循环任意时刻（含周期边界）都返回内容`);

  // 12) eight directions render the same effect frame.
  const dirs = eightDirectionsEqual(sample, 1.0);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  await checkReferencePlayer(h, sample);
}

// ---------------------------------------------------------------------------------------------------------------
// impacts/ground-slam — cracks + two shock rings + z debris at the caster's feet
// ---------------------------------------------------------------------------------------------------------------
async function checkGroundSlam() {
  const tag = "[ground-slam]";
  h.section("ground-slam — case assertions");
  const sample = groundSlam;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);

  // 1) the impact centre is the real host anchor of the caster's feet at the slam instant.
  const center = sample.debug.impactCenter(resolver);
  const anchorFeet = anchorOfHost(host, "caster", "feet", tl.impact);
  h.check(same(center, anchorFeet), `${tag} 砸地圆心 == 施法者 feet@impact 场景锚点（Δ=${delta(center, anchorFeet).toExponential(1)}）`);

  // 2) the shock front is the upstream closed-form outCubic radius.
  h.check(sample.debug.frontRadius(tl.impact - 1e-9) === 0, `${tag} 砸地前冲击半径 0`);
  let frontMono = true;
  let prev = -1;
  for (let t = tl.impact; t <= tl.impact + tl.wave + 0.01; t += 0.01) {
    const r = sample.debug.frontRadius(t);
    if (r < prev - 1e-12) frontMono = false;
    prev = r;
  }
  h.check(frontMono && approx(sample.debug.frontRadius(tl.impact + tl.wave), tl.reach, 1e-9), `${tag} 冲击环半径单调增到 ${tl.reach}`);

  // 3) beat order: no scar/rock before the impact, the impact frame has the floor flash.
  const pre = planOf(sample, tl.impact - 0.02);
  h.check(!hasItem(pre, "ground-slam-scar") && !hasItem(pre, "ground-slam-rocks"), `${tag} 砸地前没有裂纹/碎石（0.10s）`);
  const impactPlan = planOf(sample, tl.impact + 0.02);
  h.check(hasItem(impactPlan, "ground-slam-scar") && hasItem(impactPlan, "ground-slam-flash"), `${tag} 砸地帧出现凹陷裂纹与地面闪光项`);

  // 4) the impact frame flashes white on the real feet anchor pixel (3 px tolerance).
  const centerPx = project(center);
  const flashTrace = traceOf(sample, tl.impact + 0.01);
  const flashLuma = maxLumaNear(flashTrace, centerPx.x, centerPx.y, 3);
  h.check(flashLuma > 0.9 && covered(flashTrace, centerPx.x, centerPx.y, 3), `${tag} 砸地帧脚点锚点邻域是白色爆闪（最亮 luma ${flashLuma.toFixed(2)}）`);

  // 5) rocks are bodies with a real height: airborne after the impact, settling on the floor.
  const rocks = sample.debug.rocksOf(resolver, sample.defaultSeed);
  const airRocks = rocks.filter((r) => r.body.zAt(tl.impact + 0.2) > 5).length;
  h.check(rocks.length >= 14 && airRocks > 0 && Math.max(...rocks.map((r) => r.peakZ)) > 30, `${tag} 碎石有真实 z（砸地后 0.2s 有 ${airRocks} 块在空中，最高峰值 z=${Math.max(...rocks.map((r) => r.peakZ)).toFixed(0)}）`);
  h.check(
    rocks.every((r) => r.body.zAt(r.landT + 2.2) < 0.01 && r.landT > tl.impact && r.landT < tl.duration),
    `${tag} 碎石在时长内落地并停稳（z≈0，最晚 landT=${Math.max(...rocks.map((r) => r.landT)).toFixed(2)}s）`,
  );

  // 6) grit lands exactly on the floor (no bounce residual).
  const grit = sample.debug.gritOf(resolver, sample.defaultSeed);
  h.check(
    grit.length >= 30 && grit.every((g) => g.body.zAt(g.body.landT + 1e-6) === 0 && g.body.landT > tl.impact),
    `${tag} 全部砂砾落地后 z 严格为 0`,
  );

  // 7) the rocks are split into ground-depth buckets that sort around the caster (upstream drawBack/draw split).
  const midPlan = planOf(sample, tl.impact + 1.2);
  const casterEntry = midPlan.entries.find((entry) => entry.label === "caster");
  const rockEntries = midPlan.entries.filter((entry) => String(entry.label).startsWith("ground-slam-rocks-"));
  h.check(rockEntries.length >= 3, `${tag} 碎石按地面深度分桶（${rockEntries.length} 桶）`);
  h.check(
    !!casterEntry && rockEntries.some((entry) => entry.sortY < casterEntry.sortY) && rockEntries.some((entry) => entry.sortY > casterEntry.sortY),
    `${tag} 碎石既有在施法者之后层也有在其之前层（真实深度排序，非单一图层）`,
  );

  // 8) the cracks glow hot then cool to soot.
  const hotLuma = maxReadLumaNear(traceOf(sample, tl.impact + 0.03), centerPx.x, centerPx.y, 6);
  const coolLuma = maxReadLumaNear(traceOf(sample, 2.4), centerPx.x, centerPx.y, 6);
  h.check(hotLuma > coolLuma + 0.2, `${tag} 裂纹由白热冷却成焦黑（0.15s luma ${hotLuma.toFixed(2)} > 2.4s luma ${coolLuma.toFixed(2)}）`);

  // 9) eight directions render the same effect frame.
  const dirs = eightDirectionsEqual(sample, 0.8);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  // 10) tail / end contract.
  const late = planOf(sample, tl.duration - 1e-3);
  h.check(hasItem(late, "ground-slam-scar"), `${tag} 结束前一帧仍有焦痕/裂纹贴地项`);
  h.check(sample.frameAt(tl.duration, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, sample);
}

// ---------------------------------------------------------------------------------------------------------------
// holy/smite — light hammer from above onto the target's chest anchor + ground halo
// ---------------------------------------------------------------------------------------------------------------
async function checkSmite() {
  const tag = "[smite]";
  h.section("smite — case assertions");
  const sample = smite;
  const tl = sample.debug.timeline;
  const resolver = makeResolver(host);

  // 1) the chest contact and the ground halo are the real host anchors at the landing time.
  const hit = sample.debug.hitPointOf(resolver);
  const ground = sample.debug.groundPointOf(resolver);
  const anchorHit = anchorOfHost(host, "target", "hit", tl.hit);
  const anchorFeet = anchorOfHost(host, "target", "feet", tl.hit);
  h.check(same(hit, anchorHit), `${tag} 命中点 == 目标 hit@hit 场景锚点（Δ=${delta(hit, anchorHit).toExponential(1)}）`);
  h.check(same(ground, anchorFeet), `${tag} 地面光晕中心 == 目标 feet@hit 场景锚点（Δ=${delta(ground, anchorFeet).toExponential(1)}）`);

  // 2) the hammer falls from above the frame to the exact chest anchor.
  const tipAtMark = sample.debug.hammerTip(resolver, tl.mark);
  const tipBeforeHit = sample.debug.hammerTip(resolver, tl.hit - 0.01);
  const tipAtHit = sample.debug.hammerTip(resolver, tl.hit);
  const topPx = project({ x: hit.x, y: hit.y, z: tl.topZ });
  h.check(approx(tipAtMark.z, tl.topZ, 1e-9) && tipBeforeHit.z > hit.z, `${tag} 光锤从天顶（z=${tipAtMark.z}）加速下落（命中前 z=${tipBeforeHit.z.toFixed(1)}）`);
  h.check(topPx.y < 0, `${tag} 光锤顶端出画（投影 y=${topPx.y.toFixed(1)} < 0）`);
  h.check(same(tipAtHit, hit), `${tag} 命中时刻光锤末端 == 目标胸口锚点（Δ=${delta(tipAtHit, hit).toExponential(1)}）`);

  // 3) the landing frame is a white flash covering the real chest pixel (3 px tolerance).
  const hitPx = project(hit);
  const hitTrace = traceOf(sample, tl.hit + 0.02);
  const hitLuma = maxLumaNear(hitTrace, hitPx.x, hitPx.y, 3);
  h.check(hitLuma > 0.9 && covered(hitTrace, hitPx.x, hitPx.y, 3), `${tag} 命中帧胸口锚点邻域是白色圣光爆闪（最亮 luma ${hitLuma.toFixed(2)}）`);

  // 4) the ground halo is anchored on the real feet point and lights the floor.
  const groundPx = project(ground);
  const groundItem = itemOf(planOf(sample, tl.hit + 0.05), "smite-ground");
  h.check(!!groundItem && same({ ...groundItem.groundPoint, z: 0 }, { ...ground, z: 0 }), `${tag} 地面光晕贴地项以 feet@hit 为圆心`);
  const haloLuma = maxLumaNear(traceOf(sample, tl.hit + 0.05), groundPx.x, groundPx.y, 3);
  h.check(haloLuma > 0.4, `${tag} 命中后脚点地面被圣光晕覆盖（最亮 luma ${haloLuma.toFixed(2)} > 0.4）`);

  // 5) the mark closes in before the hit (upstream oval) and leaves content before the hammer lands.
  const marks = [0, 0.1, 0.2, 0.3, tl.mark].map((t) => sample.debug.markRadius(t));
  h.check(marks[0] === 26 && monotone(marks.map((r) => -r)) && approx(marks[marks.length - 1], 8, 1e-6), `${tag} 地面标记环自 26 收到 8 世界单位（${marks.map((r) => r.toFixed(1)).join("/")}）`);
  h.check(traceOf(sample, 0.2).fills.length > 0, `${tag} 光锤落下前地面标记已在绘制`);

  // 6) the stone chips are bodies with a real height and an exact floor landing.
  const chips = sample.debug.chipsOf(resolver, sample.defaultSeed);
  const airChips = chips.filter((c) => c.body.zAt(tl.hit + 0.1) > 2).length;
  h.check(chips.length >= 12 && airChips > 0, `${tag} 碎石有真实 z（命中后 0.1s 仍有 ${airChips} 块在空中）`);
  h.check(
    chips.every((c) => c.body.zAt(c.body.landT + 1e-6) === 0 && c.body.landT > tl.hit && c.body.landT < tl.duration),
    `${tag} 碎石落地后 z 严格为 0 且在时长内落地`,
  );

  // 7) the cracks cool from white-hot to dark stone.
  const hotLuma = maxReadLumaNear(traceOf(sample, tl.hit + 0.05), groundPx.x, groundPx.y, 8);
  const coolLuma = maxReadLumaNear(traceOf(sample, 2.5), groundPx.x, groundPx.y, 8);
  h.check(hotLuma > coolLuma + 0.2, `${tag} 地面裂纹由白热冷却（0.59s luma ${hotLuma.toFixed(2)} > 2.5s luma ${coolLuma.toFixed(2)}）`);

  // 8) eight directions render the same effect frame.
  const dirs = eightDirectionsEqual(sample, 0.9);
  h.check(dirs.ok, `${tag} 方向无关：八方向效果帧一致（${dirs.count} 种）`);

  // 9) tail / end contract.
  const late = planOf(sample, tl.duration - 1e-3);
  h.check(hasItem(late, "smite-ground"), `${tag} 结束前一帧仍有地面余辉项`);
  h.check(sample.frameAt(tl.duration, { seed: sample.defaultSeed, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  await checkReferencePlayer(h, sample);
}

// ---- anchor purity: a pure world translation must move the whole effect -------------------------
// Every sample in this line derives all its geometry from `resolveAnchor`; shifting the resolver by a whole number
// of world units must translate the painted envelope by exactly the projection delta (the ±3 px tolerance absorbs
// the Bayer-dither edge, which is sampled on absolute design pixels).
function checkAnchorTranslation(sample, t) {
  const tag = `[${sample.id}]`;
  const resolver = makeResolver(host);
  const SHIFT = { x: 40, y: 20 };
  const shifted = (actor, hook, time = 0) => {
    const p = resolver(actor, hook, time);
    return { x: p.x + SHIFT.x, y: p.y + SHIFT.y, z: p.z ?? 0 };
  };
  const base = drawItems(sample.frameAt(t, { seed: sample.defaultSeed, resolveAnchor: resolver }), project);
  const moved = drawItems(sample.frameAt(t, { seed: sample.defaultSeed, resolveAnchor: shifted }), project);
  const b0 = bbox(base.fills);
  const b1 = bbox(moved.fills);
  const dx = b1.minX - b0.minX;
  const dyExpected = Math.round(SHIFT.y * 0.55);
  const dy = b1.minY - b0.minY;
  h.check(
    Math.abs(dx - SHIFT.x) <= 3 && Math.abs(dy - dyExpected) <= 3 && geometryHash(base.fills) !== geometryHash(moved.fills),
    `${tag} 锚点纯平移 (${SHIFT.x},${SHIFT.y}) 按投影平移整个画面（Δ=(${dx},${dy})，期望 (${SHIFT.x},${dyExpected})）`,
  );
}

// ---- run -------------------------------------------------------------------------------------------------------
const SAMPLES = [
  [lightningStrike, "lightning-strike"],
  [thunderclap, "thunderclap"],
  [zapHit, "zap-hit"],
  [empBlast, "emp-blast"],
  [forceField, "force-field"],
  [groundSlam, "ground-slam"],
  [smite, "smite"],
];

for (const [sample, id] of SAMPLES) {
  try {
    checkGeneric(h, host, sample, { directionSensitive: false });
  } catch (error) {
    h.fail(`[${id}] generic checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

const CASES = [
  ["lightning-strike", checkLightningStrike],
  ["thunderclap", checkThunderclap],
  ["zap-hit", checkZapHit],
  ["emp-blast", checkEmpBlast],
  ["force-field", checkForceField],
  ["ground-slam", checkGroundSlam],
  ["smite", checkSmite],
];
for (const [id, fn] of CASES) {
  try {
    await fn();
  } catch (error) {
    h.fail(`[${id}] case checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

// anchor-purity check at one representative frame per sample
const TRANSLATION_TIMES = {
  "lightning-strike": 1.2,
  thunderclap: 0.5,
  "zap-hit": 0.2,
  "emp-blast": 0.9,
  "force-field": 1.2,
  "ground-slam": 1.2,
  smite: 0.9,
};
h.section("anchor purity — world translation");
for (const [sample] of SAMPLES) {
  try {
    checkAnchorTranslation(sample, TRANSLATION_TIMES[sample.id]);
  } catch (error) {
    h.fail(`[${sample.id}] anchor purity threw: ${error && error.stack ? error.stack : error}`);
  }
}

runSuite(h, startedAt);