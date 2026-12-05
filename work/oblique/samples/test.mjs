#!/usr/bin/env node
// Acceptance test suite for the fixed-camera 2D oblique pixel samples.
//
//   node work/oblique/samples/test.mjs
//
// Zero npm dependencies. The suite checks, for all three samples:
//   1. the sample interface (id/name/referenceEffectId/duration/frameAt/createReferencePlayer);
//   2. frameAt determinism (same seed + time => byte-identical draw trace) and seed sensitivity;
//   3. jump-to-time: a direct frameAt(t) equals the frame reached by evaluating the keyframes in order;
//   4. one-shots clear to [] at t >= duration;
//   5. crisp pixels: every fill lands on whole design pixels;
//   6. the per-sample acceptance scenarios (heal equidistant ring timing, fireball 8 directions / moving caster /
//      hit alignment, afterimage facing rebuild / fixed spatial anchors / ordered recall / live hand / layer split);
//   7. the reference host (depth ordering, actor-relative layers, Canvas state isolation);
//   8. the horizontal side-view original reference player (vendored pixelfx sources + this repo's
//      afterimage-recall) driving runtime/player.js under a DOM stub: non-empty frames, deterministic seeks,
//      integer upscale, dispose.
//
// Node has no import map, so the one sandbox-layout import used by `fx/melee/afterimage-recall.js`
// ("../../core/index.js") is resolved to runtime/core with module hooks — the same thing preview.html declares
// with an import map.

import { registerHooks } from "node:module";

const RUNTIME_CORE_URL = new URL("../../../runtime/core/index.js", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    // Only the repo's own fx/ sources use the sandbox-layout core path; the vendored pixelfx tree has a local shim.
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { createHarness, nowMs } = await import("./test/harness.mjs");
const h = createHarness();
const startedAt = nowMs();

const suites = [
  await import("./test/interface.test.mjs"),
  await import("./test/heal.test.mjs"),
  await import("./test/fireball.test.mjs"),
  await import("./test/afterimage.test.mjs"),
  await import("./test/anchor.test.mjs"),
  await import("./test/host.test.mjs"),
  await import("./test/refplayer.test.mjs"),
  await import("./test/batch1-generic.test.mjs"),
];

for (const suite of suites) {
  h.section(suite.title);
  try {
    await suite.run(h);
  } catch (error) {
    h.fail(`${suite.title}: threw ${error && error.stack ? error.stack : error}`);
  }
}

// ---------------------------------------------------------------------------
// batch-1 分组套件：每个产出 2–4 个样板的会话交付一个可独立运行的 Node 套件，
// 这里以子进程顺序执行，任一退出非 0 即视为整个 samples 门禁失败。
// ---------------------------------------------------------------------------
const { existsSync } = await import("node:fs");
const { spawnSync } = await import("node:child_process");
const { fileURLToPath } = await import("node:url");

const GROUP_SUITES = [
  "batch1-loop",
  "batch1-chain",
  "batch1-melee",
  "batch1-ui",
  "batch1-rain",
  "batch1-impact",
  "batch1-space",
  "batch1-attach",
  "grow-gp2",
  "grow-g3",
  "batch1-grow-g4",
  "batch1-grow-g5",
  "grow-d-conformance",
  "grow-d-r",
  "grow-d-reps",
  "grow-d-s",
  "grow-d-t",
  "grow-d-u",
  "grow-d-v",
  "grow-d-w",
  "grow-d-x",
  "grow-critters-fly-a",
  "grow-critters-fly-b",
  "grow-critters-ground",
  "grow-pickups-a",
  "grow-pickups-b",
  "grow-pickups-rep",
  "grow-storm",
  "grow-weather-a",
  "grow-weather-b",
  "batch2-g2-arcane",
  "batch2-g2-core",
  "batch2-g2-explosions",
  "batch2-g2-lightning",
  "batch2-g2-shadow-nature",
  "batch2-g2-water-ice",
  "grow-seam-repair",
];
const groupResults = [];
for (const name of GROUP_SUITES) {
  const file = fileURLToPath(new URL(`./test/${name}.test.mjs`, import.meta.url));
  if (!existsSync(file)) {
    h.fail(`缺少 batch-1 分组套件 work/oblique/samples/test/${name}.test.mjs`);
    groupResults.push({ name, ok: false, missing: true });
    continue;
  }
  console.log(`\n# batch-1 group suite: ${name}`);
  const result = spawnSync(process.execPath, [file], { stdio: "inherit" });
  const ok = result.status === 0;
  groupResults.push({ name, ok, status: result.status });
  if (!ok) h.fail(`batch-1 分组套件 ${name} 失败（exit ${result.status}）`);
}

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  process.exitCode = 1;
} else {
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  const groupOk = groupResults.filter((item) => item.ok).length;
  console.log(
    `\nok ${suites.length} in-process suites + ${groupOk}/${GROUP_SUITES.length} batch-1 group suites, ${okCount} in-process checks, 0 failures (${elapsed}s)`,
  );
}