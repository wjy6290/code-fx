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
];

for (const suite of suites) {
  h.section(suite.title);
  try {
    await suite.run(h);
  } catch (error) {
    h.fail(`${suite.title}: threw ${error && error.stack ? error.stack : error}`);
  }
}

console.log(h.lines.join("\n"));
const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
if (h.failures.length) {
  console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
  process.exitCode = 1;
} else {
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  console.log(`\nok ${suites.length} suites, ${okCount} checks, 0 failures (${elapsed}s)`);
}