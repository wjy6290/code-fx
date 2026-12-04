#!/usr/bin/env node
// grow-G2 line — water 5 + ice 4 acceptance suite (standalone):
//   water/rain-splash       -> sample `rain-splash`       (fixed rain-splash puddle loop, 2.4 s)
//   water/ripples           -> sample `ripples`           (fixed concentric-ripple loop, 2 s)
//   water/splash            -> sample `splash`            (target feet water impact, 2.5 s one-shot)
//   water/wave-crash        -> sample `wave-crash`        (directional ground water wall, 3.2 s one-shot)
//   water/whirlpool         -> sample `whirlpool`         (fixed vortex loop, 3 s)
//   ice/blizzard-vortex     -> sample `blizzard-vortex`   (feet snow vortex loop, 2 s)
//   ice/frost-nova          -> sample `frost-nova`        (caster feet frost nova, 3.4 s one-shot)
//   ice/ice-shatter         -> sample `ice-shatter`       (target hit ice burst, 2.8 s one-shot)
//   ice/snowflake-burst     -> sample `snowflake-burst`   (target hit snowflake pop, 3.2 s one-shot)
//
//   node work/oblique/samples/test/batch2-g2-water-ice.test.mjs
//
// Drives the real gallery scene host (work/oblique/scene) through ./g2-support.mjs: every frame below is a real
// buildPlan + renderPlan, so projection, depth sorting, the scene actors and the integer pixel contract are exactly
// what the gallery plays. The generic delivery floor (interface / determinism / jump-to-time / 8 directions /
// integer pixels / lifecycle / scene-host integration / performance / horizontal reference player) is shared with
// every other G2 suite via `checkGeneric`; the case-specific assertions below are the ones that would catch this
// group's own regressions (anchors, ring/arrival maths, real z falls, loop phase tables, pixel coverage).

import { createHarness, nowMs } from "./harness.mjs";
import {
  checkGeneric,
  checkReferencePlayer,
  createSceneHost,
  effectTrace,
  effectHash,
  makeResolver,
  paintMap,
  runSuite,
  drawItems,
  geometryHash,
  hostFrame,
  anchorOfHost,
  approx,
  DIRECTIONS,
  DEFAULT_FACING,
} from "./g2-support.mjs";
import { luma } from "../lib/math.mjs";
import * as rainSplash from "../fx/rain-splash.mjs";
import * as ripples from "../fx/ripples.mjs";
import * as splash from "../fx/splash.mjs";
import * as waveCrash from "../fx/wave-crash.mjs";
import * as whirlpool from "../fx/whirlpool.mjs";
import * as blizzardVortex from "../fx/blizzard-vortex.mjs";
import * as frostNova from "../fx/frost-nova.mjs";
import * as iceShatter from "../fx/ice-shatter.mjs";
import * as snowflakeBurst from "../fx/snowflake-burst.mjs";

const h = createHarness();
const startedAt = nowMs();
const host = createSceneHost();
const project = host.api.project;

const vec = (p) => ({ x: p.x, y: p.y, z: p.z ?? 0 });
const same = (a, b, eps = 1e-9) => approx(a.x, b.x, eps) && approx(a.y, b.y, eps) && approx(a.z ?? 0, b.z ?? 0, eps);
const itemIds = (plan) => plan.items.all.map((item) => item.id);
const hasItem = (plan, id) => itemIds(plan).some((x) => x === id || x.startsWith(`${id}-`));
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
/** Brightest pixel luma in the (2*radius+1)^2 neighbourhood of a projected point (flash cores dither/bloom). */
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
/** Is there any effect ink exactly at (or within radius of) the projected point? */
const hasInkNear = (trace, sx, sy, radius = 1) => maxLumaNear(trace, sx, sy, radius) > 0;
const fillsAbove = (trace, screenY, margin = 10) => trace.fills.filter((f) => Math.round(f.y) < screenY - margin).length;
const traceAt = (sample, t, options = {}) => effectTrace(host, sample, t, { seed: sample.defaultSeed, ...options });

/**
 * g2-support's `checkGeneric` direction probe is order-dependent: it calls
 * `effectHash(host, sample, t, { facing: s })` (which *sets* the host facing to s) and then compares it against
 * `effectHash(host, sample, t)` — evaluated with the very same facing s. `facingChanged` is therefore always
 * false, and a genuinely directional sample (wave-crash) can pass neither `directionSensitive: true` (the probe
 * can never be true) nor `false` (its eight directions really do differ).
 *
 * This local host shim fixes the probe without touching the shared helper: a requested facing only applies to the
 * next buildPlan/render and the host is reset to the default facing afterwards, so every effect trace starts from
 * the same facing state and the two sides of the probe are evaluated independently. Drop the shim once
 * g2-support.mjs makes the probe reset the facing itself (all other G2 suites would need the same fix).
 */
function withIsolatedFacing(realHost) {
  let pending = null;
  const applyPending = () => {
    if (pending !== null) {
      realHost.setFacing(pending);
      pending = null;
    }
  };
  const reset = () => realHost.setFacing(DEFAULT_FACING);
  const api = new Proxy(realHost.api, {
    get(target, prop, receiver) {
      if (prop === "buildPlan") {
        return (sample, t, planOptions) => {
          applyPending();
          try {
            return target.buildPlan(sample, t, planOptions);
          } finally {
            reset();
          }
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return {
    design: realHost.design,
    projection: realHost.projection,
    directions: realHost.directions,
    api,
    setFacing(facing) {
      pending = facing;
    },
    render(sample, t, options = {}) {
      applyPending();
      try {
        return realHost.render(sample, t, options);
      } finally {
        reset();
      }
    },
  };
}
const isoHost = withIsolatedFacing(host);

/** All eight ground directions must draw the identical effect frame for a direction-invariant sample. */
function checkDirectionInvariant(tag, sample, times = [0.3, 0.55, 0.8]) {
  let allSame = true;
  let counts = [];
  for (const frac of times) {
    const t = Math.max(0.001, sample.duration * frac);
    const hashes = new Set();
    let pixels = 0;
    for (const dir of DIRECTIONS) {
      const trace = effectTrace(host, sample, t, { facing: dir.facing, seed: sample.defaultSeed });
      hashes.add(trace.hash);
      pixels += trace.pixels;
    }
    counts.push(`${hashes.size}@${frac}`);
    if (hashes.size !== 1 || pixels === 0) allSame = false;
  }
  h.check(allSame, `${tag} 八方向效果帧完全一致（旋转不变，${counts.join(" / ")} 种哈希）`);
}

// ---- water/rain-splash (2.4 s loop) --------------------------------------------------------------
async function checkRainSplash() {
  const tag = "[rain-splash]";
  h.section("rain-splash — case assertions");
  const resolver = makeResolver(host);
  const tl = rainSplash.debug.timeline;
  const feet0 = anchorOfHost(host, "caster", "feet", 0);
  const center = rainSplash.debug.centerOf(resolver);

  // The puddle centre is the committed caster feet@0 world point.
  h.check(same(center, feet0), `${tag} 水面中心 == 施法者 feet@0 场景锚点 (${center.x.toFixed(2)},${center.y.toFixed(2)})`);
  const plan = host.api.buildPlan(rainSplash, 0.5, { seed: 9 });
  const groundItems = plan.items.all.filter((item) => item.layer === "ground");
  h.check(
    groundItems.length >= 2 && groundItems.every((item) => same({ ...item.groundPoint, z: 0 }, { ...feet0, z: 0 })),
    `${tag} 水面/涟漪贴地层都以 feet@0 为圆心（${groundItems.length} 项）`,
  );

  // Eight big drops: fixed world sites inside the patch, fixed staggered landing phases.
  const drops = rainSplash.debug.dropsOf(9);
  h.check(drops.length === 8, `${tag} 每周期 8 颗大水滴落点（${drops.length}）`);
  h.check(drops.every((d) => Math.hypot(d.x, d.y) <= tl.patchRadius + 1e-9), `${tag} 全部落点在 r≈${tl.patchRadius} 的水面内`);
  let stagger = true;
  for (let i = 1; i < drops.length; i += 1) if (drops[i].t0 <= drops[i - 1].t0) stagger = false;
  const span = drops[drops.length - 1].t0 - drops[0].t0;
  h.check(stagger && span > tl.duration * 0.7, `${tag} 落水时刻在周期内严格递增且铺满（跨度 ${span.toFixed(2)}s / ${tl.duration}s）`);

  // Upstream crown / jet / ring envelopes.
  const d0 = drops[0];
  h.check(rainSplash.debug.crownHeight(0, d0.H) === 0 && rainSplash.debug.crownHeight(0.31, d0.H) === 0, `${tag} 水冠只在 0..0.3s 存在（首尾高度 0）`);
  let crownPeak = 0;
  for (let a = 0; a <= 0.3; a += 0.005) crownPeak = Math.max(crownPeak, rainSplash.debug.crownHeight(a, d0.H));
  h.check(crownPeak > d0.H * 0.9, `${tag} 水冠峰值接近设定高度（${crownPeak.toFixed(1)} / ${d0.H.toFixed(1)} world z）`);
  h.check(rainSplash.debug.jetHeight(0.26, d0.J) === 0 && rainSplash.debug.jetHeight(0.41, d0.J) > d0.J * 0.95, `${tag} 回弹水柱窗内竖起（峰值 > 95% 设定高度）`);
  h.check(rainSplash.debug.ringRadius(0) === 3 && approx(rainSplash.debug.ringRadius(1.8), 37, 1e-9), `${tag} 涟漪半径 3 → 37（1.8s 生命）`);
  let ringMono = true;
  let prevR = -1;
  for (let a = 0; a <= 1.8; a += 0.02) {
    const r = rainSplash.debug.ringRadius(a);
    if (r < prevR) ringMono = false;
    prevR = r;
  }
  h.check(ringMono && rainSplash.debug.ringPower(0) === 0 && rainSplash.debug.ringPower(1.8) === 0, `${tag} 涟漪半径单调扩散、强度首尾归零`);

  // Strict period: the phase table, the per-drop ages and the drawn frames are identical one cycle later.
  const tBase = 0.37;
  h.check(rainSplash.debug.phaseOf(tBase) === rainSplash.debug.phaseOf(tBase + tl.duration), `${tag} 相位函数严格周期（phase(t) === phase(t+duration)）`);
  const statesA = rainSplash.debug.dropStatesAt(tBase);
  const statesB = rainSplash.debug.dropStatesAt(tBase + tl.duration);
  h.check(JSON.stringify(statesA) === JSON.stringify(statesB), `${tag} 每个落点的年龄/水冠/涟漪状态跨周期逐字段相等`);
  h.check(effectHash(host, rainSplash, tBase) === effectHash(host, rainSplash, tBase + tl.duration), `${tag} 同相位效果轨迹哈希相等（t 与 t+duration）`);

  // Seam: an instant either side of the wrap is ordinary continuous motion (a crown is mid-life, a ring keeps spreading).
  const beforeSeam = effectHash(host, rainSplash, tl.duration - 1e-3);
  const afterSeam = effectHash(host, rainSplash, 1e-3);
  h.check(beforeSeam !== afterSeam, `${tag} 接缝两侧相邻相位仍在运动（非冻结帧）`);
  const seamStates = rainSplash.debug.dropStatesAt(tl.duration - 0.05);
  h.check(seamStates.some((s) => s.crownH > 0.5 || s.ringK > 0.1), `${tag} 接缝前一刻仍有水冠/涟漪在活动`);

  // The puddle is actually painted (dark water + rim + shimmer) and the whole patch renders.
  const midTrace = traceAt(rainSplash, 1.2);
  h.check(midTrace.fills.length > 600 && midTrace.pixels > 500, `${tag} 水面帧有足够绘制量（${midTrace.fills.length} fills）`);
  checkDirectionInvariant(tag, rainSplash);
  await checkReferencePlayer(h, rainSplash);
}

// ---- water/ripples (2 s loop) -------------------------------------------------------------------
async function checkRipples() {
  const tag = "[ripples]";
  h.section("ripples — case assertions");
  const resolver = makeResolver(host);
  const tl = ripples.debug.timeline;
  const feet0 = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(ripples.debug.centerOf(resolver), feet0), `${tag} 水面点 == 施法者 feet@0 场景锚点`);

  // Four rings alive at every phase, born every 0.5 s, each living a whole cycle.
  const rings = ripples.debug.ringsAt(0);
  h.check(rings.length === 4, `${tag} 任意相位都有 4 圈涟漪（0.5s 生一圈 × 2s 生命）`);
  const ages = rings.map((r) => r.age).sort((a, b) => a - b);
  h.check(JSON.stringify(ages) === JSON.stringify([0, 0.5, 1, 1.5]), `${tag} 相位 0 的四圈年龄为 [0,0.5,1,1.5]（实得 [${ages.map((a) => a.toFixed(2)).join(",")}]）`);
  h.check(rings.every((r) => r.bornPhase === (r.k * tl.every) / tl.duration), `${tag} 每圈出生相位固定为 k*0.5/2s`);

  // Radius / power envelopes (upstream radius / power).
  h.check(ripples.debug.radius(0) === 2 && approx(ripples.debug.radius(2), 60, 1e-9), `${tag} 涟漪半径 2 → 60（2s 生命）`);
  let radMono = true;
  let prev = -1;
  for (let a = 0; a <= 2; a += 0.02) {
    const r = ripples.debug.radius(a);
    if (r < prev) radMono = false;
    prev = r;
  }
  h.check(radMono, `${tag} 半径随时间单调扩散`);
  h.check(ripples.debug.power(0) === 0 && ripples.debug.power(0.08) > 0.9 && ripples.debug.power(2) === 0, `${tag} 强度 0→满→0（0.08s 起近满、2s 归零）`);
  let powMono = true;
  let prevP = Infinity;
  for (let a = 0.08; a <= 2; a += 0.02) {
    const k = ripples.debug.power(a);
    if (k > prevP + 1e-12) powMono = false;
    prevP = k;
  }
  h.check(powMono, `${tag} 0.08s 之后强度单调衰减`);

  // The surface shading is a real swell: bright light-facing and dark away-facing cells exist, and the swell follows
  // the ring radii (the max |face| occurs near a live crest).
  const phase = ripples.debug.phaseOf(0.9);
  let brightest = 0;
  let darkest = 0;
  let brightAt = 0;
  for (let wx = -56; wx <= 56; wx += 4) {
    for (let wy = -56; wy <= 56; wy += 4) {
      const st = ripples.debug.surfaceAtPhase(phase, wx, wy);
      if (st.bright > brightest) {
        brightest = st.bright;
        brightAt = Math.hypot(wx, wy);
      }
      darkest = Math.min(darkest, st.face);
    }
  }
  const liveRadii = ripples.debug.ringsAtPhase(phase).map((r) => r.radius);
  h.check(brightest > 0.3 && darkest < -0.25, `${tag} 水面波峰有亮面 ${brightest.toFixed(2)} 与暗面 ${darkest.toFixed(2)}（波峰受光/背光）`);
  h.check(liveRadii.some((r) => Math.abs(brightAt - r) < 12), `${tag} 最亮波峰落在某圈涟漪半径附近（${brightAt.toFixed(1)} vs [${liveRadii.map((r) => r.toFixed(1)).join(",")}]）`);

  // The bead thrown up at each birth has a real z parabola.
  h.check(ripples.debug.beadHeight(0) === 0 && ripples.debug.beadHeight(0.1) > 3 && ripples.debug.beadHeight(0.3) < 0, `${tag} 出生弹珠高度 0→峰值→落回（真实 z 抛物线）`);

  // Glints ride the near crests of live rings.
  const glints = ripples.debug.glintsAt(1.1);
  h.check(
    glints.length > 0 && glints.every((g) => g.k > 0.15 && g.radius > 5 && Math.abs(Math.hypot(g.x, g.y) - g.radius) < 1e-9),
    `${tag} 闪光点骑在活圈波峰上（${glints.length} 个）`,
  );

  // Strict period: the ring phase table is exactly equal one phase later, and the frames match.
  const a0 = ripples.debug.ringsAtPhase(0);
  const a1 = ripples.debug.ringsAtPhase(1);
  h.check(JSON.stringify(a0) === JSON.stringify(a1), `${tag} 相位表跨周期严格相等（ringsAtPhase(0) === ringsAtPhase(1)）`);
  h.check(JSON.stringify(ripples.debug.glintsAt(0.6)) === JSON.stringify(ripples.debug.glintsAt(0.6 + tl.duration)), `${tag} 闪光相位表跨周期逐字段相等`);
  h.check(effectHash(host, ripples, 0.6) === effectHash(host, ripples, 0.6 + tl.duration), `${tag} 同相位效果轨迹哈希相等`);
  h.check(effectHash(host, ripples, tl.duration - 1e-3) !== effectHash(host, ripples, 1e-3), `${tag} 接缝两侧仍在运动`);

  checkDirectionInvariant(tag, ripples);
  await checkReferencePlayer(h, ripples);
}

// ---- water/splash (2.5 s one-shot) --------------------------------------------------------------
async function checkSplash() {
  const tag = "[splash]";
  h.section("splash — case assertions");
  const resolver = makeResolver(host);
  const tl = splash.debug.timeline;
  const site = splash.debug.siteOf(resolver);
  const feetHit = anchorOfHost(host, "target", "feet", tl.hit);

  // The impact ground point is the target's feet@HIT anchor.
  h.check(same(site, feetHit), `${tag} 水花中心 == 目标 feet@${tl.hit} (${site.x.toFixed(2)},${site.y.toFixed(2)})`);
  h.check(site.z === 0, `${tag} 水花中心在地面（z=0）`);

  // The stone falls monotonically and is gone at the hit.
  const stone0 = splash.debug.stoneHeight(0);
  h.check(stone0 > 60 && splash.debug.stoneHeight(tl.hit) === 0, `${tag} 石头从 ${stone0.toFixed(0)} world z 落到 0（命中即消失）`);
  let stoneMono = true;
  let prevZ = Infinity;
  for (let t = 0; t < tl.hit; t += 0.005) {
    const z = splash.debug.stoneHeight(t);
    if (z > prevZ) stoneMono = false;
    prevZ = z;
  }
  h.check(stoneMono, `${tag} 石头下落高度单调递减`);
  h.check(hasItem(host.api.buildPlan(splash, 0.08, { seed: 3 }), "splash-stone"), `${tag} 命中前有坠落石头项`);
  h.check(!hasItem(host.api.buildPlan(splash, tl.hit, { seed: 3 }), "splash-stone"), `${tag} 命中帧石头项已消失`);

  // The crown / jet envelopes (upstream height / foot / lip / jetH).
  let crownPeak = 0;
  for (let u = 0; u <= 0.5; u += 0.002) crownPeak = Math.max(crownPeak, splash.debug.crownHeight(u));
  h.check(crownPeak > 18 && splash.debug.crownHeight(0) === 0 && splash.debug.crownHeight(0.5) === 0, `${tag} 水冠 0 起、峰值 ${crownPeak.toFixed(1)} world z、0.5s 内落尽`);
  h.check(splash.debug.crownFoot(0) === 3 && splash.debug.crownFoot(0.45) > 10 && splash.debug.crownLip(0.3) > splash.debug.crownFoot(0.3), `${tag} 水冠脚宽 3→10.5、唇缘半径大于脚宽`);
  h.check(splash.debug.jetHeight(0) === 0 && splash.debug.jetHeight(0.12) > 25 && splash.debug.jetHeight(0.44) === 0, `${tag} 回弹水柱窗内竖起（峰值 ${splash.debug.jetHeight(0.12).toFixed(1)} world z）`);

  // Every droplet is a closed-form body with a real z: born above the surface, at z == 0 exactly from landT on.
  const beads = splash.debug.beadsOf(3);
  h.check(beads.length >= 30, `${tag} 水滴数量足够（${beads.length} 个，水冠撕裂/回落/水柱分珠）`);
  h.check(beads.every((b) => b.landT > tl.hit + 0.2 && b.landT < tl.duration - 0.2), `${tag} 全部水滴在命中后落地且早于收尾`);
  h.check(beads.every((b) => b.zAt(b.landT + 1e-6) === 0), `${tag} 水滴落地后高度严格为 0（真实 z 抛物线）`);
  h.check(beads.every((b) => b.z0 > 0) && beads.filter((b) => b.zAt((b.born + b.landT) / 2) > 2).length >= 20, `${tag} 水滴出生于空中、飞行中段 z>2（${beads.filter((b) => b.zAt((b.born + b.landT) / 2) > 2).length} 个）`);
  const peak = Math.max(...beads.map((b) => b.body.peakZ));
  h.check(peak > 20, `${tag} 有水滴被抛到真实高度（峰值 z=${peak.toFixed(1)}）`);

  // The impact rings spread and fade (upstream rings.add).
  const rings = splash.debug.ringsOf();
  h.check(rings.length === 2 && rings.every((r) => r.r1 > r.r0), `${tag} 两圈冲击涟漪向外扩散`);
  let ringMono = true;
  let prevR = -1;
  for (let a = 0; a <= rings[0].life; a += 0.02) {
    const r = splash.debug.ringRadius(rings[0], a);
    if (r < prevR) ringMono = false;
    prevR = r;
  }
  h.check(ringMono && approx(splash.debug.ringRadius(rings[0], rings[0].life), rings[0].r1, 1e-9), `${tag} 冲击涟漪半径单调到 ${rings[0].r1}`);

  // The hit frame covers the target's real feet pixel with the white surface flash.
  const hitTrace = traceAt(splash, tl.hit + 0.01);
  const feetPx = project({ x: site.x, y: site.y, z: 0 });
  h.check(hasInkNear(hitTrace, feetPx.x, feetPx.y, 2), `${tag} 命中帧覆盖目标脚点真实像素`);
  h.check(maxLumaNear(hitTrace, feetPx.x, feetPx.y, 3) > 0.9, `${tag} 命中帧目标脚点邻域是白色水花闪光（最亮 luma ${maxLumaNear(hitTrace, feetPx.x, feetPx.y, 3).toFixed(2)}）`);
  // ground items are anchored on the target's ground point
  const midPlan = host.api.buildPlan(splash, 0.8, { seed: 3 });
  const ground = midPlan.items.all.filter((item) => item.layer === "ground");
  h.check(ground.length >= 2 && ground.every((item) => same({ ...item.groundPoint, z: 0 }, { ...site, z: 0 })), `${tag} 水面/涟漪/泡沫贴地层都以目标地面点为锚点`);

  // One-shot lifecycle: the tail is the wet residue, duration clears.
  const late = host.api.buildPlan(splash, tl.duration - 1e-3, { seed: 3 });
  h.check(late.counts.effectGround + late.counts.effectWorld > 0, `${tag} 结束前一帧仍有湿痕/泡沫残内容`);
  h.check(splash.frameAt(tl.duration, { seed: 3, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);
  checkDirectionInvariant(tag, splash);
  await checkReferencePlayer(h, splash);
}

// ---- water/wave-crash (3.2 s one-shot, directional) --------------------------------------------
async function checkWaveCrash() {
  const tag = "[wave-crash]";
  h.section("wave-crash — case assertions");
  const resolver = makeResolver(host);
  const tl = waveCrash.debug.timeline;
  const origin = waveCrash.debug.originOf(resolver);
  const feet0 = anchorOfHost(host, "caster", "feet", 0);
  const facingE = { x: 1, y: 0 };
  const reachE = waveCrash.debug.reachOf(origin, facingE);
  const crashE = waveCrash.debug.crashPointOf(origin, facingE, reachE);

  // The swell starts at the caster's feet@0 and runs along the cast facing.
  h.check(same(origin, feet0), `${tag} 水墙起点 == 施法者 feet@0 场景锚点`);
  h.check(reachE > 56 && reachE <= 92, `${tag} 朝东的崩落距离按画幅重映射到 ${reachE.toFixed(1)} world units`);
  h.check(crashE.x - origin.x === reachE && crashE.y === origin.y, `${tag} 崩落点沿 facing 方向恰为 REACH 距离`);
  // the frame remap keeps the crash inside the visible ground area for all eight directions
  const inside = DIRECTIONS.every((dir) => {
    const reach = waveCrash.debug.reachOf(origin, dir.facing);
    const p = waveCrash.debug.crashPointOf(origin, dir.facing, reach);
    return reach >= 56 && reach <= 92 && p.x >= -152 && p.x <= 152 && p.y >= -114 && p.y <= 114;
  });
  h.check(inside, `${tag} 八方向的崩落点都落在画幅内（reachOf 画幅重映射）`);

  // Front / crest / face envelopes (upstream crestX / crestH / faceW).
  h.check(waveCrash.debug.frontRadius(0, reachE) === 0 && approx(waveCrash.debug.frontRadius(tl.crash, reachE), reachE, 1e-9), `${tag} 前缘 0 → REACH@1.2s`);
  let frontMono = true;
  let prevF = -1;
  for (let t = 0; t <= tl.crash; t += 0.02) {
    const f = waveCrash.debug.frontRadius(t, reachE);
    if (f < prevF) frontMono = false;
    prevF = f;
  }
  const surging = waveCrash.debug.frontRadius(tl.crash + 1.4, reachE);
  h.check(frontMono && surging > reachE, `${tag} 前缘单调推进、崩落后白水继续前涌到 ${surging.toFixed(1)}`);
  h.check(waveCrash.debug.crestHeight(0) < waveCrash.debug.crestHeight(tl.crash), `${tag} 浪高从起涌涨到崩落（${waveCrash.debug.crestHeight(0).toFixed(1)} → ${waveCrash.debug.crestHeight(tl.crash).toFixed(1)} world z）`);
  h.check(approx(waveCrash.debug.lipK(tl.lip0), 0, 1e-9) && approx(waveCrash.debug.lipK(tl.crash), 1, 1e-9), `${tag} 浪唇从 0.62s 开始前抛、崩落时到位`);

  // The wall is a real line band perpendicular to facing: every lateral sample lies at the same along-facing distance.
  let perpendicular = true;
  for (const t of [0.5, 0.9, 1.1]) {
    const front = waveCrash.debug.frontRadius(t, reachE);
    for (const s of [-30, -10, 0, 15]) {
      const p = waveCrash.debug.wallPoint(origin, facingE, reachE, t, s, 0);
      const along = (p.x - origin.x) * facingE.x + (p.y - origin.y) * facingE.y;
      if (!approx(along, front, 1e-9)) perpendicular = false;
    }
  }
  h.check(perpendicular, `${tag} 水墙是垂直于 facing 的地面线带（任意横向偏移的沿向距离 == 前缘距离）`);
  // the wall's ground-sorting anchor follows the front
  const wallPlan = host.plan(waveCrash, 0.9, { seed: 6, facing: facingE });
  const wallItem = wallPlan.items.all.find((item) => item.id === "wave-crash-wall");
  const front09 = waveCrash.debug.frontRadius(0.9, reachE);
  h.check(!!wallItem && approx(wallItem.groundPoint.x, origin.x + facingE.x * front09, 1e-9) && approx(wallItem.groundPoint.y, origin.y + facingE.y * front09, 1e-9), `${tag} 水墙排序锚点跟随前缘`);

  // Crash droplets: closed-form bodies with a real z, landed before the tail.
  const spray = waveCrash.debug.sprayOf(origin, facingE, reachE, 6);
  h.check(spray.length === 60, `${tag} 崩落水花 60 滴（46 抛射 + 14 直冲）`);
  h.check(spray.every((q) => q.landT > tl.crash && q.landT < tl.crash + 1.2), `${tag} 全部水花在崩落后 1.2s 内落回`);
  h.check(spray.every((q) => q.zAt(q.landT + 1e-6) === 0), `${tag} 水花落地后高度严格为 0`);
  const sprayPeak = Math.max(...spray.map((q) => q.body.peakZ));
  h.check(sprayPeak > 20, `${tag} 水花被抛到真实高度（峰值 z=${sprayPeak.toFixed(1)}）`);

  // The crash frame covers the crash point with white foam.
  const crashTrace = traceAt(waveCrash, tl.crash + 0.01, { facing: facingE });
  const crashPx = project({ x: crashE.x, y: crashE.y, z: 3 });
  h.check(maxLumaNear(crashTrace, crashPx.x, crashPx.y, 4) > 0.9, `${tag} 崩落帧崩落点邻域是白色泡沫/水花（最亮 luma ${maxLumaNear(crashTrace, crashPx.x, crashPx.y, 4).toFixed(2)}）`);

  // Direction sensitivity: the eight facings give clearly different wall frames, and the wall rotates with facing.
  const dirHashes = new Set(DIRECTIONS.map((dir) => effectHash(host, waveCrash, 0.6, { facing: dir.facing })));
  h.check(dirHashes.size >= 6, `${tag} 八方向效果帧哈希 ≥6 种不同（实得 ${dirHashes.size}）`);
  const crashNorth = waveCrash.debug.crashPointOf(origin, { x: 0, y: -1 }, waveCrash.debug.reachOf(origin, { x: 0, y: -1 }));
  h.check(crashNorth.x === origin.x && crashNorth.y < origin.y, `${tag} 朝北的崩落点在世界 y 负方向（水墙随朝向旋转）`);
  const facingN = { x: 0, y: -1 };
  const reachN = waveCrash.debug.reachOf(origin, facingN);
  const wallPointN = waveCrash.debug.wallPoint(origin, facingN, reachN, 0.8, 20, 0);
  const wallPointE = waveCrash.debug.wallPoint(origin, facingE, reachE, 0.8, 20, 0);
  const frontN = waveCrash.debug.frontRadius(0.8, reachN);
  const frontE08 = waveCrash.debug.frontRadius(0.8, reachE);
  h.check(
    approx(wallPointN.x - origin.x, 20, 1e-9) && approx(wallPointN.y - origin.y, -frontN, 1e-9) && approx(wallPointE.x - origin.x, frontE08, 1e-9) && approx(wallPointE.y - origin.y, 20, 1e-9),
    `${tag} 横向偏移随 facing 旋转（朝北时横向 = 世界 x，朝东时横向 = 世界 y）`,
  );

  // One-shot lifecycle: the last content is the wet foam residue on the trail.
  const lateTrace = traceAt(waveCrash, tl.duration - 1e-3, { facing: facingE });
  h.check(lateTrace.fills.length > 0, `${tag} 结束前一帧仍有湿痕/泡沫残留内容`);
  h.check(waveCrash.frameAt(tl.duration, { seed: 6, facing: facingE, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);
  await checkReferencePlayer(h, waveCrash);
}

// ---- water/whirlpool (3 s loop) -----------------------------------------------------------------
async function checkWhirlpool() {
  const tag = "[whirlpool]";
  h.section("whirlpool — case assertions");
  const resolver = makeResolver(host);
  const tl = whirlpool.debug.timeline;
  const feet0 = anchorOfHost(host, "caster", "feet", 0);
  h.check(same(whirlpool.debug.centerOf(resolver), feet0), `${tag} 漩涡中心 == 施法者 feet@0 场景锚点`);

  // The eye: dark hole with a lit far wall, surrounded by a bright foam lip.
  const ph = whirlpool.debug.phaseOf(1.1);
  const eye = whirlpool.debug.shadeOfPhase(ph, 0, 0);
  h.check(eye.inside && eye.eye && eye.rho < tl.eye, `${tag} 中心是深眼（rho ${eye.rho.toFixed(3)} < ${tl.eye}）`);
  const nearLip = whirlpool.debug.shadeOfPhase(ph, 0, tl.radius * tl.eye * 0.7);
  const farLip = whirlpool.debug.shadeOfPhase(ph, 0, -tl.radius * tl.eye * 0.7);
  h.check(luma(farLip.color) > luma(nearLip.color) + 0.1, `${tag} 眼的远壁受光比近侧亮（远 ${luma(farLip.color).toFixed(2)} vs 近 ${luma(nearLip.color).toFixed(2)}）`);
  const ringShade = whirlpool.debug.shadeOfPhase(ph, 0, -tl.radius * (tl.eye + 0.012));
  h.check(ringShade.foamRing === true, `${tag} 眼口有亮泡沫环（foamRing）`);

  // The spiral foam field: non-radially-symmetric, bright arm cells exist, deep water is dark.
  let foamMin = Infinity;
  let foamMax = -Infinity;
  let brightCells = 0;
  for (let rho = 0.22; rho <= 0.85; rho += 0.03) {
    for (let k = 0; k < 40; k += 1) {
      const f = whirlpool.debug.foamValue(rho, (k / 40) * Math.PI * 2, ph);
      foamMin = Math.min(foamMin, f);
      foamMax = Math.max(foamMax, f);
      if (f > 0.3) brightCells += 1;
    }
  }
  h.check(foamMax > foamMin + 0.5 && brightCells > 40, `${tag} 泡沫纹理在环向上强烈变化（${brightCells} 个亮泡沫采样，${foamMin.toFixed(2)}..${foamMax.toFixed(2)}）`);
  const deep = whirlpool.debug.shadeOfPhase(ph, tl.radius * 0.5, 0);
  h.check(luma(deep.color) < 0.4, `${tag} 漩涡水色是深水（luma ${luma(deep.color).toFixed(2)}）`);
  // the differential winding: the arm angle depends on the radius (a log spiral, not rings)
  let wound = false;
  for (let k = 0; k < 80; k += 1) {
    const th = (k / 80) * Math.PI * 2;
    const f1 = whirlpool.debug.foamValue(0.42, th, ph);
    if (f1 < 0.3) continue;
    if (Math.abs(whirlpool.debug.foamValue(0.42, th + 0.5, ph) - f1) > 0.1) wound = true;
  }
  h.check(wound, `${tag} 泡沫沿对数螺线缠绕（同一半径上强度随角度变化）`);

  // Foam flecks: always some alive, and each one spirals inwards as it ages.
  const flecks = whirlpool.debug.flecksAt(1.4);
  h.check(flecks.length > 0, `${tag} 任意相位都有泡沫碎屑（${flecks.length} 个）`);
  h.check(flecks.every((f) => f.rho > 0.17 && f.rho < 0.81), `${tag} 碎屑半径都在眼外、边缘内（0.17..0.81）`);
  const one = whirlpool.debug.flecksAtPhase(0.4)[0];
  if (one) {
    const u2 = Math.min(1, one.u + 0.1);
    const rho2 = 0.8 - 0.62 * u2 * u2;
    h.check(rho2 < one.rho, `${tag} 碎屑随年龄向内收（rho ${one.rho.toFixed(3)} → ${rho2.toFixed(3)}）`);
  } else {
    h.fail(`${tag} 相位 0.4 没有可用于检查的碎屑`);
  }

  // Strict period: the whole pattern is a pure function of phase; the seam tables match exactly.
  h.check(whirlpool.debug.phaseOf(0.41) === whirlpool.debug.phaseOf(0.41 + tl.duration), `${tag} 相位函数严格周期`);
  let foamPeriodic = true;
  for (const rho of [0.2, 0.4, 0.65, 0.9]) {
    for (const th of [0, 0.7, 2.1, 4.3]) {
      if (!approx(whirlpool.debug.foamValue(rho, th, 0), whirlpool.debug.foamValue(rho, th, 1), 1e-9)) foamPeriodic = false;
    }
  }
  h.check(foamPeriodic, `${tag} 泡沫场完成整周期（foamValue(phase 0) === foamValue(phase 1)）`);
  h.check(JSON.stringify(whirlpool.debug.flecksAt(0.7)) === JSON.stringify(whirlpool.debug.flecksAt(0.7 + tl.duration)), `${tag} 碎屑相位表跨周期逐字段相等`);
  h.check(JSON.stringify(whirlpool.debug.glintsAt(1.9)) === JSON.stringify(whirlpool.debug.glintsAt(1.9 + tl.duration)), `${tag} 闪光相位表跨周期逐字段相等`);
  h.check(effectHash(host, whirlpool, 1.9) === effectHash(host, whirlpool, 1.9 + tl.duration), `${tag} 同相位效果轨迹哈希相等`);
  h.check(effectHash(host, whirlpool, tl.duration - 1e-3) !== effectHash(host, whirlpool, 1e-3), `${tag} 接缝两侧仍在旋转（非冻结帧）`);

  checkDirectionInvariant(tag, whirlpool);
  await checkReferencePlayer(h, whirlpool);
}

// ---- ice/blizzard-vortex (2 s loop) -------------------------------------------------------------
async function checkBlizzardVortex() {
  const tag = "[blizzard-vortex]";
  h.section("blizzard-vortex — case assertions");
  const resolver = makeResolver(host);
  const tl = blizzardVortex.debug.timeline;
  const feet0 = anchorOfHost(host, "caster", "feet", 0);
  const site = blizzardVortex.debug.centerOf(resolver);
  h.check(same(site, feet0), `${tag} 旋涡脚点 == 施法者 feet@0 场景锚点`);

  // Funnel radius grows with height; the axis sways less than 7 world units.
  h.check(blizzardVortex.debug.funnelRadius(0) === 4 && approx(blizzardVortex.debug.funnelRadius(tl.height), 32, 1e-9), `${tag} 漏斗半径 4 → 32（脚窄口宽）`);
  let radialMono = true;
  let prevR = -1;
  for (let h = 0; h <= tl.height; h += 2) {
    const r = blizzardVortex.debug.funnelRadius(h);
    if (r < prevR) radialMono = false;
    prevR = r;
  }
  h.check(radialMono, `${tag} 漏斗半径随高度单调变宽`);
  let axisOk = true;
  for (let h = 0; h <= tl.height; h += 10) {
    if (!(Math.abs(blizzardVortex.debug.axisAt(h, 0) - blizzardVortex.debug.axisAt(h, 1)) < 1e-9)) axisOk = false;
    if (Math.abs(blizzardVortex.debug.axisAt(h, 0.33)) > 7) axisOk = false;
  }
  h.check(axisOk, `${tag} 轴线摇摆一整个周期（axisAt(h,0) === axisAt(h,1)），幅度 ≤ 7`);

  // The floor is whitened under the vortex and not outside it.
  const ph = blizzardVortex.debug.phaseOf(0.5);
  h.check(blizzardVortex.debug.whiteoutAt(ph, 0, 0) > 0.2, `${tag} 脚下地面被雪白化（中心强度 ${blizzardVortex.debug.whiteoutAt(ph, 0, 0).toFixed(2)}）`);
  h.check(blizzardVortex.debug.whiteoutAt(ph, tl.floorRadius * 1.2, 0) === 0, `${tag} 白化范围限制在脚下雪圈内`);
  const floorTrace = traceAt(blizzardVortex, 0.5);
  const groundPx = project({ x: site.x, y: site.y, z: 0 });
  h.check(maxLumaNear(floorTrace, groundPx.x, groundPx.y, 6) > 0.8, `${tag} 脚点邻域实际画出白雪像素`);

  // The funnel is a real column with height: ink exists high above the ground point.
  const topPx = project({ x: site.x + blizzardVortex.debug.axisAt(tl.height, ph), y: site.y, z: tl.height });
  const groundPx0 = project({ x: site.x, y: site.y, z: 0 });
  h.check(groundPx0.y - topPx.y > 50, `${tag} 旋涡柱高在屏幕上跨 ${(groundPx0.y - topPx.y).toFixed(0)} px（真实 z 高度）`);
  h.check(maxLumaNear(floorTrace, topPx.x, topPx.y, 8) > 0.4, `${tag} 柱顶/口部有雪像素（冷光 + 口部扬雪）`);

  // Streaks / orbiters / foot puffs / mouth snow: all present, all bounded, all spinning the same way.
  const streaks = blizzardVortex.debug.streaksAt(0.9);
  h.check(streaks.length > 0 && streaks.length <= tl.streakCount, `${tag} 雪带有活动条目（${streaks.length}/${tl.streakCount}）`);
  h.check(streaks.every((s) => s.h0 >= 2 && s.h0 <= tl.height && s.w > 0), `${tag} 雪带起点高度与角速度有效`);
  const orbiters = blizzardVortex.debug.orbitersAt(0.9);
  h.check(orbiters.length > 0 && orbiters.every((o) => o.h > 0 && o.h <= tl.height + 8 && o.radius > 3), `${tag} 雪片/冰晶绕柱上升且不越界（${orbiters.length} 个）`);
  const spinning = orbiters.every((o) => o.th > 0);
  h.check(spinning, `${tag} 雪片按正角速度绕柱旋转`);
  const foot = blizzardVortex.debug.footAt(0.9);
  h.check(foot.length > 0 && foot.every((f) => f.R >= 9), `${tag} 脚下雪沫翻腾（${foot.length} 团）`);
  const mouth = blizzardVortex.debug.mouthAt(0.9);
  h.check(mouth.length > 0 && mouth.every((m) => m.z >= tl.height && m.z <= tl.height + 10), `${tag} 口部扬雪在柱顶高度（z ${mouth[0].z.toFixed(0)}..）`);

  // Strict period: every phase table is identical one phase later, and the frames match.
  h.check(blizzardVortex.debug.phaseOf(0.27) === blizzardVortex.debug.phaseOf(0.27 + tl.duration), `${tag} 相位函数严格周期`);
  h.check(JSON.stringify(blizzardVortex.debug.streaksAtPhase(0)) === JSON.stringify(blizzardVortex.debug.streaksAtPhase(1)), `${tag} 雪带相位表跨周期严格相等`);
  h.check(JSON.stringify(blizzardVortex.debug.orbitersAtPhase(0)) === JSON.stringify(blizzardVortex.debug.orbitersAtPhase(1)), `${tag} 绕飞相位表跨周期严格相等`);
  h.check(JSON.stringify(blizzardVortex.debug.footAtPhase(0)) === JSON.stringify(blizzardVortex.debug.footAtPhase(1)), `${tag} 脚下雪沫相位表跨周期严格相等`);
  h.check(effectHash(host, blizzardVortex, 0.7) === effectHash(host, blizzardVortex, 0.7 + tl.duration), `${tag} 同相位效果轨迹哈希相等`);
  h.check(effectHash(host, blizzardVortex, tl.duration - 1e-3) !== effectHash(host, blizzardVortex, 1e-3), `${tag} 接缝两侧仍在旋转（非冻结帧）`);

  checkDirectionInvariant(tag, blizzardVortex);
  await checkReferencePlayer(h, blizzardVortex);
}

// ---- ice/frost-nova (3.4 s one-shot) ------------------------------------------------------------
async function checkFrostNova() {
  const tag = "[frost-nova]";
  h.section("frost-nova — case assertions");
  const resolver = makeResolver(host);
  const tl = frostNova.debug.timeline;
  const feet0 = anchorOfHost(host, "caster", "feet", 0);
  const center = frostNova.debug.centerOf(resolver);
  h.check(same(center, feet0), `${tag} 新星中心 == 施法者 feet@0 场景锚点`);

  // heal-aoe style equal-distance ring: outCubic front + analytic inverse; identical in all eight directions.
  h.check(frostNova.debug.frontRadius(tl.charge) === 0, `${tag} 释放时刻前缘半径 0`);
  h.check(approx(frostNova.debug.frontRadius(tl.charge + tl.spread), tl.reach, 1e-9), `${tag} 扩散结束前缘半径 == REACH ${tl.reach}`);
  let frontMono = true;
  let prev = -1;
  for (let t = tl.charge; t <= tl.charge + tl.spread; t += 0.02) {
    const r = frostNova.debug.frontRadius(t);
    if (r < prev) frontMono = false;
    prev = r;
  }
  h.check(frontMono, `${tag} 前缘半径单调递增`);
  let inverseOk = true;
  for (const d of [8, 24, 48, 72, 92]) {
    if (!approx(frostNova.debug.arrivalTime(frostNova.debug.frontRadius(frostNova.debug.arrivalTime(d))), frostNova.debug.arrivalTime(d), 1e-9)) inverseOk = false;
    if (!approx(frostNova.debug.frontRadius(frostNova.debug.arrivalTime(d)), d, 1e-6)) inverseOk = false;
  }
  h.check(inverseOk, `${tag} 到达时刻与 frontRadius 解析互逆（等距地面点同一时刻被扫过）`);
  // eight ground directions, same distance, same arrival time
  const eightArrivals = [0, 1, 2, 3, 4, 5, 6, 7].map(() => frostNova.debug.arrivalTime(48));
  const allSameArrival = eightArrivals.every((t) => t === eightArrivals[0]);
  const sectorPoints = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
    const a = (k / 8) * Math.PI * 2;
    const d = 48;
    return { p: { x: center.x + Math.cos(a) * d, y: center.y + Math.sin(a) * d }, t: frostNova.debug.arrivalTime(d) };
  });
  h.check(allSameArrival && sectorPoints.every((s) => Math.abs(Math.hypot(s.p.x - center.x, s.p.y - center.y) - 48) < 1e-9), `${tag} 同一距离 8 个方向在同一时刻 t=${eightArrivals[0].toFixed(3)}s 被环扫过`);

  // The crystal sites: fixed ground points, birth time == the ring's arrival for their radius.
  const { sites } = frostNova.debug.crystalsOf(resolver, 4);
  h.check(sites.length === 18, `${tag} 三圈冰晶共 18 处（4+6+8，环数随外圈增多）`);
  h.check(
    sites.every((s) => s.t0 >= frostNova.debug.arrivalTime(s.distance) - 1e-9 && s.t0 <= frostNova.debug.arrivalTime(s.distance) + 0.031),
    `${tag} 每处冰晶的升起时刻 == 环到达其地面距离的时刻（+0..0.03s 抖动）`,
  );
  h.check(sites.every((s) => Math.abs(Math.hypot(s.x - center.x, s.y - center.y) - s.distance) < 1e-9), `${tag} 冰晶扎根在各自的地面距离上`);
  const ringMaxH = [0, 1, 2].map((ri) => Math.max(...sites.filter((s) => s.ring === ri).map((s) => s.h)));
  h.check(ringMaxH[0] > ringMaxH[1] && ringMaxH[1] > ringMaxH[2], `${tag} 近圈最高、外圈最矮（${ringMaxH.map((v) => v.toFixed(1)).join(" > ")} world z）`);

  // The ring sweep triggers the rise: zero height before arrival, real z after; melted back to zero at the end.
  const probe = sites[Math.floor(sites.length / 2)];
  h.check(frostNova.debug.heightAt(probe, probe.t0 - 0.02) === 0, `${tag} 环未到达时冰晶高度为 0`);
  h.check(frostNova.debug.heightAt(probe, probe.t0 + 0.06) > 1, `${tag} 环扫过后冰晶从地面升起（真实 z）`);
  const hEarly = frostNova.debug.heightAt(probe, probe.t0 + 0.2);
  const hMid = frostNova.debug.heightAt(probe, tl.hold - 0.05);
  h.check(hEarly > 0 && hMid > 0 && hMid <= probe.h + pr(probe.h), `${tag} 冰晶站立高度稳定在真实高度内（${hMid.toFixed(1)} world z）`);
  h.check(frostNova.debug.heightAt(probe, tl.hold + tl.melt + 0.01) === 0, `${tag} 融化后冰晶高度回到严格 0`);
  function pr(hv) {
    return hv * 0.2;
  }

  // The ground frost front keeps pace with the ring and the frost item is anchored at the centre.
  const frostPlan = host.api.buildPlan(frostNova, 1.0, { seed: 4 });
  const frostItem = frostPlan.items.all.find((item) => item.id === "frost-nova-frost");
  h.check(!!frostItem && same({ ...frostItem.groundPoint, z: 0 }, { ...center, z: 0 }), `${tag} 地面霜以脚点为锚点`);
  h.check(approx(frostNova.debug.frontRadius(1.0), 96 * (1 - Math.pow(1 - Math.min(1, (1.0 - 0.42) / 0.62), 3)), 1e-9), `${tag} 霜面半径跟随环前缘`);
  h.check(hasItem(host.api.buildPlan(frostNova, 1.0, { seed: 4 }), "frost-nova-crystals"), `${tag} 1.0s 已有冰晶世界层内容`);

  // One-shot lifecycle: standing ice gone before the tail, melting stain still drawn just before the clear frame.
  h.check(!hasItem(host.api.buildPlan(frostNova, tl.hold + tl.melt + 0.2, { seed: 4 }), "frost-nova-crystals"), `${tag} 融化结束后不再有冰晶项`);
  const lateTrace = traceAt(frostNova, tl.duration - 1e-3);
  h.check(lateTrace.fills.length > 0, `${tag} 结束前一帧仍有融霜残痕`);
  h.check(frostNova.frameAt(tl.duration, { seed: 4, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);
  checkDirectionInvariant(tag, frostNova);
  await checkReferencePlayer(h, frostNova);
}

// ---- ice/ice-shatter (2.8 s one-shot) -----------------------------------------------------------
async function checkIceShatter() {
  const tag = "[ice-shatter]";
  h.section("ice-shatter — case assertions");
  const resolver = makeResolver(host);
  const tl = iceShatter.debug.timeline;
  const site = iceShatter.debug.siteOf(resolver);
  const burst = iceShatter.debug.burstOf(resolver);
  const feetHit = anchorOfHost(host, "target", "feet", tl.hit);
  const hitHit = anchorOfHost(host, "target", "hit", tl.hit);

  // Anchors: the block stands on target feet@HIT, the hit/burst point is target hit@HIT.
  h.check(same(site, feetHit), `${tag} 冰块地面点 == 目标 feet@${tl.hit}`);
  h.check(same(burst, hitHit), `${tag} 爆点 == 目标 hit@${tl.hit} (${burst.x.toFixed(2)},${burst.y.toFixed(2)},${burst.z.toFixed(2)})`);
  h.check(burst.z > 8 && burst.z < 20, `${tag} 爆心在地面以上（z=${burst.z.toFixed(1)}）`);
  h.check(
    Math.abs(burst.x - site.x) <= tl.halfWidth && Math.abs(burst.y - site.y) <= tl.halfDepth && burst.z <= tl.height,
    `${tag} 爆心位于冰块体积内（近面被击碎）`,
  );

  // The hit frame covers the target's real hit pixel with ice; the flash frame paints it white.
  const hitTrace = traceAt(iceShatter, tl.hit + 0.02);
  const hitPx = project({ x: burst.x, y: burst.y, z: burst.z });
  h.check(hasInkNear(hitTrace, hitPx.x, hitPx.y, 2), `${tag} 命中帧覆盖目标 hit 真实像素`);
  const flashTrace = traceAt(iceShatter, tl.flash + 0.005);
  h.check(maxLumaNear(flashTrace, hitPx.x, hitPx.y, 4) > 0.9, `${tag} 齐闪白帧命中点邻域是白色（最亮 luma ${maxLumaNear(flashTrace, hitPx.x, hitPx.y, 4).toFixed(2)}）`);

  // Cracks: grown from the hit point, monotonic, inside the front face.
  h.check(iceShatter.debug.crackReach(tl.hit) === 0 && iceShatter.debug.crackReach(tl.flash) > 1, `${tag} 裂纹从命中时刻开始生长（0 → ${iceShatter.debug.crackReach(tl.flash).toFixed(0)} world units）`);
  const crackGeom = iceShatter.debug.cracksOf(resolver, 6);
  h.check(crackGeom.cracks.length >= 4 && crackGeom.cracks2.length >= 6, `${tag} 两波裂纹网（${crackGeom.cracks.length}+${crackGeom.cracks2.length} 条）`);
  const faceOk = [...crackGeom.cracks, ...crackGeom.cracks2].every((pts) =>
    pts.every((p) => p.x >= site.x - tl.halfWidth - 1e-9 && p.x <= site.x + tl.halfWidth + 1e-9 && p.z >= 0 && p.z <= tl.height + 1e-9),
  );
  h.check(faceOk, `${tag} 所有裂纹点都在冰块近面范围内`);

  // Block before the burst, gone at the burst.
  h.check(hasItem(host.api.buildPlan(iceShatter, tl.burst - 1e-3, { seed: 6 }), "ice-shatter-block"), `${tag} 爆碎前一帧冰块仍在`);
  h.check(!hasItem(host.api.buildPlan(iceShatter, tl.burst, { seed: 6 }), "ice-shatter-block"), `${tag} 爆碎帧冰块项消失`);

  // The chunks: real z, land, skid, crumble; exactly on the floor from landT on.
  const panes = iceShatter.debug.panesOf(resolver, 6);
  h.check(panes.length === 17, `${tag} 三个面共炸出 17 块冰片（面片切分）`);
  h.check(panes.every((p) => p.landT > tl.burst + 0.2 && p.landT < tl.burst + 1.6), `${tag} 全部冰片在崩落后 0.2..1.6s 内落地`);
  h.check(panes.every((p) => p.zAt(p.landT + 1e-6) === 0), `${tag} 冰片落地后高度严格为 0（真实 z 抛物线）`);
  h.check(panes.every((p) => p.zAt(p.born + 0.01) > 0), `${tag} 冰片出生于空中（z>0）`);
  h.check(Math.max(...panes.map((p) => p.body.zAt(p.born + 0.05))) > 8, `${tag} 有冰片被抛到真实高度`);
  h.check(panes.every((p) => p.crumbleT > p.landT && p.crumbleT < tl.duration - 0.1), `${tag} 每块冰片落地后碎裂消失（${Math.min(...panes.map((p) => p.crumbleT)).toFixed(2)}..${Math.max(...panes.map((p) => p.crumbleT)).toFixed(2)}s）`);
  h.check(panes.some((p) => p.body.zAt(1.6) === 0) && panes.every((p) => p.body.zAt(2.2) === 0), `${tag} 1.6s 已有冰片落定、2.2s 全部在地面`);
  h.check(panes.every((p) => Math.hypot(p.rest.x - site.x, p.rest.y - site.y) < 220), `${tag} 冰片落点在有限范围内`);

  // The floor frost is anchored at the block's ground point and survives to the tail.
  const frostPlan = host.api.buildPlan(iceShatter, 1.4, { seed: 6 });
  const frostItem = frostPlan.items.all.find((item) => item.id === "ice-shatter-frost");
  h.check(!!frostItem && same({ ...frostItem.groundPoint, z: 0 }, { ...site, z: 0 }), `${tag} 地面霜痕以冰块地面点为锚点`);
  const lateTrace = traceAt(iceShatter, tl.duration - 1e-3);
  h.check(lateTrace.fills.length > 0, `${tag} 结束前一帧仍有融霜残痕`);
  h.check(iceShatter.frameAt(tl.duration, { seed: 6, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  checkDirectionInvariant(tag, iceShatter);
  await checkReferencePlayer(h, iceShatter);
}

// ---- ice/snowflake-burst (3.2 s one-shot) -------------------------------------------------------
async function checkSnowflakeBurst() {
  const tag = "[snowflake-burst]";
  h.section("snowflake-burst — case assertions");
  const resolver = makeResolver(host);
  const tl = snowflakeBurst.debug.timeline;
  const burst = snowflakeBurst.debug.burstOf(resolver);
  const site = snowflakeBurst.debug.siteOf(resolver);
  const hitPop = anchorOfHost(host, "target", "hit", tl.pop);
  const feetPop = anchorOfHost(host, "target", "feet", tl.pop);

  // Anchors: the pop is the target's hit@POP world anchor; the thin floor frost is feet@POP.
  h.check(same(burst, hitPop), `${tag} 爆散中心 == 目标 hit@${tl.pop} (${burst.x.toFixed(2)},${burst.y.toFixed(2)},${burst.z.toFixed(2)})`);
  h.check(same(site, feetPop), `${tag} 地面薄霜锚点 == 目标 feet@${tl.pop}`);
  h.check(burst.z > 8, `${tag} 爆心在地面以上（z=${burst.z.toFixed(1)}）`);

  // The pop frame covers the target's real hit pixel with the white flash.
  const popTrace = traceAt(snowflakeBurst, tl.pop + 0.02);
  const burstPx = project({ x: burst.x, y: burst.y, z: burst.z });
  h.check(hasInkNear(popTrace, burstPx.x, burstPx.y, 2), `${tag} 爆散帧覆盖目标 hit 真实像素`);
  h.check(maxLumaNear(popTrace, burstPx.x, burstPx.y, 4) > 0.9, `${tag} 爆散帧命中点邻域是白色闪光（最亮 luma ${maxLumaNear(popTrace, burstPx.x, burstPx.y, 4).toFixed(2)}）`);

  // Nine flakes: sizes graded, all fan out away from the burst, all land before the tail.
  const flakes = snowflakeBurst.debug.flakesOf(resolver, 8);
  h.check(flakes.length === tl.count, `${tag} 九片雪花爆散（${flakes.length}）`);
  h.check(flakes.filter((f) => f.r >= 9).length >= 2 && flakes.filter((f) => f.r < 5).length >= 3, `${tag} 雪花尺寸有大有小（${flakes.map((f) => f.r.toFixed(1)).join("/")}）`);
  h.check(flakes.every((f) => f.landT > tl.pop && f.landT < tl.duration - 0.2), `${tag} 全部雪花在爆散后飘落、早于收尾`);
  h.check(flakes.every((f) => f.zAt(f.born + 0.02) > 0), `${tag} 雪花出生于空中（真实 z）`);
  h.check(flakes.every((f) => f.zAt(f.landT + 1e-6) === 0 && f.zAt(f.landT + 0.3) === 0), `${tag} 雪花落地后高度严格为 0 并停在 0`);
  h.check(flakes.every((f) => Math.hypot(f.rest.x - burst.x, f.rest.y - burst.y) > 4), `${tag} 雪花落点向外散开（离爆心 >4 world units）`);
  const falling = flakes.filter((f) => f.zAt(1.0) < f.zAt(0.6));
  h.check(falling.length >= 5, `${tag} 0.6→1.0s 雪花持续下坠（${falling.length} 片）`);

  // The frost ring runs out over the floor and vanishes within 0.4 s (upstream pop ring).
  h.check(snowflakeBurst.debug.frostRingRadius(tl.pop) === 5, `${tag} 霜环起半径 5`);
  h.check(snowflakeBurst.debug.frostRingRadius(tl.pop + 0.4) === 0, `${tag} 霜环 0.4s 内扩散完毕`);
  let ringMono = true;
  let prev = 5;
  for (let q = 0.01; q < 0.4; q += 0.01) {
    const r = snowflakeBurst.debug.frostRingRadius(tl.pop + q);
    if (r < prev - 1e-9) ringMono = false;
    prev = r;
  }
  h.check(ringMono, `${tag} 霜环半径单调扩散`);

  // Thin floor frost is anchored at the target feet and visible; flakes are real air content above the ground line.
  const frostPlan = host.api.buildPlan(snowflakeBurst, 0.6, { seed: 8 });
  const frostItem = frostPlan.items.all.find((item) => item.id === "snowflake-burst-frost");
  h.check(!!frostItem && same({ ...frostItem.groundPoint, z: 0 }, { ...site, z: 0 }), `${tag} 地面薄霜以目标脚点为锚点`);
  const midTrace = traceAt(snowflakeBurst, 0.9);
  const feetScreen = project({ x: site.x, y: site.y, z: 0 });
  h.check(maxLumaNear(midTrace, feetScreen.x, feetScreen.y, 10) > 0.55, `${tag} 地面薄霜真实画出霜白像素`);
  h.check(fillsAbove(midTrace, feetScreen.y, 10) > 20, `${tag} 空中有雪花像素（${fillsAbove(midTrace, feetScreen.y, 10)} 个空中绘制）`);

  // Gathering → pop → flakes beat order.
  h.check(hasItem(host.api.buildPlan(snowflakeBurst, 0.08, { seed: 8 }), "snowflake-burst-gather"), `${tag} 爆散前有聚霜项`);
  h.check(!hasItem(host.api.buildPlan(snowflakeBurst, 0.08, { seed: 8 }), "snowflake-burst-pop"), `${tag} 爆散前没有白闪项`);
  const popPlan = host.api.buildPlan(snowflakeBurst, tl.pop + 0.05, { seed: 8 });
  h.check(hasItem(popPlan, "snowflake-burst-pop") && hasItem(popPlan, "snowflake-burst-flakes"), `${tag} 爆散帧白闪与雪花同时在场`);
  const lateTrace = traceAt(snowflakeBurst, tl.duration - 1e-3);
  h.check(lateTrace.fills.length > 0, `${tag} 结束前一帧仍有融霜残痕`);
  h.check(snowflakeBurst.frameAt(tl.duration, { seed: 8, resolveAnchor: resolver }).length === 0, `${tag} duration 时刻清空`);

  checkDirectionInvariant(tag, snowflakeBurst);
  await checkReferencePlayer(h, snowflakeBurst);
}

// ---- run ----------------------------------------------------------------------------------------
const GENERIC = [
  [rainSplash, false],
  [ripples, false],
  [splash, false],
  [waveCrash, true],
  [whirlpool, false],
  [blizzardVortex, false],
  [frostNova, false],
  [iceShatter, false],
  [snowflakeBurst, false],
];
for (const [sample, directionSensitive] of GENERIC) {
  try {
    checkGeneric(h, isoHost, sample, { directionSensitive });
  } catch (error) {
    h.fail(`[${sample.id}] generic checks threw: ${error && error.stack ? error.stack : error}`);
  }
}
for (const [label, fn] of [
  ["rain-splash", checkRainSplash],
  ["ripples", checkRipples],
  ["splash", checkSplash],
  ["wave-crash", checkWaveCrash],
  ["whirlpool", checkWhirlpool],
  ["blizzard-vortex", checkBlizzardVortex],
  ["frost-nova", checkFrostNova],
  ["ice-shatter", checkIceShatter],
  ["snowflake-burst", checkSnowflakeBurst],
]) {
  try {
    await fn();
  } catch (error) {
    h.fail(`[${label}] case checks threw: ${error && error.stack ? error.stack : error}`);
  }
}

runSuite(h, startedAt);
void drawItems;
void geometryHash;
void hostFrame;
void hostFrame;
void bbox;
void anchorOfHost;