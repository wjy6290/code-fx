#!/usr/bin/env node
// runtime/test.mjs — no-DOM acceptance test for the HTML runtime.
//
//   node runtime/test.mjs
//
// Loads `runtime/core` + `runtime/effects`, renders every effect for 20 frames, and asserts:
//   1. it draws non-empty pixels;
//   2. same seed + same t => byte-identical color/light buffers;
//   3. a different palette => different output;
//   4. one-shot effects draw nothing at t >= duration (the pixelfx contract);
//   5. a large frame does not throw;
//   6. the player module imports in Node without touching the DOM (browser-safe, no Node APIs).
//
// Node has no import map, so the two URLs the fx sources use (the sandbox-layout `../../core/index.js` and
// the upstream weather helper `./_lib.js`) are resolved here with module hooks — the same mapping demo.html
// declares in its import map. Zero npm dependencies: only Node's standard library.

import { registerHooks } from "node:module";
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";

const CORE_URL = new URL("./core/index.js", import.meta.url).href;
const WEATHER_LIB_URL = new URL("./compat/weather-lib.js", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier === "../../core/index.js" && parent.includes("/fx/")) return { url: CORE_URL, shortCircuit: true };
    if (specifier === "./_lib.js" && parent.includes("/fx/weather/")) return { url: WEATHER_LIB_URL, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const core = await import("./core/index.js");
const { createRegistry, EFFECT_IDS, PALETTES } = await import("./effects.js");
const { createPlayer } = await import("./player.js");

const STEP = 1 / 30; // the runtime's default fixed step
const regulator = createRegistry();
const failures = [];
const lines = [];
const ok = (line) => lines.push(`ok ${line}`);
const fail = (line) => {
  failures.push(line);
  lines.push(`FAIL ${line}`);
};

const makeFx = (mod, seed = 7, extra = {}) => {
  const [ox, oy] = mod.meta.origin ?? [0, 0];
  return core.createFx(mod, { x: ox, y: oy, seed, ...extra });
};

function snapshot(mod, seed, steps, extra = {}) {
  const [w, h] = mod.meta.size;
  const frame = core.createFrame(w, h);
  const rgba = new Uint8ClampedArray(w * h * 4);
  const fx = makeFx(mod, seed, extra);
  for (let i = 0; i < steps; i++) fx.update(STEP);
  core.clearFrame(frame);
  fx.draw(frame, "back");
  fx.draw(frame, "front");
  core.composite(frame, rgba, null);
  const hasPixels = frame.color.some((c) => c !== 0) || frame.light.some((c) => c !== 0);
  return { frame, rgba, hasPixels };
}

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
};

// ---- 1. per-effect 20-frame render + timing + non-empty pixels -------------------------------------------

for (const id of EFFECT_IDS) {
  const mod = regulator.get(id);
  const [w, h] = mod.meta.size;
  const frame = core.createFrame(w, h);
  const rgba = new Uint8ClampedArray(w * h * 4);
  const fx = makeFx(mod);
  const ms = [];
  let nonEmpty = 0;
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    core.clearFrame(frame);
    fx.draw(frame, "back");
    fx.draw(frame, "front");
    core.composite(frame, rgba, null);
    ms.push(performance.now() - t0);
    if (frame.color.some((c) => c !== 0) || frame.light.some((c) => c !== 0)) nonEmpty++;
    if (i < 19) fx.update(STEP);
  }
  if (nonEmpty === 0) fail(`${id}: 20 frames drew no pixels`);
  else ok(`${id} frames=20 nonEmpty=${nonEmpty} size=${w}x${h} median=${median(ms).toFixed(3)}ms`);

  // ---- 2. determinism: same seed / same time, two fresh instances, byte-identical buffers
  const a = snapshot(mod, 11, 12);
  const b = snapshot(mod, 11, 12);
  if (!same(a.frame.color, b.frame.color) || !same(a.frame.light, b.frame.light)) fail(`${id}: same seed+t is not deterministic`);
  else ok(`${id} determinism same-seed@t=${(12 * STEP).toFixed(2)}s identical`);

  // ---- 3. palette swap changes the output
  const pal = snapshot(mod, 11, 12, { palette: PALETTES.poison });
  const changed = a.rgba.length === pal.rgba.length && pal.rgba.some((v, i) => v !== a.rgba[i]);
  if (!changed) fail(`${id}: palette swap did not change any pixel`);
  else ok(`${id} palette swap changes output`);

  // ---- 4. one-shots draw nothing at/after their duration (pixelfx AUTHORING contract)
  if (!mod.meta.loop) {
    const endFx = makeFx(mod, 3);
    endFx.update(mod.meta.duration);
    const endFrame = core.createFrame(w, h);
    core.clearFrame(endFrame);
    endFx.draw(endFrame, "back");
    endFx.draw(endFrame, "front");
    const solid = endFrame.color.reduce((n, c) => n + (c !== 0 ? 1 : 0), 0);
    const lit = endFrame.light.reduce((n, c) => n + (c !== 0 ? 1 : 0), 0);
    if (solid || lit) fail(`${id}: still draws ${solid}px color / ${lit}px light at t=duration=${mod.meta.duration}s`);
    else ok(`${id} empty at t=duration (${mod.meta.duration}s)`);
  }
}

// ---- 5. a large frame must not throw --------------------------------------------------------------------

try {
  const big = core.createFrame(960, 540);
  const out = new Uint8ClampedArray(960 * 540 * 4);
  const mod = regulator.get("moves/thousand-swords");
  const fx = core.createFx(mod, { x: 480, y: 420, seed: 2 });
  for (let i = 0; i < 40; i++) {
    core.clearFrame(big);
    fx.draw(big, "back");
    fx.draw(big, "front");
    core.composite(big, out, null);
    fx.update(STEP);
  }
  ok("large frame 960x540 draws 40 frames without throwing");
} catch (err) {
  fail(`large frame threw: ${err && err.stack ? err.stack.split("\n")[0] : err}`);
}

// ---- 6. browser-safety: the player module must import in Node and must not use Node APIs ----------------

try {
  if (typeof createPlayer !== "function") fail("player.js does not export createPlayer");
  else ok("player module imports without DOM");
  const src = readFileSync(new URL("./player.js", import.meta.url), "utf8");
  if (/from\s+["']node:|require\s*\(/.test(src)) fail("player.js imports Node APIs (must stay browser-safe)");
  else ok("player.js imports no Node APIs");
} catch (err) {
  fail(`player module check threw: ${err}`);
}

// ---- report ---------------------------------------------------------------------------------------------

console.log(lines.join("\n"));
if (failures.length) {
  console.error(`\nFAILED ${failures.length} check(s):`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`\nok ${EFFECT_IDS.length} effects, ${lines.length} checks, 0 failures`);