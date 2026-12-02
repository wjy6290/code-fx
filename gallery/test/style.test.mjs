#!/usr/bin/env node
// gallery/test/style.test.mjs —— 卡通/写实风格播放层与契约夹具的验证入口。
//
// 两部分：
//   A. Node（必须通过）：
//      * 两个夹具 catalog 的契约字段（CONTRACT §1）：id 唯一 / referenceEffectId / duration / loop /
//        size / origin / tags / create / capabilities / fixture 标记；
//      * gallery/app/players/style.js 在 Node 里可安全 import（import 期不碰 DOM），detectWebgl2()
//        返回可读不可用状态而不抛异常，createWebglPool() 降级路径、acquire 返回 null + 可读原因；
//      * createCanvas2dPlayer 包装语义（能力透传 / 幂等 dispose / 异常不吞）。
//   B. 浏览器（headless Chrome + CDP，esbuild 打包成单文件 IIFE，file:// 打开）：
//      * 4 个条目都渲染出真实非透明像素，前/中/后帧有差异；同 seed 同 t 稳定；不同 seed / 不同
//        palette 输出不同；t>=duration 清空；结束后 replay 可再次渲染；
//      * Canvas2D 单帧 <2ms、WebGL2 单帧提交 <1ms（960×540，实测值写进 evidence）；
//      * WebGL2 池：maxContexts=3 排队 acquire 6 个 → 实际存活 context 数 ≤3；release 后
//        active/queued 归零、contexts 不增长；20 次 acquire/release 不新增 context；优先级抢占；
//        上下文丢失（WEBGL_lose_context）不崩且可重建；条目 create 失败返回可读错误状态；
//      * WebGL2 不可用降级页（页面脚本加载前覆盖 getContext）：detectWebgl2().ok===false、
//        acquire 返回 null + 原因、Canvas2D 条目仍能渲染。
// 证据：work/tmp/style/（evidence.json / *.png / 生成的测试页与 bundle）。
//
// 用法：
//   node gallery/test/style.test.mjs              # Node + 浏览器
//   node gallery/test/style.test.mjs --no-browser # 只跑 Node（CI 无 Chrome）
// 无 Chrome 时自动跳过浏览器部分（仍要求 Node 全过）。任何断言失败 → 非 0 退出。

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import * as esbuild from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "work", "tmp", "style");
const PROFILE = join(OUT, "chrome-profile");
const STYLE_JS = join(ROOT, "gallery", "app", "players", "style.js");
const CANVAS2D_CATALOG = join(ROOT, "gallery", "fixtures", "style", "canvas2d.catalog.mjs");
const WEBGL2_CATALOG = join(ROOT, "gallery", "fixtures", "style", "webgl2.catalog.mjs");
const NO_BROWSER = process.argv.includes("--no-browser");
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

mkdirSync(OUT, { recursive: true });

// ===========================================================================
// 结果收集
// ===========================================================================
const report = {
  generatedAt: new Date().toISOString(),
  node: { pass: 0, fail: 0, checks: [] },
  browser: null,
  evidence: {},
  environment: { node: process.version, platform: process.platform, chrome: null },
};
function check(name, fn) {
  try {
    const detail = fn();
    report.node.checks.push({ name, ok: true, detail: detail === undefined ? null : detail });
    report.node.pass++;
  } catch (err) {
    report.node.checks.push({ name, ok: false, error: errorText(err) });
    report.node.fail++;
  }
}
async function checkAsync(name, fn) {
  try {
    const detail = await fn();
    report.node.checks.push({ name, ok: true, detail: detail === undefined ? null : detail });
    report.node.pass++;
  } catch (err) {
    report.node.checks.push({ name, ok: false, error: errorText(err) });
    report.node.fail++;
  }
}
function errorText(err) {
  if (!err) return String(err);
  if (err.stack) return String(err.stack).split("\n").slice(0, 6).join(" | ");
  return String(err);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || "断言失败");
}

// ===========================================================================
// A. Node 部分
// ===========================================================================
const EXPECTED = {
  "canvas2d:lightning-strike": {
    referenceEffectId: "pixelfx:lightning/lightning-strike",
    category: "lightning",
    duration: 3,
    size: [960, 540],
    origin: [480, 458],
    style: "cartoon",
  },
  "canvas2d:fireball-throw": {
    referenceEffectId: "pixelfx:moves/fireball-throw",
    category: "moves",
    duration: 2.5,
    size: [960, 540],
    origin: [248, 336],
    style: "cartoon",
  },
  "webgl2:lightning-strike": {
    referenceEffectId: "pixelfx:lightning/lightning-strike",
    category: "lightning",
    duration: 3,
    size: [960, 540],
    origin: [480, 458],
    style: "realistic",
  },
  "webgl2:fireball-throw": {
    referenceEffectId: "pixelfx:moves/fireball-throw",
    category: "moves",
    duration: 2.5,
    size: [960, 540],
    origin: [248, 336],
    style: "realistic",
  },
};

const style = await import(pathToFileURL(STYLE_JS).href);
const canvas2dCatalog = await import(pathToFileURL(CANVAS2D_CATALOG).href);
const webgl2Catalog = await import(pathToFileURL(WEBGL2_CATALOG).href);

check("style.js 导出 detectWebgl2/createCanvas2dPlayer/createWebglPool", () => {
  assert(typeof style.detectWebgl2 === "function", "缺少 detectWebgl2");
  assert(typeof style.createCanvas2dPlayer === "function", "缺少 createCanvas2dPlayer");
  assert(typeof style.createWebglPool === "function", "缺少 createWebglPool");
  assert(typeof style.PRIORITY === "object", "缺少 PRIORITY 常量");
});
check("两个夹具 catalog 均导出 entries 且 fixture===true", () => {
  assert(Array.isArray(canvas2dCatalog.entries), "canvas2d catalog 缺少 entries");
  assert(Array.isArray(webgl2Catalog.entries), "webgl2 catalog 缺少 entries");
  assert(canvas2dCatalog.fixture === true, "canvas2d fixture 标记缺失");
  assert(webgl2Catalog.fixture === true, "webgl2 fixture 标记缺失");
  assert(canvas2dCatalog.entries.length === 2, "canvas2d 应有 2 条夹具");
  assert(webgl2Catalog.entries.length === 2, "webgl2 应有 2 条夹具");
});
check("条目契约字段 / ID 唯一 / referenceEffectId / duration / loop / size / origin", () => {
  const all = [...canvas2dCatalog.entries, ...webgl2Catalog.entries];
  assert(all.length === 4, "夹具条目总数应为 4");
  const ids = new Set();
  for (const entry of all) {
    assert(entry && typeof entry === "object", "条目必须是对象");
    for (const key of ["id", "name", "category", "duration", "loop", "size", "origin", "tags", "referenceEffectId", "create"]) {
      assert(key in entry, `${entry.id || "?"} 缺少字段 ${key}`);
    }
    assert(typeof entry.id === "string" && entry.id.includes(":"), `${entry.id}: id 必须带命名空间`);
    assert(!ids.has(entry.id), `重复 id: ${entry.id}`);
    ids.add(entry.id);
    assert(typeof entry.name === "string" && entry.name.length > 0, `${entry.id}: name 不能为空`);
    assert(typeof entry.category === "string" && entry.category.length > 0, `${entry.id}: category 不能为空`);
    assert(typeof entry.duration === "number" && entry.duration > 0, `${entry.id}: duration 必须是正数`);
    assert(entry.loop === false, `${entry.id}: 夹具应为一次性（loop=false）`);
    assert(Array.isArray(entry.size) && entry.size.length === 2, `${entry.id}: size 必须是 [w,h]`);
    assert(Number.isInteger(entry.size[0]) && Number.isInteger(entry.size[1]) && entry.size[0] > 0 && entry.size[1] > 0, `${entry.id}: size 必须是正整数`);
    assert(Array.isArray(entry.origin) && entry.origin.length === 2, `${entry.id}: origin 必须是 [x,y]`);
    assert(Number.isInteger(entry.origin[0]) && Number.isInteger(entry.origin[1]), `${entry.id}: origin 必须是整数像素坐标`);
    assert(entry.origin[0] >= 0 && entry.origin[0] <= entry.size[0], `${entry.id}: origin.x 超出设计画布`);
    assert(entry.origin[1] >= 0 && entry.origin[1] <= entry.size[1], `${entry.id}: origin.y 超出设计画布`);
    assert(Array.isArray(entry.tags) && entry.tags.length > 0 && entry.tags.every((t) => typeof t === "string"), `${entry.id}: tags 必须是非空字符串数组`);
    assert(typeof entry.referenceEffectId === "string" && entry.referenceEffectId.startsWith("pixelfx:"), `${entry.id}: referenceEffectId 必须是 pixelfx: 连接键`);
    assert(typeof entry.create === "function", `${entry.id}: create 必须是函数`);
    assert(entry.capabilities && entry.capabilities.seed === true && entry.capabilities.palette === true, `${entry.id}: 夹具应声明 seed/palette 能力`);
    const expected = EXPECTED[entry.id];
    assert(expected, `${entry.id}: 不在预期条目表中`);
    assert(entry.referenceEffectId === expected.referenceEffectId, `${entry.id}: referenceEffectId 不符（${entry.referenceEffectId}）`);
    assert(entry.category === expected.category, `${entry.id}: category 不符`);
    assert(entry.duration === expected.duration, `${entry.id}: duration 应为 ${expected.duration}（实际 ${entry.duration}）`);
    assert(entry.size[0] === expected.size[0] && entry.size[1] === expected.size[1], `${entry.id}: size 不符`);
    assert(entry.origin[0] === expected.origin[0] && entry.origin[1] === expected.origin[1], `${entry.id}: origin 不符`);
    assert(entry.style === expected.style, `${entry.id}: style 应为 ${expected.style}`);
    assert(entry.marks && typeof entry.marks === "object", `${entry.id}: 应带 marks 关键时刻，供跨风格对齐`);
  }
});
check("夹具源码静态约束（自包含 / webgl2 不自建 canvas / 不引用上游沙箱）", () => {
  const sources = {
    canvas2d: readFileSync(CANVAS2D_CATALOG, "utf8"),
    webgl2: readFileSync(WEBGL2_CATALOG, "utf8"),
    player: readFileSync(STYLE_JS, "utf8"),
  };
  for (const [name, src] of Object.entries({ canvas2d: sources.canvas2d, webgl2: sources.webgl2 })) {
    assert(/契约夹具/.test(src), `${name}: 文件头应标注「契约夹具」`);
    assert(!/pixelfx-sandbox|work[\\/]reference/.test(src), `${name}: 不得引用上游沙箱/参考检出路径`);
  }
  assert(!/pixelfx-sandbox|work[\\/]reference/.test(sources.player), "style.js 不得引用上游沙箱/参考检出路径");
  assert(!/document\.createElement\s*\(\s*["']canvas["']\s*\)/.test(sources.webgl2), "webgl2 夹具不得自行创建 canvas 获取上下文（应由共享池传入）");
  // player 的 import 期不得有顶层 DOM/context 访问：模块里允许出现 document/window，但只能在函数体内
  //（顶层写法要求行首没有缩进）。
  assert(!/^(?:const|let|var)\s+\w+\s*=\s*(?:document|window)\./m.test(sources.player), "style.js 不得在模块顶层访问 DOM");
});
check("detectWebgl2 在 Node（无 DOM）返回可读不可用状态且不抛异常", () => {
  const first = style.detectWebgl2();
  const second = style.detectWebgl2();
  assert(first && typeof first === "object", "返回值必须是对象");
  assert(first.ok === false, "Node 环境应判定 WebGL2 不可用");
  assert(typeof first.reason === "string" && first.reason.length > 0, "应提供可读 reason");
  assert(second === first, "探测结果应缓存（同一页面只探测一次）");
  return { ok: first.ok, reason: first.reason, cached: second === first };
});
check("createWebglPool 在 WebGL2 不可用时降级（acquire=null + 可读原因，dispose 幂等）", () => {
  const pool = style.createWebglPool({ maxContexts: 2 });
  const fakeEntry = { id: "fixture:fake", create: () => ({ render() {}, dispose() {} }) };
  const lease = pool.acquire({ entry: fakeEntry, canvasSize: [16, 16] });
  assert(lease === null, "WebGL2 不可用时 acquire 必须返回 null");
  assert(typeof pool.unavailableReason === "string" && pool.unavailableReason.length > 0, "应暴露 unavailableReason");
  assert(String(pool.lastError).length > 0, "应记录 lastError");
  const stats = pool.stats();
  assert(stats.contexts === 0 && stats.active === 0 && stats.queued === 0 && stats.available === 0, "不可用池 stats 应全为 0：" + JSON.stringify(stats));
  pool.dispose();
  pool.dispose();
  assert(pool.disposed === true, "dispose 后 disposed 应为 true");
  return { reason: pool.unavailableReason, stats };
});
check("createCanvas2dPlayer：能力透传 / seed+palette 传入 / 幂等 dispose / 异常不吞", () => {
  const canvas = { getContext: () => ({}) };
  const seen = [];
  let renderCalls = 0;
  let disposeCalls = 0;
  const entry = {
    id: "fixture:fake-c2d",
    name: "假条目",
    category: "moves",
    duration: 1,
    loop: false,
    size: [8, 8],
    origin: [4, 4],
    tags: ["fixture"],
    referenceEffectId: "pixelfx:moves/fake",
    capabilities: { seed: true, palette: true },
    create(o) {
      seen.push(o);
      return {
        render() {
          renderCalls++;
        },
        dispose() {
          disposeCalls++;
        },
      };
    },
  };
  const palette = ["#000000", "#ffffff"];
  const player = style.createCanvas2dPlayer(entry, { canvas, seed: 7, palette });
  assert(canvas.width === 8 && canvas.height === 8, "createCanvas2dPlayer 应把宿主 canvas 设为条目原生尺寸");
  assert(seen.length === 1, "create 应调用一次");
  assert(seen[0].canvas === canvas, "create 应收到宿主 canvas");
  assert(seen[0].seed === 7, "create 应收到 seed");
  assert(seen[0].palette === palette, "create 应收到 palette");
  assert(player.capabilities.seed === true && player.capabilities.palette === true, "能力字段应透传");
  assert(player.render(0.2) === true, "render 应返回 true");
  assert(renderCalls === 1, "底层 render 应被调用");
  player.dispose();
  player.dispose();
  player.dispose();
  assert(disposeCalls === 1, "dispose 必须幂等（底层只释放一次）");
  assert(player.render(0.3) === false, "dispose 后 render 应为安全 no-op");
  // 能力声明为 false 时不传 seed/palette
  const limited = {
    ...entry,
    id: "fixture:fake-limited",
    capabilities: { seed: false, palette: false },
    create(o) {
      seen.push(o);
      return { render() {}, dispose() {} };
    },
  };
  style.createCanvas2dPlayer(limited, { canvas, seed: 3, palette }).dispose();
  const last = seen[seen.length - 1];
  assert(!("seed" in last), "capabilities.seed=false 时不应传 seed");
  assert(!("palette" in last), "capabilities.palette=false 时不应传 palette");
  // create 抛错：打上条目 id 后上抛
  let createThrew = null;
  try {
    style.createCanvas2dPlayer(
      { ...entry, id: "fixture:boom", create() { throw new Error("模拟 create 失败"); } },
      { canvas }
    );
  } catch (err) {
    createThrew = err;
  }
  assert(createThrew && String(createThrew.message).includes("fixture:boom") && String(createThrew.message).includes("模拟 create 失败"), "create 异常应带条目 id 上抛");
  // render 抛错：不吞
  const boomPlayer = style.createCanvas2dPlayer(
    { ...entry, id: "fixture:boom-render", create: () => ({ render() { throw new Error("模拟 render 失败"); }, dispose() {} }) },
    { canvas }
  );
  let renderThrew = null;
  try {
    boomPlayer.render(0.1);
  } catch (err) {
    renderThrew = err;
  }
  assert(renderThrew && String(renderThrew.message).includes("fixture:boom-render"), "render 异常应带条目 id 上抛");
  assert(boomPlayer.error === renderThrew, "player.error 应记录最后一次异常");
  // dispose 抛错：不吞（且仍标记 disposed）
  const badDispose = style.createCanvas2dPlayer(
    { ...entry, id: "fixture:boom-dispose", create: () => ({ render() {}, dispose() { throw new Error("模拟 dispose 失败"); } }) },
    { canvas }
  );
  let disposeThrew = null;
  try {
    badDispose.dispose();
  } catch (err) {
    disposeThrew = err;
  }
  assert(disposeThrew && String(disposeThrew.message).includes("fixture:boom-dispose"), "dispose 异常应上抛");
  badDispose.dispose(); // 幂等，不再抛
  return { capabilities: player.capabilities, renderAfterDispose: false };
});

// ===========================================================================
// B. 浏览器部分
// ===========================================================================
function findChrome() {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  return null;
}

const BROWSER_SOURCE = String.raw`
import { detectWebgl2, createCanvas2dPlayer, createWebglPool, PRIORITY } from "__STYLE_JS__";
import { entries as canvas2dEntries } from "__CANVAS2D_CATALOG__";
import { entries as webgl2Entries } from "__WEBGL2_CATALOG__";

const out = {
  mode: window.__STYLE_MODE__ || "normal",
  pass: 0,
  fail: 0,
  checks: [],
  errors: [],
  evidence: {},
  perf: {},
  skips: [],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flushNotifications = () => new Promise((r) => setTimeout(r, 0)); // 池的 onChange 是微任务批量派发
const errText = (e) => (e && e.stack ? String(e.stack) : String(e));
function assert(cond, msg) { if (!cond) throw new Error(msg || "断言失败"); }
function check(name, fn) {
  try {
    const d = fn();
    out.checks.push({ name, ok: true, detail: d === undefined ? null : d });
    out.pass++;
  } catch (e) {
    out.checks.push({ name, ok: false, error: errText(e) });
    out.fail++;
  }
}
async function checkAsync(name, fn) {
  try {
    const d = await fn();
    out.checks.push({ name, ok: true, detail: d === undefined ? null : d });
    out.pass++;
  } catch (e) {
    out.checks.push({ name, ok: false, error: errText(e) });
    out.fail++;
  }
}
function skip(name, why) { out.skips.push({ name, why }); }
function finish() {
  try {
    const pre = document.getElementById("result");
    pre.textContent = JSON.stringify({ pass: out.pass, fail: out.fail, skips: out.skips.length, checks: out.checks.map((c) => (c.ok ? "PASS " : "FAIL ") + c.name + (c.ok ? "" : "\n  " + c.error)), errors: out.errors, perf: out.perf }, null, 1);
  } catch (e) { /* ignore */ }
  window.__STYLE_TEST_RESULT__ = out;
}
window.addEventListener("error", (ev) => { out.errors.push(String(ev.message || ev.error)); });
window.addEventListener("unhandledrejection", (ev) => { out.errors.push("unhandledrejection: " + String(ev.reason)); });

// ---------------- 像素工具 ----------------
function newCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function snapshot(canvas) {
  const ctx = canvas.getContext("2d");
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let opaque = 0, maxAlpha = 0, hash = 2166136261 >>> 0;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a > 0) opaque++;
    if (a > maxAlpha) maxAlpha = a;
    hash ^= (d[i] + d[i + 1] * 3 + d[i + 2] * 7 + a * 11) | 0;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return { w: canvas.width, h: canvas.height, opaque, maxAlpha, hash, data: new Uint8ClampedArray(d) };
}
function compare(a, b) {
  assert(a.w === b.w && a.h === b.h, "尺寸不一致");
  let changed = 0, maxDiff = 0;
  const da = a.data, db = b.data;
  for (let i = 0; i < da.length; i += 4) {
    const dv = Math.max(
      Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]),
      Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3])
    );
    if (dv > 0) { changed++; if (dv > maxDiff) maxDiff = dv; }
  }
  return { changed, maxDiff };
}
function diffDetail(a, b) {
  let changed = 0, maxDiff = 0;
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  const samples = [];
  for (let y = 0; y < a.h; y++) {
    for (let x = 0; x < a.w; x++) {
      const i = (y * a.w + x) * 4;
      const dv = Math.max(
        Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]),
        Math.abs(a.data[i + 2] - b.data[i + 2]), Math.abs(a.data[i + 3] - b.data[i + 3])
      );
      if (dv <= 0) continue;
      changed++;
      if (dv > maxDiff) maxDiff = dv;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (samples.length < 6) samples.push({ x, y, before: [a.data[i], a.data[i + 1], a.data[i + 2], a.data[i + 3]], after: [b.data[i], b.data[i + 1], b.data[i + 2], b.data[i + 3]] });
    }
  }
  return { changed, maxDiff, bbox: changed ? [minX, minY, maxX, maxY] : null, samples };
}
const ALT_PALETTE = ["#0b1a10", "#14361c", "#1f5a2e", "#2f8f4a", "#5ac070", "#9fe2a8", "#dfffe8", "#ffffff"];
const frameTimes = (duration) => [0.25, 0.5, 0.85].map((f) => f * duration);
/**
 * 预乘 alpha 空间的比较：Canvas2D 的 getImageData 是「非预乘」结果，浏览器 GPU 光栅在低 alpha
 * 像素上做预乘/反预乘会有 ±1 舍入噪声（同 seed 同 t 的 RGB 差可以很大但视觉不可见）。
 * 这里比较预乘后的通道，major = 预乘差 >2 或 alpha 差 >2 的像素数，应为 0。
 */
function comparePremul(a, b) {
  assert(a.w === b.w && a.h === b.h, "尺寸不一致");
  let changed = 0, major = 0, maxPremul = 0, maxAlphaDiff = 0;
  const da = a.data, db = b.data;
  for (let i = 0; i < da.length; i += 4) {
    const aa = da[i + 3], ba = db[i + 3];
    const dp = Math.max(
      Math.abs(Math.round(da[i] * aa / 255) - Math.round(db[i] * ba / 255)),
      Math.abs(Math.round(da[i + 1] * aa / 255) - Math.round(db[i + 1] * ba / 255)),
      Math.abs(Math.round(da[i + 2] * aa / 255) - Math.round(db[i + 2] * ba / 255))
    );
    const alphaDiff = Math.abs(aa - ba);
    if (dp > 0 || alphaDiff > 0) changed++;
    if (dp > 2 || alphaDiff > 2) major++;
    if (dp > maxPremul) maxPremul = dp;
    if (alphaDiff > maxAlphaDiff) maxAlphaDiff = alphaDiff;
  }
  return { changed, major, maxPremul, maxAlphaDiff };
}
/**
 * 预演整段序列：浏览器 2D 光栅/缓存冷启动会让「首次绘制某类图元」的那一帧与后续帧出现
 * 少量光栅差异（Chrome 实测会收敛，约 2-3 帧）。先预演一遍再取帧，比较的才是稳定态；
 * 这也符合真实画廊里卡片持续渲染的状态。
 */
function primeSequence(player, times) {
  for (const t of times) player.render(t);
}

// ---------------- WebGL2 池：可见帧抓取 ----------------
const scratch = {};
function scratchCanvas(size) {
  const key = size[0] + "x" + size[1];
  if (!scratch[key]) scratch[key] = newCanvas(size[0], size[1]);
  return scratch[key];
}
function grabLeaseFrame(lease, size, t) {
  const c = scratchCanvas(size);
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  const okRender = lease.render(t);
  ctx.drawImage(lease.canvas, 0, 0);
  return { snap: snapshot(c), okRender };
}

// ---------------- 条目视觉/契约（Canvas2D） ----------------
function testCanvas2dEntry(entry) {
  // 刻意用默认 300×150 的 canvas 模拟画廊主 app 的卡片：播放器应把它初始化成条目原生尺寸。
  const canvas = newCanvas(300, 150);
  const player = createCanvas2dPlayer(entry, { canvas, seed: 1, palette: null });
  assert(canvas.width === entry.size[0] && canvas.height === entry.size[1], entry.id + " createCanvas2dPlayer 应把 canvas 设为条目原生尺寸：" + canvas.width + "x" + canvas.height);
  const times = frameTimes(entry.duration);
  primeSequence(player, times);
  const frames = times.map((t) => { player.render(t); return snapshot(canvas); });
  const evidence = { entry: entry.id, kind: "canvas2d", size: entry.size, frames: [] };
  frames.forEach((f, i) => {
    evidence.frames.push({ t: +times[i].toFixed(3), opaque: f.opaque, maxAlpha: f.maxAlpha, hash: f.hash });
    assert(f.opaque > 200, entry.id + " t=" + times[i].toFixed(2) + " 非透明像素过少：" + f.opaque);
    assert(f.maxAlpha > 40, entry.id + " t=" + times[i].toFixed(2) + " 最大 alpha 过低：" + f.maxAlpha);
  });
  for (let i = 1; i < frames.length; i++) {
    const d = compare(frames[i - 1], frames[i]);
    evidence["diff" + i] = d;
    assert(d.changed > 1000, entry.id + " 前/中/后帧差异不足：" + JSON.stringify(d));
  }
  // 同 seed 同 t 稳定（预乘空间：允许 ±1 光栅舍入，major 必须为 0）
  player.render(times[1]);
  const again = snapshot(canvas);
  const det = comparePremul(frames[1], again);
  evidence.determinism = det;
  assert(det.major === 0 && det.maxPremul <= 2 && det.maxAlphaDiff <= 2, entry.id + " 同 seed 同 t 两次渲染不一致：" + JSON.stringify(det));
  // t >= duration 清空
  player.render(entry.duration + 0.5);
  const empty = snapshot(canvas);
  evidence.endOpaque = empty.opaque;
  assert(empty.opaque === 0, entry.id + " t>=duration 未清空：" + empty.opaque);
  // replay：结束后重播同一 t，应与首轮稳定一致
  player.render(times[1]);
  const replay = snapshot(canvas);
  const rep = comparePremul(frames[1], replay);
  evidence.replay = rep;
  assert(rep.major === 0 && rep.maxPremul <= 2 && rep.maxAlphaDiff <= 2, entry.id + " replay 与首轮不一致：" + JSON.stringify(rep));
  player.dispose();
  player.dispose(); // 幂等
  // 不同 seed
  const seedCanvas = newCanvas(entry.size[0], entry.size[1]);
  const seedPlayer = createCanvas2dPlayer(entry, { canvas: seedCanvas, seed: 99 });
  seedPlayer.render(times[1]);
  const seedFrame = snapshot(seedCanvas);
  seedPlayer.dispose();
  const seedDiff = compare(frames[1], seedFrame);
  evidence.seedDiff = seedDiff;
  assert(seedDiff.changed > 800, entry.id + " 不同 seed 差异不足：" + JSON.stringify(seedDiff));
  // palette 换色
  const palCanvas = newCanvas(entry.size[0], entry.size[1]);
  const palPlayer = createCanvas2dPlayer(entry, { canvas: palCanvas, seed: 1, palette: ALT_PALETTE });
  palPlayer.render(times[1]);
  const palFrame = snapshot(palCanvas);
  palPlayer.dispose();
  const palDiff = compare(frames[1], palFrame);
  evidence.paletteDiff = palDiff;
  assert(palDiff.changed > 800, entry.id + " palette 换色差异不足：" + JSON.stringify(palDiff));
  return evidence;
}

// ---------------- 条目视觉/契约（WebGL2，经共享池） ----------------
function testWebgl2Entry(entry, pool) {
  const size = entry.size;
  const acquire = (seed, palette) => {
    const lease = pool.acquire({ entry, canvasSize: size, seed, palette, priority: PRIORITY.detail });
    assert(lease, entry.id + " acquire 失败：" + pool.lastError);
    return lease;
  };
  let lease = acquire(1, null);
  const times = frameTimes(entry.duration);
  for (const t of times) lease.render(t); // 预热同一租约/管线
  const frames = times.map((t) => grabLeaseFrame(lease, size, t).snap);
  const evidence = { entry: entry.id, kind: "webgl2", size, frames: [] };
  frames.forEach((f, i) => {
    evidence.frames.push({ t: +times[i].toFixed(3), opaque: f.opaque, maxAlpha: f.maxAlpha, hash: f.hash });
    assert(f.opaque > 100, entry.id + " t=" + times[i].toFixed(2) + " 非透明像素过少：" + f.opaque);
    assert(f.maxAlpha > 20, entry.id + " t=" + times[i].toFixed(2) + " 最大 alpha 过低：" + f.maxAlpha);
  });
  for (let i = 1; i < frames.length; i++) {
    const d = compare(frames[i - 1], frames[i]);
    evidence["diff" + i] = d;
    assert(d.changed > 500, entry.id + " 前/中/后帧差异不足：" + JSON.stringify(d));
  }
  // 确定性（同一租约同一 t；预乘空间允许 ±1 光栅舍入）
  const again = grabLeaseFrame(lease, size, times[1]).snap;
  const det = comparePremul(frames[1], again);
  evidence.determinism = det;
  assert(det.major === 0 && det.maxPremul <= 2 && det.maxAlphaDiff <= 2, entry.id + " 同 seed 同 t 两次渲染不一致：" + JSON.stringify(det));
  // 结束空帧
  const end = grabLeaseFrame(lease, size, entry.duration + 0.5).snap;
  evidence.endOpaque = end.opaque;
  assert(end.opaque === 0, entry.id + " t>=duration 未清空：" + end.opaque);
  // replay
  const replay = grabLeaseFrame(lease, size, times[1]).snap;
  const rep = comparePremul(frames[1], replay);
  evidence.replay = rep;
  assert(rep.major === 0 && rep.maxPremul <= 2 && rep.maxAlphaDiff <= 2, entry.id + " replay 不一致：" + JSON.stringify(rep));
  pool.release(lease);
  // 不同 seed
  lease = acquire(99, null);
  const seedFrame = grabLeaseFrame(lease, size, times[1]).snap;
  pool.release(lease);
  const seedDiff = compare(frames[1], seedFrame);
  evidence.seedDiff = seedDiff;
  assert(seedDiff.changed > 500, entry.id + " 不同 seed 差异不足：" + JSON.stringify(seedDiff));
  // palette 换色
  lease = acquire(1, ALT_PALETTE);
  const palFrame = grabLeaseFrame(lease, size, times[1]).snap;
  pool.release(lease);
  const palDiff = compare(frames[1], palFrame);
  evidence.paletteDiff = palDiff;
  assert(palDiff.changed > 500, entry.id + " palette 换色差异不足：" + JSON.stringify(palDiff));
  return evidence;
}

// ---------------- 性能：960×540 单帧 ----------------
function measurePerf(renderFn, n) {
  for (let i = 0; i < 6; i++) renderFn(i);
  const times = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    renderFn(i);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const avg = times.reduce((s, v) => s + v, 0) / times.length;
  return { avgMs: +avg.toFixed(3), p90Ms: +times[Math.floor(times.length * 0.9)].toFixed(3), maxMs: +times[times.length - 1].toFixed(3), n };
}
function perfCanvas2d(entry) {
  const canvas = newCanvas(entry.size[0], entry.size[1]);
  const player = createCanvas2dPlayer(entry, { canvas, seed: 1 });
  const perf = measurePerf((i) => player.render(((i * 7) % 100) / 100 * entry.duration), 40);
  player.dispose();
  assert(perf.avgMs < 2, entry.id + " Canvas2D 单帧超预算：" + JSON.stringify(perf));
  return perf;
}
function perfWebgl2(entry, pool) {
  const lease = pool.acquire({ entry, canvasSize: entry.size, seed: 1, priority: PRIORITY.detail });
  assert(lease, entry.id + " 性能测试 acquire 失败：" + pool.lastError);
  const perf = measurePerf((i) => lease.render(((i * 7) % 100) / 100 * entry.duration), 40);
  pool.release(lease);
  assert(perf.avgMs < 1, entry.id + " WebGL2 单帧提交超预算：" + JSON.stringify(perf));
  return perf;
}

// ---------------- WebGL2 池化 ----------------
function poolStatsShape(stats) {
  return { keys: Object.keys(stats).sort(), stats };
}
async function testPoolLimits(counterBase) {
  const events = [];
  const pool = createWebglPool({ maxContexts: 3, onChange: (stats, ev) => events.push(ev && ev.type) });
  const entry = webgl2Entries[0];
  const size = [480, 270];
  const evidence = {};
  try {
    const active = [];
    for (let i = 0; i < 6; i++) {
      const lease = pool.acquire({
        entry, canvasSize: size, seed: 1, priority: PRIORITY.thumbnail,
        onGranted: (l) => active.push(l),
      });
      if (lease) active.push(lease);
    }
    await flushNotifications(); // onChange 异步批量派发
    assert(active.length === 3, "maxContexts=3 时应先拿到 3 个租约，实际 " + active.length);
    const stats1 = pool.stats();
    const shape = poolStatsShape(stats1);
    assert(shape.keys.join(",") === "active,available,contexts,lost,queued", "stats 字段不符：" + shape.keys.join(","));
    assert(stats1.contexts <= 3, "存活 context 数超过上限：" + stats1.contexts);
    assert(stats1.contexts === 3 && stats1.active === 3 && stats1.queued === 3 && stats1.available === 0, "池状态不符：" + JSON.stringify(stats1));
    assert(events.filter((x) => x === "queued").length >= 3, "排队应通过 onChange 通知：" + events.join(","));
    // 用页面级 HTMLCanvasElement.prototype.getContext 计数交叉验证「同时存活 WebGL2 context 数 ≤3」
    const counters = window.__GL_STATS__ || { created: 0, live: 0, lost: 0 };
    const liveDelta = counters.live - (counterBase ? counterBase.live : 0);
    const createdDelta = counters.created - (counterBase ? counterBase.created : 0);
    evidence.glCounters = { counterBase, counters, liveDelta, createdDelta };
    evidence.debugSlots = pool.debugSlots();
    assert(pool.debugContexts().length === 3, "池内实际 gl 数应为 3：" + pool.debugContexts().length);
    assert(liveDelta <= 3 && createdDelta <= 3, "页面计数的并发 WebGL2 context 数超过 maxContexts=3：" + JSON.stringify({ counterBase, counters }));
    assert(liveDelta === 3 && createdDelta === 3, "6 个 acquire 应恰好创建 3 个 WebGL2 context（复用/排队）：" + JSON.stringify({ counterBase, counters }));
    // 释放一个 → 队列按顺序拿回一个
    pool.release(active.shift());
    assert(active.length === 3, "release 后应同步派发一个排队租约，实际 active=" + active.length);
    const stats2 = pool.stats();
    assert(stats2.contexts <= 3 && stats2.active === 3 && stats2.queued === 2, "release+派发后状态不符：" + JSON.stringify(stats2));
    // 逐个释放（派发是同步的，所以这个循环会把 6 个租约全部走完）
    let guard = 0;
    while (active.length > 0 && guard++ < 40) pool.release(active.shift());
    const stats3 = pool.stats();
    assert(stats3.active === 0 && stats3.queued === 0, "全部 release 后 active/queued 应归零：" + JSON.stringify(stats3));
    assert(stats3.contexts <= 3, "contexts 不应超过上限：" + stats3.contexts);
    // 20 次 acquire/release：context 不增长
    const contextsBefore = stats3.contexts;
    for (let i = 0; i < 20; i++) {
      const l = pool.acquire({ entry, canvasSize: size, seed: 1, priority: PRIORITY.thumbnail });
      assert(l, "第 " + i + " 次 acquire 失败：" + pool.lastError);
      const f = grabLeaseFrame(l, size, 0.5).snap;
      assert(f.opaque > 0, "复用 context 后渲染为空");
      l.dispose();
    }
    const stats4 = pool.stats();
    assert(stats4.contexts <= 3 && stats4.contexts === contextsBefore, "反复 acquire/release 后 context 数增长：" + JSON.stringify(stats4));
    assert(stats4.active === 0 && stats4.queued === 0, "循环后 active/queued 应归零：" + JSON.stringify(stats4));
    Object.assign(evidence, { first: stats1, afterRelease: stats2, idle: stats3, after20: stats4, events: events.length });
  } finally {
    pool.dispose();
  }
  const stats5 = pool.stats();
  assert(stats5.contexts === 0 && stats5.active === 0 && stats5.queued === 0 && stats5.available === 0, "dispose 后 stats 应归零：" + JSON.stringify(stats5));
  evidence.disposed = stats5;
  return evidence;
}
function testPoolPriority() {
  const pool = createWebglPool({ maxContexts: 2, onChange: () => {} });
  const entry = webgl2Entries[0];
  const size = [320, 180];
  try {
    const low1 = pool.acquire({ entry, canvasSize: size, seed: 1, priority: PRIORITY.thumbnail });
    let evictedLease = null;
    const low2 = pool.acquire({
      entry, canvasSize: size, seed: 1, priority: PRIORITY.thumbnail,
      onEvicted: (l) => { evictedLease = l; },
    });
    assert(low1 && low2, "两个缩略图租约应成功");
    const high = pool.acquire({ entry, canvasSize: size, seed: 1, priority: PRIORITY.detail });
    assert(high, "高优先级 acquire 应通过抢占成功");
    const victim = [low1, low2].find((l) => l.evicted);
    assert(victim, "应有一个低优先级租约被抢占");
    assert(victim.state === "evicted", "被抢占租约 state 应为 evicted");
    assert(victim.render(0.5) === false, "被抢占租约 render 应为 no-op");
    assert(evictedLease === victim, "被抢占租约的 onEvicted 回调应收到它自己");
    pool.release(victim); // 已被抢占，release 应是 no-op
    const stats = pool.stats();
    assert(stats.contexts <= 2 && stats.active === 2, "抢占后状态异常：" + JSON.stringify(stats));
    pool.release(high);
    pool.release(low1);
    pool.release(low2);
    assert(pool.stats().active === 0, "释放后 active 应为 0");
    return { victim: victim.entryId, stats };
  } finally {
    pool.dispose();
  }
}
async function testPoolQueuePriority() {
  const pool = createWebglPool({ maxContexts: 1, onChange: () => {} });
  const entry = webgl2Entries[0];
  const size = [320, 180];
  try {
    // holder 优先级最高（0）：后续排队请求都不会抢占它，只能排队
    const holder = pool.acquire({ entry, canvasSize: size, seed: 1, priority: PRIORITY.detail });
    assert(holder, "holder acquire 失败");
    const granted = [];
    const r1 = pool.acquire({ entry, canvasSize: size, priority: 5, onGranted: (l) => granted.push({ name: "low", lease: l }) });
    const r2 = pool.acquire({ entry, canvasSize: size, priority: 2, onGranted: (l) => granted.push({ name: "high", lease: l }) });
    assert(r1 === null && r2 === null, "容量满时应排队返回 null");
    assert(pool.stats().queued === 2, "应有 2 个排队请求");
    pool.release(holder);
    assert(granted.length === 1 && granted[0].name === "high", "释放后应先派发优先级更高的请求：" + JSON.stringify(granted.map((g) => g.name)));
    pool.release(granted[0].lease);
    assert(granted.length === 2 && granted[1].name === "low", "再释放后应派发低优先级请求");
    pool.release(granted[1].lease);
    const stats = pool.stats();
    assert(stats.active === 0 && stats.queued === 0 && stats.contexts <= 1, "队列清空后状态异常：" + JSON.stringify(stats));
    return { order: granted.map((g) => g.name), stats };
  } finally {
    pool.dispose();
  }
}
async function testContextLoss() {
  const events = [];
  const pool = createWebglPool({ maxContexts: 2, onChange: (s, ev) => events.push(ev && ev.type) });
  const entry = webgl2Entries[0];
  const size = [320, 180];
  try {
    let lease = pool.acquire({ entry, canvasSize: size, priority: PRIORITY.detail });
    assert(lease, "acquire 失败");
    assert(pool.stats().contexts === 1, "应有 1 个 context");
    const gl = pool.debugContexts()[0];
    assert(gl && typeof gl.getExtension === "function", "debugContexts 应暴露 gl（调试钩子）");
    const ext = gl.getExtension("WEBGL_lose_context");
    if (!ext) {
      skip("上下文丢失恢复", "环境不支持 WEBGL_lose_context 扩展");
      return { skipped: true };
    }
    const lostBefore = pool.stats().lost;
    ext.loseContext();
    await sleep(220);
    const lostStats = pool.stats();
    assert(lostStats.lost > lostBefore, "上下文丢失后 stats.lost 应增长：" + JSON.stringify(lostStats));
    assert(lostStats.contexts === 0, "上下文丢失后 contexts 应归零：" + JSON.stringify(lostStats));
    assert(lease.lost === true, "租约应标记 lost");
    assert(lease.render(0.5) === false, "丢失租约 render 应为 no-op");
    assert(events.includes("contextlost"), "onChange 应收到 contextlost 事件：" + events.join(","));
    // 可重建
    let recovered = null;
    for (let round = 0; round < 3; round++) {
      const l = pool.acquire({ entry, canvasSize: size, priority: PRIORITY.detail });
      assert(l, "第 " + (round + 1) + " 次重建 acquire 失败：" + pool.lastError);
      const f = grabLeaseFrame(l, size, 1.0).snap;
      assert(f.opaque > 0, "重建后渲染为空");
      assert(pool.stats().contexts <= 2, "重建后 context 数超过上限：" + pool.stats().contexts);
      recovered = l;
      if (round < 2) {
        const g = pool.debugContexts()[0];
        g.getExtension("WEBGL_lose_context").loseContext();
        await sleep(200);
        assert(pool.stats().contexts === 0, "第 " + (round + 2) + " 次丢失后 contexts 应归零");
        assert(recovered.lost === true, "丢失后租约应标记 lost");
      }
    }
    pool.release(recovered);
    const finalStats = pool.stats();
    assert(finalStats.contexts <= 2 && finalStats.active === 0, "恢复后状态异常：" + JSON.stringify(finalStats));
    return { lostBefore, lostStats, finalStats, events: events.length };
  } finally {
    pool.dispose();
  }
}
function testCreateFailure() {
  const pool = createWebglPool({ maxContexts: 1, onChange: () => {} });
  const badEntry = {
    id: "fixture:bad-shader",
    name: "坏条目",
    category: "moves",
    duration: 1,
    loop: false,
    size: [64, 64],
    origin: [32, 32],
    tags: ["fixture"],
    referenceEffectId: "pixelfx:moves/bad",
    create() { throw new Error("模拟 shader 不支持"); },
  };
  try {
    const lease = pool.acquire({ entry: badEntry, canvasSize: [64, 64], priority: 0 });
    assert(lease === null, "条目 create 失败时 acquire 应返回 null 而不是崩溃");
    assert(String(pool.lastError).includes("模拟 shader 不支持"), "lastError 应包含可读原因：" + pool.lastError);
    const stats = pool.stats();
    assert(stats.active === 0, "创建失败后不应有 active 租约");
    // 池仍然可用
    const good = pool.acquire({ entry: webgl2Entries[0], canvasSize: [320, 180], priority: 0 });
    assert(good, "创建失败后池应仍可 acquire 正常条目：" + pool.lastError);
    const f = grabLeaseFrame(good, [320, 180], 0.5).snap;
    assert(f.opaque > 0, "失败恢复后的渲染为空");
    good.dispose();
    return { lastError: String(pool.lastError) };
  } finally {
    pool.dispose();
  }
}
function testResize() {
  const pool = createWebglPool({ maxContexts: 1 });
  const entry = webgl2Entries[0];
  try {
    const big = pool.acquire({ entry, canvasSize: [640, 360], priority: 0 });
    assert(big && big.canvas.width === 640 && big.canvas.height === 360, "首次 acquire 尺寸不符：" + (big && big.canvas.width));
    pool.release(big);
    const small = pool.acquire({ entry, canvasSize: [320, 180], priority: 0 });
    assert(small && small.canvas.width === 320 && small.canvas.height === 180, "resize 后尺寸不符：" + (small && small.canvas.width));
    const f = grabLeaseFrame(small, [320, 180], 0.6).snap;
    assert(f.opaque > 0, "resize 后渲染为空");
    pool.release(small);
    return { resized: [320, 180] };
  } finally {
    pool.dispose();
  }
}

/**
 * 假条目探针：验证 release/抢占/dispose 确实 dispose 了条目实例（契约 §3 的硬要求），且幂等。
 */
function testLeaseDisposeSemantics() {
  const pool = createWebglPool({ maxContexts: 1, onChange: () => {} });
  const stats = { created: 0, disposed: 0, rendered: 0 };
  const makeEntry = (id, priorityTag) => ({
    id,
    name: id,
    category: "moves",
    duration: 1,
    loop: false,
    size: [64, 64],
    origin: [32, 32],
    tags: ["fixture"],
    referenceEffectId: "pixelfx:moves/spy",
    create() {
      stats.created++;
      return {
        render() { stats.rendered++; },
        dispose() { stats.disposed++; },
      };
    },
  });
  try {
    // release 必须 dispose 条目实例
    const lease = pool.acquire({ entry: makeEntry("fixture:spy-a"), canvasSize: [64, 64], priority: 5 });
    assert(lease, "spy lease acquire 失败");
    lease.render(0.5);
    pool.release(lease);
    assert(stats.created === 1 && stats.disposed === 1, "release 应 dispose 条目实例：" + JSON.stringify(stats));
    assert(lease.render(0.6) === false, "released 租约 render 应为 no-op");
    pool.release(lease); // 幂等
    assert(stats.disposed === 1, "重复 release 不应重复 dispose：" + JSON.stringify(stats));
    // 抢占时也必须 dispose 被抢占实例
    const low = pool.acquire({ entry: makeEntry("fixture:spy-low"), canvasSize: [64, 64], priority: 5 });
    assert(low, "低优先级 spy lease 失败");
    const high = pool.acquire({ entry: makeEntry("fixture:spy-high"), canvasSize: [64, 64], priority: 0 });
    assert(high, "高优先级应抢占成功");
    assert(low.evicted === true, "低优先级租约应被抢占");
    assert(stats.disposed === 2, "抢占应 dispose 被抢占实例：" + JSON.stringify(stats));
    assert(stats.created === 3, "应创建 3 个实例：" + JSON.stringify(stats));
    // pool.dispose 释放剩余实例
    pool.dispose();
    assert(stats.disposed === 3, "pool.dispose 应 dispose 剩余租约实例：" + JSON.stringify(stats));
    assert(pool.stats().active === 0 && pool.stats().contexts === 0, "dispose 后池状态应清空");
    return { stats, final: pool.stats() };
  } finally {
    if (!pool.disposed) pool.dispose();
  }
}
 /**
 * 模拟画廊主 app 的真实用法：在 onChange 回调里同步重试 acquire（不传 onGranted）。
 * 验证：onChange 异步批量派发不会造成重入；无 onGranted 的失败请求不会进队列（不留无人认领的租约）。
 */
async function testHostRetryReentrancy() {
  const events = [];
  let pendingLease = null;
  let retryAttempts = 0;
  const pool = createWebglPool({
    maxContexts: 1,
    onChange: (stats, ev) => {
      events.push(ev && ev.type);
      if (!pendingLease) {
        retryAttempts++;
        const l = pool.acquire({ entry: webgl2Entries[0], canvasSize: [320, 180], priority: 5 });
        if (l) pendingLease = l;
      }
    },
  });
  try {
    const holder = pool.acquire({ entry: webgl2Entries[0], canvasSize: [320, 180], priority: 5 });
    assert(holder, "holder acquire 失败");
    // 容量满：无 onGranted 的请求返回 null，但不入队（避免无人认领的租约）
    const missed = pool.acquire({ entry: webgl2Entries[0], canvasSize: [320, 180], priority: 5 });
    assert(missed === null, "容量满时应返回 null");
    assert(pool.stats().queued === 0, "无 onGranted 的请求不应进队列：" + pool.stats().queued);
    // 释放 → onChange 异步通知 → 宿主同步重试一次即成功
    pool.release(holder);
    await sleep(30);
    assert(pendingLease, "释放后宿主重试应拿到租约");
    assert(retryAttempts === 1, "宿主重试次数应只有 1 次（无递归）：" + retryAttempts);
    const stats = pool.stats();
    assert(stats.active === 1 && stats.queued === 0 && stats.contexts <= 1, "重试后状态异常：" + JSON.stringify(stats));
    assert(events.includes("release") && events.includes("grant"), "应按序收到 release/grant 事件：" + events.join(","));
    pool.release(pendingLease);
    await sleep(30);
    const stats2 = pool.stats();
    assert(stats2.active === 0 && stats2.queued === 0, "全部释放后状态异常：" + JSON.stringify(stats2));
    return { retryAttempts, events: events.length, stats2 };
  } finally {
    pool.dispose();
  }
}

// ---------------- 舞台（截图证据） ----------------
function buildStage() {
  const host = document.getElementById("stage");
  host.innerHTML = "";
  const pool = createWebglPool({ maxContexts: 2 });
  const drawGl = (entry, t, thumb) => {
    const lease = pool.acquire({ entry, canvasSize: entry.size, seed: 1, priority: PRIORITY.detail });
    if (!lease) throw new Error(entry.id + " stage acquire 失败");
    const ctx = thumb.getContext("2d");
    lease.render(t);
    ctx.drawImage(lease.canvas, 0, 0, thumb.width, thumb.height);
    pool.release(lease);
  };
  const drawC2d = (entry, t, thumb) => {
    const native = newCanvas(entry.size[0], entry.size[1]);
    const p = createCanvas2dPlayer(entry, { canvas: native, seed: 1 });
    p.render(t);
    thumb.getContext("2d").drawImage(native, 0, 0, thumb.width, thumb.height);
    p.dispose();
  };
  for (const entry of [...canvas2dEntries, ...webgl2Entries]) {
    const sec = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = entry.id + " · " + entry.name + " · " + entry.style + " · " + entry.size[0] + "x" + entry.size[1] + " · " + entry.duration + "s · origin " + entry.origin.join(",");
    sec.appendChild(title);
    const row = document.createElement("div");
    row.className = "row";
    for (const f of [0.28, 0.55, 0.85]) {
      const t = f * entry.duration;
      const wrap = document.createElement("figure");
      const thumb = newCanvas(320, 180);
      if (entry.id.indexOf("webgl2:") === 0) drawGl(entry, t, thumb);
      else drawC2d(entry, t, thumb);
      const cap = document.createElement("figcaption");
      cap.textContent = "t=" + t.toFixed(2) + "s";
      wrap.appendChild(thumb);
      wrap.appendChild(cap);
      row.appendChild(wrap);
    }
    sec.appendChild(row);
    host.appendChild(sec);
  }
  pool.dispose();
}

// ---------------- 降级分支 ----------------
async function runDegrade() {
  const detect = detectWebgl2();
  check("降级：detectWebgl2().ok === false 且有可读 reason", () => {
    assert(detect.ok === false, "getContext 被禁时 detectWebgl2 应返回 ok=false");
    assert(typeof detect.reason === "string" && detect.reason.length > 0, "应提供可读 reason");
    return detect;
  });
  check("降级：createWebglPool 不抛异常，acquire 返回 null + 不可用状态", () => {
    const pool = createWebglPool({ maxContexts: 2 });
    assert(pool.available === false, "池应标记不可用");
    assert(typeof pool.unavailableReason === "string" && pool.unavailableReason.length > 0, "应暴露 unavailableReason");
    const lease = pool.acquire({ entry: webgl2Entries[0], canvasSize: [320, 180], priority: 0 });
    assert(lease === null, "WebGL2 不可用时 acquire 应返回 null");
    const stats = pool.stats();
    assert(stats.contexts === 0 && stats.active === 0 && stats.queued === 0 && stats.available === 0, "不可用池 stats 应全 0");
    pool.dispose();
    return { reason: pool.unavailableReason, stats };
  });
  check("降级：Canvas2D 条目仍能正常渲染", () => {
    const entry = canvas2dEntries[0];
    const canvas = newCanvas(entry.size[0], entry.size[1]);
    const player = createCanvas2dPlayer(entry, { canvas, seed: 1 });
    player.render(0.9);
    const snap = snapshot(canvas);
    player.dispose();
    assert(snap.opaque > 200, "WebGL2 不可用时 Canvas2D 渲染应不受影响：" + snap.opaque);
    return { opaque: snap.opaque };
  });
  // 降级页舞台：只展示 Canvas2D 两个条目
  const host = document.getElementById("stage");
  for (const entry of canvas2dEntries) {
    const sec = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = entry.id + " · " + entry.name + " · Canvas2D 降级仍可播放";
    sec.appendChild(title);
    const row = document.createElement("div");
    row.className = "row";
    for (const f of [0.28, 0.55, 0.85]) {
      const t = f * entry.duration;
      const native = newCanvas(entry.size[0], entry.size[1]);
      const p = createCanvas2dPlayer(entry, { canvas: native, seed: 1 });
      p.render(t);
      const thumb = newCanvas(320, 180);
      thumb.getContext("2d").drawImage(native, 0, 0, thumb.width, thumb.height);
      p.dispose();
      const wrap = document.createElement("figure");
      const cap = document.createElement("figcaption");
      cap.textContent = "t=" + t.toFixed(2) + "s";
      wrap.appendChild(thumb);
      wrap.appendChild(cap);
      row.appendChild(wrap);
    }
    sec.appendChild(row);
    host.appendChild(sec);
  }
}

// ---------------- 正常分支 ----------------
async function runNormal() {
  const detect = detectWebgl2();
  check("WebGL2 探测成功", () => {
    assert(detect.ok === true, "当前环境 WebGL2 不可用：" + detect.reason);
    return detect;
  });
  await sleep(200); // 等探针 context 的 webglcontextlost 事件落地
  const glCounter = window.__GL_STATS__ || { created: 0, live: 0, lost: 0 };
  const baseline = { ...glCounter };
  out.evidence.glBaseline = baseline;

  const visPool = createWebglPool({ maxContexts: 2 });
  out.evidence.visual = [];
  for (const entry of canvas2dEntries) {
    check("视觉契约（Canvas2D）" + entry.id, () => {
      const ev = testCanvas2dEntry(entry);
      out.evidence.visual.push(ev);
      return ev;
    });
  }
  for (const entry of webgl2Entries) {
    check("视觉契约（WebGL2）" + entry.id, () => {
      const ev = testWebgl2Entry(entry, visPool);
      out.evidence.visual.push(ev);
      return ev;
    });
  }

  // 性能
  for (const entry of canvas2dEntries) out.perf[entry.id] = perfCanvas2d(entry);
  for (const entry of webgl2Entries) out.perf[entry.id] = perfWebgl2(entry, visPool);
  visPool.dispose();

  // 等 visPool 的 contextlost 事件落地，得到干净的页面级 context 计数基线
  await sleep(300);
  const poolCounterBase = { ...(window.__GL_STATS__ || { created: 0, live: 0, lost: 0 }) };
  out.evidence.poolCounterBase = poolCounterBase;

  // 池化
  await checkAsync("池上限/排队/release/20 次复用不增长/dispose 归零", () => testPoolLimits(poolCounterBase));
  check("优先级抢占", () => testPoolPriority());
  await checkAsync("排队按优先级派发", () => testPoolQueuePriority());
  await checkAsync("webglcontextlost 不崩且可重建", () => testContextLoss());
  check("条目 create 失败不搞崩池", () => testCreateFailure());
  check("canvas 尺寸变化 resize 后重新 create", () => testResize());
  check("release/抢占/dispose 确实 dispose 条目实例且幂等", () => testLeaseDisposeSemantics());
  await checkAsync("宿主在 onChange 中同步重试 acquire 不重入/不产生无人认领租约", () => testHostRetryReentrancy());

  await sleep(400); // 等所有 dispose 触发的 webglcontextlost 事件落地
  const glCounterAfter = window.__GL_STATS__ || { created: 0, live: 0, lost: 0 };
  out.evidence.glAfterPools = { ...glCounterAfter };
  out.evidence.glCreatedDuringPools = glCounterAfter.created - baseline.created;
  out.evidence.glLive = glCounterAfter.live;
  check("全程并发 WebGL2 context 数不超过调试计数上限（含探针/重建冗余）", () => {
    const liveUsed = Math.max(0, glCounterAfter.live - baseline.live);
    assert(liveUsed <= 4 + 1, "同时存活的被测 context 数异常：" + liveUsed);
    return { baseline, after: glCounterAfter, liveUsed };
  });

  // 舞台（截图用）
  buildStage();
}

// ---------------- 入口 ----------------
(async () => {
  try {
    if (out.mode === "degrade") await runDegrade();
    else await runNormal();
  } catch (err) {
    out.errors.push("fatal: " + errText(err));
  } finally {
    finish();
  }
})();
`;

// ---- 浏览器 HTML / bundle ----
function toPosix(p) {
  return p.split(sep).join("/");
}
function relFromOut(p) {
  return toPosix(relative(OUT, p));
}
const GLOBAL_PRELUDE = String.raw`
window.__STYLE_MODE__ = "normal";
window.__GL_STATS__ = { created: 0, live: 0, lost: 0 };
(function () {
  const proto = HTMLCanvasElement.prototype;
  const orig = proto.getContext;
  const seen = new WeakSet();
  proto.getContext = function (type) {
    const ctx = orig.apply(this, arguments);
    if ((type === "webgl2" || type === "webgl") && ctx && !seen.has(this)) {
      seen.add(this);
      window.__GL_STATS__.created++;
      window.__GL_STATS__.live++;
      this.addEventListener("webglcontextlost", function () {
        window.__GL_STATS__.live = Math.max(0, window.__GL_STATS__.live - 1);
        window.__GL_STATS__.lost++;
      }, { once: true });
    }
    return ctx;
  };
})();
`;
const DEGRADE_PRELUDE = String.raw`
window.__STYLE_MODE__ = "degrade";
(function () {
  const proto = HTMLCanvasElement.prototype;
  const orig = proto.getContext;
  proto.getContext = function (type) {
    if (type === "webgl2" || type === "experimental-webgl2") return null;
    return orig.apply(this, arguments);
  };
})();
`;
function pageHtml(prelude, bundle) {
  const safeBundle = bundle.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>code-fx style fixtures · browser evidence</title>
<style>
  html, body { margin: 0; background: #0b0a10; color: #d8d3e6; font: 13px/1.45 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }
  header { padding: 12px 18px; border-bottom: 1px solid #2a2438; }
  header h1 { font-size: 16px; margin: 0 0 2px; }
  header p { margin: 0; color: #8d86a3; font-size: 12px; }
  #stage { padding: 14px 18px 30px; }
  #stage section { margin-bottom: 14px; }
  #stage h3 { font-size: 12.5px; margin: 0 0 6px; color: #ffc9a6; font-family: ui-monospace, Consolas, monospace; }
  #stage .row { display: flex; gap: 10px; flex-wrap: wrap; }
  #stage figure { margin: 0; background: #14121d; border: 1px solid #2a2438; border-radius: 8px; padding: 5px; }
  #stage canvas { display: block; width: 320px; height: 180px; image-rendering: auto; border-radius: 4px; background: #07060b; }
  #stage figcaption { text-align: center; color: #8d86a3; font-size: 11px; margin-top: 3px; }
  #result { display: none; }
</style>
</head>
<body>
<header>
  <h1>code-fx · 卡通/写实风格夹具 · 浏览器验证证据</h1>
  <p>esbuild 单文件 IIFE · file:// 离线运行 · 4 条目 × 3 关键时点（Canvas2D 直接渲染，WebGL2 经共享池租约 drawImage）</p>
</header>
<pre id="result">pending</pre>
<main id="stage"></main>
<script>${prelude}</script>
<script>${safeBundle}</script>
</body>
</html>
`;
}
function makeBrowserSource() {
  return BROWSER_SOURCE.replace("__STYLE_JS__", relFromOut(STYLE_JS))
    .replace("__CANVAS2D_CATALOG__", relFromOut(CANVAS2D_CATALOG))
    .replace("__WEBGL2_CATALOG__", relFromOut(WEBGL2_CATALOG));
}
async function buildBrowserPages() {
  const browserSourceFile = join(OUT, "browser-run.mjs");
  writeFileSync(browserSourceFile, makeBrowserSource());
  const result = await esbuild.build({
    entryPoints: [browserSourceFile],
    bundle: true,
    write: false,
    format: "iife",
    target: ["es2020"],
    minify: false,
    charset: "utf8",
    legalComments: "none",
    logLevel: "silent",
  });
  const bundle = result.outputFiles[0].text;
  writeFileSync(join(OUT, "browser-bundle.js"), bundle);
  const normalHtml = join(OUT, "test-normal.html");
  const degradeHtml = join(OUT, "test-degrade.html");
  writeFileSync(normalHtml, pageHtml(GLOBAL_PRELUDE, bundle));
  writeFileSync(degradeHtml, pageHtml(DEGRADE_PRELUDE, bundle));
  return { normalHtml, degradeHtml, bundleSize: bundle.length };
}

// ---- Chrome/CDP 驱动 ----
async function waitForFile(file, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (existsSync(file)) return;
    await sleep(100);
  }
  throw new Error("等待 " + (label || file) + " 超时");
}
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.pending = new Map();
    this.events = [];
    this.seq = 0;
    ws.addEventListener("message", (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) reject(new Error(JSON.stringify(m.error)));
        else resolve(m.result);
        return;
      }
      this.events.push(m);
    });
  }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Cdp(ws);
  }
  send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async waitEvent(method, sessionId, timeoutMs = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const idx = this.events.findIndex((e) => e.method === method && (!sessionId || e.sessionId === sessionId));
      if (idx >= 0) return this.events.splice(idx, 1)[0];
      await sleep(40);
    }
    return null;
  }
  exceptions(sessionId) {
    return this.events
      .filter((e) => e.method === "Runtime.exceptionThrown" && (!sessionId || e.sessionId === sessionId))
      .map((e) => {
        try {
          return JSON.stringify(e.params.exceptionDetails).slice(0, 500);
        } catch {
          return "exceptionThrown";
        }
      });
  }
  async eval(expression, sessionId) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error("页面内脚本异常：" + JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result ? r.result.value : undefined;
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}
async function launchChrome(chromePath, url) {
  rmSync(PROFILE, { recursive: true, force: true });
  mkdirSync(PROFILE, { recursive: true });
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    "--user-data-dir=" + PROFILE,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-extensions",
    "--disable-sync",
    "--hide-scrollbars",
    "--mute-audio",
    "--allow-file-access-from-files",
    "--window-size=1320,1040",
    url,
  ];
  const proc = spawn(chromePath, args, { stdio: "ignore" });
  const activePort = join(PROFILE, "DevToolsActivePort");
  try {
    await waitForFile(activePort, 20000, "Chrome DevToolsActivePort");
  } catch (err) {
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
    throw err;
  }
  const lines = readFileSync(activePort, "utf8").trim().split(/\r?\n/);
  const port = Number(lines[0]);
  const wsPath = lines[1] || "/devtools/browser";
  return { proc, port, wsUrl: "ws://127.0.0.1:" + port + wsPath };
}
async function openPage(cdp, url) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  await cdp.send("Page.enable", {}, sessionId);
  await cdp.send("Runtime.enable", {}, sessionId);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1320, height: 1040, deviceScaleFactor: 1, mobile: false }, sessionId);
  await cdp.send("Page.navigate", { url }, sessionId);
  const loaded = await cdp.waitEvent("Page.loadEventFired", sessionId, 20000);
  if (!loaded) throw new Error("页面加载超时：" + url);
  return { targetId, sessionId };
}
async function waitBrowserResult(cdp, sessionId, timeoutMs = 180000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const raw = await cdp.eval("window.__STYLE_TEST_RESULT__ ? JSON.stringify(window.__STYLE_TEST_RESULT__) : null", sessionId);
    if (raw) return JSON.parse(raw);
    await sleep(200);
  }
  const preview = await cdp
    .eval("document.getElementById('result') ? document.getElementById('result').textContent.slice(0, 2000) : 'no result node'", sessionId)
    .catch(() => "eval failed");
  throw new Error("浏览器测试超时。页面结果预览：" + preview);
}
async function captureScreenshot(cdp, sessionId, file) {
  const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }, sessionId);
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  return file;
}
async function runChromeSuite() {
  const chromePath = findChrome();
  if (!chromePath) {
    console.log("[style-test] SKIP 浏览器部分：未找到 Chrome（可设置 CHROME_PATH 或 --no-browser）");
    report.browser = { skipped: true, reason: "未找到 Chrome" };
    return { skipped: true };
  }
  report.environment.chrome = chromePath;
  const pages = await buildBrowserPages();
  const launched = await launchChrome(chromePath, "about:blank");
  const cdp = await Cdp.connect(launched.wsUrl);
  const result = { chrome: chromePath, pages: {}, screenshots: [], exceptions: [] };
  try {
    // 1) 正常页
    const normal = await openPage(cdp, pathToFileURL(pages.normalHtml).href);
    await sleep(400);
    const normalResult = await waitBrowserResult(cdp, normal.sessionId);
    await sleep(250);
    result.screenshots.push(await captureScreenshot(cdp, normal.sessionId, join(OUT, "normal.png")));
    result.pages.normal = normalResult;
    result.exceptions.push(...cdp.exceptions(normal.sessionId));
    await cdp.send("Target.closeTarget", { targetId: normal.targetId });

    // 2) 降级页
    const degrade = await openPage(cdp, pathToFileURL(pages.degradeHtml).href);
    await sleep(300);
    const degradeResult = await waitBrowserResult(cdp, degrade.sessionId);
    await sleep(250);
    result.screenshots.push(await captureScreenshot(cdp, degrade.sessionId, join(OUT, "degrade.png")));
    result.pages.degrade = degradeResult;
    result.exceptions.push(...cdp.exceptions(degrade.sessionId));
    await cdp.send("Target.closeTarget", { targetId: degrade.targetId });
    result.bundleSize = pages.bundleSize;
    report.browser = result;
    return result;
  } finally {
    cdp.close();
    try {
      launched.proc.kill();
    } catch {
      /* ignore */
    }
    if (process.platform === "win32") {
      try {
        spawn("taskkill", ["/pid", String(launched.proc.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        /* ignore */
      }
    }
    await sleep(400);
  }
}

// ===========================================================================
// 汇总
// ===========================================================================
if (!NO_BROWSER) {
  try {
    const result = await runChromeSuite();
    if (!result || result.skipped) {
      // 无 Chrome：跳过浏览器部分，仅保留 Node 结论
    } else {
      const allPages = [result.pages.normal, result.pages.degrade];
      for (const page of allPages) {
        if (!page) {
          report.node.checks.push({ name: "浏览器页面结果缺失", ok: false, error: "页面未返回结果" });
          report.node.fail++;
          continue;
        }
        check("浏览器[" + page.mode + "] 无脚本异常", () => {
          assert(page.errors.length === 0, "页面捕获异常：" + page.errors.join(" ; "));
        });
        check("浏览器[" + page.mode + "] 断言全部通过", () => {
          if (page.fail > 0) {
            const failed = page.checks.filter((c) => !c.ok).map((c) => c.name + " → " + c.error).join(" ; ");
            throw new Error(page.fail + " 项失败：" + failed);
          }
          return { pass: page.pass, fail: page.fail, skips: page.skips };
        });
      }
      check("浏览器无未捕获 CDP 异常", () => {
        assert(result.exceptions.length === 0, "CDP 捕获异常：" + result.exceptions.join(" ; "));
      });
      const p = result.pages.normal;
      if (p && p.perf) report.evidence.perf = p.perf;
      if (p && p.evidence) report.evidence.gl = p.evidence;
      report.evidence.screenshots = result.screenshots;
    }
  } catch (err) {
    report.node.checks.push({ name: "浏览器验证执行失败", ok: false, error: errorText(err) });
    report.node.fail++;
  }
} else {
  console.log("[style-test] --no-browser：跳过浏览器部分");
}

// 最终：Node 结论（浏览器失败已计入 node.checks）
const overallOk = report.node.fail === 0;
report.overall = { ok: overallOk, pass: report.node.pass, fail: report.node.fail };
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "evidence.json"), JSON.stringify(report, null, 1) + "\n");

console.log("");
console.log("code-fx style fixtures test");
for (const c of report.node.checks) {
  if (c.ok) console.log("  PASS  " + c.name + (c.detail != null ? "  " + JSON.stringify(c.detail).slice(0, 160) : ""));
  else console.log("  FAIL  " + c.name + "\n        " + String(c.error).replace(/\n/g, "\n        "));
}
if (report.evidence.gl) {
  const g = report.evidence.gl;
  console.log("");
  console.log("  WebGL2 pool evidence:");
  if (g.glBaseline) console.log("    contexts counter baseline: " + JSON.stringify(g.glBaseline));
  if (g.glAfterPools) console.log("    contexts counter after pools: " + JSON.stringify(g.glAfterPools));
  if (g.glCreatedDuringPools != null) console.log("    created during pool tests: " + g.glCreatedDuringPools);
}
if (report.evidence.perf) {
  console.log("");
  console.log("  perf (960x540, 40 frames):");
  for (const [id, p] of Object.entries(report.evidence.perf)) console.log("    " + id + "  avg=" + p.avgMs + "ms p90=" + p.p90Ms + "ms max=" + p.maxMs + "ms");
}
console.log("");
console.log("  evidence: " + join(OUT, "evidence.json"));
if (report.evidence.screenshots) for (const s of report.evidence.screenshots) console.log("  screenshot: " + s);
console.log("");
if (overallOk) console.log("[style-test] OK (" + report.node.pass + " checks passed)");
else console.log("[style-test] FAILED (" + report.node.fail + " failed / " + report.node.pass + " passed)");
process.exitCode = overallOk ? 0 : 1;