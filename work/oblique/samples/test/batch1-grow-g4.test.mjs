// Grow line C · G4 group gate — all 32 projectile/move samples.
//
//   node work/oblique/samples/test/batch1-grow-g4.test.mjs
//
// Runs every G4 part suite in-process (the per-part files own the generic contract floor and the per-case
// specialty assertions), then applies the group-level gates that only make sense across the whole batch:
//   * every expected sample id is delivered exactly once, with the right upstream referenceEffectId;
//   * one-shot durations never exceed the pinned upstream duration and stay inside the documented policy;
//     loop durations equal the upstream cycle exactly (the §4.3 wrap precondition);
//   * every sample renders non-empty integer-pixel frames in all eight directions through the real scene host;
//   * every loop sample is bit-identical across two period boundaries and never empty at the wrap;
//   * every one-shot clears at duration and still paints at duration - ε;
//   * the whole G4 set stays inside the per-frame performance budget.

import { pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createHarness, nowMs } from "./harness.mjs";
import { createFakeCtx, createSceneHost, EIGHT_DIRECTIONS, hashAt, hashCalls, nonIntegerFills, sampleTimes } from "./scene-support.mjs";

export const title = "grow G4 group gate: 32 projectile & move samples";

/**
 * Effect-only draw-trace hash: builds the real scene plan but draws only the sample's own items. The full host
 * frame also includes the breathing actor sprites evaluated at absolute time t, which is intentionally not
 * periodic — loop seams must therefore be compared on the effect trace (same口径 as batch1-generic `effectHash`).
 */
function effectHash(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, { seed: sample.defaultSeed ?? 1, ...options });
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  for (const item of plan.items.all) item.draw(ctx, host.api.project);
  return hashCalls(ctx.calls);
}

// sample id -> [upstream referenceEffectId, loop, upstream duration seconds]
const EXPECTED = Object.freeze({
  "arrow-shot": ["pixelfx:moves/arrow-shot", false, 1.9],
  "dash-strike": ["pixelfx:moves/dash-strike", false, 2.3],
  "earth-stomp": ["pixelfx:moves/earth-stomp", false, 3.46],
  "ground-pound": ["pixelfx:moves/ground-pound", false, 3.82],
  "holy-smite": ["pixelfx:moves/holy-smite", false, 2.8],
  "ice-lance-throw": ["pixelfx:moves/ice-lance-throw", false, 4.34],
  "lightning-call": ["pixelfx:moves/lightning-call", false, 3.0],
  "meteor-call": ["pixelfx:moves/meteor-call", false, 6.43],
  "pistol-shots": ["pixelfx:moves/pistol-shots", false, 2.6],
  "rocket-launcher": ["pixelfx:moves/rocket-launcher", false, 6.56],
  "fire-breath": ["pixelfx:fire/fire-breath", true, 1.5],
  fireball: ["pixelfx:fire/fireball", true, 1.2],
  flamethrower: ["pixelfx:fire/flamethrower", true, 1.6],
  meteor: ["pixelfx:fire/meteor", false, 5.0],
  "ice-lance": ["pixelfx:ice/ice-lance", true, 0.8],
  arrow: ["pixelfx:projectiles/arrow", true, 0.6],
  "bullet-tracer": ["pixelfx:projectiles/bullet-tracer", true, 0.6],
  cannonball: ["pixelfx:projectiles/cannonball", false, 3.8],
  "energy-disc": ["pixelfx:projectiles/energy-disc", true, 0.5],
  flare: ["pixelfx:projectiles/flare", false, 5.0],
  "laser-bolt": ["pixelfx:projectiles/laser-bolt", true, 0.5],
  "magic-missile": ["pixelfx:projectiles/magic-missile", false, 1.9],
  "muzzle-pistol": ["pixelfx:projectiles/muzzle-pistol", false, 1.8],
  "muzzle-shotgun": ["pixelfx:projectiles/muzzle-shotgun", false, 3.2],
  "muzzle-smg": ["pixelfx:projectiles/muzzle-smg", true, 1.0],
  "plasma-shot": ["pixelfx:projectiles/plasma-shot", true, 0.8],
  rocket: ["pixelfx:projectiles/rocket", true, 1.2],
  "arcane-missiles": ["pixelfx:arcane/arcane-missiles", false, 1.75],
  "life-steal": ["pixelfx:shadow/life-steal", false, 2.2],
  "soul-drain": ["pixelfx:shadow/soul-drain", true, 3.2],
  boulder: ["pixelfx:nature/boulder", false, 2.3],
  "vine-whip": ["pixelfx:nature/vine-whip", false, 1.4],
});

// Part suites: each owns the generic floor + per-case specialty assertions for its slice.
const PARTS = Object.freeze([
  "batch1-grow-g4-rep",
  "batch1-grow-g4-a",
  "batch1-grow-g4-b",
  "batch1-grow-g4-c",
  "batch1-grow-g4-d",
  "batch1-grow-g4-e",
  "batch1-grow-g4-f",
  "batch1-grow-g4-g",
  "batch1-grow-g4-h",
  "batch1-grow-g4-i",
]);

const DEFAULT_FACING = { x: 1, y: 0 };
const here = (name) => new URL(`./${name}.test.mjs`, import.meta.url);

export async function run(h) {
  const host = createSceneHost();
  const startedAt = nowMs();

  // ---- 1. every part suite runs green ----------------------------------------------------------
  for (const part of PARTS) {
    const url = here(part);
    if (!existsSync(fileURLToPath(url))) {
      h.fail(`缺少 G4 分组套件 ${part}.test.mjs`);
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

  // ---- 2. every expected sample is delivered exactly once --------------------------------------
  h.section("G4 group: sample inventory & registry metadata");
  const modules = new Map();
  for (const id of Object.keys(EXPECTED)) {
    try {
      const module = await import(new URL(`../fx/${id}.mjs`, import.meta.url).href);
      modules.set(id, module);
    } catch (error) {
      h.fail(`缺少样板 fx/${id}.mjs (${error.message})`);
    }
  }
  h.check(modules.size === 32, `[G4] 交付 32 条样板 (${modules.size})`);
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
      h.fail(`[G4] ${id} referenceEffectId ${module.referenceEffectId} != ${reference}`);
    }
    if ((module.loop === true) !== loop) {
      loopsOk = false;
      h.fail(`[G4] ${id} loop=${module.loop} != ${loop}`);
    }
    if (loop) {
      if (Math.abs(module.duration - upstream) > 1e-9) {
        loopsOk = false;
        h.fail(`[G4] ${id} 循环时长 ${module.duration} 必须等于上游 ${upstream}`);
      }
    } else {
      if (!(module.duration > 0.3 && module.duration <= upstream + 1e-9)) {
        loopsOk = false;
        h.fail(`[G4] ${id} 一次性时长 ${module.duration} 超出 [0.3, 上游 ${upstream}]`);
      }
    }
    durations.push(module.duration);
    const timeline = module.debug?.timeline;
    if (!timeline || !Number.isFinite(timeline.duration) || Math.abs(timeline.duration - module.duration) > 1e-9) {
      metadataOk = false;
      h.fail(`[G4] ${id} debug.timeline.duration 缺失或 != module.duration`);
    }
    if (typeof module.name !== "string" || !module.name.trim()) {
      metadataOk = false;
      h.fail(`[G4] ${id} name 为空`);
    }
    const keys = module.keyframes;
    if (!Array.isArray(keys) || keys.length < 4 || keys.length > 7) {
      metadataOk = false;
      h.fail(`[G4] ${id} keyframes 数量 ${keys?.length} 不在 4-7`);
    } else if (!keys.every((key, i) => Number.isFinite(key.t) && key.t >= 0 && key.t <= module.duration && typeof key.label === "string" && key.label.length > 0 && (i === 0 || key.t > keys[i - 1].t))) {
      metadataOk = false;
      h.fail(`[G4] ${id} keyframes 必须有序、带标签、落在 [0,duration]`);
    }
    if (typeof module.description !== "string" || module.description.length < 8) {
      metadataOk = false;
      h.fail(`[G4] ${id} description 缺失`);
    }
  }
  h.check(idsOk, `[G4] 32 条样板 id 与文件名一致`);
  h.check(refsOk, `[G4] 32 条样板 referenceEffectId 指回正确的上游 UID`);
  h.check(loopsOk, `[G4] loop 标记与 §4.3 loop 清单一致；循环时长=上游、一次性时长≤上游`);
  h.check(metadataOk, `[G4] keyframes 4-7 有序带标签、description/name/debug.timeline 完整`);
  h.check(durations.every((duration) => duration > 0.3 && duration < 8), `[G4] duration 全部落在 (0.3, 8)s (${Math.min(...durations).toFixed(2)}-${Math.max(...durations).toFixed(2)}s)`);

  // ---- 3. cross-sample render / loop / one-shot gates ------------------------------------------
  h.section("G4 group: eight-direction render + loop seams + one-shot lifecycle");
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
  h.check(allCrisp, `[G4] 32 条样板八方向渲染全部整数像素`);
  h.check(allNonEmpty, `[G4] 32 条样板八方向渲染都有实体绘制`);
  const weakDirection = directionSensitivity.filter((entry) => entry.distinct < 6);
  h.check(weakDirection.length === 0, `[G4] 32 条样板八方向帧哈希均 ≥6 不同（弱方向灵敏度: ${weakDirection.map((entry) => `${entry.id}=${entry.distinct}`).join(", ") || "无"}）`);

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
  h.check(loopsSeamless, `[G4] 循环条目跨两个周期 hash 一致、wrap 前后均非空`);
  h.check(oneShotLifecycle, `[G4] 一次性条目 duration-ε 非空、duration/之后清空`);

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
  h.check(perFrame < 40, `[G4] 全组平均单帧 frameAt+宿主渲染 ${perFrame.toFixed(2)}ms < 40ms`);

  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  h.note(`G4 gate: ${modules.size}/32 samples, ${Object.keys(EXPECTED).length} expected, ${elapsed}s`);
  return h;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const h = createHarness();
  try {
    await run(h);
  } catch (error) {
    h.fail(`G4 gate threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s)`);
    process.exitCode = 1;
  } else {
    console.log(`\nok G4 gate, ${okCount} checks, 0 failures`);
  }
}