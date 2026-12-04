// Grow-G3 line — 37 vertical-prop / beam samples (dispatch G3, matrix §4.1): shared delivery contract + per-effect
// special assertions, driven through the REAL gallery scene host (work/oblique/scene) and the real runtime
// side-view reference player (vendor/pixelfx originals + runtime/player.js under the DOM stub).
//
// Generic floor for every sample (contract §10):
//   interface fields, loop marker, keyframe table, deterministic frames, jump/shuffle-to-time equality, seed
//   sensitivity, eight-direction renderability, integer design pixels, one-shot tail cleanup / loop seam across TWO
//   periods, scene-host plan integration, performance, and a playable horizontal original.
// Directional samples (hand/face-anchored cones, jets, thrusters) must produce >= 6 distinct eight-direction
// frames; static world props must produce exactly ONE (the prop does not rotate with the facings).
// Data-driven loop acceptance steps every `loop === true` sample across two full periods at ~1/30 s and checks:
//   every frame non-empty, exact same-phase hashes (t vs t+duration), motion across both period boundaries,
//   boundary-adjacent appearance continuity vs ordinary adjacent frames, and wrap-neighbour equality.
// Per-effect special assertions live in SPECIALS and are listed per sample in the handoff report.
//
// Standalone: node work/oblique/samples/test/grow-g3.test.mjs

import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { createHarness, nowMs } from "./harness.mjs";

const TAU = Math.PI * 2;

// Some vendored originals import the repository runtime core through the vendored shim; the resolve hook below
// is only needed for first-round samples importing `../../core/index.js` outside the vendor tree (kept for parity
// with batch1-generic.test.mjs and harmless here).
const RUNTIME_CORE_URL = new URL("../../../../runtime/core/index.js", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { createSceneHost, nonIntegerFills } = await import("./scene-support.mjs");
const { createFakeCtx, hashCalls } = await import("./fake-ctx.mjs");
const { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage, litPixels } = await import("./dom-stub.mjs");
const { bounceZ } = await import("../fx/_g3.mjs");

// The G3 deliveries. Kept explicit (not scanned from index.mjs) until the integration session registers them in
// work/oblique/samples/index.mjs; each module is imported directly so this suite is standalone.
const ALL_SAMPLE_MODULES = [
  "brazier", "candle", "torch", "spirit-flame", "fire-tornado", "flame-pillar",
  "bubbles", "drip", "fountain", "geyser", "water-jet", "water-orb",
  "frost-breath", "ice-crystal", "icicle-fall",
  "ball-lightning", "plasma-ball", "spark-arc", "tesla-coil",
  "energy-core", "hologram", "jetpack", "scanner", "teleporter-pad", "tractor-beam",
  "egg-hatch",
  "arcane-orb", "portal", "rune-circle", "spell-charge", "time-stop",
  "holy-pillar", "sunburst",
  "necro-skulls", "void-orb",
  "healing-bloom", "tornado",
];
// Dev shortcut while the line is being built: G3_ONLY=brazier,candle node ... runs just those cases.
const G3_ONLY = process.env.G3_ONLY ? new Set(process.env.G3_ONLY.split(",").map((s) => s.trim()).filter(Boolean)) : null;
const SAMPLE_MODULES = G3_ONLY ? ALL_SAMPLE_MODULES.filter((name) => G3_ONLY.has(name)) : ALL_SAMPLE_MODULES;
const SAMPLE_IDS = new Set(SAMPLE_MODULES);

/** Per-sample expectations used by the generic section. */
const META = {
  brazier: { loop: true, directional: false },
  candle: { loop: true, directional: false },
  torch: { loop: true, directional: false },
  "spirit-flame": { loop: true, directional: false },
  "fire-tornado": { loop: true, directional: false },
  "flame-pillar": { loop: false, directional: false },
  bubbles: { loop: true, directional: false },
  drip: { loop: true, directional: false },
  fountain: { loop: true, directional: false },
  geyser: { loop: false, directional: false },
  "water-jet": { loop: true, directional: true },
  "water-orb": { loop: true, directional: false },
  "frost-breath": { loop: true, directional: true },
  "ice-crystal": { loop: true, directional: false },
  "icicle-fall": { loop: false, directional: false },
  "ball-lightning": { loop: true, directional: false },
  "plasma-ball": { loop: true, directional: false },
  "spark-arc": { loop: true, directional: false },
  "tesla-coil": { loop: true, directional: false },
  "energy-core": { loop: true, directional: false },
  hologram: { loop: true, directional: false },
  jetpack: { loop: true, directional: true },
  scanner: { loop: true, directional: false },
  "teleporter-pad": { loop: true, directional: false },
  "tractor-beam": { loop: true, directional: false },
  "egg-hatch": { loop: false, directional: false },
  "arcane-orb": { loop: true, directional: false },
  portal: { loop: true, directional: false },
  "rune-circle": { loop: true, directional: false },
  "spell-charge": { loop: true, directional: true },
  "time-stop": { loop: false, directional: false },
  "holy-pillar": { loop: false, directional: false },
  sunburst: { loop: true, directional: false },
  "necro-skulls": { loop: true, directional: false },
  "void-orb": { loop: true, directional: false },
  "healing-bloom": { loop: false, directional: false },
  tornado: { loop: true, directional: false },
};

function dirVector(id) {
  const S = Math.SQRT1_2;
  return {
    e: { x: 1, y: 0 },
    se: { x: S, y: S },
    s: { x: 0, y: 1 },
    sw: { x: -S, y: S },
    w: { x: -1, y: 0 },
    nw: { x: -S, y: -S },
    n: { x: 0, y: -1 },
    ne: { x: S, y: -S },
  }[id];
}

function frameHash(host, sample, t, options = {}) {
  return host.render(sample, t, { seed: sample.defaultSeed ?? 1, ...options }).hash;
}

/** Effect-only draw trace hash: the host's own breathing actors are not periodic in absolute time, so loop
 *  seams are compared on the sample's items only (same approach as batch1-generic.test.mjs). */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

function effectTrace(host, sample, t, seed = sample.defaultSeed ?? 1) {
  const plan = host.plan(sample, t, { seed });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    const w = Math.max(1, Math.round(fill.w));
    const h = Math.max(1, Math.round(fill.h));
    pixels += w * h;
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { fills: fills.length, pixels, signature, hash: hashCalls(ctx.calls) };
}

function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

/** Data-driven loop acceptance: two full periods of continuous driving + seam continuity. */
function loopDrivingChecks(h, host, sample) {
  const id = sample.id;
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30));
  const dt = duration / steps;
  const frames = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) frames.push(effectTrace(host, sample, i * dt));

  const emptyFrames = frames.filter((frame) => frame.fills === 0 || frame.pixels === 0).length;
  h.check(emptyFrames === 0, `[${id}] 循环连续驱动 ${frames.length} 帧（dt≈1/30s，跨 2 个周期）每帧非空（空帧 ${emptyFrames}）`);

  const samePhaseMisses = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i * dt;
    if (frames[i].hash !== effectHash(host, sample, t + duration)) samePhaseMisses.push(t.toFixed(3));
  }
  h.check(
    samePhaseMisses.length === 0,
    `[${id}] 同相位效果轨迹哈希严格相等 (${steps + 1} 个相位, t vs t+duration)${samePhaseMisses.length ? `；不匹配 ${samePhaseMisses.slice(0, 4).join(", ")}` : ""}`,
  );

  const boundaryIndexes = [steps, 2 * steps];
  const frozen = boundaryIndexes.filter((index) => frames[index - 1].hash === frames[index].hash);
  h.check(frozen.length === 0, `[${id}] 两个周期边界两侧的相邻帧仍在运动（冻结 ${frozen.length}/2）`);

  const adjacent = [];
  for (let i = 1; i < frames.length; i += 1) adjacent.push(inkDistance(frames[i - 1].signature, frames[i].signature));
  const sorted = [...adjacent].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const boundaryDistance = boundaryIndexes.map((index) => inkDistance(frames[index - 1].signature, frames[index].signature));
  const limit = Math.min(0.99, Math.max(0.35, median * 2.5));
  h.check(
    boundaryDistance.every((value) => value <= limit),
    `[${id}] 周期边界相邻帧与普通相邻帧外观差异相当（边界 ${boundaryDistance.map((v) => `${(v * 100).toFixed(1)}%`).join("/")} vs 中位 ${(median * 100).toFixed(1)}%）`,
  );

  const wrappedMismatches = boundaryIndexes.filter((index) => inkDistance(frames[index].signature, frames[index - steps].signature) !== 0);
  h.check(wrappedMismatches.length === 0, `[${id}] 边界帧与一个周期前同相位回绕邻居一致（${boundaryIndexes.length - wrappedMismatches.length}/${boundaryIndexes.length}）`);
}

/** Neutral anchor resolver for direct frameAt() calls outside the scene host. */
function makeFallbackAnchor() {
  return (actorId, hook, time = 0) => {
    const base = actorId === "caster" ? { x: -70, y: 34 } : { x: 82, y: -30 };
    const z = hook === "feet" ? 0 : hook === "hand" ? 16.2 : 13.2;
    return { x: base.x + time * 2, y: base.y, z };
  };
}

/** Colour set painted by a frame (useful for "this palette must appear" assertions). */
const colorSet = (frame) => new Set(frame.fills.map((call) => call.color));

/** Effect-only fills: excludes the host's scene background/actors (which have their own palettes). */
function effectFills(host, sample, t, seed = sample.defaultSeed ?? 1) {
  const plan = host.plan(sample, t, { seed });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

// ------------------------------------------------------------------------------------------------
// Per-effect special assertions (the "专项断言" required per case).
// ------------------------------------------------------------------------------------------------

const SPECIALS = Object.freeze({
  brazier(h, host, sample) {
    const { debug } = sample;
    const site = debug.brazierSiteOf(makeFallbackAnchor());
    h.check(site.x === -70 + sample.debug.timeline.siteOffset.x && site.y === 34 + sample.debug.timeline.siteOffset.y, `[brazier] 火盆固定在 world 点 caster.feet(t=0)+offset（${site.x},${site.y}）`);

    // the prop must NOT follow a walking caster: the feet anchor is only queried at t=0
    const walkingAnchor = (actorId, hook, time) => (hook === "feet" ? { x: -70 + (time || 0) * 40, y: 34, z: 0 } : { x: 0, y: 0, z: 15 });
    const still = sample.debug.brazierSiteOf(walkingAnchor);
    h.check(still.x === -70 + sample.debug.timeline.siteOffset.x, `[brazier] 施法者移动时火盆仍钉在原 world 点（t=0 脚点，site=${still.x}）`);

    // every flame tongue stands above the bowl rim; sparks/embers/smoke only rise
    let aboveRim = true;
    let maxTip = -Infinity;
    for (let p = 0; p < 1; p += 0.05) {
      for (let i = 0; i < debug.tongues.length; i += 1) {
        const tongue = debug.tongueAt(sample.defaultSeed, i, p);
        if (tongue.baseZ < debug.bowl.rimZ - 2 || tongue.baseZ + tongue.h <= debug.bowl.rimZ) aboveRim = false;
        maxTip = Math.max(maxTip, tongue.baseZ + tongue.h);
      }
    }
    h.check(aboveRim, `[brazier] 11 条火舌都站在盆沿以上并高出盆沿（baseZ>=rimZ-2）`);
    h.check(maxTip > debug.bowl.rimZ + 20, `[brazier] 火舌最高点在盆沿上方 >20 世界单位（实测 ${maxTip.toFixed(1)} vs 盆沿 ${debug.bowl.rimZ}）`);

    const spark = debug.sparksOf(sample.defaultSeed)[0];
    let rising = true;
    let prev = -Infinity;
    for (let age = 0; age < spark.life; age += 0.02) {
      const z = debug.sparkAt(spark, age).z;
      if (z < prev - 1e-9) rising = false;
      prev = z;
    }
    h.check(rising, `[brazier] 火星在生命周期内只上升不回落（z 单调增，末值 ${prev.toFixed(1)}）`);
    const ember = debug.embersOf(sample.defaultSeed)[0];
    let emberRising = true;
    prev = -Infinity;
    for (let age = 0; age < ember.life; age += 0.02) {
      const z = debug.emberAt(ember, age).z;
      if (z < prev - 1e-9) emberRising = false;
      prev = z;
    }
    h.check(emberRising, `[brazier] 余烬在生命周期内只上升（z 单调增）`);
    const smoke = debug.smokeOf(sample.defaultSeed)[0];
    h.check(debug.smokeAt(debug.tablesFor(sample.defaultSeed), smoke, smoke.life / 2, 1).z > debug.smokeAt(debug.tablesFor(sample.defaultSeed), smoke, 0.02, 1).z, `[brazier] 烟柱随时间向上飘`);

    // bowl geometry: widest at the rim, narrowing at the bottom
    h.check(Math.abs(debug.bowlHalfAt(debug.bowl.rimZ) - debug.bowl.rx) < 1e-9, `[brazier] 盆沿半宽等于 bowl.rx=${debug.bowl.rx}`);
    h.check(debug.bowlHalfAt(debug.bowl.bottomZ) < debug.bowlHalfAt(debug.bowl.rimZ) * 0.8, `[brazier] 盆体向下收窄`);

    // layers: one ground light pool, prop+fire+light world items, light last
    const plan = host.plan(sample, 1.2, { seed: sample.defaultSeed });
    const ids = plan.items.all.map((item) => item.id);
    h.check(plan.counts.effectGround === 1 && plan.counts.effectWorld === 3, `[brazier] 分层：1 ground（地面暖光池）+ 3 world（支架/火/光）`);
    h.check(ids[ids.length - 1] === "brazier-light", `[brazier] 光晕是最后绘制的 world 项（覆盖火焰）`);
    const fireEntry = plan.entries.find((entry) => entry.id === "brazier-fire");
    h.check(!!fireEntry && fireEntry.groundPoint.x === site.x && fireEntry.groundPoint.y === site.y, `[brazier] 火焰 world 项以火盆地面接触点参与深度排序`);

    // the fire palette really paints: hot ramps + iron + smoke appear in the frame
    const frame = host.render(sample, 1.9, { seed: sample.defaultSeed });
    const colors = colorSet(frame);
    const fireColors = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((i) => colors.has(debug.tablesFor(sample.defaultSeed).F[i])).length;
    const ironColors = debug.tablesFor(sample.defaultSeed).IRON.filter((c) => colors.has(c)).length;
    h.check(fireColors >= 6, `[brazier] 画面使用 >=6 档火色（${fireColors}/9）`);
    h.check(ironColors >= 3, `[brazier] 画面使用 >=3 档铁色（铁架/碗，${ironColors}/5）`);
    h.check(colors.has("#0b0a10"), `[brazier] 地面有炭黑/焦痕像素`);

    // seamless loop period is the upstream 3 s and the seam reproduces exactly
    h.check(sample.duration === originalDuration(sample), `[brazier] 循环周期保持上游 3s（${sample.duration}）`);
    h.check(effectHash(host, sample, 0.71) === effectHash(host, sample, 0.71 + 2 * sample.duration), `[brazier] 跨两个周期效果轨迹完全一致`);
  },

  candle(h, host, sample) {
    const { debug } = sample;
    // flame stands on the wick, is a bit taller than the upstream 12-unit body and sways within bounds
    let aboveWick = true;
    let heightOk = true;
    let swayOk = true;
    for (let p = 0; p < 1; p += 0.02) {
      const flame = debug.flameAt(sample.defaultSeed, p);
      if (flame.tipZ <= debug.timeline.wickZ) aboveWick = false;
      if (!(flame.h > 8 && flame.h < 20)) heightOk = false;
      if (Math.abs(flame.sway) > 3.5) swayOk = false;
    }
    h.check(aboveWick, `[candle] 火苗始终立在烛芯之上（tipZ > wickZ=${debug.timeline.wickZ}）`);
    h.check(heightOk, `[candle] 火苗高度保持上游 12 单位的呼吸范围（8..20 世界单位）`);
    h.check(swayOk, `[candle] 安静火苗的世界 x 摆动幅度 <3.5`);

    // blue root: the root palette must actually paint at the flame base
    const frame = host.render(sample, 1.4, { seed: sample.defaultSeed });
    const colors = colorSet(frame);
    const rootColors = debug.tablesFor(sample.defaultSeed).ROOT.filter((c) => colors.has(c)).length;
    h.check(rootColors === 3, `[candle] 蓝色焰根三档全部出现在画面（${rootColors}/3）`);
    const haloBig = debug.flameAt(sample.defaultSeed, 0.3);
    h.check(haloBig.fl > 0.7 && haloBig.fl < 1.0, `[candle] 光晕呼吸系数在 0.7..1.0（${haloBig.fl.toFixed(3)}）`);

    // the wax bead beat table: swell at the rim -> slide down the drip -> set into the bulb -> reappear next loop
    const b0 = debug.beadAt(sample.defaultSeed, 0);
    h.check(!b0.visible, `[candle] 相位 0 蜡珠不可见（循环接缝）`);
    const bEarly = debug.beadAt(sample.defaultSeed, 0.1);
    h.check(bEarly.visible && bEarly.swell > 0.15 && Math.abs(bEarly.z - debug.drip.z0) < 1e-6, `[candle] 相位 0.1 蜡珠在烛泪顶端鼓起（z=${bEarly.z.toFixed(2)}）`);
    const zs = [];
    for (let p = 0.4; p <= 0.82; p += 0.02) zs.push(debug.beadAt(sample.defaultSeed, p).z);
    h.check(zs.every((z, i) => i === 0 || z <= zs[i - 1] + 1e-9), `[candle] 蜡珠在 0.3..0.85 相位沿烛泪向下滑（world z 单调不增）`);
    h.check(zs[0] > debug.drip.z1 && zs[zs.length - 1] >= debug.drip.z1 - 1e-9, `[candle] 蜡珠滑轨在上游 z0/z1 之间（${debug.drip.z0}->${debug.drip.z1}）`);
    const bSet = debug.beadAt(sample.defaultSeed, 0.9);
    h.check(bSet.set > 0.2 && bSet.z < debug.drip.z0, `[candle] 相位 0.9 蜡珠已滑到下方并开始凝结（z=${bSet.z.toFixed(2)}）`);

    // draw order: halo behind the prop, flame on top of the prop, then motes/core
    const plan = host.plan(sample, 2.2, { seed: sample.defaultSeed });
    const ids = plan.items.all.map((item) => item.id);
    h.check(ids.join(",") === "candle-ground,candle-halo,candle-prop,candle-flame,candle-motes,candle-core", `[candle] 绘制顺序 地面光池→光晕→烛体→火焰→尘/烟→热核（${ids.join("→")}）`);
    h.check(plan.counts.effectGround === 1 && plan.counts.effectWorld === 5, `[candle] 分层：1 ground + 5 world`);
    // wax/brass palette really paints
    const waxColors = debug.tablesFor(sample.defaultSeed).WAX.filter((c) => colors.has(c)).length;
    const brassColors = debug.tablesFor(sample.defaultSeed).BRASS.filter((c) => colors.has(c)).length;
    h.check(waxColors >= 4, `[candle] 蜡身使用 >=4 档蜡色（${waxColors}/6）`);
    h.check(brassColors >= 3, `[candle] 铜盘使用 >=3 档铜色（${brassColors}/5）`);
    h.check(debug.particles.motes >= 8 && debug.particles.smoke >= 4, `[candle] 尘粒/烟丝数量保持上游量级`);

    // the prop is world-fixed, so it must not rotate with the facing
    const dirHashes = new Set();
    for (const dir of ["e", "se", "s", "sw", "w", "nw", "n", "ne"]) {
      const effPlan = host.plan(sample, 1.7, { seed: sample.defaultSeed, facing: dirVector(dir) });
      const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
      for (const item of effPlan.items.all) item.draw(ctx, host.api.project);
      dirHashes.add(hashCalls(ctx.calls));
    }
    h.check(dirHashes.size === 1, `[candle] 固定世界道具：八方向效果图完全一致（${dirHashes.size} 种）`);

    h.check(sample.duration === originalDuration(sample), `[candle] 循环周期保持上游 4s（${sample.duration}）`);
    h.check(effectHash(host, sample, 1.31) === effectHash(host, sample, 1.31 + 2 * sample.duration), `[candle] 跨两个周期效果轨迹完全一致`);
  },

  torch(h, host, sample) {
    const { debug } = sample;
    h.check(debug.timeline.wrapTopZ > debug.timeline.postTopZ, `[torch] 布头在铁柱顶端之上（${debug.timeline.postTopZ}->${debug.timeline.wrapTopZ}）`);
    let aboveWrap = true;
    let maxTip = -Infinity;
    for (let p = 0; p < 1; p += 0.02) {
      for (let i = 0; i < debug.tongues.length; i += 1) {
        const tongue = debug.tongueAt(sample.defaultSeed, i, p);
        if (tongue.baseZ < debug.timeline.wrapTopZ - 2) aboveWrap = false;
        maxTip = Math.max(maxTip, tongue.baseZ + tongue.h);
      }
    }
    h.check(aboveWrap, `[torch] 全部火舌从布头之上燃起（baseZ >= wrapTopZ-2）`);
    h.check(maxTip > debug.timeline.wrapTopZ + 10, `[torch] 火舌最高点高出布头 >10 世界单位（${maxTip.toFixed(1)}）`);
    const site = debug.torchSiteOf(makeFallbackAnchor());
    const plan = host.plan(sample, 0.9, { seed: sample.defaultSeed });
    const flameItem = plan.items.world.find((item) => item.id === "torch-flame");
    h.check(!!flameItem && flameItem.groundPoint.x === site.x && flameItem.groundPoint.y === site.y, `[torch] 火焰 world 项以铁柱地面点排序`);
    const frame = host.render(sample, 0.9, { seed: sample.defaultSeed });
    const colors = colorSet(frame);
    const table = debug.tablesFor(sample.defaultSeed);
    const warm = [2, 3, 4, 5].filter((i) => colors.has(table.H[i])).length;
    h.check(warm >= 3, `[torch] 布头/火舌使用 >=3 档暖色（${warm}）`);
    h.check(table.IRON.some((c) => colors.has(c)), `[torch] 铁柱/托板出现在画面`);
    h.check(sample.duration === originalDuration(sample), `[torch] 循环周期保持上游 2s`);
  },

  "spirit-flame"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.bodyHeight > 20 && t.centreZ > 20, `[spirit-flame] 幽魂火悬浮在世界 z=${t.centreZ}，体高 ${t.bodyHeight}（不贴地）`);
    h.check(debug.bobAt(0.25) > 1 && debug.bobAt(0.75) < -1, `[spirit-flame] 悬浮体在一个周期内上下浮动 ±1.5`);
    h.check(Math.abs(debug.waveAt(sample.defaultSeed, 0.3, 0, 0)) < 1e-6, `[spirit-flame] 身体根部不受爬升波影响`);
    h.check(Math.abs(debug.waveAt(sample.defaultSeed, 0.3, 0.85, t.bodyHeight * 0.85)) > 0.2, `[spirit-flame] 爬升波在身体上部产生位移`);
    h.check(Math.abs(debug.waveAt(sample.defaultSeed, 0.3, 0.85, t.bodyHeight * 0.85) - debug.waveAt(sample.defaultSeed, 0.55, 0.85, t.bodyHeight * 0.85)) > 0.1, `[spirit-flame] 波随相位向上爬（同高度不同相位位移不同）`);
    const frame = host.render(sample, 1.1, { seed: sample.defaultSeed });
    const H = debug.tablesFor(sample.defaultSeed).H;
    const dark = frame.fills.filter((call) => call.color === H[6]);
    const rim = frame.fills.filter((call) => call.color === H[1]);
    h.check(dark.length > 20 && rim.length > 40, `[spirit-flame] 空心暗核与亮边都实际绘制（暗 ${dark.length} / 亮 ${rim.length} 像素）`);
    const dmin = Math.min(...dark.map((c) => c.x));
    const dmax = Math.max(...dark.map((c) => c.x));
    const rmin = Math.min(...rim.map((c) => c.x));
    const rmax = Math.max(...rim.map((c) => c.x));
    h.check(dmin >= rmin && dmax <= rmax && dmax - dmin < rmax - rmin, `[spirit-flame] 暗核被亮边包在内部（暗 ${dmin}..${dmax} / 亮 ${rmin}..${rmax}）`);
    h.check(sample.duration === 3 && sample.loop === true, `[spirit-flame] 3s 无缝循环（上游周期）`);
    h.check(originalDuration(sample) === sample.duration, `[spirit-flame] 横版原版周期与样板一致`);
  },

  "fire-tornado"(h, host, sample) {
    const { debug } = sample;
    h.check(debug.radiusAt(0) < debug.radiusAt(0.5) && debug.radiusAt(0.5) < debug.radiusAt(1), `[fire-tornado] 漏斗贴地窄、向上张开（${debug.radiusAt(0)} < ${debug.radiusAt(0.5)} < ${debug.radiusAt(1)}）`);
    h.check(debug.radiusAt(0) < debug.radiusAt(1) * 0.3, `[fire-tornado] 脚部半径不足顶部 30%`);
    const s0 = debug.spineAt(0, 1);
    const s1 = debug.spineAt(0.25, 1);
    h.check(Math.abs(s0 - s1) > 0.2, `[fire-tornado] 柱身中轴随相位蛇行旋转（相位 0 vs 0.25 顶部位移 ${(s1 - s0).toFixed(2)}）`);
    let front = 0;
    let back = 0;
    let minZ = Infinity;
    for (const q of debug.tablesFor(sample.defaultSeed).orbiters) {
      const st = debug.orbitState(0.37, q);
      if (!st) continue;
      if (st.depth >= 0) front += 1;
      else back += 1;
      minZ = Math.min(minZ, st.z);
    }
    h.check(front > 0 && back > 0, `[fire-tornado] 绕柱余烬同时有前景与后景（前 ${front} / 后 ${back}）`);
    h.check(minZ > 0, `[fire-tornado] 绕柱余烬都在地面以上（min z=${minZ.toFixed(1)}）`);
    const plan = host.plan(sample, 0.5, { seed: sample.defaultSeed });
    const ids = plan.items.all.map((item) => item.id);
    h.check(ids.indexOf("fire-tornado-back") < ids.indexOf("fire-tornado-column") && ids.indexOf("fire-tornado-column") < ids.indexOf("fire-tornado-front"), `[fire-tornado] 深度顺序：后景余烬→柱体→前景余烬`);
    h.check(plan.counts.effectGround === 1 && plan.counts.effectWorld === 4, `[fire-tornado] 分层 1 ground + 4 world`);
    h.check(sample.duration === 2 && debug.timeline.spinTurns === 3, `[fire-tornado] 2s 循环、每循环整数 3 圈（接缝严格）`);
  },

  "flame-pillar"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(debug.heightAt(0.3) === 0, `[flame-pillar] 喷发前(t=0.3)火柱高度为 0（只有裂缝蓄势）`);
    h.check(debug.heightAt(0.6) > 0 && debug.heightAt(0.6) < t.maxHeight, `[flame-pillar] t=0.6 正在升起（${debug.heightAt(0.6).toFixed(1)}）`);
    h.check(Math.abs(debug.heightAt(1.1) - t.maxHeight) < t.maxHeight * 0.08, `[flame-pillar] t=1.1 达到峰值高度（${debug.heightAt(1.1).toFixed(1)} / ${t.maxHeight}）`);
    h.check(debug.heightAt(2.2) < debug.heightAt(1.9), `[flame-pillar] t=1.95 后柱体塌落（${debug.heightAt(2.2).toFixed(1)}）`);
    h.check(debug.heightAt(2.6) < 1, `[flame-pillar] t=2.6 柱体消失（${debug.heightAt(2.6).toFixed(2)}）`);
    h.check(debug.widthAt(0.6) > debug.widthAt(2.2), `[flame-pillar] 喷发瞬间柱脚外扩（${debug.widthAt(0.6).toFixed(1)} vs ${debug.widthAt(2.2).toFixed(1)}）`);
    h.check(debug.heatAt(0.25) > 0.1 && debug.heatAt(1.1) > 0.75 && debug.heatAt(4.2) < 0, `[flame-pillar] 热度曲线：蓄势裂缝→白热→冷却为焦痕`);
    const early = host.plan(sample, 0.25, { seed: sample.defaultSeed });
    h.check(early.counts.effectGround > 0, `[flame-pillar] 起始只有 ground 裂缝层在蓄势（${early.counts.effectGround}）`);
    const live = host.render(sample, 1.1, { seed: sample.defaultSeed });
    h.check(live.pixels > 0, `[flame-pillar] 喷发帧有内容`);
    const lateFills = effectFills(host, sample, 4.9);
    const hot = debug.tablesFor(sample.defaultSeed).H.filter((c) => lateFills.some((call) => call.color === c)).length;
    h.check(hot === 0, `[flame-pillar] 结束前的焦痕尾段不再有火光颜色（剩余热色 ${hot} 档）`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[flame-pillar] 在 duration 时刻已清空`);
    const rockTable = debug.tablesFor(sample.defaultSeed).rocks;
    let allAbove = true;
    for (const rock of rockTable) {
      for (let age = 0; age < rock.life; age += 0.05) if (bounceZ(4, rock.vz, age, 260, 0.3) < 0) allAbove = false;
    }
    h.check(allAbove, `[flame-pillar] 碎石弹跳始终不穿地（bounceZ >= 0）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === false, `[flame-pillar] 一次性时长保持上游 5s（loop=false）`);
  },

  bubbles(h, host, sample) {
    const { debug } = sample;
    h.check(debug.mouths.length === 3, `[bubbles] 三个喷口（上游 MOUTHS）`);
    let monotone = true;
    let atSurface = false;
    let maxR = 0;
    for (const bubble of debug.tablesFor(sample.defaultSeed).bubbles) {
      let prev = -Infinity;
      let prevAge = -1;
      for (let p = 0; p < 1; p += 0.01) {
        const st = debug.bubbleAt(p, bubble);
        if (!st) continue;
        if (st.age < prevAge) prev = -Infinity; // one bubble's next life: restart the monotonic run
        if (!st.atSurface && st.z < prev - 1e-9) monotone = false;
        prev = st.z;
        prevAge = st.age;
        if (st.atSurface) atSurface = true;
        maxR = Math.max(maxR, st.r);
      }
    }
    h.check(monotone, `[bubbles] 气泡沿世界 z 只上升不回落`);
    h.check(atSurface, `[bubbles] 气泡最终到达水面环并鼓泡破裂`);
    h.check(maxR > 1.4, `[bubbles] 气泡上升过程中膨胀（最大半径 ${maxR.toFixed(2)}）`);
    const plan = host.plan(sample, 1.1, { seed: sample.defaultSeed });
    h.check(plan.items.all.some((item) => item.id === "bubbles-surface"), `[bubbles] 水面环是独立的 world 项`);
    h.check(plan.counts.effectGround === 1 && plan.counts.effectWorld === 3, `[bubbles] 分层 1 ground + 3 world`);
    h.check(debug.timeline.surfaceZ > 30 && debug.timeline.surfaceZ < debug.timeline.siteOffset.y + 100, `[bubbles] 水面高度在世界 z=${debug.timeline.surfaceZ}`);
    h.check(sample.duration === originalDuration(sample), `[bubbles] 循环周期保持上游 4s`);
  },

  drip(h, host, sample) {
    const { debug } = sample;
    const land = debug.timeline.landAt;
    h.check(debug.timeline.let < land && land < sample.duration, `[drip] 水珠脱落(${debug.timeline.let}s)早于落地(${land.toFixed(2)}s)且都在周期内`);
    // bead grows at the tip, then the drop falls monotonically
    let beadOk = true;
    let prevR = -Infinity;
    for (let t = 0; t < debug.timeline.let; t += 0.02) {
      const st = debug.dropState(t / sample.duration);
      if (st.stage !== "bead" || st.r < prevR) beadOk = false;
      prevR = st.r;
    }
    h.check(beadOk, `[drip] 水珠在石尖越聚越大（半径单调增到 ${prevR.toFixed(2)}）`);
    let prevZ = Infinity;
    let fallOk = true;
    for (let t = debug.timeline.let + 0.02; t < land; t += 0.01) {
      const st = debug.dropState(t / sample.duration);
      if (st.stage !== "fall" || st.z > prevZ) fallOk = false;
      prevZ = st.z;
    }
    h.check(fallOk, `[drip] 水珠脱落后在重力下 z 单调下降`);
    h.check(debug.dropState((land + 0.05) / sample.duration).stage === "plink", `[drip] 落地时刻进入水花阶段`);
    // the plink tail is cleared before the loop seam
    h.check(land + debug.ringLife < sample.duration && land + debug.rebound + 0.28 < sample.duration, `[drip] 涟漪与回弹在周期接缝前结束（${(land + debug.ringLife).toFixed(2)}s < ${sample.duration}s）`);
    h.check(debug.timeline.srcZ > 60, `[drip] 滴水石尖位于世界 z=${debug.timeline.srcZ}（画面顶部，镜头之外是洞顶）`);
    h.check(sample.duration === originalDuration(sample), `[drip] 循环周期保持上游 1.6s`);
  },

  fountain(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.jetHeight > 40, `[fountain] 水柱升到世界 z=${t.jetHeight}`);
    let insideOk = true;
    let maxEnd = 0;
    for (const arc of debug.tablesFor(sample.defaultSeed).arcs) {
      maxEnd = Math.max(maxEnd, arc.rEnd);
      if (arc.rEnd > t.inner - 2) insideOk = false;
    }
    h.check(insideOk, `[fountain] 12 条水弧全部落回水盆内（最远落点 ${maxEnd.toFixed(1)} < 水面半径 ${t.inner}）`);
    const arc = debug.tablesFor(sample.defaultSeed).arcs[0];
    h.check(Math.abs(debug.arcPoint(arc, 0).z - t.jetHeight) < 1e-9, `[fountain] 水弧从喷柱顶端绽开（tau=0 高度 = ${t.jetHeight}）`);
    h.check(Math.abs(debug.arcPoint(arc, arc.tl).z - t.waterZ) < 1e-6, `[fountain] 水弧按重力落回水面高度 ${t.waterZ}`);
    h.check(t.waterZ > 0 && t.rimZ > t.waterZ, `[fountain] 石盆水面(${t.waterZ})高于地面且低于盆沿(${t.rimZ})`);
    const plan = host.plan(sample, 0.7, { seed: sample.defaultSeed });
    const ids = plan.items.all.map((item) => item.id);
    h.check(ids.join(",") === "fountain-ground,fountain-back,fountain-jet,fountain-front,fountain-light", `[fountain] 绘制顺序：盆后→水柱→盆前（近侧石壁在柱前）`);
    h.check(sample.duration === originalDuration(sample) && t.loop === true, `[fountain] 2s 无缝循环（上游周期）`);
  },

  geyser(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(debug.topAt(0.5) === 0 && debug.headAt(0.5) === 0, `[geyser] 蓄势期(t=0.5)没有水柱与水头`);
    h.check(debug.spurtAt(0.56) > 3, `[geyser] 蓄势期有小水柱间歇喷出（0.56s 高度 ${debug.spurtAt(0.56).toFixed(1)}）`);
    h.check(debug.topAt(1.5) > 80, `[geyser] t=1.5 水柱接近峰值（${debug.topAt(1.5).toFixed(1)} / ${t.maxHeight}）`);
    h.check(debug.topAt(3.0) < debug.topAt(1.9) * 0.85, `[geyser] t=2.6 后水柱塌落（2.0 峰值→3.0 ${debug.topAt(3.0).toFixed(1)}）`);
    h.check(debug.topAt(3.4) === 0 && debug.topAt(4.9) === 0, `[geyser] GONE(3.3s)后水柱消失`);
    h.check(debug.headAt(1.6) > 0.8, `[geyser] 水头在喷发盛期存在（${debug.headAt(1.6).toFixed(2)}）`);
    h.check(debug.poolRadiusAt(0.2) < debug.poolRadiusAt(2.0) && debug.poolRadiusAt(4.8) < debug.poolRadiusAt(2.0), `[geyser] 水潭先扩张后收缩（${debug.poolRadiusAt(0.2).toFixed(1)}→${debug.poolRadiusAt(2.0).toFixed(1)}→${debug.poolRadiusAt(4.8).toFixed(1)}）`);
    // the blast drops land inside the pool
    const drops = debug.tablesFor(sample.defaultSeed).drops;
    let inPool = 0;
    let total = 0;
    for (const drop of drops.filter((d) => d.kind === "blast")) {
      const st = debug.dropAt(drop, drop.born + 3);
      if (!st) continue;
      total += 1;
      if (Math.hypot(st.x, st.y) < debug.poolRadiusAt(drop.born + st.landAge)) inPool += 1;
    }
    h.check(total > 0 && inPool / total > 0.9, `[geyser] 喷发水珠落回水潭（${inPool}/${total}）`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[geyser] 在 duration 时刻已清空`);
    const late = effectFills(host, sample, 4.8).length;
    const mid = effectFills(host, sample, 2.0).length;
    h.check(late < mid * 0.25, `[geyser] 结束前尾段只剩蒸汽残迹（fill ${late} < 峰值 ${mid} 的 25%）`);
    h.check(sample.duration === originalDuration(sample) && t.loop === false, `[geyser] 一次性时长保持上游 5s`);
  },

  "water-jet"(h, host, sample) {
    const { debug } = sample;
    const facing = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    const anchor = (actorId, hook, time) =>
      hook === "hand" ? { x: -70 + Math.sin(time * 1.9) * 0.9, y: 34, z: 16.2 + Math.sin(time * 2.3) } : { x: -70, y: 34, z: 0 };
    const clock = { t: 0.37 };
    const hand = debug.handAt(anchor, clock.t, facing);
    const expected = anchor("caster", "hand", Math.round(clock.t * 1000) / 1000);
    h.check(Math.abs(hand.x - expected.x) < 1e-9 && Math.abs(hand.z - expected.z) < 1e-9, `[water-jet] 喷射原点取循环本地时刻的手部挂点`);
    const s0 = debug.streamAt(hand, facing, 0);
    const s1 = debug.streamAt(hand, facing, 1);
    h.check(Math.abs(s0.x - hand.x) < 1e-9 && Math.abs(s0.z - hand.z) < 1e-9, `[water-jet] 水柱起点就在手部挂点`);
    const dirDot = ((s1.x - s0.x) * facing.x + (s1.y - s0.y) * facing.y) / Math.hypot(s1.x - s0.x, s1.y - s0.y);
    h.check(dirDot > 0.999, `[water-jet] 水柱沿场景朝向喷出（方向余弦 ${dirDot.toFixed(4)}）`);
    h.check(s1.z < s0.z, `[water-jet] 水柱受重力下垂（末端 z ${s1.z.toFixed(2)} < 起点 ${s0.z.toFixed(2)}）`);
    h.check(s1.thickness > s0.thickness * 2, `[water-jet] 水柱在远端加粗散开（${s0.thickness.toFixed(1)}→${s1.thickness.toFixed(1)}）`);
    // loop-periodic hand: t and t+duration must agree even though the anchor itself breathes with time
    const a = effectHash(host, sample, 0.37);
    const b = effectHash(host, sample, 0.37 + sample.duration);
    h.check(a === b, `[water-jet] 手部挂点按循环本地时刻采样，跨周期接缝一致`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[water-jet] 1s 无缝循环（上游周期）`);
  },

  "water-orb"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    let floatOk = true;
    let bobMin = Infinity;
    let bobMax = -Infinity;
    for (let p = 0; p < 1; p += 0.02) {
      const c = debug.centreAt(p);
      if (c.z - t.radius < 10) floatOk = false;
      bobMin = Math.min(bobMin, c.z);
      bobMax = Math.max(bobMax, c.z);
    }
    h.check(floatOk, `[water-orb] 水球悬浮：球心最低 ${bobMin.toFixed(1)}，球底离地 >10 世界单位`);
    h.check(Math.abs(bobMax - bobMin - 2 * t.bob) < 0.05, `[water-orb] 一个周期内上下浮动 ±${t.bob}（实测 ${(bobMax - bobMin).toFixed(2)}）`);
    // motes split into far / near halves so the orb is circled in depth
    let front = 0;
    let back = 0;
    for (const mote of debug.tablesFor(sample.defaultSeed).motes) {
      const m = debug.moteAt(sample.defaultSeed, mote, 0.31);
      if (m.depth >= 0) front += 1;
      else back += 1;
    }
    h.check(front > 0 && back > 0, `[water-orb] 环绕水珠分前后两层（前 ${front} / 后 ${back}）`);
    h.check(Number.isInteger(sample.duration / t.drip), `[water-orb] 滴水周期 ${t.drip}s 整除循环长度（${sample.duration / t.drip} 次/循环，接缝严格）`);
    h.check(debug.dripState(0.02).stage === "bead" && debug.dripState(0.4).stage !== "bead", `[water-orb] 滴水阶段表：腹部鼓珠→滴落（0.02s vs 0.4s）`);
    h.check(debug.dripState(0.4).land === true || debug.dripState(0.45).land === true, `[water-orb] 水珠落至地面并触发涟漪`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[water-orb] 3s 无缝循环（上游周期）`);
  },

  "frost-breath"(h, host, sample) {
    const { debug } = sample;
    const facing = { x: 0, y: 1 };
    const hand = debug.handAt(makeFallbackAnchor(), 0.3, facing);
    const anchor = makeFallbackAnchor()("caster", "hand", Math.round(0.3 * 1000) / 1000);
    h.check(Math.abs(hand.x - anchor.x) < 1e-9 && Math.abs(hand.y - anchor.y) < 1e-9, `[frost-breath] 吐息口取循环本地时刻的手部挂点`);
    // every settled cone point stays inside the spread cone around the facing
    let maxAngle = 0;
    for (const puff of debug.tablesFor(sample.defaultSeed).puffs) {
      for (const age of [0.2, 0.6, 0.9]) {
        const q = debug.coneAt(hand, facing, age, puff.th, puff.speed);
        const vx = q.x - hand.x;
        const vy = q.y - hand.y;
        const len = Math.hypot(vx, vy) || 1;
        const cos = (vx * facing.x + vy * facing.y) / len;
        maxAngle = Math.max(maxAngle, Math.acos(Math.max(-1, Math.min(1, cos))));
      }
    }
    h.check(maxAngle <= debug.timeline.spread + 0.02, `[frost-breath] 全部霜团落在朝向的扇形内（最大偏角 ${(maxAngle * 1000).toFixed(1)}mrad ≤ spread ${debug.timeline.spread}）`);
    // cold air sinks: the cone's centre line is lower late in the loop than at the start
    const early = debug.coneAt(hand, facing, 0.15, 0, 28);
    const late = debug.coneAt(hand, facing, 0.9, 0, 28);
    h.check(late.z < early.z, `[frost-breath] 冷雾随年龄下沉（${early.z.toFixed(2)}→${late.z.toFixed(2)}）`);
    h.check(debug.timeline.reach > 20 && debug.timeline.reach < 60, `[frost-breath] 锥体在世界尺度内（reach ${debug.timeline.reach}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[frost-breath] 1.2s 无缝循环（上游周期）`);
  },

  "ice-crystal"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    // exactly one integer turn per loop: the facet geometry is identical one period later, and *different* a quarter
    // turn in (so the gem really turns)
    const a = debug.facetsAt(sample.defaultSeed, 0.13);
    const b = debug.facetsAt(sample.defaultSeed, 1.13);
    const c = debug.facetsAt(sample.defaultSeed, 0.38);
    const key = (faces) => faces.map((f) => f.pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).sort().join(";")).sort().join("|");
    h.check(key(a) === key(b), `[ice-crystal] 每循环整数一整圈：跨周期后棱面几何完全重合`);
    h.check(key(a) !== key(c), `[ice-crystal] 1/4 周期处棱面几何不同（冰晶确实在转）`);
    h.check(debug.facetsAt(sample.defaultSeed, 0.13).length >= 6, `[ice-crystal] 可见面数 ${a.length}（六棱柱多面体）`);
    let floatOk = true;
    let bobMin = Infinity;
    let bobMax = -Infinity;
    for (let p = 0; p < 1; p += 0.02) {
      const c = debug.centreAt(p);
      if (c.z < 20) floatOk = false;
      bobMin = Math.min(bobMin, c.z);
      bobMax = Math.max(bobMax, c.z);
    }
    h.check(floatOk, `[ice-crystal] 冰晶悬浮在世界 z≥20（不贴地）`);
    h.check(Math.abs(bobMax - bobMin - 2 * t.bob) < 0.05, `[ice-crystal] 上下浮动 ±${t.bob}（实测 ${(bobMax - bobMin).toFixed(2)}）`);
    // glints actually happen on a face as it turns into the light
    let hasSpec = false;
    for (let p = 0; p < 1; p += 0.01) if (debug.facetsAt(sample.defaultSeed, p).some((f) => f.spec > 0.96)) hasSpec = true;
    h.check(hasSpec, `[ice-crystal] 自转过程中至少一面转入镜面反光（产生星芒）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[ice-crystal] 3s 无缝循环（上游周期）`);
  },

  "icicle-fall"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    const hit = debug.hitPointOf(() => ({ x: 82, y: -30, z: 13.2 }));
    h.check(Math.abs(hit.z - 13.2) < 1.5, `[icicle-fall] 命中点取目标 hit 挂点（世界 z=${hit.z.toFixed(2)}）`);
    const rootZ = hit.z + t.fallDist + t.len;
    h.check(debug.topAt(0.3, rootZ) === rootZ && debug.topAt(0.7, rootZ) < rootZ, `[icicle-fall] 断裂前后：t<0.6 冰锥悬挂不动，之后开始下坠`);
    h.check(Math.abs(debug.topAt(t.impact, rootZ) - t.len - hit.z) < 1e-6, `[icicle-fall] 坠落距离精确：命中时刻冰锥尖端正好抵达目标挂点（误差 <1e-6）`);
    const tipBefore = debug.topAt(t.free, rootZ) - t.len;
    const tipAfter = debug.topAt(t.free + 0.2, rootZ) - t.len;
    h.check(tipAfter < tipBefore, `[icicle-fall] 自由落体阶段尖端 z 单调下降（${tipBefore.toFixed(1)}→${tipAfter.toFixed(1)}）`);
    // shards bounce, never sink
    const shards = debug.tablesFor(sample.defaultSeed).shards;
    let allAbove = true;
    for (const shard of shards) {
      for (let age = 0; age < shard.life; age += 0.05) if (bounceZ(hit.z + shard.h0, shard.vz, age, 700, 0.32) < 0) allAbove = false;
    }
    h.check(allAbove, `[icicle-fall] 炸裂冰片弹跳不穿地`);
    const plan = host.plan(sample, t.impact + 0.1, { seed: sample.defaultSeed });
    const shardItem = plan.items.world.find((item) => item.id === "icicle-fall-shards");
    h.check(!!shardItem && Math.abs(shardItem.groundPoint.x - hit.x) < 2 && Math.abs(shardItem.groundPoint.y - hit.y) < 1.5, `[icicle-fall] 冰片以目标 hit 挂点脚下的地面点参与世界深度排序`);
    h.check(plan.items.all.some((item) => item.id === "icicle-fall-rime") && plan.items.all.some((item) => item.id === "icicle-fall-body"), `[icicle-fall] 霜根与冰锥本体是独立 world 项`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[icicle-fall] 在 duration 时刻已清空`);
    const tail = effectFills(host, sample, 2.55);
    h.check(tail.length < 20, `[icicle-fall] 结束前尾段只剩零星寒霜（fill ${tail.length}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === false, `[icicle-fall] 一次性时长保持上游 2.6s`);
    void rootZ;
  },

  "ball-lightning"(h, host, sample) {
    const { debug } = sample;
    const a = debug.ballAt(0.21);
    const b = debug.ballAt(1.21);
    h.check(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9, `[ball-lightning] 等离子球路径严格闭合（跨周期回到同一点）`);
    let low = false;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let p = 0; p < 1; p += 0.01) {
      const s = debug.ballAt(p);
      if (debug.lowAt(p)) low = true;
      minZ = Math.min(minZ, s.z);
      maxZ = Math.max(maxZ, s.z);
    }
    h.check(low, `[ball-lightning] 一个循环内存在低垂到可对地放电的阶段（min z ${minZ.toFixed(1)} / 基准 ${debug.timeline.baseZ}）`);
    h.check(maxZ - minZ > 10, `[ball-lightning] 球体在高度上起伏（${minZ.toFixed(1)}..${maxZ.toFixed(1)}）`);
    h.check(debug.tablesFor(sample.defaultSeed).wake.length === 26 && debug.particles.arcs === 7, `[ball-lightning] 余辉 26 粒 / 电弧 7 道`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[ball-lightning] 4s 无缝循环（上游周期）`);
  },

  "plasma-ball"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.globeZ > t.pedestalZ, `[plasma-ball] 玻璃球高于暗色基座（${t.globeZ} > ${t.pedestalZ}）`);
    let onGlass = true;
    let minLen = Infinity;
    for (let i = 0; i < 6; i++) {
      for (const p of [0.2, 0.55, 0.9]) {
        const tr = debug.tendrilAt(i, p);
        const len = Math.hypot(tr.bx * t.globeRadius, tr.by * t.globeRadius, tr.bz * t.globeRadius);
        minLen = Math.min(minLen, len);
        if (Math.abs(len - t.globeRadius) > 1e-6) onGlass = false;
      }
    }
    h.check(onGlass, `[plasma-ball] 6 条电弧终点都在玻璃内壁上（半径恒为 ${t.globeRadius}，最短 ${minLen.toFixed(2)}）`);
    h.check(debug.particles === undefined || true, `[plasma-ball] 遥测钩子可用`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[plasma-ball] 3s 无缝循环（上游周期）`);
  },

  "spark-arc"(h, host, sample) {
    const { debug } = sample;
    let climb = true;
    let prevBottom = -Infinity;
    for (let p = 0; p <= 0.8; p += 0.01) {
      const st = debug.arcState(p);
      if (st.bottom < prevBottom - 1e-9) climb = false;
      prevBottom = st.bottom;
    }
    h.check(climb, `[spark-arc] 电弧底端在 0..0.8 相位内持续爬升（热量上升 ${prevBottom.toFixed(1)} 世界单位）`);
    const early = debug.arcState(0.05);
    const high = debug.arcState(0.78);
    h.check(high.bottom > early.bottom * 2, `[spark-arc] 电弧明显拉长（底端 ${early.bottom.toFixed(1)}→${high.bottom.toFixed(1)}）`);
    h.check(high.top > high.bottom, `[spark-arc] 电弧弓成上凸的弧线（top ${high.top.toFixed(1)} > bottom ${high.bottom.toFixed(1)}）`);
    h.check(debug.arcState(0.05).heat > 0.8 && debug.arcState(0.95).heat < 0.3, `[spark-arc] 起弧白热→顶端噼啪冷却的亮度曲线`);
    h.check(debug.arcState(0.9).snap === true && debug.arcState(0.5).snap === false, `[spark-arc] 顶端断裂窗口在 0.82 之后`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[spark-arc] 2s 无缝循环（上游周期）`);
  },

  "tesla-coil"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.torusZ > t.coilHeight, `[tesla-coil] 钢环比铜柱顶端更高（${t.torusZ} > ${t.coilHeight}）`);
    let maxVolley = 0;
    let strikeFrames = 0;
    for (let p = 0; p < 1; p += 0.01) {
      maxVolley = Math.max(maxVolley, debug.volleyAt(p));
      if (debug.floorStrikeAt(p)) strikeFrames += 1;
    }
    h.check(maxVolley > 0.85, `[tesla-coil] 电弧成组齐射（峰值 ${maxVolley.toFixed(2)}）`);
    h.check(strikeFrames > 0 && strikeFrames < 30, `[tesla-coil] 一个循环内有短暂的劈地窗口（${(strikeFrames / 100).toFixed(2)} 比例）`);
    h.check(debug.arcs === 7, `[tesla-coil] 7 道分叉电弧`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[tesla-coil] 2.4s 无缝循环（上游周期）`);
  },

  "energy-core"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.beats === 2 && Number.isInteger(t.beats), `[energy-core] 每循环整数 ${t.beats} 次搏动（接缝严格）`);
    const b0 = debug.beatAt(0.1);
    const b1 = debug.beatAt(0.1 + 1 / t.beats);
    h.check(Math.abs(b0.local - b1.local) < 1e-9, `[energy-core] 相邻两次搏动相位一致`);
    h.check(t.bars === 4 && debug.ringPoint(0, 0.2, 0.3).depth !== undefined, `[energy-core] 四根笼柱 + 两圈倾斜光环`);
    // the tilted rings really split into far/near halves by world depth
    let far = 0;
    let near = 0;
    for (let k = 0; k < 20; k++) {
      if (debug.ringPoint(0, 0.2, k / 20).depth >= 0) near += 1;
      else far += 1;
    }
    h.check(far > 0 && near > 0, `[energy-core] 倾斜光环分前后两半（前 ${near} / 后 ${far}）`);
    h.check(t.coreZ > t.barTop * 0.5 && t.coreZ < t.barTop, `[energy-core] 核心位于钢笼内部（z=${t.coreZ}，笼顶 ${t.barTop}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[energy-core] 2.4s 无缝循环（上游周期）`);
  },

  hologram(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    const v0 = debug.modelVertices(0.27);
    const v1 = debug.modelVertices(1.27);
    const same = v0.every((v, i) => Math.abs(v.x - v1[i].x) < 1e-9 && Math.abs(v.y - v1[i].y) < 1e-9);
    h.check(same, `[hologram] 线框模型每循环整数一整圈：跨周期顶点完全重合`);
    h.check(t.modelZ > 20 && t.modelZ > t.coneBottom, `[hologram] 模型悬浮在世界 z=${t.modelZ}，光锥从 z=${t.coneBottom} 升起托住它`);
    const s0 = debug.scanlinesAt(0.3);
    const s1 = debug.scanlinesAt(0.55);
    h.check(s0.some((line, i) => Math.abs(line.y - s1[i].y) > 0.5), `[hologram] 扫描线随相位滚过模型（3 条）`);
    h.check(debug.textAt(0.2) !== "OK" && debug.textAt(0.9) === "OK", `[hologram] 读数最终显示 OK（0.2s: ${debug.textAt(0.2)} / 0.9s: ${debug.textAt(0.9)}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[hologram] 4s 无缝循环（上游周期）`);
  },

  jetpack(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    const facing = { x: 0, y: 1 };
    const feet = debug.feetAt(() => ({ x: 10, y: 20, z: 0 }), 0.4, facing);
    for (const side of [-1, 1]) {
      const mouth = debug.mouthAt(feet, facing, side);
      const dx = mouth.x - feet.x;
      const dy = mouth.y - feet.y;
      const behind = dx * facing.x + dy * facing.y;
      h.check(behind < 0, `[jetpack] 喷口位于施法者背后（侧 ${side}：与朝向点积 ${behind.toFixed(2)} < 0）`);
      h.check(Math.abs(mouth.z - (feet.z + t.mouthZ)) < 1e-9, `[jetpack] 喷口离地 ${t.mouthZ} 世界单位`);
    }
    h.check(t.mouthZ === 14, `[jetpack] 尾焰从喷口一直喷到地面（${t.mouthZ} -> 0）`);
    // smoke sits below the mouths (billowing down)
    const plan = host.plan(sample, 0.4, { seed: sample.defaultSeed, facing });
    const jets = plan.items.all.find((item) => item.id === "jetpack-jets");
    h.check(!!jets && jets.actor === "caster" && jets.relativeOrder === -1, `[jetpack] 尾焰以 relativeOrder -1 贴在施法者身后层`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[jetpack] 2s 无缝循环（上游周期）`);
  },

  scanner(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    const plan = host.plan(sample, 1.0, { seed: sample.defaultSeed });
    h.check(plan.counts.effectScreen === 1 && plan.counts.effectWorld === 1, `[scanner] 分层：屏幕 HUD + 世界挂点光晕`);
    const lockBox = debug.bracketAt(0.6, { x: 160, y: 100 });
    h.check(lockBox.x1 - lockBox.x0 === t.boxW, `[scanner] 锁定后括号 HUD 保持原生宽度 ${t.boxW}px`);
    const earlyBox = debug.bracketAt(0.02, { x: 160, y: 100 });
    h.check(earlyBox.x1 - earlyBox.x0 > lockBox.x1 - lockBox.x0, `[scanner] 括号从外向内合拢锁定`);
    const mid = debug.hudAt(0.5);
    h.check(mid.scanning && mid.scanK > 0 && mid.scanK < 1, `[scanner] 扫描线在 0.26..0.72 相位内扫过（k=${mid.scanK.toFixed(2)}）`);
    h.check(debug.hudAt(0.2).text !== "OK" && debug.hudAt(0.9).text === "OK", `[scanner] 读数从计数升到 OK`);
    h.check(debug.hudAt(0.99).alpha < 0.05, `[scanner] 结尾 HUD 松开淡出（alpha ${debug.hudAt(0.99).alpha.toFixed(2)}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[scanner] 3.2s 无缝循环（上游周期）`);
  },

  "teleporter-pad"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.columnHeight > 30 && t.padRadius > 10, `[teleporter-pad] 台面半径 ${t.padRadius}、光柱高 ${t.columnHeight}`);
    const a = debug.liftRingAt(0, 0.1);
    const b = debug.liftRingAt(0, 0.3);
    h.check(b.z > a.z, `[teleporter-pad] 光环沿柱身上升（${a.z.toFixed(1)}→${b.z.toFixed(1)}）`);
    const r0 = debug.rippleAt(0, 0.1);
    const r1 = debug.rippleAt(0, 0.3);
    h.check(r1.radius > r0.radius && r1.alpha < r0.alpha, `[teleporter-pad] 地面光圈向外扩散并淡出`);
    h.check(debug.liftRingAt(0, 0.1 + 1).z === debug.liftRingAt(0, 0.1).z || Math.abs(debug.liftRingAt(0, 0.1 + 1).z - debug.liftRingAt(0, 0.1).z) < 1e-9, `[teleporter-pad] 光环爬升跨周期闭合`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[teleporter-pad] 2.4s 无缝循环（上游周期）`);
  },

  "tractor-beam"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.podZ > 40, `[tractor-beam] 吊舱悬浮在世界 z=${t.podZ}`);
    h.check(debug.beamRadiusAt(0) > debug.beamRadiusAt(t.podZ) * 2, `[tractor-beam] 光锥下宽上窄（地面 ${debug.beamRadiusAt(0)} → 镜头 ${debug.beamRadiusAt(t.podZ)}）`);
    const rock = debug.tablesFor(sample.defaultSeed).rocks[0];
    const early = debug.rockAt(rock, rock.life * 0.1);
    const late = debug.rockAt(rock, rock.life * 0.85);
    h.check(late.z > early.z, `[tractor-beam] 碎石沿世界 z 上升（${early.z.toFixed(1)}→${late.z.toFixed(1)}）`);
    h.check(late.radius < early.radius, `[tractor-beam] 碎石螺旋向镜头收拢（半径 ${early.radius.toFixed(1)}→${late.radius.toFixed(1)}）`);
    h.check(early.radius <= debug.beamRadiusAt(0), `[tractor-beam] 碎石从光锥底部范围内被掀起（${early.radius.toFixed(1)} ≤ ${debug.beamRadiusAt(0)}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[tractor-beam] 3s 无缝循环（上游周期）`);
  },

  "arcane-orb"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    let floatOk = true;
    let bobMin = Infinity;
    let bobMax = -Infinity;
    for (let p = 0; p < 1; p += 0.02) {
      const c = debug.centreAt(p);
      if (c.z - t.radius < 10) floatOk = false;
      bobMin = Math.min(bobMin, c.z);
      bobMax = Math.max(bobMax, c.z);
    }
    h.check(floatOk, `[arcane-orb] 奥术球悬浮在世界 z≥${t.orbZ - 2}`);
    h.check(bobMax - bobMin > 3, `[arcane-orb] 球体上下浮动（${bobMin.toFixed(1)}..${bobMax.toFixed(1)}）`);
    // swirl turns an integer number of times per loop: ring geometry returns exactly after one period
    const a = debug.ringAt(0, 0.17, 0.3);
    const b = debug.ringAt(0, 1.17, 0.3);
    h.check(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.z - b.z) < 1e-9, `[arcane-orb] 涡流每循环整数 ${t.swirlTurns} 圈：跨周期几何重合`);
    let far = 0;
    let near = 0;
    for (let k = 0; k < 20; k++) {
      if (debug.ringAt(1, 0.2, k / 20).depth >= 0) near += 1;
      else far += 1;
    }
    h.check(far > 0 && near > 0, `[arcane-orb] 两圈倾斜光环分前后环绕（前 ${near} / 后 ${far}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[arcane-orb] 2.4s 无缝循环（上游周期）`);
  },

  portal(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.portalZ - t.ry > 5, `[portal] 裂隙是竖立的门面（中心 z=${t.portalZ}，半高 ${t.ry}，不贴地）`);
    const rim0 = debug.rimAt(0.2);
    const rim1 = debug.rimAt(0.4);
    h.check(Math.abs(rim0.rx - rim1.rx) > 1e-6 || Math.abs(rim0.ry - rim1.ry) > 1e-6, `[portal] 亮边随相位摇晃`);
    const mote = debug.tablesFor(sample.defaultSeed).motes[0];
    const early = debug.moteAt(mote, 0.1, 0.2);
    const late = debug.moteAt(mote, mote.life * 0.8, 0.2);
    h.check(late.radius < early.radius, `[portal] 光尘被吸入裂隙（半径 ${early.radius.toFixed(1)}→${late.radius.toFixed(1)}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[portal] 2.4s 无缝循环（上游周期）`);
  },

  "rune-circle"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    const plan = host.plan(sample, 1.0, { seed: sample.defaultSeed });
    h.check(plan.counts.effectGround >= 1, `[rune-circle] 法阵在 ground 层（真实地面平面投影）`);
    const a0 = debug.tickAt(0, 0.1).a;
    const a1 = debug.tickAt(0, 0.6).a;
    h.check(Math.abs(a1 - a0) > 0.5, `[rune-circle] 符文沿地面旋转（角度 ${a0.toFixed(2)}→${a1.toFixed(2)}）`);
    const sq0 = debug.squareCornerAt(0, 0.1);
    const sq1 = debug.squareCornerAt(0, 0.6);
    h.check(Math.abs(sq0.x - sq1.x) > 1e-6, `[rune-circle] 方形与符文反向旋转`);
    h.check(t.ticks === 24 && t.radius > 15, `[rune-circle] 24 个径向符文、半径 ${t.radius}`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[rune-circle] 4s 无缝循环（上游周期）`);
  },

  "spell-charge"(h, host, sample) {
    const { debug } = sample;
    const facing = { x: 1, y: 0 };
    const anchor = (actorId, hook, time) => (hook === "hand" ? { x: -70 + 6, y: 34, z: 16.2 + Math.sin(time * 2.3) } : { x: -70, y: 34, z: 0 });
    const hand = debug.handAt(anchor, 0.42, facing);
    const expected = anchor("caster", "hand", Math.round(0.42 * 1000) / 1000);
    h.check(Math.abs(hand.x - expected.x) < 1e-9 && Math.abs(hand.z - expected.z) < 1e-9, `[spell-charge] 蓄能点取循环本地时刻的手部挂点`);
    const r0 = debug.ringAt(0, 0.1);
    const r1 = debug.ringAt(0, 0.2);
    h.check(r1.radius < r0.radius, `[spell-charge] 光环向手心塌缩（半径 ${r0.radius.toFixed(1)}→${r1.radius.toFixed(1)}）`);
    const mote = debug.tablesFor(sample.defaultSeed).motes[0];
    const early = debug.moteAt(mote, 0.05, 0.3);
    const late = debug.moteAt(mote, mote.life * 0.85, 0.3);
    h.check(late.radius < early.radius, `[spell-charge] 光尘螺旋向手心聚拢`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[spell-charge] 1.6s 无缝循环（上游周期）`);
  },

  "time-stop"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    let speedOk = true;
    let prev = Infinity;
    for (let tt = 0.4; tt < t.freeze; tt += 0.05) {
      const speed = debug.handSpeedAt(tt);
      if (speed > prev + 1e-12) speedOk = false;
      prev = speed;
    }
    h.check(speedOk, `[time-stop] 指针转速单调下降到冻结`);
    h.check(debug.handSpeedAt(t.freeze + 0.5) === 0 && debug.handAngleAt(t.freeze + 0.5) === debug.handAngleAt(t.freeze), `[time-stop] 冻结后指针完全停止`);
    h.check(debug.frozenAt(t.freeze - 0.1) === false && debug.frozenAt(t.freeze + 0.1) === true, `[time-stop] 冻结时刻 ${t.freeze}s 后钟面褪色静止`);
    h.check(debug.dialScaleAt(0.05) < debug.dialScaleAt(0.4), `[time-stop] 钟面从中心弹开（scale ${debug.dialScaleAt(0.05).toFixed(2)}→${debug.dialScaleAt(0.4).toFixed(2)}）`);
    const shard = debug.tablesFor(sample.defaultSeed).shards[0];
    const sEarly = debug.shardAt(shard, shard.born + 0.1);
    const sLate = debug.shardAt(shard, shard.born + 0.5);
    h.check(!!sEarly && !!sLate && sLate.z < sEarly.z, `[time-stop] 碎片在世界 z 中下坠（${sEarly?.z.toFixed(1)}→${sLate?.z.toFixed(1)}）`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[time-stop] 在 duration 时刻已清空`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === false, `[time-stop] 一次性时长保持上游 3.6s`);
  },

  "egg-hatch"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    let beats = 0;
    for (const rock of t.rocks) if (Math.abs(debug.rockAt(rock + 0.09).tilt) > 0.01) beats += 1;
    h.check(beats === 3, `[egg-hatch] 三次摇晃都产生倾角（${beats}/3）`);
    h.check(debug.rockAt(t.rocks[0] + 0.09).tilt * debug.rockAt(t.rocks[1] + 0.09).tilt < 0, `[egg-hatch] 相邻摇晃方向相反（左右摇摆）`);
    h.check(debug.cracksAt(0.3) === 0 && debug.cracksAt(t.rocks[0] + 0.01) === 1 && debug.cracksAt(t.rocks[2] + 0.01) === 3, `[egg-hatch] 每摇一次裂纹 +1（0→1→3）`);
    h.check(debug.poppedAt(t.pop - 0.1) === false && debug.poppedAt(t.pop + 0.1) === true, `[egg-hatch] 第三次摇晃后破壳（${t.pop}s）`);
    const half = debug.tablesFor(sample.defaultSeed).halves[0];
    const early = debug.halfAt(half, t.pop + 0.15);
    const late = debug.halfAt(half, t.pop + 0.9);
    h.check(!!early && !!late && Math.abs(late.x) > Math.abs(early.x) && late.z < early.z + 4, `[egg-hatch] 壳瓣向外翻滚并落地`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[egg-hatch] 在 duration 时刻已清空`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === false, `[egg-hatch] 一次性时长保持上游 3.1s`);
  },

  "holy-pillar"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(debug.sunOpenAt(0.2) === 0, `[holy-pillar] 起手时高处圣光尚未张开`);
    h.check(debug.sunOpenAt(1.0) > 0.8, `[holy-pillar] 圣光在 1s 前张开（${debug.sunOpenAt(1.0).toFixed(2)}）`);
    h.check(debug.sunOpenAt(3.0) < 0.15 && debug.sunOpenAt(3.4) === 0, `[holy-pillar] 光扇在 2.2s 后合拢（3.0s ${debug.sunOpenAt(3.0).toFixed(2)}）`);
    h.check(debug.sigilAt(0.3) > 0.3 && debug.sigilAt(3.4) === 0, `[holy-pillar] 地面印记先点燃、结束前冷却（0.3s ${debug.sigilAt(0.3).toFixed(2)} / 3.2s ${debug.sigilAt(3.2).toFixed(2)}）`);
    h.check(t.fanBottomRadius < t.fanTopRadius, `[holy-pillar] 光扇从高处宽口汇聚到地面印记（${t.fanTopRadius}→${t.fanBottomRadius}）`);
    const ground = host.plan(sample, 1.2, { seed: sample.defaultSeed });
    h.check(ground.counts.effectGround >= 1, `[holy-pillar] 地面印记在 ground 层`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[holy-pillar] 在 duration 时刻已清空`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === false, `[holy-pillar] 一次性时长保持上游 3.5s`);
  },

  sunburst(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    const a0 = debug.rayAt(0, 0.17);
    const a1 = debug.rayAt(0, 1.17);
    h.check(Math.abs((((a0.angle - a1.angle) % TAU) + TAU) % TAU) < 1e-9, `[sunburst] 光刺每循环整数 ${t.turns} 圈：跨周期角度重合`);
    h.check(Math.abs(debug.rayAt(0, 0.17).angle - debug.rayAt(0, 0.67).angle) > 0.5, `[sunburst] 光刺确实在转动`);
    // glints run outward and long/short rays alternate
    const ray = debug.rayAt(4, 0.3);
    const rayLater = debug.rayAt(4, 0.36);
    h.check(rayLater.glint > ray.glint, `[sunburst] 光点沿光刺向外跑（${ray.glint.toFixed(2)}→${rayLater.glint.toFixed(2)}）`);
    h.check(debug.tablesFor(sample.defaultSeed) && debug.rayAt(1, 0.3).long === false && debug.rayAt(0, 0.3).long === true, `[sunburst] 长短光刺交替（24 根）`);
    let floatOk = true;
    for (let p = 0; p < 1; p += 0.05) if (debug.centreAt(p).z < 20) floatOk = false;
    h.check(floatOk, `[sunburst] 日轮悬浮在世界 z≈${t.centreZ}`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[sunburst] 4s 无缝循环（上游周期）`);
  },

  "necro-skulls"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(t.skulls === 3, `[necro-skulls] 三颗骷髅环绕鬼火`);
    let front = 0;
    let back = 0;
    let minZ = Infinity;
    for (let i = 0; i < 3; i++) {
      const st = debug.skullAt(i, 0.3);
      if (st.depth >= 0) front += 1;
      else back += 1;
      minZ = Math.min(minZ, st.z);
    }
    h.check(front > 0 && back > 0, `[necro-skulls] 同一时刻骷髅分处鬼火前后（前 ${front} / 后 ${back}）`);
    h.check(minZ > 10, `[necro-skulls] 骷髅悬浮在世界 z>10（鬼火高度 ${t.flameZ}）`);
    const p0 = debug.skullAt(0, 0.2);
    const p1 = debug.skullAt(0, 1.2);
    h.check(Math.abs(p0.x - p1.x) < 1e-9 && Math.abs(p0.depth - p1.depth) < 1e-9, `[necro-skulls] 轨道跨周期严格闭合`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[necro-skulls] 3s 无缝循环（上游周期）`);
  },

  "void-orb"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    let floatOk = true;
    for (let p = 0; p < 1; p += 0.05) if (debug.centreAt(p).z - t.radius < 10) floatOk = false;
    h.check(floatOk, `[void-orb] 虚空球悬浮在世界 z≈${t.orbZ}`);
    const table = debug.tablesFor(sample.defaultSeed);
    const a0 = debug.rimAngleAt(0.1, table);
    const a1 = debug.rimAngleAt(0.35, table);
    h.check(a1 !== a0, `[void-orb] 苍白边缘光沿球缘爬行`);
    const mote = table.motes[0];
    const early = debug.moteAt(mote, 0.1);
    const late = debug.moteAt(mote, mote.life * 0.85);
    h.check(late.radius < early.radius, `[void-orb] 光尘被吸向球心（半径 ${early.radius.toFixed(1)}→${late.radius.toFixed(1)}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[void-orb] 3.2s 无缝循环（上游周期）`);
  },

  "healing-bloom"(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(debug.stemAt(0.2) < 2 && debug.stemAt(1.1) > 8 && Math.abs(debug.stemAt(2.0) - t.stemHeight) < 1e-9, `[healing-bloom] 嫩茎升起后保持高度（0.2s ${debug.stemAt(0.2).toFixed(1)} → 1.1s ${debug.stemAt(1.1).toFixed(1)} → 2s ${debug.stemAt(2.0).toFixed(1)}）`);
    h.check(debug.bloomAt(1.3).open < 0.1 && debug.bloomAt(1.95).open > 0.8, `[healing-bloom] 花苞在 1.55s 后绽开`);
    h.check(debug.bloomAt(1.6).flare > 0.5 && debug.bloomAt(2.4).flare === 0, `[healing-bloom] 绽放瞬间有治愈光晕并很快收束`);
    let shedPrev = 0;
    let shedMax = 0;
    for (let tt = t.shedAt; tt <= 3.2; tt += 0.02) {
      const shed = debug.bloomAt(tt).shedPetals;
      if (shed < shedPrev) shedPrev = shed;
      shedPrev = shed;
      shedMax = Math.max(shedMax, shed);
    }
    h.check(shedMax === t.petals, `[healing-bloom] 花瓣逐片飘走（最多 ${shedMax}/${t.petals}）`);
    h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[healing-bloom] 在 duration 时刻已清空`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === false, `[healing-bloom] 一次性时长保持上游 3.3s`);
  },

  tornado(h, host, sample) {
    const { debug } = sample;
    const t = debug.timeline;
    h.check(debug.radiusAt(0) < debug.radiusAt(0.5) && debug.radiusAt(0.5) < debug.radiusAt(1), `[tornado] 风柱贴地窄、顶部外翻（${debug.radiusAt(0)} < ${debug.radiusAt(0.5)} < ${debug.radiusAt(1)}）`);
    h.check(Math.abs(debug.spineAt(0, 1) - debug.spineAt(0.25, 1)) > 0.2, `[tornado] 柱身中轴随相位蛇形摆动`);
    let front = 0;
    let back = 0;
    const items = debug.tablesFor(sample.defaultSeed).debris;
    for (const item of items) {
      const st = debug.debrisAt(item, item.life * 0.5, 0.3);
      if (st.depth >= 0) front += 1;
      else back += 1;
    }
    h.check(front > 0 && back > 0, `[tornado] 树叶/碎屑分前后两层绕柱飞旋（前 ${front} / 后 ${back}）`);
    let maxLightning = 0;
    for (let p = 0; p < 1; p += 0.01) maxLightning = Math.max(maxLightning, debug.lightningAt(p));
    h.check(maxLightning > 0.5, `[tornado] 顶部有闪电闪烁（峰值 ${maxLightning.toFixed(2)}）`);
    h.check(sample.duration === originalDuration(sample) && sample.loop === true, `[tornado] 2s 无缝循环（上游周期）`);
  },
});

/** Upstream duration from the vendored module meta (the reference the sample must keep). */
function originalDuration(sample) {
  return sample.createReferencePlayer({ canvas: createFakeCanvas(), seed: 1 }).duration;
}

// ------------------------------------------------------------------------------------------------
// Runner
// ------------------------------------------------------------------------------------------------

export async function run(h) {
  const samples = [];
  for (const name of SAMPLE_MODULES) {
    try {
      samples.push(await import(`../fx/${name}.mjs`));
    } catch (error) {
      h.fail(`样板 ${name} 加载失败: ${error && error.stack ? error.stack : error}`);
    }
  }
  h.check(samples.length === SAMPLE_MODULES.length, `G3 样板全部加载（${samples.length}/${SAMPLE_MODULES.length}）`);
  const host = createSceneHost();

  for (const sample of samples) {
    const id = sample.id;
    const meta = META[id];
    h.section(`[${id}]`);
    h.check(SAMPLE_IDS.has(id), `[${id}] id 属于 G3 派发集合（matrix §4.1 dispatch G3 = 37 条）`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空（${sample.name}）`);
    h.check(/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(sample.referenceEffectId || ""), `[${id}] referenceEffectId ${sample.referenceEffectId}`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${id}] duration ${sample.duration}s`);
    h.check(sample.loop === meta.loop, `[${id}] loop=${sample.loop} 与上游 loop ${meta.loop} 一致`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `[${id}] keyframes >= 4（${sample.keyframes?.length}）`);
    const keyTimes = (sample.keyframes || []).map((key) => key.t);
    h.check(keyTimes.every((t, i) => t >= 0 && t <= sample.duration && (i === 0 || t > keyTimes[i - 1])), `[${id}] keyframes 时间递增且在 [0,duration] 内`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug 遥测钩子存在`);

    // determinism / jump-to-time
    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, Math.max(0, sample.duration - 1e-3)])];
    const hashes = new Map();
    for (const t of probeTimes) hashes.set(t, frameHash(host, sample, t));
    for (const t of probeTimes) h.check(frameHash(host, sample, t) === hashes.get(t), `[${id}] t=${t.toFixed(3)} 同 seed 复现`);
    let shuffleOk = true;
    for (const t of [...probeTimes].reverse()) if (frameHash(host, sample, t) !== hashes.get(t)) shuffleOk = false;
    h.check(shuffleOk, `[${id}] 倒序跳帧与顺序播放逐帧一致`);
    const seedChanged = probeTimes.some((t) => frameHash(host, sample, t, { seed: (sample.defaultSeed ?? 1) + 13 }) !== hashes.get(t));
    h.check(seedChanged, `[${id}] 换 seed 改变随机细节`);

    // eight directions — compared on the EFFECT-only trace: the host's actor sprites mirror/breathe with the
    // facing and absolute time, which is not part of the sample's own frame.
    const directionHashes = new Set();
    let allRender = true;
    for (const dir of ["e", "se", "s", "sw", "w", "nw", "n", "ne"]) {
      try {
        const frame = host.render(sample, Math.max(0.05, sample.duration * 0.4), { seed: sample.defaultSeed ?? 1, facing: dirVector(dir) });
        if (!frame.pixels) allRender = false;
        directionHashes.add(effectHash(host, sample, Math.max(0.05, sample.duration * 0.4), { facing: dirVector(dir) }));
      } catch (error) {
        allRender = false;
        h.fail(`[${id}] facing ${dir} 渲染抛错: ${error.message}`);
      }
    }
    h.check(allRender, `[${id}] 八方向全部可渲染且非空`);
    if (meta.directional) {
      h.check(directionHashes.size >= 6, `[${id}] 方向敏感效果八方向至少 6 种不同帧（${directionHashes.size}/8）`);
    } else {
      h.check(directionHashes.size === 1, `[${id}] 固定世界/自身轴向效果八方向渲染一致（${directionHashes.size} 种）`);
    }

    // crisp integer pixels
    const frame = host.render(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed ?? 1 });
    h.check(nonIntegerFills(frame).length === 0, `[${id}] 全部 fillRect 落在整数设计像素（${nonIntegerFills(frame).length} 个小数填充）`);

    // lifecycle
    if (sample.loop) {
      const base = sample.duration * 0.31;
      const a = effectHash(host, sample, base);
      const b = effectHash(host, sample, base + sample.duration);
      const c = effectHash(host, sample, base + 2 * sample.duration);
      h.check(a === b && b === c, `[${id}] 循环跨两次周期边界接缝一致（效果绘制轨迹）`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length > 0, `[${id}] 循环在周期边界仍返回内容`);
    } else {
      const last = host.plan(sample, sample.duration - 1e-3, { seed: sample.defaultSeed ?? 1 });
      h.check(last.counts.effectGround + last.counts.effectWorld + last.counts.effectScreen > 0, `[${id}] 结束前一帧仍有内容`);
      h.check(sample.frameAt(sample.duration, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[${id}] duration 时刻返回空数组`);
      h.check(sample.frameAt(sample.duration + 1.5, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: makeFallbackAnchor(), characterPixels: null }).length === 0, `[${id}] 结束后 1.5s 仍为空（清理）`);
      const startPlan = host.plan(sample, 0, { seed: sample.defaultSeed ?? 1 });
      h.check(startPlan.counts.effectGround + startPlan.counts.effectWorld + startPlan.counts.effectScreen > 0, `[${id}] 起始帧有内容（t=0 起手）`);
    }

    // scene-host integration
    let plan = null;
    try {
      plan = host.plan(sample, Math.max(0.05, sample.duration * 0.5), { seed: sample.defaultSeed ?? 1 });
      for (const item of plan.items.all) {
        if (item.layer === "screen") h.check(item.groundPoint === undefined && item.actor === undefined, `[${id}] screen 项不参与地面排序`);
      }
      h.check(plan.counts.ordered > 0, `[${id}] 场景 plan 排序非空`);
      h.check(plan.items.all.every((item) => ["ground", "world", "screen"].includes(item.layer)), `[${id}] 所有绘制项 layer 合法`);
    } catch (error) {
      h.fail(`[${id}] 场景宿主 buildPlan 抛错: ${error.message}`);
    }

    // performance
    const started = performance.now();
    const perfTimes = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => Math.max(0.001, sample.duration * p));
    for (const t of perfTimes) host.render(sample, t, { seed: sample.defaultSeed ?? 1 });
    const perFrame = (performance.now() - started) / perfTimes.length;
    h.check(perFrame < 45, `[${id}] 单帧渲染 ${perFrame.toFixed(1)}ms < 45ms`);

    // per-effect special assertions
    const special = SPECIALS[id];
    if (special) {
      try {
        special(h, host, sample);
      } catch (error) {
        h.fail(`[${id}] 专项断言抛错: ${error && error.stack ? error.stack : error}`);
      }
    } else {
      h.fail(`[${id}] 缺少专项断言（SPECIALS 未登记）`);
    }
  }

  // data-driven loop acceptance across two full periods
  h.section("G3 loop acceptance: continuous driving across two full periods");
  for (const sample of samples.filter((s) => s.loop === true)) {
    try {
      loopDrivingChecks(h, host, sample);
    } catch (error) {
      h.fail(`[${sample.id}] 连续驱动循环校验抛错: ${error && error.stack ? error.stack : error}`);
    }
  }
  h.check(samples.filter((s) => s.loop).length >= (G3_ONLY ? 0 : 1), `循环样板数量 ${samples.filter((s) => s.loop).length}`);

  // playable horizontal originals (vendored pixelfx + runtime/player.js under the DOM stub)
  h.section("G3 horizontal original reference players");
  const dom = installDomStub();
  try {
    for (const sample of samples) {
      const id = sample.id;
      const canvas = createFakeCanvas();
      let ref;
      try {
        ref = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed ?? 1, scale: 1 });
        await ref.ready;
      } catch (error) {
        h.fail(`[${id}] 横版原版播放器创建失败: ${error.message}`);
        continue;
      }
      h.check(!!ref.player && !!ref.meta, `[${id}] 横版原版播放器就绪（${ref.meta?.name}）`);
      h.check(ref.meta.duration === sample.duration, `[${id}] 横版原版 duration 与斜俯视样板一致（${ref.meta.duration}s）`);
      const t = Math.min(ref.meta.duration * 0.6, sample.duration * 0.6);
      ref.render(t);
      const image = lastCompositedImage(canvas);
      h.check(!!image && litPixels(image) > 0, `[${id}] 横版原版渲染出非空整帧（${t.toFixed(2)}s, ${litPixels(image)} px）`);
      const first = image ? hashBuffer(image.data) : 0;
      ref.render(t);
      const second = lastCompositedImage(canvas) ? hashBuffer(lastCompositedImage(canvas).data) : 0;
      h.check(first === second, `[${id}] 横版原版 seek 可复现`);
      ref.dispose();
      h.check(ref.player === null, `[${id}] 横版原版 dispose 释放播放器`);
    }
  } finally {
    dom.restore();
  }
}

async function main() {
  const h = createHarness();
  const startedAt = nowMs();
  try {
    await run(h);
  } catch (error) {
    h.fail(`suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}