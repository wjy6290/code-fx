#!/usr/bin/env node
// 「新增特效必须同步接入画廊」交付覆盖门禁的单元测试。
//
//   node gallery/test/effect-coverage.test.mjs
//
// 覆盖：
//   1. 当前交付（自研像素 7 + 卡通 2 + 写实 2 + 斜俯视 3）源文件 → 画廊条目 → 最终清单全部互相覆盖；
//   2. 故意漏登记（删掉画廊条目 / 注册表漏掉样板 / 新增未登记源文件）必须失败；
//   3. 重复 UID 必须失败；
//   4. 没有有效可播资产（preview 降级为 index、播放器引用缺失）必须失败；
//   5. 最终清单漏记 perspective / 横版原版关联必须失败；
//   6. 研究原型排除项必须指向真实文件（避免排除规则悄悄失效）。
//
// Node 没有 import map：任务 23 的 afterimage 样板 import 仓库 fx/ 时使用沙箱布局
// "../../core/index.js"，这里用 module hooks 解析到 runtime/core（与 work/oblique/samples/test.mjs 一致）。

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const RUNTIME_CORE_URL = new URL("../../runtime/core/index.js", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
      return { url: RUNTIME_CORE_URL, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { RESEARCH_ONLY_SOURCES, discoverEffectSources, validateEffectCoverage } = await import("../lib/effect-coverage.mjs");
const obliqueRegistry = await import("../sources/oblique.mjs");
const { samplesById } = await import(pathToFileURL(join(ROOT, "work", "oblique", "samples", "index.mjs")).href);

const MANIFEST_PATH = join(ROOT, "gallery", "manifest.json");
if (!existsSync(MANIFEST_PATH)) {
  console.error(`[effect-coverage] missing ${MANIFEST_PATH}; run "node gallery/build.mjs" first`);
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));

let passed = 0;
const failures = [];
function check(name, fn) {
  try {
    const detail = fn();
    passed++;
    console.log("  ✔ " + name + (detail ? "  " + detail : ""));
  } catch (err) {
    failures.push(name + ": " + (err && err.message ? err.message : String(err)));
    console.error("  ✘ " + name + "\n      " + (err && err.stack ? err.stack.split("\n").slice(0, 4).join("\n      ") : err));
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const discovery = discoverEffectSources({ root: ROOT });
const baseArgs = {
  sources: discovery.sources,
  registry: { path: obliqueRegistry.REGISTRY_PATH, entries: obliqueRegistry.entries },
  effects: manifest.effects,
  samplesById,
  manifestEffects: manifest.effects,
  discoveryErrors: discovery.errors,
  exclusions: discovery.exclusions,
};

function codes(errors) {
  return new Set(errors.map((item) => item.code));
}
function expectCode(errors, code, label) {
  const found = codes(errors);
  assert(found.has(code), `${label}: expected error code "${code}", got [${[...found].join(", ") || "none"}]`);
  return [...found].join(",");
}

check("当前交付源文件 / 注册表 / 播放器引用 / 最终清单全部互相覆盖", () => {
  const result = validateEffectCoverage(baseArgs);
  assert(result.errors.length === 0, result.errors.slice(0, 8).map((item) => `${item.code}: ${item.message}`).join(" | "));
  const kinds = {};
  for (const source of result.expected) kinds[source.kind] = (kinds[source.kind] || 0) + 1;
  assert(kinds.pixel === 7, `自研像素源文件 ${kinds.pixel} != 7`);
  assert(kinds.cartoon === 2, `自研卡通源文件 ${kinds.cartoon} != 2`);
  assert(kinds.realistic === 2, `自研写实源文件 ${kinds.realistic} != 2`);
  assert(kinds.oblique === 3, `自研斜俯视源文件 ${kinds.oblique} != 3`);
  assert(result.summary.registryEntries === 3, `斜俯视注册表 ${result.summary.registryEntries} != 3`);
  return `${result.expected.length} sources · registry ${result.summary.registryEntries} · manifest ${manifest.effects.length}`;
});

check("研究原型排除项指向真实文件（排除规则不会悄悄失效）", () => {
  assert(Array.isArray(RESEARCH_ONLY_SOURCES) && RESEARCH_ONLY_SOURCES.length === 1, `research-only exclusions ${RESEARCH_ONLY_SOURCES.length} != 1`);
  for (const item of RESEARCH_ONLY_SOURCES) {
    assert(existsSync(join(ROOT, item.sourcePath)), `exclusion source missing: ${item.sourcePath}`);
    assert(item.reason && item.reason.length > 10, `exclusion ${item.sourcePath} needs a written reason`);
  }
  assert(discovery.sources.every((source) => !RESEARCH_ONLY_SOURCES.some((item) => item.sourcePath === source.sourcePath)), "excluded prototype leaked into delivery sources");
  assert(discovery.exclusions.length === RESEARCH_ONLY_SOURCES.length, `discovery exclusions ${discovery.exclusions.length} != ${RESEARCH_ONLY_SOURCES.length}`);
  return RESEARCH_ONLY_SOURCES.map((item) => item.sourcePath).join(", ");
});

check("故意漏登记：删掉斜俯视画廊条目时门禁必须失败", () => {
  const effects = manifest.effects.filter((entry) => entry.uid !== "code-fx:oblique/heal-aoe");
  const result = validateEffectCoverage({ ...baseArgs, effects, manifestEffects: effects });
  expectCode(result.errors, "missing-registration", "removed oblique entry");
  return `${result.errors.length} errors`;
});

check("故意漏登记：fx/ 新增源文件没有画廊条目时门禁必须失败", () => {
  const ghost = {
    key: "pixel:test/ghost",
    kind: "pixel",
    projectId: "code-fx",
    sourceId: "test/ghost",
    id: "test/ghost",
    uid: "code-fx:test/ghost",
    sourcePath: "fx/test/ghost.js",
  };
  const result = validateEffectCoverage({ ...baseArgs, sources: [...discovery.sources, ghost] });
  expectCode(result.errors, "missing-registration", "unregistered fx source");
  return `${result.errors.length} errors`;
});

check("故意漏登记：斜俯视样板未写入注册表时门禁必须失败", () => {
  const result = validateEffectCoverage({
    ...baseArgs,
    registry: { path: obliqueRegistry.REGISTRY_PATH, entries: obliqueRegistry.entries.filter((entry) => entry.sampleId !== "afterimage-recall") },
  });
  expectCode(result.errors, "missing-registration", "unregistered oblique sample");
  return `${result.errors.length} errors`;
});

check("重复 UID 必须失败", () => {
  const duplicate = { ...manifest.effects.find((entry) => entry.uid === "code-fx:oblique/fireball-throw") };
  const result = validateEffectCoverage({ ...baseArgs, effects: [...manifest.effects, duplicate], manifestEffects: null });
  expectCode(result.errors, "duplicate-uid", "duplicate uid");
  return `${result.errors.length} errors`;
});

check("没有有效可播资产（preview 降级 / live 缺失 / 离线帧无效）必须失败", () => {
  const effects = manifest.effects.map((entry) =>
    entry.uid === "code-fx:oblique/fireball-throw" ? { ...entry, preview: "index", live: undefined } : entry
  );
  const result = validateEffectCoverage({ ...baseArgs, effects, manifestEffects: effects });
  expectCode(result.errors, "missing-playable-asset", "downgraded preview");
  // 依赖专用宿主的新增特效允许以真实离线帧交付：只要有有效 media（src/frames/fps）就通过。
  const offlineOk = validateEffectCoverage({
    ...baseArgs,
    effects: manifest.effects.map((entry) =>
      entry.uid === "code-fx:weather/cinder-drift"
        ? { ...entry, preview: "offline", live: undefined, offline: { embedded: false, src: "gallery/media/test/offline.png", width: 320, height: 180, frames: 4, fps: 12, duration: 0.34, loop: false } }
        : entry
    ),
    manifestEffects: null,
  });
  const offlineOkProblem = offlineOk.errors.find((item) => item.where === "code-fx:weather/cinder-drift");
  assert(!offlineOkProblem, "valid offline frames must count as a playable asset: " + (offlineOkProblem && offlineOkProblem.message));
  // 但「标记 offline 却没有真实帧」仍然必须失败。
  const offlineBroken = validateEffectCoverage({
    ...baseArgs,
    effects: manifest.effects.map((entry) =>
      entry.uid === "code-fx:weather/cinder-drift"
        ? { ...entry, preview: "offline", live: undefined, offline: { embedded: false, src: "gallery/media/test/offline.png", width: 320, height: 180, frames: 0, fps: 0, duration: 0.34, loop: false } }
        : entry
    ),
    manifestEffects: null,
  });
  const offlineBrokenProblem = offlineBroken.errors.find((item) => item.where === "code-fx:weather/cinder-drift" && item.code === "missing-playable-asset");
  assert(offlineBrokenProblem, "offline entry without real frames must fail the gate");
  return `${result.errors.length} errors · offline-frames accepted · empty offline frames rejected`;
});

check("最终清单漏记 perspective / 横版原版关联必须失败", () => {
  const effects = manifest.effects.map((entry) =>
    entry.uid === "code-fx:oblique/afterimage-recall" ? { ...entry, perspective: undefined, referenceEffectId: undefined } : entry
  );
  const result = validateEffectCoverage({ ...baseArgs, manifestEffects: effects });
  expectCode(result.errors, "missing-perspective", "missing perspective");
  expectCode(result.errors, "missing-original", "missing original link");
  return `${result.errors.length} errors`;
});

check("注册表登记了不存在的样板源文件必须失败", () => {
  const result = validateEffectCoverage({
    ...baseArgs,
    registry: {
      path: obliqueRegistry.REGISTRY_PATH,
      entries: [...obliqueRegistry.entries, { sampleId: "ghost-sample", uid: "code-fx:oblique/ghost-sample", category: "other" }],
    },
  });
  expectCode(result.errors, "missing-source", "registry entry without source");
  return `${result.errors.length} errors`;
});

const total = passed + failures.length;
if (failures.length) {
  console.error(`\n[effect-coverage] FAILED ${failures.length}/${total}:`);
  for (const failure of failures) console.error("  - " + failure);
  process.exit(1);
}
console.log(`\n[effect-coverage] ok ${passed}/${total} checks · 0 failures`);
process.exit(0);
