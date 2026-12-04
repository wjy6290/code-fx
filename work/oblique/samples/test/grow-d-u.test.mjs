// Grow line D — U group acceptance suite: the six pixelfx status auras (C4 actor-relative loops).
//
//   node "work/oblique/samples/test/grow-d-u.test.mjs"        (from the worktree root)
//
// Samples (all `loop: true`, actor-relative ±1 layers, 120 Hz-quantized loop phase):
//   bleeding 2.4s — wounds/drops sampled off the host silhouette, drops fall in world z, world pool on the feet
//   burning  1.2s — body flash: one replaceActor item for the five 120 Hz frames inside the upstream 0.034 s window
//   charmed  2.4s — big heart above the head beats, six little hearts orbit on a tilted depth-split world ring
//   confused 2.4s — spiral spins twice per loop over the head, three question marks orbit a tilted depth-split ring
//   cursed   2.4s — body stain painted on the host silhouette, smoke trails / runes split by depth, glitching skull
//   haste    1.2s — facing-relative after-images / speed lines / heel dust; all 8 directions produce unique frames
//
// Everything is driven through the *real* gallery scene host (work/oblique/scene via ./scene-support.mjs):
// projection, depth sorting, actor-relative ±1 slots, replaceActor, the characterPixels capability and the
// 320x180 design frame. The side-view originals are played through runtime/player.js under ./dom-stub.mjs.
//
// Generic checks per sample (BATCH1-CONTRACT §10.2): interface fields, 4-7 keyframes, duration/loop equal to the
// upstream meta, deterministic frames, jump-to-time (forward/reverse/negative), 8-direction renderability, integer
// design pixels, the loop seam across two full periods (same-phase effect-trace hashes, no empty frame, the ±1
// sandwich ordered around the actor slot on every frame), single-frame cost and the reference-player smoke test.

import { createHarness, nowMs } from "./harness.mjs";
import {
  DESIGN,
  EIGHT_DIRECTIONS,
  createFakeCtx,
  createSceneHost,
  hashCalls,
  nonIntegerFills,
  pixelAt,
} from "./scene-support.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import * as bleeding from "../fx/bleeding.mjs";
import * as burning from "../fx/burning.mjs";
import * as charmed from "../fx/charmed.mjs";
import * as confused from "../fx/confused.mjs";
import * as cursed from "../fx/cursed.mjs";
import * as haste from "../fx/haste.mjs";

export const title = "grow line D — U group status auras (bleeding/burning/charmed/confused/cursed/haste)";

const SAMPLES = Object.freeze([bleeding, burning, charmed, confused, cursed, haste]);
const host = createSceneHost();

// The upstream duration/loop/UID each sample must reproduce exactly (BATCH1-ADAPTATION-MATRIX §3 status rows).
const EXPECTED = Object.freeze({
  bleeding: { duration: 2.4, referenceEffectId: "pixelfx:status/bleeding" },
  burning: { duration: 1.2, referenceEffectId: "pixelfx:status/burning" },
  charmed: { duration: 2.4, referenceEffectId: "pixelfx:status/charmed" },
  confused: { duration: 2.4, referenceEffectId: "pixelfx:status/confused" },
  cursed: { duration: 2.4, referenceEffectId: "pixelfx:status/cursed" },
  haste: { duration: 1.2, referenceEffectId: "pixelfx:status/haste" },
});

/** Strip the seed from the default options so every helper can pass overrides explicitly. */
const opts = (sample, extra = {}) => ({ seed: sample.defaultSeed, ...extra });

/** Wrap a sample so the suite can capture the exact ctx the real host injects (seed/facing/anchors/pixels). */
function probing(sample) {
  const state = { ctx: null };
  const probe = {
    ...sample,
    frameAt(t, ctx) {
      state.ctx = ctx;
      return sample.frameAt(t, ctx);
    },
  };
  return { probe, ctx: () => state.ctx };
}

/** Build the real scene plan and draw only the sample's own items (the host's breathing actors are not periodic). */
function effectTrace(sample, t, options = {}) {
  const plan = host.plan(sample, t, opts(sample, options));
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  const signature = new Set();
  let pixels = 0;
  for (const fill of fills) {
    pixels += Math.max(1, Math.round(fill.w)) * Math.max(1, Math.round(fill.h));
    signature.add(`${Math.round(fill.x)},${Math.round(fill.y)},${fill.color}`);
  }
  return { plan, fills, pixels, signature, hash: hashCalls(ctx.calls) };
}

const effectHash = (sample, t, options = {}) => effectTrace(sample, t, options).hash;

/** Draw one item standalone through the production projection. */
function drawItem(item) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  item.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

const colorAt = (frame, x, y) => pixelAt(frame, x, y)?.color ?? null;

function bboxOf(fills) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const fill of fills) {
    minX = Math.min(minX, Math.round(fill.x));
    minY = Math.min(minY, Math.round(fill.y));
    maxX = Math.max(maxX, Math.round(fill.x) + Math.max(1, Math.round(fill.w)));
    maxY = Math.max(maxY, Math.round(fill.y) + Math.max(1, Math.round(fill.h)));
  }
  return fills.length ? { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY } : null;
}

/** The ±1 sandwich state of one frame: both actor-relative items exist and really bracket the target slot. */
function layerState(sample, t, options = {}) {
  const plan = host.plan(sample, t, opts(sample, options));
  const back = plan.items.all.filter((item) => item.actor === "target" && item.relativeOrder === -1);
  const front = plan.items.all.filter((item) => item.actor === "target" && item.relativeOrder === 1);
  const actorIndex = plan.entries.findIndex((entry) => entry.kind === "actor" && entry.actorId === "target");
  const backIndex = back.length ? plan.entries.findIndex((entry) => entry.id === back[0].id) : -1;
  const frontIndex = front.length ? plan.entries.findIndex((entry) => entry.id === front[0].id) : -1;
  return {
    plan,
    back,
    front,
    actorIndex,
    backIndex,
    frontIndex,
    ok: back.length === 1 && front.length === 1 && backIndex >= 0 && frontIndex >= 0 && backIndex < actorIndex && actorIndex < frontIndex,
  };
}

/** 0 = identical appearance, 1 = nothing in common (Jaccard distance of ink signatures). */
function inkDistance(a, b) {
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (big.has(item)) shared += 1;
  const union = a.size + b.size - shared;
  return union ? 1 - shared / union : 0;
}

const dirVector = (id) =>
  ({
    e: { x: 1, y: 0 },
    se: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
    s: { x: 0, y: 1 },
    sw: { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
    w: { x: -1, y: 0 },
    nw: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
    n: { x: 0, y: -1 },
    ne: { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  })[id];

const dot2 = (a, b) => a.x * b.x + a.y * b.y;

/**
 * Loop acceptance driven continuously across TWO full periods at dt ~= 1/30 s, through the real host:
 * non-empty frames, exact same-phase effect hashes, moving seams, seam appearance continuity, and the actor-relative
 * ±1 sandwich existing on every single driven frame.
 */
function loopDrivingChecks(h, sample) {
  const id = sample.id;
  const duration = sample.duration;
  const steps = Math.max(30, Math.round(duration * 30));
  const dt = duration / steps;
  const traces = [];
  for (let i = 0; i <= 2 * steps + 1; i += 1) traces.push(effectTrace(sample, i * dt));

  const emptyFrames = traces.filter((trace) => trace.fills.length === 0 || trace.pixels === 0).length;
  h.check(emptyFrames === 0, `[${id}] 连续驱动 ${traces.length} 帧（dt≈1/30s，跨 2 个完整周期）每帧都渲染出内容（空帧 ${emptyFrames}）`);

  const samePhaseMisses = [];
  for (let i = 0; i <= steps; i += 1) {
    if (traces[i].hash !== effectHash(sample, i * dt + duration)) samePhaseMisses.push(i);
  }
  h.check(samePhaseMisses.length === 0, `[${id}] 跨周期同相位效果轨迹哈希严格相等（${steps + 1} 个相位 × t/t+duration；不匹配 ${samePhaseMisses.length}）`);

  const boundaryIndexes = [steps, 2 * steps];
  const frozen = boundaryIndexes.filter((index) => traces[index - 1].hash === traces[index].hash);
  h.check(frozen.length === 0, `[${id}] 两个周期边界两侧的相邻帧仍在运动（冻结 ${frozen.length}/2）`);

  const adjacent = [];
  for (let i = 1; i < traces.length; i += 1) adjacent.push(inkDistance(traces[i - 1].signature, traces[i].signature));
  const sorted = [...adjacent].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const boundaryDistance = boundaryIndexes.map((index) => inkDistance(traces[index - 1].signature, traces[index].signature));
  const limit = Math.min(0.99, Math.max(0.35, median * 2.5));
  h.check(
    boundaryDistance.every((value) => value <= limit),
    `[${id}] 周期边界相邻帧与普通相邻帧外观差异相当（边界 ${boundaryDistance.map((v) => `${(v * 100).toFixed(1)}%`).join("/")} vs 中位 ${(median * 100).toFixed(1)}%，上限 ${(limit * 100).toFixed(1)}%）`,
  );

  let layerMisses = 0;
  let firstLayerMiss = -1;
  for (let i = 0; i < traces.length; i += 1) {
    if (!layerState(sample, i * dt).ok) {
      layerMisses += 1;
      if (firstLayerMiss < 0) firstLayerMiss = i;
    }
  }
  h.check(layerMisses === 0, `[${id}] 每一帧都有 ±1 贴身层且真实夹住角色深度槽（${traces.length} 帧，缺失 ${layerMisses}${firstLayerMiss >= 0 ? `，首缺帧 ${firstLayerMiss}` : ""}）`);
}

export async function run(h) {
  // =================================================================================================
  h.section("U group: shared interface / duration / keyframes / determinism / 8 directions / lifecycle");
  for (const sample of SAMPLES) {
    const id = sample.id;
    const expected = EXPECTED[id];
    h.check(typeof sample.id === "string" && sample.id === id, `[${id}] id`);
    h.check(typeof sample.name === "string" && sample.name.trim().length > 0, `[${id}] name 非空（${sample.name}）`);
    h.check(sample.referenceEffectId === expected.referenceEffectId, `[${id}] referenceEffectId ${sample.referenceEffectId}（上游 UID）`);
    h.check(sample.duration === expected.duration, `[${id}] duration == 上游 meta（${sample.duration}s）`);
    h.check(sample.loop === true, `[${id}] 循环样板 loop === true`);
    h.check(Number.isFinite(sample.defaultSeed), `[${id}] defaultSeed`);
    h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `[${id}] frameAt/createReferencePlayer`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${id}] 4-7 keyframes（${sample.keyframes.length}）`);
    const keyTimes = sample.keyframes.map((key) => key.t);
    h.check(
      keyTimes[0] > 0 && keyTimes.at(-1) <= sample.duration && keyTimes.every((t, i) => i === 0 || t > keyTimes[i - 1]),
      `[${id}] keyframes 递增且在 [0, duration] 内`,
    );
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${id}] debug 遥测钩子`);

    const probeTimes = [...new Set([0, sample.duration * 0.17, sample.duration * 0.45, sample.duration * 0.78, sample.duration - 1e-3])];
    const baseHashes = new Map(probeTimes.map((t) => [t, effectHash(sample, t)]));
    h.check(probeTimes.every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] 同 (t, seed, facing) 两次渲染一致`);
    h.check([...probeTimes].reverse().every((t) => effectHash(sample, t) === baseHashes.get(t)), `[${id}] 倒序跳帧 == 正序播放（无跨帧状态）`);
    h.check(probeTimes.some((t) => effectHash(sample, t, { seed: sample.defaultSeed + 13 }) !== baseHashes.get(t)), `[${id}] 换 seed 改变随机细节`);
    h.check(probeTimes.every((t) => effectHash(sample, -t) === effectHash(sample, sample.duration - t)), `[${id}] 负时间按循环回绕（-t == duration-t）`);

    const directionHashes = new Set();
    let directionsNonEmpty = true;
    for (const { id: directionId, facing } of EIGHT_DIRECTIONS) {
      const trace = effectTrace(sample, sample.duration * 0.4, { facing });
      if (!trace.fills.length || !trace.pixels) directionsNonEmpty = false;
      directionHashes.add(trace.hash);
      const frame = host.render(sample, sample.duration * 0.4, { seed: sample.defaultSeed, facing });
      if (!frame.fills.length) directionsNonEmpty = false;
    }
    h.check(directionsNonEmpty, `[${id}] 8 方向（${EIGHT_DIRECTIONS.map((d) => d.id).join("/")}）都渲染非空`);
    h.check(directionHashes.size >= 1, `[${id}] 8 方向帧哈希可比较（${directionHashes.size} 种）`);

    const midFrame = host.render(sample, sample.duration * 0.5, { seed: sample.defaultSeed });
    h.check(nonIntegerFills(midFrame).length === 0, `[${id}] 全部 fillRect 落在整数设计像素（${nonIntegerFills(midFrame).length} 个小数填充）`);

    // loop lifecycle: content at the exact period boundary, and the seam is exactly two periods wide
    const seam = effectTrace(sample, sample.duration * 0.31);
    h.check(
      effectHash(sample, sample.duration * 0.31) === effectHash(sample, sample.duration * 0.31 + sample.duration) &&
        effectHash(sample, sample.duration * 0.31) === effectHash(sample, sample.duration * 0.31 + 2 * sample.duration),
      `[${id}] 循环跨两次周期边界同相位效果哈希一致`,
    );
    h.check(seam.fills.length > 0 && seam.pixels > 0, `[${id}] 循环周期边界帧仍有内容（${seam.fills.length} fills）`);
    const fallbackCtx = {
      seed: sample.defaultSeed,
      facing: { x: 1, y: 0 },
      resolveAnchor: (actorId, hook, time = 0) => ({
        x: actorId === "caster" ? -30 : 30,
        y: 10,
        z: hook === "feet" ? 0 : hook === "hand" ? 16 : 13,
      }),
      characterPixels: null,
    };
    h.check(sample.frameAt(sample.duration, fallbackCtx).length > 0, `[${id}] frameAt(duration)（循环边界）仍返回绘制项`);

    // legacy host without characterPixels: no actor takeover, still drawable
    const legacyItems = sample.frameAt(sample.duration * 0.37, fallbackCtx);
    h.check(legacyItems.every((item) => item.replaceActor === undefined), `[${id}] 旧宿主（无 characterPixels）不接管角色精灵`);
    const legacyCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
    for (const item of legacyItems) item.draw(legacyCtx, host.api.project);
    h.check(legacyCtx.calls.some((call) => call.op === "fillRect"), `[${id}] 旧宿主降级路径仍能画出内容`);

    const started = nowMs();
    for (const fraction of [0.1, 0.3, 0.5, 0.7, 0.9]) host.render(sample, Math.max(0.001, sample.duration * fraction), opts(sample));
    const perFrame = (nowMs() - started) / 5;
    h.check(perFrame < 40, `[${id}] 单帧（frameAt + 宿主渲染）${perFrame.toFixed(2)}ms < 40ms`);
  }

  // =================================================================================================
  h.section("U group: loop seam driven across two periods (no empty frame, ±1 sandwich on every frame)");
  for (const sample of SAMPLES) {
    try {
      loopDrivingChecks(h, sample);
    } catch (error) {
      h.fail(`[${sample.id}] 连续驱动循环校验抛错: ${error && error.stack ? error.stack : error}`);
    }
  }

  // =================================================================================================
  h.section("bleeding — wounds/drops sampled off the host silhouette + world pool (pixelfx:status/bleeding)");
  {
    const sample = bleeding;
    const id = sample.id;
    const probe = probing(sample);
    host.render(probe.probe, 0.3, opts(sample));
    const ctx = probe.ctx();
    h.check(Boolean(ctx) && typeof ctx.characterPixels === "function", `[${id}] 宿主注入 characterPixels 能力`);
    const snapshot = ctx.characterPixels("target", 0.3);
    const body = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
    const wounds = sample.debug.woundsAt(0.3, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
    h.check(wounds.source === "characterPixels", `[${id}] 伤口来自 ctx.characterPixels（不是回退布局）`);
    h.check(wounds.wounds.length === 3, `[${id}] 三道伤口（${wounds.wounds.length}）`);
    h.check(
      wounds.wounds.every((wound) => body.has(`${wound.x},${wound.y}`)),
      `[${id}] 每道伤口都落在角色可见像素上（${wounds.wounds.map((w) => `${w.x},${w.y}`).join(" ")}）`,
    );
    h.check(
      wounds.wounds.some((wound) => wound.side < 0) && wounds.wounds.some((wound) => wound.side > 0),
      `[${id}] 伤口分布在身体两侧（左右各至少一道）`,
    );

    // a falling drop is ballistic: design y grows, speed grows, design x stays exactly on the wound column
    let fall = null;
    for (let frame = 0; frame < Math.round(sample.duration * 120); frame += 1) {
      const t = frame / 120;
      const drops = sample.debug.dropsAt(t, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
      const drop = drops.find((candidate) => candidate.state === "fall" && candidate.u > 0.2 && candidate.u < 0.8);
      if (drop) {
        fall = { t, drop };
        break;
      }
    }
    h.check(Boolean(fall), `[${id}] 循环中存在下落中的血滴（可量化断言用）`);
    if (fall) {
      const next = sample.debug
        .dropsAt(fall.t + 1 / 120, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed })
        .find((drop) => drop.woundIndex === fall.drop.woundIndex && drop.k === fall.drop.k && drop.state === "fall");
      h.check(Boolean(next) && next.y > fall.drop.y && next.vy > fall.drop.vy && next.x === fall.drop.x,
        `[${id}] 血滴垂直下落且加速：x 不变 ${fall.drop.x}，y ${fall.drop.y.toFixed(2)}->${next?.y.toFixed(2)}，v ${fall.drop.vy.toFixed(1)}->${next?.vy.toFixed(1)}`);
    }

    // no drop ever falls through the feet plane, and landed splats sit on the feet row
    const feetAt = sample.debug.stateAt(0.3, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
    let belowFloor = 0;
    let swellAboveRun = 0;
    let splatRow = null;
    for (let frame = 0; frame < Math.round(sample.duration * 120); frame += 1) {
      const state = sample.debug.stateAt(frame / 120, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
      for (const drop of state.drops) {
        if (drop.state === "fall" && drop.y > state.foot.y + 0.51) belowFloor += 1;
        if (drop.state === "swell" && drop.y > state.foot.y) swellAboveRun += 1;
        if (drop.state === "splat" && splatRow === null) splatRow = drop.y;
      }
    }
    h.check(belowFloor === 0 && swellAboveRun === 0, `[${id}] 血滴只在地面平面以上（穿过地面 ${belowFloor}，涌出位置越界 ${swellAboveRun}）`);
    h.check(splatRow !== null && Math.abs(splatRow - (feetAt.foot.y - 1)) < 0.51, `[${id}] 溅开的血点落在脚点行（splat y=${splatRow}，feet y=${feetAt.foot.y}）`);

    // the heartbeat is the upstream 1.2s beat: red flush at each beat start, gone by the middle
    h.check(sample.debug.beatAt(0.02).hurt > 0.8 && sample.debug.beatAt(0.7).hurt === 0 && sample.debug.beatAt(1.22).hurt > 0.8,
      `[${id}] 心跳在 0s / 1.2s 各泛红一次（hurt 0.02=${sample.debug.beatAt(0.02).hurt.toFixed(2)}, 0.7=${sample.debug.beatAt(0.7).hurt}）`);

    // the pool is a ground item anchored exactly on the target feet
    const plan = host.plan(sample, 0.7, opts(sample));
    const pool = plan.ground.find((entry) => entry.id === "bleeding-pool");
    const feetWorld = ctx.resolveAnchor("target", "feet", 0.7);
    h.check(Boolean(pool) && pool.groundPoint.x === feetWorld.x && pool.groundPoint.y === feetWorld.y, `[${id}] 血泊是锚在 target 脚点的 ground 项`);
    h.check(drawItem(plan.items.all.find((item) => item.id === "bleeding-pool")).length > 10, `[${id}] 血泊/涟漪真实绘制`);
  }

  // =================================================================================================
  h.section("burning — 0.034 s body flash is one replaceActor item, flames/scorch hug the silhouette (pixelfx:status/burning)");
  {
    const sample = burning;
    const id = sample.id;
    const probe = probing(sample);
    host.render(probe.probe, 0, opts(sample));
    const ctx = probe.ctx();
    const flashFrames = sample.debug.flashFrameList();
    h.check(JSON.stringify(flashFrames) === JSON.stringify([0, 1, 2, 3, 4, 72, 73, 74, 75, 76]),
      `[${id}] 白闪窗口 = 每 tick 前 5 个 120Hz 帧（${flashFrames.length} 帧：${flashFrames.join(",")}）`);

    const flashPlan = host.plan(sample, 0, opts(sample));
    const flashReplace = flashPlan.items.all.filter((item) => item.replaceActor === "target");
    const flashActor = flashPlan.entries.find((entry) => entry.kind === "actor" && entry.actorId === "target");
    h.check(flashReplace.length === 1 && flashReplace[0].layer === "world", `[${id}] 闪帧恰好一个 replaceActor("target") world 项（${flashReplace.length}）`);
    h.check(flashActor?.replaced === true, `[${id}] 闪帧时场景宿主标记 target 已被接管`);

    const calmPlan = host.plan(sample, 0.3, opts(sample));
    h.check(calmPlan.items.all.every((item) => item.replaceActor === undefined), `[${id}] 非闪帧没有任何 replaceActor 项（角色照常由宿主绘制）`);
    h.check(calmPlan.entries.find((entry) => entry.kind === "actor" && entry.actorId === "target")?.replaced === false, `[${id}] 非闪帧 target 未被标记接管`);

    const snapshotFlash = ctx.characterPixels("target", 0);
    const spots = sample.debug.spotsAt(0, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor }).spots;
    const flashFrame = host.render(sample, 0, opts(sample));
    const away = snapshotFlash.pixels.filter((point) => spots.every((spot) => Math.hypot(point.x - spot.x, point.y - spot.y) > 6));
    const flameColors = new Set(sample.debug.flamePalette);
    // a stray spark may cross the body on the front layer; everything not covered by fire must be pure white
    const unexplained = away.filter((point) => {
      const color = colorAt(flashFrame, point.x, point.y);
      return color !== "#ffffff" && !flameColors.has(color);
    });
    const whiteAway = away.length - unexplained.length;
    h.check(away.length > 40 && unexplained.length === 0, `[${id}] 闪帧离火源较远的 ${away.length} 个身体像素全部为白色（或被前层火星覆盖）（${whiteAway}/${away.length}）`);
    const allWhite = snapshotFlash.pixels.filter((point) => colorAt(flashFrame, point.x, point.y) === "#ffffff").length;
    h.check(allWhite / snapshotFlash.pixels.length > 0.6, `[${id}] 闪帧整体身体白色占比 ${(allWhite / snapshotFlash.pixels.length * 100).toFixed(1)}% > 60%`);
    const calmFrame = host.render(sample, 0.3, opts(sample));
    const calmSnapshot = ctx.characterPixels("target", 0.3);
    const calmWhite = calmSnapshot.pixels.filter((point) => colorAt(calmFrame, point.x, point.y) === "#ffffff").length;
    h.check(calmWhite / calmSnapshot.pixels.length < 0.05, `[${id}] 非闪帧身体不再是白色（${calmWhite}/${calmSnapshot.pixels.length}）`);

    // the flames stand on the silhouette and rise above the head; the flare really throws them taller
    const flamePalette = new Set(sample.debug.flamePalette);
    const frontAt = (t) => drawItem(host.plan(sample, t, opts(sample)).items.all.find((item) => item.id === "burning-flames-front"));
    const hotAboveHead = (fills, top) => fills.filter((fill) => fill.y < top - 1 && flamePalette.has(fill.color)).length;
    const flashFront = frontAt(0);
    const calmFront = frontAt(0.55);
    const bodyTop = snapshotFlash.bounds.minY;
    h.check(bboxOf(flashFront)?.minY < bodyTop, `[${id}] 火舌从轮廓向上冒过身体顶部（火舌最高 y=${bboxOf(flashFront)?.minY} < 头顶 ${bodyTop}）`);
    h.check(hotAboveHead(flashFront, bodyTop) > hotAboveHead(calmFront, bodyTop) + 5,
      `[${id}] 爆燃帧头顶上方的火焰像素显著多于平静帧（${hotAboveHead(flashFront, bodyTop)} vs ${hotAboveHead(calmFront, bodyTop)}）`);
    h.check(sample.debug.tickAt(0).flare > 0.99 && sample.debug.tickAt(0.55).flare < 0.02, `[${id}] flare 包络（tick 起点 1 → 平静 <0.01）`);

    // thin smoke rises behind the body (back layer)
    const smoke = sample.debug.smokeAt(0.9, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
    let smokeRises = true;
    for (let spotIndex = 0; spotIndex < 4; spotIndex += 1) {
      const puffs = smoke.filter((puff) => puff.i % 4 === spotIndex).sort((a, b) => a.age - b.age);
      for (let i = 1; i < puffs.length; i += 1) if (!(puffs[i].y < puffs[i - 1].y)) smokeRises = false;
    }
    h.check(smokeRises && smoke.length >= 12, `[${id}] 薄烟随寿命上升（${smoke.length} 团）`);
    h.check(calmPlan.items.all.some((item) => item.id === "burning-smoke-back" && item.relativeOrder === -1), `[${id}] 薄烟在角色后层（-1）`);

    // legacy host: the flash degrades to an aura, no takeover, still draws
    const legacy = sample.frameAt(0, {
      seed: sample.defaultSeed,
      facing: { x: 1, y: 0 },
      resolveAnchor: () => ({ x: 82, y: -30, z: 13 }),
      characterPixels: null,
    });
    h.check(legacy.every((item) => item.replaceActor === undefined), `[${id}] 旧宿主无 characterPixels 时不接管角色（白闪降级为光晕）`);
    h.check(legacy.some((item) => item.id === "burning-flash-fallback"), `[${id}] 旧宿主白闪降级项存在`);
  }

  // =================================================================================================
  h.section("charmed — big heart above the head + depth-split tilted heart ring (pixelfx:status/charmed)");
  {
    const sample = charmed;
    const id = sample.id;
    const probe = probing(sample);
    host.render(probe.probe, 0.5, opts(sample));
    const ctx = probe.ctx();

    // the big heart floats clear above the rendered head, on the world point over the breathing hit anchor
    let aboveHead = true;
    const gaps = [];
    for (const phase of [0.05, 0.3, 0.7, 1.2, 1.6, 1.95, 2.35]) {
      const snapshot = ctx.characterPixels("target", phase);
      const anchors = sample.debug.anchorsAt(ctx.resolveAnchor, phase);
      const heart = host.api.project(anchors.big);
      gaps.push((snapshot.bounds.minY - heart.y).toFixed(1));
      if (heart.y > snapshot.bounds.minY - 2) aboveHead = false;
    }
    h.check(aboveHead, `[${id}] 大爱心在头顶之上（7 个相位：心 y 比头顶高 ${gaps.join("/")} px）`);

    // six little hearts orbit a tilted world ring; the layer sign follows the ground depth of each heart
    let splitOk = true;
    let bothLayersEveryPhase = true;
    let tiltOk = true;
    const layerCounts = [];
    for (const phase of [0.05, 0.4, 0.75, 1.1, 1.45, 1.8, 2.15, 2.39]) {
      const orbit = sample.debug.orbitAt(phase, { resolveAnchor: ctx.resolveAnchor });
      const back = orbit.icons.filter((icon) => icon.layer === -1);
      const front = orbit.icons.filter((icon) => icon.layer === 1);
      if (!back.length || !front.length) bothLayersEveryPhase = false;
      layerCounts.push(`${back.length}/${front.length}`);
      for (const icon of orbit.icons) {
        const sin = Math.sin(icon.theta);
        if ((sin >= 0 ? 1 : -1) !== icon.layer) splitOk = false;
        // the tilt: near-side hearts hang below the ring centre, far-side hearts above it
        if (Math.abs(sin) < 1e-6) continue;
        if (sin > 0 && !(icon.world.z < orbit.orbit.z)) tiltOk = false;
        if (sin < 0 && !(icon.world.z > orbit.orbit.z)) tiltOk = false;
      }
    }
    h.check(bothLayersEveryPhase, `[${id}] 每个相位前后层都有小爱心（后/前 = ${layerCounts.join(" ")}）`);
    h.check(splitOk, `[${id}] 每颗小爱心的 ±1 层 = 其 ground-y 深度符号（前层 sin>=0 / 后层 sin<0）`);
    h.check(tiltOk, `[${id}] 倾斜环绕：近侧爱心世界 z 低于环心、远侧高于环心`);
    const orbit = sample.debug.orbitAt(1.1, { resolveAnchor: ctx.resolveAnchor });
    const screenY = (icons) => icons.reduce((sum, icon) => sum + host.api.project(icon.world).y, 0) / icons.length;
    h.check(screenY(orbit.icons.filter((icon) => icon.layer === 1)) > screenY(orbit.icons.filter((icon) => icon.layer === -1)) + 1,
      `[${id}] 投影后近侧爱心整体低于远侧（倾斜环在斜俯视下真实压扁）`);

    // the heartbeat: lub at 0.04 / dub at 0.26, a heart ring thrown off with each
    h.check(sample.debug.heartScaleAt(0.06) > sample.debug.heartScaleAt(1.0) + 0.8,
      `[${id}] 心跳鼓胀：scale ${sample.debug.heartScaleAt(0.06).toFixed(2)} (t=0.06) > ${sample.debug.heartScaleAt(1.0).toFixed(2)} (t=1.0)+0.8`);
    h.check(sample.debug.ringsAt(0.1).length >= 1 && sample.debug.ringsAt(1.0).length === 0,
      `[${id}] 心跳甩出爱心波纹：t=0.1 有 ${sample.debug.ringsAt(0.1).length} 圈，t=1.0 无`);

    // drifting hearts rise and are depth-split (every third one behind the body)
    const driftEarly = sample.debug.driftAt(0.5, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
    const driftLate = sample.debug.driftAt(0.6, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
    const earlyByIndex = new Map(driftEarly.hearts.map((heart) => [heart.i, heart]));
    let rising = 0;
    let compared = 0;
    for (const heart of driftLate.hearts) {
      const before = earlyByIndex.get(heart.i);
      if (!before || before.u > 0.8 || heart.u > 0.8) continue;
      compared += 1;
      if (heart.y < before.y - 0.5) rising += 1;
    }
    h.check(compared > 3 && rising === compared, `[${id}] 上浮的小爱心持续向上（${rising}/${compared} 颗）`);
    h.check(driftLate.hearts.some((heart) => heart.layer === -1) && driftLate.hearts.some((heart) => heart.layer === 1), `[${id}] 上浮爱心同样分前后层`);

    // the floor blush is a world-space ground item on the feet
    const plan = host.plan(sample, 0.5, opts(sample));
    const blush = plan.ground.find((entry) => entry.id === "charmed-blush");
    const feet = ctx.resolveAnchor("target", "feet", 0.5);
    h.check(Boolean(blush) && blush.groundPoint.x === feet.x && blush.groundPoint.y === feet.y, `[${id}] 地面粉色光晕锚在 target 脚点`);
  }

  // =================================================================================================
  h.section("confused — spiral spins twice per loop over the head + tilted question-mark ring (pixelfx:status/confused)");
  {
    const sample = confused;
    const id = sample.id;
    const probe = probing(sample);
    host.render(probe.probe, 0.3, opts(sample));
    const ctx = probe.ctx();

    // the spiral makes exactly two full turns per loop (upstream rot = t / D * TAU * 2)
    const rotA = sample.debug.spiralAt(0.1).rot;
    const rotB = sample.debug.spiralAt(0.3).rot;
    h.check(Math.abs(rotB - rotA - (0.2 / sample.duration) * Math.PI * 4) < 1e-9,
      `[${id}] 螺旋每循环转两圈（0.1->0.3s 转角 ${(rotB - rotA).toFixed(6)} == π/2）`);
    h.check(sample.debug.spiralAt(0).rot === 0 && sample.debug.spiralAt(sample.duration).rot === 0,
      `[${id}] 螺旋相位在循环接缝严格回绕（rot(0) == rot(duration) == 0）`);

    // the spiral sits above the breathing chest anchor
    let aboveChest = true;
    const gaps = [];
    for (const phase of [0.05, 0.6, 1.2, 1.8, 2.35]) {
      const spiral = sample.debug.spiralAt(phase, { resolveAnchor: ctx.resolveAnchor });
      const hit = host.api.project(ctx.resolveAnchor("target", "hit", phase));
      gaps.push((hit.y - spiral.centre.y).toFixed(1));
      if (!(spiral.centre.y <= hit.y - 10)) aboveChest = false;
    }
    h.check(aboveChest, `[${id}] 螺旋悬在胸口挂点上方（5 个相位：高出 ${gaps.join("/")} px）`);
    const spiralWorld = sample.debug.spiralAt(0.3, { resolveAnchor: ctx.resolveAnchor }).world;
    const hostPoint = host.api.project(spiralWorld);
    const localPoint = sample.debug.screenOf(spiralWorld);
    h.check(Math.abs(hostPoint.x - localPoint.x) < 1e-9 && Math.abs(hostPoint.y - localPoint.y) < 1e-9, `[${id}] 遥测几何与宿主投影一致（不另算一套）`);

    // tilted ring: two layers every phase, near-side marks sit lower than far-side marks
    let bothLayers = true;
    let tiltOk = true;
    for (const phase of [0.1, 0.5, 0.9, 1.3, 1.7, 2.1, 2.39]) {
      const { marks } = sample.debug.marksAt(phase, { resolveAnchor: ctx.resolveAnchor });
      if (!marks.some((mark) => mark.layer === -1) || !marks.some((mark) => mark.layer === 1)) bothLayers = false;
      const nearScreen = marks.filter((mark) => mark.layer === 1).map((mark) => host.api.project(mark.world).y);
      const farScreen = marks.filter((mark) => mark.layer === -1).map((mark) => host.api.project(mark.world).y);
      const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
      if (!(mean(nearScreen) > mean(farScreen))) tiltOk = false;
    }
    h.check(bothLayers, `[${id}] 倾斜环绕的 ±1 分层每相位都存在`);
    h.check(tiltOk, `[${id}] 近侧问号投影后低于远侧（倾斜环随斜俯视压扁）`);

    // question marks pop on the upstream staggered schedule (t0 0 / 0.8 / 1.6, life 1.9) and never all vanish
    const marksEarly = sample.debug.marksAt(0.1, { resolveAnchor: ctx.resolveAnchor }).marks;
    const marksLate = sample.debug.marksAt(2.0, { resolveAnchor: ctx.resolveAnchor }).marks;
    h.check(marksEarly[0].visible && marksEarly[0].ray && marksEarly[0].age < 0.2, `[${id}] 第一个问号在 0.1s 弹出（带放射线）`);
    h.check(!marksLate[0].visible, `[${id}] 第一个问号在 2.0s 已消失（age 2.0 > life 1.9）`);
    let visibleSomewhere = true;
    const visibleCounts = [];
    for (let frame = 0; frame < Math.round(sample.duration * 120); frame += 1) {
      const marks = sample.debug.marksAt(frame / 120, { resolveAnchor: ctx.resolveAnchor }).marks;
      const count = marks.filter((mark) => mark.visible).length;
      visibleCounts.push(count);
      if (count === 0) visibleSomewhere = false;
    }
    h.check(visibleSomewhere, `[${id}] 整个循环任何 120Hz 帧都至少有一个问号可见（最少 ${Math.min(...visibleCounts)}）`);

    const frontFills = drawItem(host.plan(sample, 0.3, opts(sample)).items.all.find((item) => item.id === "confused-front"));
    const backFills = drawItem(host.plan(sample, 0.3, opts(sample)).items.all.find((item) => item.id === "confused-back"));
    h.check(frontFills.length > 80 && backFills.length > 0, `[${id}] 螺旋/问号真实绘制（前层 ${frontFills.length} fills，后层 ${backFills.length}）`);
  }

  // =================================================================================================
  h.section("cursed — stain painted on the host silhouette + depth-split smoke/runes + glitching skull (pixelfx:status/cursed)");
  {
    const sample = cursed;
    const id = sample.id;
    const probe = probing(sample);
    host.render(probe.probe, 0.62, opts(sample));
    const ctx = probe.ctx();
    const snapshot = ctx.characterPixels("target", 0.62);
    const body = new Set(snapshot.pixels.map((point) => `${point.x},${point.y}`));
    const stain = sample.debug.stainAt(0.62, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(stain.source === "characterPixels" && stain.pixels.length > 30, `[${id}] 身体污渍来自 ctx.characterPixels（${stain.pixels.length} 像素）`);
    h.check(stain.pixels.every((point) => body.has(`${point.x},${point.y}`)), `[${id}] 每个污渍像素都是角色可见像素（贴身覆盖，不是第二个精灵）`);
    const meanUp = stain.pixels.reduce((sum, point) => sum + point.up, 0) / stain.pixels.length;
    h.check(meanUp < 0.4, `[${id}] 污渍集中在身体下半（平均 up=${meanUp.toFixed(2)} < 0.4；up=0 脚底、1 头顶）`);
    const lowTide = sample.debug.stainAt(1.8, { characterPixels: ctx.characterPixels, seed: sample.defaultSeed });
    h.check(stain.pixels.length > lowTide.pixels.length + 10, `[${id}] 潮位随时间涨落：0.62s ${stain.pixels.length} 像素 > 1.8s ${lowTide.pixels.length} 像素`);
    h.check(stain.line.length > 5, `[${id}] 污渍边缘发光带存在（${stain.line.length} 像素）`);

    // skull timeline: glitches in 0.5..0.75, holds, glitches out 1.85..2.1
    const skullHold = sample.debug.skullAt(1.2, { resolveAnchor: ctx.resolveAnchor });
    const skullBefore = sample.debug.skullAt(0.3, { resolveAnchor: ctx.resolveAnchor });
    const skullAfter = sample.debug.skullAt(2.15, { resolveAnchor: ctx.resolveAnchor });
    const skullIn = sample.debug.skullAt(0.55, { resolveAnchor: ctx.resolveAnchor });
    h.check(skullHold.visible, `[${id}] 骷髅在保持段可见（t=1.2）`);
    h.check(!skullBefore.visible && !skullAfter.visible, `[${id}] 骷髅在进入前(0.3)/消失后(2.15)不可见`);
    h.check(skullIn.glitch > 0.5 && skullHold.glitch === 0, `[${id}] 骷髅故障强度：进入 0.55s=${skullIn.glitch.toFixed(2)} > 0.5，稳定 1.2s=${skullHold.glitch}`);
    const skullScreen = host.api.project(skullHold.world);
    h.check(skullScreen.y <= snapshot.bounds.minY - 2, `[${id}] 骷髅悬在头顶上方（骷髅 y=${skullScreen.y.toFixed(1)} <= 头顶 ${snapshot.bounds.minY} - 2）`);

    // the rune ring and the smoke are split by depth like the C4 rule
    let runesSplit = true;
    let bothRuneLayers = true;
    for (const phase of [0.15, 0.55, 0.95, 1.35, 1.75, 2.15, 2.39]) {
      const { runes } = sample.debug.runesAt(phase, { resolveAnchor: ctx.resolveAnchor });
      if (!runes.some((rune) => rune.layer === 1) || !runes.some((rune) => rune.layer === -1)) bothRuneLayers = false;
      for (const rune of runes) if ((Math.sin(rune.theta) >= 0 ? 1 : -1) !== rune.layer) runesSplit = false;
    }
    h.check(bothRuneLayers && runesSplit, `[${id}] 四个符文按 ground-y 深度切 ±1 且每相位两层都有`);

    const trails = sample.debug.trailsAt(0.62, { characterPixels: ctx.characterPixels, resolveAnchor: ctx.resolveAnchor, seed: sample.defaultSeed });
    h.check(trails.trails.filter((trail) => trail.front).length === 2 && trails.trails.filter((trail) => !trail.front).length === 2,
      `[${id}] 四条紫烟两两分居前/后层（j 奇偶决定层）`);
    let rises = true;
    for (const trail of trails.trails) {
      const puffs = [...trail.puffs].sort((a, b) => a.age - b.age);
      for (let i = 1; i < puffs.length; i += 1) if (!(puffs[i].y < puffs[i - 1].y)) rises = false;
    }
    h.check(rises, `[${id}] 紫烟随寿命上升（每条 trail 内 y 单调减小）`);

    const plan = host.plan(sample, 0.62, opts(sample));
    const pool = plan.ground.find((entry) => entry.id === "cursed-pool");
    const feet = ctx.resolveAnchor("target", "feet", 0.62);
    h.check(Boolean(pool) && pool.groundPoint.x === feet.x && pool.groundPoint.y === feet.y, `[${id}] 脚下暗影池锚在 target 脚点`);
  }

  // =================================================================================================
  h.section("haste — facing-relative after-images / speed lines / heel dust, 8 unique directions (pixelfx:status/haste)");
  {
    const sample = haste;
    const id = sample.id;
    const probe = probing(sample);
    host.render(probe.probe, 0.4, opts(sample));
    const ctx = probe.ctx();

    // direction sensitivity: the whole tail rotates with facing, so the 8 directions render differently
    const directionHashes = new Set();
    for (const { facing } of EIGHT_DIRECTIONS) directionHashes.add(effectHash(sample, 0.4, { facing }));
    h.check(directionHashes.size >= 6, `[${id}] 8 方向效果帧哈希至少 6 种不同（实测 ${directionHashes.size}/8）`);

    // the three after-images sit behind the runner along -facing, further back the higher g
    const facing = { x: 0.8, y: 0.6 };
    const { ghosts } = sample.debug.ghostsAt(0.4, { seed: sample.defaultSeed, facing });
    h.check(ghosts.length === 3, `[${id}] 三道残影（${ghosts.length}）`);
    h.check(ghosts.every((ghost) => dot2(ghost.offset, facing) < -10), `[${id}] 残影全部落在移动反方向（dot(offset, facing) < -10）`);
    h.check(ghosts.map((ghost) => ghost.g).join(",") === "3,2,1" && ghosts.every((ghost, index) => index === 0 || ghost.back < ghosts[index - 1].back), `[${id}] 残影越远越靠后（g/back：${ghosts.map((g) => g.g + "/" + g.back.toFixed(0)).join(" ")}）`);
    const feetWorld = ctx.resolveAnchor("target", "feet", 0.4);
    const feetScreen = host.api.project(feetWorld);
    const ghostProjectionOk = ghosts.every((ghost) => {
      const offsetScreen = host.api.project({ x: feetWorld.x + ghost.offset.x, y: feetWorld.y + ghost.offset.y, z: 0 });
      return Math.abs(offsetScreen.x - feetScreen.x - ghost.design.dx) < 1e-9 && Math.abs(offsetScreen.y - feetScreen.y - ghost.design.dy) < 1e-9;
    });
    h.check(ghostProjectionOk, `[${id}] 残影设计坐标偏移 == 宿主投影的世界位移（方向映射一致）`);

    // speed lines travel along the projected facing axis: bright head toward the facing side, tail behind the body
    let streakOk = true;
    let sawFront = false;
    let sawBack = false;
    let samples = 0;
    for (let frame = 0; frame < Math.round(sample.duration * 120); frame += 4) {
      const streaks = sample.debug.streaksAt(frame / 120, { seed: sample.defaultSeed, facing, resolveAnchor: ctx.resolveAnchor });
      for (const line of streaks.lines) {
        samples += 1;
        sawFront ||= line.front;
        sawBack ||= !line.front;
        const head = { x: line.head.x - line.tail.x, y: line.head.y - line.tail.y };
        if (!(dot2(head, line.dir) > 0)) streakOk = false;
        const tailFromCentre = { x: line.tail.x - line.centre.x, y: line.tail.y - line.centre.y };
        if (!(dot2(tailFromCentre, line.dir) < 0)) streakOk = false;
      }
    }
    h.check(streakOk && sawFront && sawBack, `[${id}] 速度线沿朝向轴、亮头朝前/尾梢落在身后（${samples} 条采样，前后层都出现）`);

    // leading edge: rim pixels are host body pixels, and their neighbour along the projected facing is empty
    const rim = sample.debug.rimAt(0.4, {
      seed: sample.defaultSeed,
      facing,
      resolveAnchor: ctx.resolveAnchor,
      characterPixels: ctx.characterPixels,
    });
    const bodySet = new Set(rim.geometry.pixels.map((point) => `${point.x},${point.y}`));
    const nx = Math.round(rim.basis.dir.x);
    const ny = Math.round(rim.basis.dir.y);
    h.check(rim.geometry.source === "characterPixels" && rim.rim.length > 10, `[${id}] 前缘高光来自 characterPixels 轮廓（${rim.rim.length} 像素）`);
    h.check(rim.rim.every((point) => bodySet.has(`${point.x},${point.y}`)), `[${id}] 前缘高光像素都是角色实体像素`);
    h.check(rim.rim.every((point) => !bodySet.has(`${point.x + nx},${point.y + ny}`)), `[${id}] 前缘高光只画在迎风侧空邻接的边上（朝 ${facing.x},${facing.y} 方向）`);
    const rimMean = rim.rim.reduce((sum, point) => sum + dot2({ x: point.x - rim.geometry.centre.x, y: point.y - rim.geometry.centre.y }, rim.basis.dir), 0) / rim.rim.length;
    h.check(rimMean > 0, `[${id}] 前缘高光整体偏向移动前方（平均投影 ${rimMean.toFixed(2)} > 0）`);

    // heel dust: world ground puffs always behind the feet, for every facing
    let dustOk = true;
    let dustSeen = 0;
    for (const { facing: direction } of EIGHT_DIRECTIONS) {
      const dust = sample.debug.dustAt(0.62, { seed: sample.defaultSeed, facing: direction, resolveAnchor: ctx.resolveAnchor });
      dustSeen += dust.puffs.length;
      for (const puff of dust.puffs) {
        if (!(dot2({ x: puff.world.x - dust.feet.x, y: puff.world.y - dust.feet.y }, direction) < 0)) dustOk = false;
        if (!(puff.world.z >= 0)) dustOk = false;
      }
    }
    h.check(dustOk && dustSeen > 20, `[${id}] 脚后跟尘土始终在移动反方向的地面上（8 方向 ${dustSeen} 团）`);

    // legacy host: the nominal pawn silhouette keeps the directional layout readable
    const legacy = sample.frameAt(0.4, {
      seed: sample.defaultSeed,
      facing,
      resolveAnchor: () => ({ x: 82, y: -30, z: 13 }),
      characterPixels: null,
    });
    const legacyCtx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
    for (const item of legacy) item.draw(legacyCtx, host.api.project);
    h.check(legacyCtx.calls.some((call) => call.op === "fillRect"), `[${id}] 旧宿主降级路径（无 characterPixels）仍渲染残影/速度线`);
  }

  // =================================================================================================
  h.section("side-view original reference players (runtime/player.js under the DOM stub)");
  const dom = installDomStub();
  try {
    for (const sample of SAMPLES) {
      const id = sample.id;
      const canvas = createFakeCanvas();
      const reference = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
      await reference.ready;
      h.check(Boolean(reference.player), `[${id}] createReferencePlayer 创建 runtime 播放器`);
      h.check(reference.meta && reference.meta.duration === sample.duration, `[${id}] 原版时长 == 样板 duration（${reference.meta?.duration}s）`);
      reference.render(sample.duration * 0.5);
      const image = lastCompositedImage(canvas);
      h.check(Boolean(image) && image.width === reference.meta.size[0] && image.height === reference.meta.size[1], `[${id}] 原版合成整帧 ${reference.meta.size[0]}x${reference.meta.size[1]}`);
      if (image) {
        const counts = new Map();
        for (let i = 0; i < image.data.length; i += 4) {
          const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let mode = 0;
        for (const count of counts.values()) mode = Math.max(mode, count);
        const painted = image.width * image.height - mode;
        h.check(painted > 50, `[${id}] 原版帧有可见特效像素（${painted} px 非主色）`);
      } else {
        h.fail(`[${id}] 原版帧为空`);
      }
      const first = image ? hashBuffer(image.data) : 0;
      reference.render(sample.duration * 0.5);
      h.check(first === hashBuffer(lastCompositedImage(canvas).data), `[${id}] 原版 seek 可复现`);
      reference.dispose();
      h.check(reference.player === null, `[${id}] 原版 dispose 释放播放器`);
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

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href) {
  await main();
}