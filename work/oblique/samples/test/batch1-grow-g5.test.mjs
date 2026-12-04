// Grow line C · G5 group gate — all 22 melee/impact/holy samples.
//
//   node work/oblique/samples/test/batch1-grow-g5.test.mjs
//
// Runs every G5 part suite in-process (per-part generic floor + per-case specialty assertions), then applies the
// group-level gates: inventory/reference UIDs, one-shot duration policy (none may exceed the pinned upstream),
// eight-direction crisp renders, one-shot tails, and the per-frame budget for the whole batch.

import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createFakeCtx, createSceneHost, EIGHT_DIRECTIONS, hashAt, hashCalls, nonIntegerFills, sampleTimes } from "./scene-support.mjs";

export const title = "grow G5 group gate: 22 melee, impact & holy samples";

/** Effect-only draw-trace hash (loop seams exclude the absolute-time breathing actor sprites). */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

// sample id -> [upstream referenceEffectId, loop, upstream duration seconds]
const EXPECTED = Object.freeze({
  "claw-swipe": ["pixelfx:melee/claw-swipe", false, 0.9],
  "dagger-flurry": ["pixelfx:melee/dagger-flurry", false, 0.95],
  "double-slash": ["pixelfx:melee/double-slash", false, 0.8],
  "hammer-smash": ["pixelfx:melee/hammer-smash", false, 2.0],
  "heavy-cleave": ["pixelfx:melee/heavy-cleave", false, 1.9],
  "scythe-reap": ["pixelfx:melee/scythe-reap", false, 2.1],
  "spear-sweep": ["pixelfx:melee/spear-sweep", false, 1.5],
  "spin-slash": ["pixelfx:melee/spin-slash", false, 0.8],
  "sword-slash": ["pixelfx:melee/sword-slash", false, 0.75],
  thrust: ["pixelfx:melee/thrust", false, 0.75],
  "whip-crack": ["pixelfx:melee/whip-crack", false, 0.85],
  "blunt-hit": ["pixelfx:impacts/blunt-hit", false, 0.9],
  "bullet-impact": ["pixelfx:impacts/bullet-impact", false, 1.4],
  "crit-hit": ["pixelfx:impacts/crit-hit", false, 0.9],
  "hit-spark": ["pixelfx:impacts/hit-spark", false, 0.5],
  parry: ["pixelfx:impacts/parry", false, 1.0],
  ricochet: ["pixelfx:impacts/ricochet", false, 1.1],
  "shield-block": ["pixelfx:impacts/shield-block", false, 1.1],
  blessing: ["pixelfx:holy/blessing", true, 3.0],
  "feather-burst": ["pixelfx:holy/feather-burst", false, 3.0],
  halo: ["pixelfx:holy/halo", true, 2.0],
  heal: ["pixelfx:holy/heal", false, 1.9],
});

const PARTS = Object.freeze([
  "batch1-grow-g5-rep",
  "batch1-grow-g5-a",
  "batch1-grow-g5-b",
  "batch1-grow-g5-c",
  "batch1-grow-g5-d",
  "batch1-grow-g5-e",
  "batch1-grow-g5-f",
]);

// Radially-symmetric, actor-anchored effect whose own pixels do not depend on the ground facing: its eight
// direction frames must be *identical* (like the world-fixed batch-1 loops), not direction-sensitive. (blessing /
// halo / heal anchor on the caster's facing-relative hit hook, so their frames legitimately differ per facing.)
const WORLD_FIXED = new Set(["feather-burst"]);

const DEFAULT_FACING = { x: 1, y: 0 };
const here = (name) => new URL(`./${name}.test.mjs`, import.meta.url);

export async function run(h) {
  const host = createSceneHost();
  const startedAt = nowMs();

  // ---- 1. every part suite runs green ----------------------------------------------------------
  for (const part of PARTS) {
    const url = here(part);
    if (!existsSync(fileURLToPath(url))) {
      h.fail(`缺少 G5 分组套件 ${part}.test.mjs`);
      continue;
    }
    h.section(`part: ${part}`);
    try {
      const suite = await import(url.href);
      await suite.run(h);
    } catch (error) {
      h.fail(`分组套件 ${part} 抛错: ${error && error.stack ? error.stack : error}`);
    }
  }

  // ---- 2. inventory / reference UIDs / durations ----------------------------------------------
  h.section("G5 group: sample inventory & registry metadata");
  const modules = new Map();
  for (const id of Object.keys(EXPECTED)) {
    try {
      const module = await import(new URL(`../fx/${id}.mjs`, import.meta.url).href);
      modules.set(id, module);
    } catch (error) {
      h.fail(`缺少样板 fx/${id}.mjs (${error.message})`);
    }
  }
  h.check(modules.size === 22, `[G5] 交付 22 条样板 (${modules.size})`);
  let idsOk = true;
  let refsOk = true;
  let loopsOk = true;
  let metadataOk = true;
  const durations = [];
  for (const [id, module] of modules) {
    const [reference, loop, upstream] = EXPECTED[id];
    if (module.id !== id) idsOk = false;
    if (module.referenceEffectId !== reference) {
      refsOk = false;
      h.fail(`[G5] ${id} referenceEffectId ${module.referenceEffectId} != ${reference}`);
    }
    if ((module.loop === true) !== loop) {
      loopsOk = false;
      h.fail(`[G5] ${id} loop=${module.loop} != ${loop}`);
    }
    if (loop) {
      if (Math.abs(module.duration - upstream) > 1e-9) {
        loopsOk = false;
        h.fail(`[G5] ${id} 循环时长 ${module.duration} 必须等于上游 ${upstream}`);
      }
    } else if (!(module.duration > 0.3 && module.duration <= upstream + 1e-9)) {
      loopsOk = false;
      h.fail(`[G5] ${id} 一次性时长 ${module.duration} 超出 [0.3, 上游 ${upstream}]`);
    }
    durations.push(module.duration);
    const timeline = module.debug?.timeline;
    if (!timeline || !Number.isFinite(timeline.duration) || Math.abs(timeline.duration - module.duration) > 1e-9) {
      metadataOk = false;
      h.fail(`[G5] ${id} debug.timeline.duration 缺失或 != module.duration`);
    }
    if (typeof module.name !== "string" || !module.name.trim()) {
      metadataOk = false;
      h.fail(`[G5] ${id} name 为空`);
    }
    const keys = module.keyframes;
    if (!Array.isArray(keys) || keys.length < 4 || keys.length > 7) {
      metadataOk = false;
      h.fail(`[G5] ${id} keyframes 数量 ${keys?.length} 不在 4-7`);
    } else if (!keys.every((key, i) => Number.isFinite(key.t) && key.t >= 0 && key.t <= module.duration && typeof key.label === "string" && key.label.length > 0 && (i === 0 || key.t > keys[i - 1].t))) {
      metadataOk = false;
      h.fail(`[G5] ${id} keyframes 必须有序、带标签、落在 [0,duration]`);
    }
    if (typeof module.description !== "string" || module.description.length < 8) {
      metadataOk = false;
      h.fail(`[G5] ${id} description 缺失`);
    }
  }
  h.check(idsOk, `[G5] 22 条样板 id 与文件名一致`);
  h.check(refsOk, `[G5] 22 条样板 referenceEffectId 指回正确的上游 UID`);
  h.check(loopsOk, `[G5] loop 标记与上游一致；循环时长=上游、一次性时长≤上游`);
  h.check(metadataOk, `[G5] keyframes 4-7 有序带标签、description/name/debug.timeline 完整`);
  h.check(durations.every((duration) => duration > 0.3 && duration < 8), `[G5] duration 全部落在 (0.3, 8)s (${Math.min(...durations).toFixed(2)}-${Math.max(...durations).toFixed(2)}s)`);

  // ---- 3. cross-sample render / loop / one-shot gates ------------------------------------------
  h.section("G5 group: eight-direction render + loop seams + one-shot lifecycle");
  let allCrisp = true;
  let allNonEmpty = true;
  const directionSensitivity = [];
  for (const [id, module] of modules) {
    const hashes = new Set();
    let emptyDirections = 0;
    for (const direction of EIGHT_DIRECTIONS) {
      const t = module.loop ? module.duration * 0.37 : Math.min(module.duration * 0.5, 0.4);
      const frame = host.render(module, t, { seed: module.defaultSeed, facing: { ...direction.facing } });
      hashes.add(frame.hash);
      if (nonIntegerFills(frame).length) allCrisp = false;
      if (!frame.fills.some((call) => call.op === "fillRect")) emptyDirections += 1;
    }
    host.setFacing(DEFAULT_FACING);
    if (emptyDirections) allNonEmpty = false;
    directionSensitivity.push({ id, distinct: hashes.size });
  }
  h.check(allCrisp, `[G5] 22 条样板八方向渲染全部整数像素`);
  h.check(allNonEmpty, `[G5] 22 条样板八方向渲染都有实体绘制`);
  const weakDirection = directionSensitivity.filter((entry) => entry.distinct < 6 && !WORLD_FIXED.has(entry.id));
  h.check(weakDirection.length === 0, `[G5] 22 条样板八方向帧哈希均 ≥6 不同（弱方向灵敏度: ${weakDirection.map((entry) => `${entry.id}=${entry.distinct}`).join(", ") || "无"}）`);
  const worldFixedOk = directionSensitivity.filter((entry) => WORLD_FIXED.has(entry.id)).every((entry) => entry.distinct === 1);
  h.check(worldFixedOk, `[G5] 世界固定/径向对称条目八方向内容完全一致（${[...WORLD_FIXED].join("/")}）`);

  let loopsSeamless = true;
  let oneShotLifecycle = true;
  for (const [id, module] of modules) {
    if (module.loop) {
      for (const phase of [0.07, 0.23, 0.41, 0.66, 0.88]) {
        const t = module.duration * phase;
        const a = effectHash(host, module, t);
        const b = effectHash(host, module, t + module.duration);
        const c = effectHash(host, module, t + 2 * module.duration);
        if (a !== b || a !== c) loopsSeamless = false;
      }
      const atWrap = host.plan(module, module.duration - 1e-6, { seed: module.defaultSeed });
      const atZero = host.plan(module, 0, { seed: module.defaultSeed });
      if (atWrap.counts.effectGround + atWrap.counts.effectWorld + atWrap.counts.effectScreen === 0) loopsSeamless = false;
      if (atZero.counts.effectGround + atZero.counts.effectWorld + atZero.counts.effectScreen === 0) loopsSeamless = false;
    } else {
      const last = host.plan(module, module.duration - 1e-3, { seed: module.defaultSeed });
      if (last.counts.effectGround + last.counts.effectWorld + last.counts.effectScreen === 0) oneShotLifecycle = false;
      if (module.frameAt(module.duration, { seed: module.defaultSeed, facing: DEFAULT_FACING }).length !== 0) oneShotLifecycle = false;
      if (module.frameAt(module.duration + 1, { seed: module.defaultSeed, facing: DEFAULT_FACING }).length !== 0) oneShotLifecycle = false;
    }
  }
  h.check(loopsSeamless, `[G5] 循环条目跨两个周期 hash 一致、wrap 前后均非空`);
  h.check(oneShotLifecycle, `[G5] 一次性条目 duration-ε 非空、duration/之后清空`);

  // ---- 4. performance of the whole batch ------------------------------------------------------
  const perfStart = nowMs();
  let perfFrames = 0;
  for (const module of modules.values()) {
    for (const t of sampleTimes(module.duration, 4)) {
      host.render(module, t, { seed: 1 });
      perfFrames += 1;
    }
  }
  const perFrame = (nowMs() - perfStart) / Math.max(1, perfFrames);
  h.check(perFrame < 40, `[G5] 全组平均单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);

  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  h.note(`G5 gate: ${modules.size}/22 samples, ${Object.keys(EXPECTED).length} expected, ${elapsed}s`);
  return h;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const h = createHarness();
  try {
    await run(h);
  } catch (error) {
    h.fail(`G5 gate threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s)`);
    process.exitCode = 1;
  } else {
    console.log(`\nok G5 gate, ${okCount} checks, 0 failures`);
  }
}