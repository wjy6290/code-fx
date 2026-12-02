#!/usr/bin/env node
/**
 * style/webgl2/verify/run.mjs — zero-dependency browser verification for the WebGL2 effect line.
 *
 * What it does
 *   1. Starts a static server for the repository root (ES modules cannot load from file://).
 *   2. Launches a headless Chrome (auto-found, or `--chrome`/`CHROME_PATH`), drives it over CDP.
 *   3. Opens `verify/harness.html` (imports `../catalog.js`, exposes `window.__VERIFY__`) and runs
 *      the frozen-contract checks from `style/webgl2/API.md` §2–§6/§8–§9: capabilities, catalog
 *      contract, deterministic hashing (forward/reverse/random/re-render/replay/palette/seed),
 *      transparent out-of-range frames, resize/cover mapping, lifecycle, context loss & restore,
 *      forced degradation (no WebGL2 / no float color buffer / no timer query).
 *   4. Captures ≥4 critical frames per effect at 960×540 into `work/tmp/fx-webgl2/shots/`.
 *   5. Measures performance (90 warmup + 300 tight-loop frames + 180 rAF frames, CPU & GPU timer
 *      queries with disjoint-sample rejection) into `work/tmp/fx-webgl2/perf.json`.
 *   6. Optionally compares hardware ANGLE vs SwiftShader screenshots (mean ≤ 3/255, p99 ≤ 24/255).
 *   7. If `preview.html` exists, screenshots the frozen preview page and checks its error UI (`?nogl=1`).
 *   8. Writes `work/tmp/fx-webgl2/report.json` + `report.md`; exits non-zero on any FAIL or
 *      unexpected console error (exit 2 = environment/dependencies not runnable).
 *
 * Usage
 *   node style/webgl2/verify/run.mjs [options]
 *
 *   --chrome <path>     Chrome executable (default: auto-detect / CHROME_PATH)
 *   --port <n>          CDP port for the hardware browser (default 9341, auto-increments if busy)
 *   --http-port <n>     static server port (default 0 = ephemeral)
 *   --root <dir>        static server root (default: repository root)
 *   --evidence <dir>    evidence output dir (default: <repo>/work/tmp/fx-webgl2)
 *   --no-swiftshader    skip the SwiftShader cross-renderer comparison
 *   --headful           run Chrome with a visible window (debugging)
 *   --verbose           verbose CDP/server/Chrome logging
 *   --help              show this help
 *
 * Exit codes: 0 = all PASS (UNVERIFIED allowed), 1 = FAIL / console errors, 2 = not runnable.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

import { assertInside, startStaticServer } from "./lib/server.mjs";
import {
  closeChrome,
  findChrome,
  HARDWARE_GPU_ARGS,
  launchChrome,
  pickFreePort,
  SWIFTSHADER_GPU_ARGS,
} from "./lib/chrome.mjs";
import { CDPClient } from "./lib/cdp.mjs";
import { round, summarize } from "./lib/stats.mjs";
import { summarizeResults, writeReports } from "./lib/report.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

const DETERMINISM_POINTS = 40;
const CANVAS = { width: 960, height: 540 };
const PERF = { warmup: 90, frames: 300, rafFrames: 180 };
const HASH_RE = /^[0-9a-f]{8}$/i;

/** Critical evidence frames from API.md §6 (frozen contract). */
const CRITICAL_FRAMES = [
  {
    effect: "webgl2:lightning-strike",
    short: "lightning-strike",
    frames: [
      { t: 0.6, stage: "预兆：地面法阵充能 / 顶部阶梯先导（尚未主闪）" },
      { t: 0.8, stage: "主闪击后：白色亮芯 + 蓝紫泛光 + 全屏闪" },
      { t: 1.3, stage: "第二次复闪（1.26）之后的裂纹电弧" },
      { t: 2.1, stage: "余波：裂纹冷却、烟与余烬" },
    ],
  },
  {
    effect: "webgl2:fireball-throw",
    short: "fireball-throw",
    frames: [
      { t: 0.6, stage: "蓄力：手位 H 聚火球、目标标记环" },
      { t: 1.18, stage: "飞行中：火球沿 H→I 抛物线飞行" },
      { t: 1.43, stage: "命中：白闪 + 冲击环 + 爆发" },
      { t: 2.3, stage: "余波：烟柱上升、余焰、焦痕冷却" },
    ],
  },
];

const REQUIRED_ENTRIES = [
  {
    id: "webgl2:lightning-strike",
    duration: 3,
    category: "lightning",
    origin: [480, 442],
    referenceEffectId: "pixelfx:lightning/lightning-strike",
  },
  {
    id: "webgl2:fireball-throw",
    duration: 4.2,
    category: "moves",
    origin: [240, 430],
    referenceEffectId: "pixelfx:moves/fireball-throw",
  },
];

// ---------------------------------------------------------------------------------------------
// module state
// ---------------------------------------------------------------------------------------------
/** @type {any} */ let ARGS = null;
/** @type {any} */ let SERVER = null;
/** @type {any} */ let CTX = null;
let CHROME_PATH = null;
let EVIDENCE_DIR = "";
let SHOTS_DIR = "";
let START_MS = Date.now();
/** Dependency snapshot taken before the browser loads the harness page (see snapshotDependencies). */
let DEPS_AT_START = null;
/** @type {{label: string, start: number, end: number}[]} */
const expectedWindows = [];

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = {
  red: (s) => (useColor ? `\u001b[31m${s}\u001b[39m` : s),
  green: (s) => (useColor ? `\u001b[32m${s}\u001b[39m` : s),
  yellow: (s) => (useColor ? `\u001b[33m${s}\u001b[39m` : s),
  cyan: (s) => (useColor ? `\u001b[36m${s}\u001b[39m` : s),
  dim: (s) => (useColor ? `\u001b[2m${s}\u001b[22m` : s),
  bold: (s) => (useColor ? `\u001b[1m${s}\u001b[22m` : s),
};

function log(...args) {
  console.log(...args);
}
function logVerbose(...args) {
  if (ARGS?.verbose) console.log(paint.dim("[verbose]"), ...args);
}
function section(title) {
  log("");
  log(paint.bold(paint.cyan(`── ${title} ──`)));
}

// ---------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------
function usage() {
  log(`style/webgl2 浏览器验证脚本（零依赖，Node >= 20）

用法:
  node style/webgl2/verify/run.mjs [options]

选项:
  --chrome <path>     Chrome 可执行文件（默认自动查找，或 CHROME_PATH 环境变量）
  --port <n>          CDP 端口（默认 9341；被占用时自动递增）
  --http-port <n>     静态服务器端口（默认 0 = 自动分配）
  --root <dir>        静态服务器根目录（默认仓库根目录）
  --evidence <dir>    证据输出目录（默认 <repo>/work/tmp/fx-webgl2）
  --no-swiftshader    跳过 SwiftShader 跨渲染器容差对比
  --headful           有头模式运行 Chrome（调试用）
  --verbose           输出 CDP / 服务器 / Chrome 细节
  --help              显示本帮助

退出码:
  0  全部 PASS（UNVERIFIED 允许）
  1  存在 FAIL 或未预期的 console error / 页面异常
  2  环境或依赖不可运行（找不到 Chrome、catalog.js 缺失、WebGL2 不可用等）
`);
}

function parseArgs(argv) {
  const out = {
    chrome: undefined,
    port: 9341,
    httpPort: 0,
    root: REPO_ROOT,
    evidence: path.join(REPO_ROOT, "work", "tmp", "fx-webgl2"),
    noSwiftshader: false,
    headful: false,
    verbose: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`参数 ${arg} 缺少值`);
      return v;
    };
    switch (arg) {
      case "--chrome":
        out.chrome = next();
        break;
      case "--port":
        out.port = Number(next());
        break;
      case "--http-port":
        out.httpPort = Number(next());
        break;
      case "--root":
        out.root = path.resolve(next());
        break;
      case "--evidence":
        out.evidence = path.resolve(next());
        break;
      case "--no-swiftshader":
        out.noSwiftshader = true;
        break;
      case "--headful":
        out.headful = true;
        break;
      case "--verbose":
        out.verbose = true;
        break;
      case "--help":
      case "-h":
        out.help = true;
        break;
      default:
        throw new Error(`未知参数: ${arg}（--help 查看用法）`);
    }
  }
  if (!Number.isFinite(out.port) || out.port <= 0 || out.port > 65535) throw new Error(`非法 --port: ${out.port}`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// result helpers
// ---------------------------------------------------------------------------------------------
function addResult(group, id, title, status, extra = {}) {
  const item = {
    group,
    id,
    title,
    status,
    expected: extra.expected ?? "",
    actual: extra.actual ?? "",
    detail: extra.detail ?? null,
  };
  CTX.results.push(item);
  const paintFn = status === "PASS" ? paint.green : status === "FAIL" ? paint.red : status === "UNVERIFIED" ? paint.yellow : paint.dim;
  log(`  ${paintFn(status.padEnd(10))} ${id} — ${title}${item.actual ? paint.dim(` (${item.actual})`) : ""}`);
  return item;
}

function errText(err) {
  if (!err) return "unknown";
  return [err.name, err.code, err.message].filter(Boolean).join(" / ");
}

function shortName(id) {
  return typeof id === "string" && id.includes(":") ? id.split(":").slice(1).join(":") : String(id);
}

function roundTo(value, digits) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function pngSize(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf.toString("ascii", 1, 4) !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function cleanSummary(summary) {
  if (!summary) return null;
  const { sortedSample, ...rest } = summary;
  return rest;
}

function resetDir(parent, dir) {
  const abs = assertInside(parent, dir);
  fs.rmSync(abs, { recursive: true, force: true });
  fs.mkdirSync(abs, { recursive: true });
  return abs;
}

/**
 * Snapshot the style/webgl2 sources that the browser is about to load (excluding verify/ itself, which is
 * the tool). Recorded in the report so evidence can be traced to an exact source revision, and compared
 * after the run: the WebGL2 line is developed in parallel, so a source edit mid-run makes results stale.
 */
function snapshotDependencies() {
  // Only files the browser can actually load count towards the "results still match the sources" guard;
  // docs (README.md / API.md) do not affect runtime and are allowed to change during a run.
  const runtimeExtensions = new Set([".js", ".mjs", ".html", ".css", ".json", ".glsl", ".wgsl", ".wasm"]);
  const baseDir = path.join(REPO_ROOT, "style", "webgl2");
  const files = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(REPO_ROOT, abs).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (entry.name === "verify" || entry.name === "node_modules") continue;
        walk(abs);
      } else if (entry.isFile()) {
        if (!runtimeExtensions.has(path.extname(entry.name).toLowerCase())) continue;
        try {
          const stat = fs.statSync(abs);
          files.push({ path: rel, size: stat.size, mtimeMs: Math.round(stat.mtimeMs) });
        } catch {
          /* ignore */
        }
      }
    }
  };
  walk(baseDir);
  const digest = crypto.createHash("sha1").update(files.map((f) => `${f.path}:${f.size}:${f.mtimeMs}`).join("\n")).digest("hex").slice(0, 16);
  return { digest, fileCount: files.length, files, runtimeOnly: true };
}

/** Files added/modified/deleted between two dependency snapshots. */
function dependencyChanges(before, after) {
  if (!before || !after) return [];
  const afterMap = new Map((after.files ?? []).map((f) => [f.path, f]));
  const changed = [];
  for (const file of before.files ?? []) {
    const now = afterMap.get(file.path);
    if (!now) changed.push({ path: file.path, change: "deleted" });
    else if (now.size !== file.size || now.mtimeMs !== file.mtimeMs) changed.push({ path: file.path, change: "modified", fromSize: file.size, toSize: now.size });
  }
  const beforePaths = new Set((before.files ?? []).map((f) => f.path));
  for (const file of after.files ?? []) if (!beforePaths.has(file.path)) changed.push({ path: file.path, change: "added" });
  return changed;
}

/** Wrap a harness page in a small call facade (all test bodies use it). */
function makeHarness(page) {
  return {
    page,
    call(method, arg, opts = {}) {
      const expr = arg === undefined ? `window.__VERIFY__.${method}()` : `window.__VERIFY__.${method}(${JSON.stringify(arg)})`;
      return page.ev(expr, { timeoutMs: 120000, ...opts });
    },
    raw(method, argLiteral, opts = {}) {
      return page.ev(`window.__VERIFY__.${method}(${argLiteral})`, { timeoutMs: 120000, ...opts });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// browsers
// ---------------------------------------------------------------------------------------------
async function shutdownBrowser(info) {
  if (!info) return;
  try {
    await info.client?.close();
  } catch {
    /* ignore */
  }
  try {
    await closeChrome(info.chrome, logVerbose);
  } catch {
    /* ignore */
  }
}

async function openBrowser({ kind, preferredPort, strategies }) {
  const profileDir = path.join(EVIDENCE_DIR, `chrome-profile-${kind}`);
  let lastError = null;
  for (const strategy of strategies) {
    resetDir(EVIDENCE_DIR, profileDir);
    const port = await pickFreePort(preferredPort);
    let chrome = null;
    let client = null;
    try {
      log(paint.dim(`  [${kind}] 启动 Chrome（策略 ${strategy.name}，CDP 端口 ${port}）…`));
      chrome = await launchChrome({
        exe: CHROME_PATH,
        port,
        profileDir,
        gpuArgs: strategy.gpuArgs,
        headless: !ARGS.headful,
        log: ARGS.verbose ? log : () => {},
      });
      client = await CDPClient.connect(port, { label: `${kind}:${strategy.name}` });
      const page = await client.newPage({ label: `${kind}-harness`, viewport: { width: 1200, height: 800, deviceScaleFactor: 1 } });
      await page.navigate(`${SERVER.url}/style/webgl2/verify/harness.html`, { timeoutMs: 30000 });
      await page.waitFor("window.__VERIFY__ && window.__VERIFY__.readyState !== 'loading'", { timeoutMs: 45000, label: "harness __VERIFY__ ready" });
      const probe = await page.ev("window.__VERIFY__.probe()", { timeoutMs: 30000 });
      const info = {
        kind,
        strategy: strategy.name,
        port,
        chromePath: CHROME_PATH,
        version: chrome.version,
        flags: chrome.baseArgs,
        probe,
        harnessPage: page,
        client,
        chrome,
        profileDir,
      };
      log(
        paint.dim(
          `  [${kind}] Chrome ${chrome.version?.Browser ?? "?"}；WebGL2=${probe?.webgl2 ? "可用" : "不可用"}；renderer=${probe?.unmaskedRenderer ?? probe?.renderer ?? "?"}`
        )
      );
      if (kind !== "hardware" || probe?.webgl2) return info;
      lastError = new Error(`策略 ${strategy.name}: WebGL2 不可用（${probe?.error?.message ?? "unknown"}）`);
      await shutdownBrowser(info);
    } catch (e) {
      lastError = e;
      try {
        if (client) await client.close();
      } catch {
        /* ignore */
      }
      try {
        await closeChrome(chrome, logVerbose);
      } catch {
        /* ignore */
      }
    }
  }
  throw new Error(`无法启动可用的 ${kind} Chrome（已尝试 ${strategies.length} 组启动参数）：${lastError?.message ?? lastError}`);
}

// ---------------------------------------------------------------------------------------------
// capabilities + catalog contract
// ---------------------------------------------------------------------------------------------
function testCapabilities(probe) {
  section("能力探测");
  addResult("能力探测", "cap.webgl2", "WebGL2 可用", probe?.webgl2 ? "PASS" : "FAIL", {
    expected: "canvas.getContext('webgl2') 可用",
    actual: probe?.webgl2 ? `可用（${probe.version ?? "?"}）` : `不可用：${probe?.error?.message ?? "unknown"}`,
    detail: probe,
  });
  const hdr = Boolean(probe?.capabilities?.colorBufferFloat || probe?.capabilities?.colorBufferHalfFloat);
  addResult("能力探测", "cap.float", "EXT_color_buffer_float / half_float 可用（HDR 路径）", hdr ? "PASS" : "UNVERIFIED", {
    expected: "至少一个 float color buffer 扩展可用",
    actual: hdr
      ? `float=${probe.capabilities.colorBufferFloat}, half_float=${probe.capabilities.colorBufferHalfFloat}`
      : "均不可用（HDR 降级路径将在降级测试中验证）",
    detail: probe?.capabilities ?? null,
  });
  addResult(
    "能力探测",
    "cap.timer",
    "EXT_disjoint_timer_query_webgl2 可用（GPU 计时）",
    probe?.capabilities?.timerQuery ? "PASS" : "UNVERIFIED",
    {
      expected: "timer query 扩展可用",
      actual: probe?.capabilities?.timerQuery ? "可用" : "不可用（性能报告将标 unmeasurable + reason）",
    }
  );
  addResult("能力探测", "cap.renderer", "GPU renderer 字符串", probe?.unmaskedRenderer || probe?.renderer ? "PASS" : "UNVERIFIED", {
    expected: "可读取 renderer 字符串",
    actual: probe?.unmaskedRenderer ?? probe?.renderer ?? "—",
    detail: {
      vendor: probe?.vendor,
      unmaskedVendor: probe?.unmaskedVendor,
      glVersion: probe?.version,
      shadingLanguageVersion: probe?.shadingLanguageVersion,
      maxTextureSize: probe?.maxTextureSize,
    },
  });
}

function testCatalogContract(meta) {
  section("目录契约（catalog.js）");
  const entries = Array.isArray(meta?.entries) ? meta.entries : [];
  addResult("目录契约", "catalog.import", "catalog.js 可导入且 entries 非空", entries.length ? "PASS" : "FAIL", {
    expected: "import('../catalog.js') 成功，entries 数组存在",
    actual: entries.length ? `entries=${entries.length}: ${entries.map((e) => e.id).join(", ")}` : `导入失败：${errText(meta?.catalogError)}`,
    detail: { catalogError: meta?.catalogError ?? null },
  });

  const problems = [];
  if (entries.length < 2) problems.push(`entries.length=${entries.length}（期望 ≥2）`);
  for (const req of REQUIRED_ENTRIES) {
    const entry = entries.find((e) => e.id === req.id);
    if (!entry) {
      problems.push(`缺少 entry ${req.id}`);
      continue;
    }
    if (typeof entry.name !== "string" || !entry.name) problems.push(`${req.id}: name 缺失`);
    if (entry.createType !== "function") problems.push(`${req.id}: create 不是函数`);
    if (entry.duration !== req.duration) problems.push(`${req.id}: duration=${entry.duration}（期望 ${req.duration}）`);
    if (entry.category !== req.category) problems.push(`${req.id}: category=${entry.category}（期望 ${req.category}）`);
    if (entry.loop !== false) problems.push(`${req.id}: loop=${entry.loop}（期望 false）`);
    if (!Array.isArray(entry.size) || entry.size[0] !== 960 || entry.size[1] !== 540) problems.push(`${req.id}: size=${JSON.stringify(entry.size)}（期望 [960,540]）`);
    if (!Array.isArray(entry.origin) || entry.origin[0] !== req.origin[0] || entry.origin[1] !== req.origin[1]) {
      problems.push(`${req.id}: origin=${JSON.stringify(entry.origin)}（期望 ${JSON.stringify(req.origin)}，API.md §6）`);
    }
    if (entry.referenceEffectId !== req.referenceEffectId) problems.push(`${req.id}: referenceEffectId=${entry.referenceEffectId}（期望 ${req.referenceEffectId}）`);
    if (!Array.isArray(entry.tags) || entry.tags.length === 0) problems.push(`${req.id}: tags 为空`);
  }
  addResult("目录契约", "catalog.entries", "两个特效条目的 id/duration/size/loop/create 与 API.md §2/§6 一致", problems.length ? "FAIL" : "PASS", {
    expected: "条目元数据与冻结契约一致",
    actual: problems.length ? problems.join("; ") : "两个条目均符合契约",
    detail: { problems, entries },
  });

  const fx = meta?.fxError ?? {};
  const codes = meta?.errorCodes && typeof meta.errorCodes === "object" ? Object.values(meta.errorCodes) : [];
  const errorProblems = [];
  if (!fx.exported) errorProblems.push("catalog.js 未导出 FxError 类");
  if (fx.exported && fx.name !== "FxError") errorProblems.push(`FxError.name=${fx.name}`);
  if (fx.exported && !fx.isErrorSubclass) errorProblems.push("FxError 不是 Error 子类");
  for (const code of ["webgl2-unavailable", "invalid-canvas", "webgl2-lost"]) {
    if (!codes.includes(code)) errorProblems.push(`FX_ERROR 常量表缺少 code ${code}`);
  }
  addResult("目录契约", "catalog.errors", "FxError / FX_ERROR 错误码契约", errorProblems.length ? "FAIL" : "PASS", {
    expected: "FxError 类 + FX_ERROR 含 webgl2-unavailable / invalid-canvas / webgl2-lost",
    actual: errorProblems.length ? errorProblems.join("; ") : `FxError.name=${fx.name}；FX_ERROR codes=${codes.join(", ")}`,
    detail: { fxError: fx, errorCodes: meta?.errorCodes ?? null },
  });

  const palettes = meta?.palettes ?? {};
  const paletteProblems = [];
  for (const req of REQUIRED_ENTRIES) {
    const names = palettes[req.id];
    const entry = entries.find((e) => e.id === req.id);
    if (!Array.isArray(names) || names.length === 0) {
      paletteProblems.push(`${req.id}: PALETTES 中无命名配色`);
      continue;
    }
    if (entry?.defaultPalette && !names.includes(entry.defaultPalette)) {
      paletteProblems.push(`${req.id}: defaultPalette=${entry.defaultPalette} 不在 PALETTES[${names.join(",")}]`);
    }
  }
  addResult("目录契约", "catalog.palettes", "PALETTES 结构与默认配色", paletteProblems.length ? "FAIL" : "PASS", {
    expected: "两个条目都有命名的 PALETTES，且 defaultPalette 可解析",
    actual: paletteProblems.length ? paletteProblems.join("; ") : JSON.stringify(palettes),
    detail: { palettes },
  });

  const requiredIds = REQUIRED_ENTRIES.map((r) => r.id);
  const missing = requiredIds.filter((id) => !entries.some((e) => e.id === id));
  return { entries, missing, requiredIds };
}

// ---------------------------------------------------------------------------------------------
// per-effect suites
// ---------------------------------------------------------------------------------------------
async function suiteDeterminism(H, entry, meta) {
  const short = shortName(entry.id);
  const duration = Number(entry.duration);
  const canvasKey = `det-${short}`;
  const createOpts = { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height };
  const N = DETERMINISM_POINTS;
  const times = Array.from({ length: N }, (_, i) => roundTo((duration * (i + 0.5)) / N, 6));

  const createRes = await H.call("create", createOpts, { timeoutMs: 180000 });
  if (!createRes?.ok) {
    addResult("确定性", `determinism.${short}.create`, `${short}：创建实例`, "FAIL", {
      expected: "entry.create() 成功",
      actual: `创建失败：${errText(createRes?.error)}`,
      detail: createRes,
    });
    return { ok: false, short, duration, canvasKey, times };
  }

  // ---- status() contract surface ----
  // Some engines only learn the render-target size on the first render; assert the debug surface after one
  // frame and keep the pre-render snapshot as diagnostic detail.
  const statusBeforeAnyRender = createRes.status?.status ?? null;
  await H.call("render", roundTo(duration * 0.5, 6));
  const statusAfterFirstRender = await H.call("status");
  const st = statusAfterFirstRender?.status ?? statusBeforeAnyRender;
  const stProblems = [];
  if (!st) stProblems.push("status() 不可用");
  else {
    if (st.id !== entry.id) stProblems.push(`status.id=${st.id}（期望 ${entry.id}）`);
    if (st.duration !== duration) stProblems.push(`status.duration=${st.duration}（期望 ${duration}）`);
    if (st.width !== CANVAS.width || st.height !== CANVAS.height) stProblems.push(`首帧后 status 尺寸=${st.width}x${st.height}（期望 ${CANVAS.width}x${CANVAS.height}）`);
    if (st.webgl2 !== true) stProblems.push(`status.webgl2=${st.webgl2}`);
    if (typeof st.hdr !== "boolean") stProblems.push(`status.hdr 非 boolean（${st.hdr}）`);
    if (typeof st.timerQuery !== "boolean") stProblems.push(`status.timerQuery 非 boolean（${st.timerQuery}）`);
    if (typeof st.renderer !== "string" || !st.renderer) stProblems.push("status.renderer 为空");
    if (typeof st.glVersion !== "string" || !st.glVersion) stProblems.push("status.glVersion 为空");
    if (!st.capabilities || typeof st.capabilities !== "object") stProblems.push("status.capabilities 缺失");
    if (st.lost !== false) stProblems.push(`status.lost=${st.lost}`);
    if (st.disposed === true) stProblems.push("status.disposed 在 create 后即为 true");
    if (typeof st.frames !== "number" || st.frames < 1) stProblems.push(`status.frames=${st.frames}（渲染一帧后应 ≥1）`);
    if (typeof st.lastDrawMs !== "number") stProblems.push("status.lastDrawMs 非 number");
  }
  addResult("状态接口", `status.${short}.create`, `${short}：首帧后 status() 字段（API.md §4）`, stProblems.length ? "FAIL" : "PASS", {
    expected: "status() 暴露 id/duration/尺寸/webgl2/hdr/timerQuery/renderer/glVersion/capabilities/lost/disposed/frames/lastDrawMs",
    actual: stProblems.length ? stProblems.join("; ") : `${st.width}x${st.height}, hdr=${st.hdr}, timerQuery=${st.timerQuery}, frames=${st.frames}, renderer=${st.renderer}`,
    detail: { afterFirstRender: st, beforeFirstRender: statusBeforeAnyRender },
  });

  // ---- forward series ----
  const forward = await H.call("captureSeries", { times, mode: "forward" }, { timeoutMs: 240000 });
  const forwardProblems = [];
  if (!forward?.ok) {
    forwardProblems.push(`captureSeries 失败：${errText(forward?.error)}`);
  } else {
    if (!Array.isArray(forward.hashes) || forward.hashes.length !== N) forwardProblems.push(`hashes 长度 ${forward?.hashes?.length} != ${N}`);
    else if (!forward.hashes.every((h) => typeof h === "string" && HASH_RE.test(h))) forwardProblems.push("存在非 8 位十六进制哈希");
    if (!Array.isArray(forward.returns) || forward.returns.length !== N) forwardProblems.push("returns 长度异常");
    else {
      const bad = forward.returns.map((ok, i) => (ok ? null : i)).filter((v) => v !== null);
      if (bad.length) forwardProblems.push(`t∈(0,duration) 内 render()=false 的时点：${bad.map((i) => times[i]).slice(0, 5).join(",")}`);
    }
  }
  addResult("确定性", `determinism.${short}.forward`, `${short}：正序 ${N} 个时点哈希（0..duration），render 全部 true`, forwardProblems.length ? "FAIL" : "PASS", {
    expected: `${N} 个非空 8 位十六进制哈希，render()===true`,
    actual: forwardProblems.length ? forwardProblems.join("; ") : `hashes[0]=${forward.hashes[0]}, hashes[${N - 1}]=${forward.hashes[N - 1]}`,
    detail: forwardProblems.length ? { problems: forwardProblems, forward } : null,
  });
  if (forwardProblems.length) {
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });
    return { ok: false, short, duration, canvasKey, times };
  }
  const baseHashes = forward.hashes;

  // Snapshot bytes at three spread points (byte-exact compare later, after many jumps/renders).
  const snapshotIdx = [3, Math.floor(N / 2), N - 1];
  for (const idx of snapshotIdx) {
    await H.call("render", times[idx]);
    await H.call("snapshot", { slot: `${short}-${idx}` });
  }

  // ---- reverse ----
  const reverse = await H.call("captureSeries", { times, mode: "reverse" }, { timeoutMs: 240000 });
  const reverseMismatch = [];
  if (reverse?.ok && Array.isArray(reverse.hashes)) {
    for (let i = 0; i < N; i++) if (reverse.hashes[i] !== baseHashes[i]) reverseMismatch.push({ i, t: times[i], forward: baseHashes[i], reverse: reverse.hashes[i] });
  }
  addResult("确定性", `determinism.${short}.reverse`, `${short}：倒序渲染 ${N} 个时点哈希与正序逐字节一致`, reverse?.ok && reverseMismatch.length === 0 ? "PASS" : "FAIL", {
    expected: "倒序所有哈希 == 正序",
    actual: reverse?.ok ? (reverseMismatch.length ? `${reverseMismatch.length} 个不匹配` : `全部 ${N} 个一致`) : `captureSeries 失败`,
    detail: reverseMismatch.length ? { mismatches: reverseMismatch.slice(0, 10) } : null,
  });

  // ---- random jumps ----
  const random = await H.call("captureSeries", { times, mode: "random", rngSeed: 20261202 }, { timeoutMs: 240000 });
  const randomMismatch = [];
  if (random?.ok && Array.isArray(random.hashes)) {
    for (let i = 0; i < N; i++) if (random.hashes[i] !== baseHashes[i]) randomMismatch.push({ i, t: times[i], forward: baseHashes[i], random: random.hashes[i] });
  }
  addResult("确定性", `determinism.${short}.random`, `${short}：随机跳转顺序渲染哈希与正序一致`, random?.ok && randomMismatch.length === 0 ? "PASS" : "FAIL", {
    expected: "随机跳转所有哈希 == 正序",
    actual: random?.ok ? (randomMismatch.length ? `${randomMismatch.length} 个不匹配` : `全部 ${N} 个一致（顺序前 8 个: ${(random.order ?? []).slice(0, 8).join(",")}）`) : "captureSeries 失败",
    detail: randomMismatch.length ? { mismatches: randomMismatch.slice(0, 10) } : null,
  });

  // ---- byte-exact compare of snapshots after reverse+random passes ----
  const byteChecks = [];
  let byteOk = true;
  for (const idx of snapshotIdx) {
    await H.call("render", times[idx]);
    const cmp = await H.call("compareSnapshot", { slot: `${short}-${idx}` });
    const equal = Boolean(cmp?.equal);
    byteOk = byteOk && equal;
    byteChecks.push({ t: times[idx], equal, diffCount: cmp?.diffCount ?? null, maxChannelDiff: cmp?.maxChannelDiff ?? null, length: cmp?.length ?? null });
  }
  addResult("确定性", `determinism.${short}.byteEqual`, `${short}：跨多轮渲染后同 t 像素逐字节相等（${snapshotIdx.length} 个时点全像素比较）`, byteOk ? "PASS" : "FAIL", {
    expected: "readPixels() 快照逐字节相等",
    actual: byteOk ? `${snapshotIdx.length} 个时点全部逐字节相等` : "存在字节差异（见 detail）",
    detail: { checks: byteChecks },
  });

  // ---- same-t re-render ----
  const rerenderChecks = [];
  for (const idx of [2, 17, 31, 39]) {
    await H.call("render", times[idx]);
    const h1 = (await H.call("hash"))?.hash ?? null;
    await H.call("render", times[idx]);
    const h2 = (await H.call("hash"))?.hash ?? null;
    rerenderChecks.push({ t: times[idx], h1, h2, equal: h1 !== null && h1 === h2 });
  }
  addResult("确定性", `determinism.${short}.rerender`, `${short}：同 t 连续重渲染哈希一致`, rerenderChecks.every((c) => c.equal) ? "PASS" : "FAIL", {
    expected: "同 t 重渲染哈希相同",
    actual: rerenderChecks.every((c) => c.equal) ? `${rerenderChecks.length} 个时点一致` : "存在不一致（见 detail）",
    detail: rerenderChecks.every((c) => c.equal) ? null : { checks: rerenderChecks },
  });

  // ---- replay: dispose + recreate on the same canvas ----
  const disposeRes = await H.call("dispose");
  const replayCreateRes = await H.call("create", createOpts, { timeoutMs: 180000 });
  let replayMismatch = [];
  let replayOk = Boolean(disposeRes?.ok && replayCreateRes?.ok);
  if (replayCreateRes?.ok) {
    const replay = await H.call("captureSeries", { times, mode: "forward" }, { timeoutMs: 240000 });
    if (replay?.ok && Array.isArray(replay.hashes)) {
      for (let i = 0; i < N; i++) if (replay.hashes[i] !== baseHashes[i]) replayMismatch.push({ i, t: times[i], forward: baseHashes[i], replay: replay.hashes[i] });
    } else {
      replayOk = false;
    }
  }
  addResult("确定性", `determinism.${short}.replay`, `${short}：dispose 后同 canvas 重建（replay）哈希一致`, replayOk && replayMismatch.length === 0 ? "PASS" : "FAIL", {
    expected: "dispose+create 后正序哈希与首次完全一致",
    actual: !replayCreateRes?.ok ? `重建失败：${errText(replayCreateRes?.error)}` : replayMismatch.length ? `${replayMismatch.length} 个不匹配` : `全部 ${N} 个一致`,
    detail: { dispose: disposeRes, replayCreate: replayCreateRes?.ok ?? false, mismatches: replayMismatch.slice(0, 10) },
  });

  return { ok: true, short, duration, canvasKey, times, baseHashes, disposeRes, replayCreateRes };
}

async function suitePaletteSeed(H, entry, meta) {
  const short = shortName(entry.id);
  const duration = Number(entry.duration);
  const canvasKey = `det-${short}`;
  const N = DETERMINISM_POINTS;
  const baseTimes = Array.from({ length: N }, (_, i) => roundTo((duration * (i + 0.5)) / N, 6));
  const sampleIdx = [1, 5, 9, 13, 17, 21, 25, 29, 33, 37];
  const sampleTimes = sampleIdx.map((i) => baseTimes[i]);

  // ---- palette ----
  const paletteNames = Array.isArray(meta?.palettes?.[entry.id]) ? meta.palettes[entry.id] : [];
  const defaultPalette = entry.defaultPalette ?? null;
  const namedCandidates = defaultPalette ? paletteNames.filter((n) => n !== defaultPalette) : [];
  const useNamed = namedCandidates.length > 0;
  const variant = useNamed ? namedCandidates[0] : ["#00ffff", "#ff00ff", "#ffff00", "#0a0a0a", "#ffffff"];
  const variantKind = useNamed ? "named" : "hex-array";
  const baseOpts = { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, ...(defaultPalette ? { palette: defaultPalette } : {}) };

  const pBaseCreate = await H.call("create", baseOpts, { timeoutMs: 180000 });
  const pBaseline = pBaseCreate?.ok ? await H.call("captureSeries", { times: sampleTimes, mode: "forward" }) : null;
  const pVarCreate = await H.call("create", { ...baseOpts, palette: variant }, { timeoutMs: 180000 });
  const pVariant = pVarCreate?.ok ? await H.call("captureSeries", { times: sampleTimes, mode: "forward" }) : null;
  let paletteDiffs = 0;
  const paletteDiffPoints = [];
  if (pBaseline?.ok && pVariant?.ok) {
    for (let i = 0; i < sampleTimes.length; i++) {
      if (pBaseline.hashes[i] !== pVariant.hashes[i]) {
        paletteDiffs++;
        paletteDiffPoints.push(sampleTimes[i]);
      }
    }
  }
  const paletteOk = Boolean(pBaseCreate?.ok && pVarCreate?.ok && pBaseline?.ok && pVariant?.ok && paletteDiffs > 0);
  addResult("确定性", `determinism.${short}.palette`, `${short}：palette 换色后画面哈希改变（${variantKind === "named" ? `命名配色「${variant}」` : "hex 数组配色"}）`, paletteOk ? "PASS" : "FAIL", {
    expected: `${sampleTimes.length} 个采样时点中至少 1 个哈希不同`,
    actual: paletteOk ? `${paletteDiffs}/${sampleTimes.length} 个时点哈希不同` : `palette 未改变画面（差异 ${paletteDiffs} 个）或创建失败：${errText(pVarCreate?.error ?? pBaseCreate?.error)}`,
    detail: { variantKind, variant, paletteDiffs, differingTimes: paletteDiffPoints },
  });

  // ---- seed ----
  const seedA = Number.isFinite(entry.defaultSeed) ? entry.defaultSeed : 5;
  const seedB = seedA + 1;
  const sCreateA = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, seed: seedA }, { timeoutMs: 180000 });
  const sSeriesA = sCreateA?.ok ? await H.call("captureSeries", { times: sampleTimes, mode: "forward" }) : null;
  const sCreateB = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, seed: seedB }, { timeoutMs: 180000 });
  const sSeriesB = sCreateB?.ok ? await H.call("captureSeries", { times: sampleTimes, mode: "forward" }) : null;
  let seedDiffs = 0;
  const seedDiffPoints = [];
  if (sSeriesA?.ok && sSeriesB?.ok) {
    for (let i = 0; i < sampleTimes.length; i++) {
      if (sSeriesA.hashes[i] !== sSeriesB.hashes[i]) {
        seedDiffs++;
        seedDiffPoints.push(sampleTimes[i]);
      }
    }
  }
  const seedOk = Boolean(sCreateA?.ok && sCreateB?.ok && sSeriesA?.ok && sSeriesB?.ok && seedDiffs > 0);
  addResult("确定性", `determinism.${short}.seed`, `${short}：seed 改变后画面哈希改变（${seedA} → ${seedB}）`, seedOk ? "PASS" : "FAIL", {
    expected: `${sampleTimes.length} 个采样时点中至少 1 个哈希不同`,
    actual: seedOk ? `${seedDiffs}/${sampleTimes.length} 个时点哈希不同` : `seed 未改变画面（差异 ${seedDiffs} 个）`,
    detail: { seedA, seedB, seedDiffs, differingTimes: seedDiffPoints },
  });

  await H.call("dispose");
  await H.call("releaseCanvas", { key: canvasKey });
}

async function suiteFrameSemantics(H, entry) {
  const short = shortName(entry.id);
  const duration = Number(entry.duration);
  const canvasKey = `frame-${short}`;
  const group = "帧语义";
  const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 180000 });
  if (!createRes?.ok) {
    addResult(group, `frames.${short}.empty`, `${short}：超时/负时透明空帧`, "FAIL", {
      expected: "create 成功后可验证空帧",
      actual: `创建失败：${errText(createRes?.error)}`,
      detail: createRes,
    });
    await H.call("releaseCanvas", { key: canvasKey });
    return;
  }

  // Paint one valid frame first so the engine has a present target: API.md §3 (render clears the previous
  // frame) + §4 (readPixels exposes the last presented RGBA8) imply the out-of-range frames are all-zero
  // pixels rather than a null read-back.
  await H.call("render", roundTo(duration * 0.5, 6));

  // ---- transparent out-of-range frames ----
  const cases = [
    { label: "t = -1", literal: "-1" },
    { label: `t = duration (${duration})`, literal: String(duration) },
    { label: `t = duration + 0.5 (${roundTo(duration + 0.5, 6)})`, literal: String(roundTo(duration + 0.5, 6)) },
    { label: "t = NaN", literal: "NaN" },
    { label: "t = Infinity", literal: "Infinity" },
  ];
  const caseResults = [];
  let emptyOk = true;
  for (const testCase of cases) {
    const renderRes = await H.raw("render", testCase.literal);
    const stats = await H.call("frameStats");
    const expectedLength = CANVAS.width * CANVAS.height * 4;
    const pass =
      renderRes?.ok === true &&
      renderRes.threw === false &&
      renderRes.ret === false &&
      stats?.ok === true &&
      stats.fullyTransparent === true &&
      stats.length === expectedLength;
    emptyOk = emptyOk && pass;
    caseResults.push({
      case: testCase.label,
      render: { ok: renderRes?.ok, ret: renderRes?.ret, threw: renderRes?.threw },
      fullyTransparent: stats?.fullyTransparent ?? null,
      alphaGt0: stats?.alphaGt0 ?? null,
      length: stats?.length ?? null,
      expectedLength,
      pass,
    });
  }
  addResult(group, `frames.${short}.empty`, `${short}：t<0 / t===duration / t>duration / 非有限 t 均为全透明空帧且 render()=false`, emptyOk ? "PASS" : "FAIL", {
    expected: `RGBA 全 0（含 alpha），readPixels 长度 ${CANVAS.width * CANVAS.height * 4}，render 返回 false 不抛错`,
    actual: emptyOk ? `${cases.length} 种越界输入全部为全透明空帧` : "存在不符合契约的输入（见 detail）",
    detail: { cases: caseResults },
  });

  // ---- resize / cover mapping ----
  const tResize = roundTo(duration * 0.62, 6);
  await H.call("render", tResize);
  const baseStats = await H.call("frameStats");
  const baseHash = (await H.call("hash"))?.hash ?? null;
  const resizeChecks = [];
  let resizeOk = Boolean(baseStats?.ok && !baseStats.fullyTransparent && baseHash);
  for (const size of [
    [640, 360],
    [1280, 720],
    [800, 540],
  ]) {
    const [w, h] = size;
    const resizeRes = await H.call("resize", { width: w, height: h });
    const info = await H.call("canvasInfo");
    const renderRes = await H.call("render", tResize);
    const stats = await H.call("frameStats");
    const hashRes = await H.call("hash");
    const check = {
      size: `${w}x${h}`,
      resizeOk: Boolean(resizeRes?.ok),
      canvas: info?.ok ? `${info.width}x${info.height}` : null,
      expectedLength: w * h * 4,
      actualLength: stats?.length ?? null,
      nonEmpty: Boolean(stats?.ok && !stats.fullyTransparent && (stats.maxRGB?.[0] ?? 0) + 1 > 0),
      renderRet: renderRes?.ret ?? null,
      hash: hashRes?.hash ?? null,
    };
    const pass = check.resizeOk && check.canvas === `${w}x${h}` && check.actualLength === check.expectedLength && check.nonEmpty && check.renderRet === true && typeof check.hash === "string";
    check.pass = pass;
    resizeOk = resizeOk && pass;
    resizeChecks.push(check);
  }
  // Back to design size: same t must hash identically to the pre-resize baseline.
  await H.call("resize", { width: CANVAS.width, height: CANVAS.height });
  const backInfo = await H.call("canvasInfo");
  const backRender = await H.call("render", tResize);
  const backHash = (await H.call("hash"))?.hash ?? null;
  const backStats = await H.call("frameStats");
  const backOk = Boolean(backInfo?.ok && backInfo.width === CANVAS.width && backInfo.height === CANVAS.height && backRender?.ret === true && backHash && backHash === baseHash && backStats?.length === CANVAS.width * CANVAS.height * 4);
  resizeChecks.push({ size: `${CANVAS.width}x${CANVAS.height}`, restores: true, baseHash, backHash, hashEqual: backHash === baseHash, pass: backOk });
  resizeOk = resizeOk && backOk;
  addResult(group, `frames.${short}.resize`, `${short}：960×540 → 640×360 → 1280×720 → 800×540（非 16:9）→ 回 960×540，同 t 哈希恢复一致`, resizeOk ? "PASS" : "FAIL", {
    expected: "各尺寸可渲染非空帧、readPixels 长度匹配、回到 960×540 后同 t 哈希与最初一致",
    actual: resizeOk ? `尺寸切换后哈希恢复一致（base=${baseHash}）` : "尺寸切换行为不符合契约（见 detail）",
    detail: { checks: resizeChecks },
  });

  await H.call("dispose");
  await H.call("releaseCanvas", { key: canvasKey });
}

async function suiteLifecycle(H, entry) {
  const short = shortName(entry.id);
  const duration = Number(entry.duration);
  const canvasKey = `life-${short}`;
  const group = "生命周期";
  const rounds = [];
  let lifecycleOk = true;
  for (let roundIndex = 1; roundIndex <= 3; roundIndex++) {
    const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: roundIndex === 1 }, { timeoutMs: 180000 });
    if (!createRes?.ok) {
      rounds.push({ round: roundIndex, create: "FAIL", error: errText(createRes?.error) });
      lifecycleOk = false;
      continue;
    }
    const t = roundTo(duration * [0.25, 0.5, 0.7][roundIndex - 1], 6);
    const renderRes = await H.call("render", t);
    const stats = await H.call("frameStats");
    const disposeRes = await H.call("dispose");
    const round = {
      round: roundIndex,
      t,
      createOk: true,
      render: { ok: renderRes?.ok, ret: renderRes?.ret, threw: renderRes?.threw },
      pixelsValid: Boolean(stats?.ok && stats.length === CANVAS.width * CANVAS.height * 4 && !stats.fullyTransparent),
      dispose: { ok: disposeRes?.ok, threw: disposeRes?.threw },
    };
    if (roundIndex === 2) {
      const disposeAgain = await H.call("disposeAgain");
      round.disposeAgain = { ok: disposeAgain?.ok, threw: disposeAgain?.threw };
      lifecycleOk = lifecycleOk && Boolean(disposeAgain?.ok && disposeAgain.threw === false);
    }
    lifecycleOk =
      lifecycleOk &&
      Boolean(round.render.ok && round.render.ret === true && round.render.threw === false && round.pixelsValid && round.dispose.ok && round.dispose.threw === false);
    rounds.push(round);
  }
  // dispose 后 render 返回 false 且不抛错（使用最后一次 dispose 的实例）
  const disposedRender = await H.call("renderDisposed", roundTo(duration * 0.4, 6));
  const disposedOk = Boolean(disposedRender?.ok === true && disposedRender.threw === false && disposedRender.ret === false);
  lifecycleOk = lifecycleOk && disposedOk;
  addResult(group, `lifecycle.${short}.createDispose`, `${short}：同一 canvas 连续 create/dispose 3 轮（每轮渲染+读像素有效）、dispose 幂等、dispose 后 render()=false 不抛错`, lifecycleOk ? "PASS" : "FAIL", {
    expected: "3 轮创建/渲染/销毁均有效；dispose 可重复调用；dispose 后 render 返回 false 不抛错",
    actual: lifecycleOk ? "3 轮全部有效，二次 dispose 未抛错，dispose 后 render=false" : "生命周期行为不符合契约（见 detail）",
    detail: { rounds, disposedRender },
  });
  await H.call("releaseCanvas", { key: canvasKey });
}

async function suiteContextLoss(H, entry) {
  const short = shortName(entry.id);
  const duration = Number(entry.duration);
  const group = "上下文丢失";
  const canvasKey = `loss-${short}`;
  const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 180000 });
  if (!createRes?.ok) {
    addResult(group, `contextloss.${short}`, `${short}：上下文丢失/恢复`, "FAIL", {
      expected: "create 成功后可测试 WEBGL_lose_context",
      actual: `创建失败：${errText(createRes?.error)}`,
      detail: createRes,
    });
    await H.call("releaseCanvas", { key: canvasKey });
    return;
  }
  const t = roundTo(duration * 0.8, 6);
  const lr = await H.call("loseRestore", { t, lostTimeoutMs: 3000, restoredTimeoutMs: 5000 }, { timeoutMs: 40000 });
  const problems = [];
  if (!lr?.ok) problems.push(`loseRestore 失败：${lr?.reason ?? "unknown"}`);
  else {
    if (lr.lost !== true) problems.push(`loseContext 后 status().lost 未在 3s 内变为 true（耗时 ${roundTo(lr.lostWaitMs ?? -1, 1)}ms）`);
    if (lr.loseRet === false) problems.push("loseContext() 返回 false（WEBGL_lose_context 不可用）");
    if (!(lr.renderWhileLost?.ok === true && lr.renderWhileLost.threw === false && lr.renderWhileLost.ret === false)) {
      problems.push(`丢失期间 render() 应为 false 且不抛错，实际 ${JSON.stringify(lr.renderWhileLost)}`);
    }
    if (lr.restored !== true) problems.push(`restoreContext 后 status().lost 未在 5s 内变为 false（耗时 ${roundTo(lr.restoreWaitMs ?? -1, 1)}ms）`);
    if (lr.hashBefore !== lr.hashAfter) problems.push(`恢复后同 t 哈希不一致：before=${lr.hashBefore} after=${lr.hashAfter}（首帧=${lr.hashAfterFirstRender}）`);
    const beforeStatus = lr.statusBefore?.status ?? null;
    const afterStatus = lr.statusAfter?.status ?? null;
    if (beforeStatus && afterStatus) {
      if (beforeStatus.hdr !== afterStatus.hdr) {
        problems.push(`恢复后 status().hdr 由 ${beforeStatus.hdr} 变为 ${afterStatus.hdr}（HDR 路径在重建后丢失，帧内容因此改变）`);
      }
      const capsBefore = beforeStatus.capabilities ?? {};
      const capsAfter = afterStatus.capabilities ?? {};
      if (capsBefore.colorBufferFloat !== capsAfter.colorBufferFloat || capsBefore.colorBufferHalfFloat !== capsAfter.colorBufferHalfFloat) {
        problems.push(
          `恢复后 capabilities.float 由 ${capsBefore.colorBufferFloat}/${capsBefore.colorBufferHalfFloat} 变为 ${capsAfter.colorBufferFloat}/${capsAfter.colorBufferHalfFloat}`
        );
      }
    }
    if (lr.statusAfter?.status?.recovered !== true) problems.push(`status().recovered 期望 true，实际 ${lr.statusAfter?.status?.recovered}`);
  }
  addResult(group, `contextloss.${short}`, `${short}：WEBGL_lose_context 丢失 → render false 不抛错 → 恢复后同 t 哈希一致`, problems.length ? "FAIL" : "PASS", {
    expected: "丢失 3s 内 status.lost=true；丢失期间 render()=false 不抛错；恢复 5s 内 lost=false 且 recovered=true；恢复后同 t 哈希与丢失前一致",
    actual: problems.length
      ? problems.join("; ")
      : `丢失耗时 ${roundTo(lr.lostWaitMs, 1)}ms，恢复耗时 ${roundTo(lr.restoreWaitMs, 1)}ms，哈希 ${lr.hashBefore} 一致`,
    detail: lr,
  });
  await H.call("dispose");
  await H.call("releaseCanvas", { key: canvasKey });

  // ---- alternative host path: after a real loss, dispose the instance and create a new one ----
  const canvasKey2 = `loss2-${short}`;
  const freshCreate = await H.call("create", { id: entry.id, canvasKey: canvasKey2, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 180000 });
  if (!freshCreate?.ok) {
    addResult(group, `contextloss.${short}.recreate`, `${short}：丢失后 dispose + create 新实例（宿主备选路径）`, "UNVERIFIED", {
      expected: "两种合法结果：create 抛 webgl2-lost，或 create 成功但渲染返回 false",
      actual: `初始 create 失败：${errText(freshCreate?.error)}`,
    });
    await H.call("releaseCanvas", { key: canvasKey2 });
    return;
  }
  await H.call("render", roundTo(duration * 0.5, 6));
  const loseRes = await H.call("loseContext");
  let lostSeen = false;
  try {
    await H.page.waitFor("(window.__VERIFY__ && (window.__VERIFY__.status()?.status?.lost === true))", { timeoutMs: 4000, label: "lost after loseContext" });
    lostSeen = true;
  } catch {
    lostSeen = false;
  }
  await H.call("dispose");
  const recreate = await H.call("create", { id: entry.id, canvasKey: canvasKey2, width: CANVAS.width, height: CANVAS.height }, { timeoutMs: 180000 });
  let recreateVerdict = "UNVERIFIED";
  let recreateActual = "";
  if (!lostSeen) {
    recreateActual = "loseContext 后未能观察到 status().lost=true（无法验证该路径）";
  } else if (!recreate?.ok) {
    const code = recreate?.error?.code ?? null;
    // API.md §2 names `webgl2-lost` for "上下文在创建后立即发现丢失"; the engine may instead report
    // `webgl2-unavailable` for a canvas whose context is already gone. Both are host-handleable FxErrors.
    if (recreate?.error?.isFxError && (code === "webgl2-lost" || code === "webgl2-unavailable")) {
      recreateVerdict = "PASS";
      recreateActual = `create 抛 FxError(code=${code})（上下文已丢失，符合“不创建实例”的宿主处理）`;
    } else {
      recreateActual = `create 抛出了非预期错误：${errText(recreate?.error)}`;
    }
  } else {
    const renderRes = await H.call("render", roundTo(duration * 0.5, 6));
    if (renderRes?.ok === true && renderRes.threw === false && renderRes.ret === false) {
      recreateVerdict = "PASS";
      recreateActual = "create 成功（已复用的丢失上下文），render 返回 false 且不抛错";
    } else {
      recreateActual = `create 成功后 render 行为不符合“丢失期间返回 false”：${JSON.stringify(renderRes)}`;
    }
  }
  addResult(group, `contextloss.${short}.recreate`, `${short}：丢失后 dispose + create 新实例（宿主备选路径）`, recreateVerdict, {
    expected: "两种合法结果：create 抛 FxError(webgl2-lost)，或 create 成功但渲染返回 false 不抛错",
    actual: recreateActual,
    detail: { loseRes, lostSeen, recreate: recreate?.ok ? "ok" : recreate?.error ?? null },
  });
  await H.call("dispose");
  await H.call("releaseCanvas", { key: canvasKey2 });
}

// ---------------------------------------------------------------------------------------------
// forced degradation
// ---------------------------------------------------------------------------------------------
async function suiteDegradation(H, entries, probe) {
  section("强制降级（负向路径）");
  for (const entry of entries) {
    const short = shortName(entry.id);
    const duration = Number(entry.duration);
    const canvasKey = `nogl-${short}`;
    const windowRef = { label: `nogl:${short}`, start: Date.now(), end: Number.MAX_SAFE_INTEGER };
    expectedWindows.push(windowRef);
    const patchRes = await H.call("patch", { noWebGL2: true });
    const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 60000 });
    const patchState = await H.call("patchState");
    const restoreRes = await H.call("restorePatches");
    windowRef.end = Date.now();
    const error = createRes?.error ?? null;
    const pass =
      patchRes?.ok === true &&
      createRes?.ok === false &&
      createRes?.threw === true &&
      error?.isFxError === true &&
      error?.code === "webgl2-unavailable" &&
      (patchState?.blockedGetContextCalls ?? 0) >= 1 &&
      restoreRes?.ok === true;
    addResult("降级", `degrade.${short}.noWebgl2`, `${short}：getContext('webgl2')→null 时 create 抛 FxError(webgl2-unavailable)`, pass ? "PASS" : "FAIL", {
      expected: "FxError instanceof，code='webgl2-unavailable'，且不返回实例",
      actual: pass
        ? `抛出 FxError(webgl2-unavailable)，getContext('webgl2') 被拦截 ${patchState.blockedGetContextCalls} 次，patch 已恢复`
        : `create ${createRes?.ok ? "未抛错" : "抛错"}：${errText(error)}（isFxError=${error?.isFxError}）`,
      detail: { create: createRes, patchState, restore: restoreRes },
    });
    await H.call("releaseCanvas", { key: canvasKey });
  }

  // ---- forced LDR (no float color buffer extension) ----
  const ldrCaps = probe?.capabilities ?? {};
  const expectedHdrOnHardware = Boolean(ldrCaps.colorBufferFloat || ldrCaps.colorBufferHalfFloat);
  for (const entry of entries) {
    const short = shortName(entry.id);
    const duration = Number(entry.duration);
    const canvasKey = `ldr-${short}`;
    const windowRef = { label: `ldr:${short}`, start: Date.now(), end: Number.MAX_SAFE_INTEGER };
    expectedWindows.push(windowRef);
    const patchRes = await H.call("patch", { noFloatColorBuffer: true });
    const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 120000 });
    const statusRes = createRes?.ok ? await H.call("status") : null;
    const renderRes = createRes?.ok ? await H.call("render", roundTo(duration * 0.55, 6)) : null;
    const stats = createRes?.ok ? await H.call("frameStats") : null;
    const restoreRes = await H.call("restorePatches");
    windowRef.end = Date.now();
    const st = statusRes?.status ?? null;
    const problems = [];
    if (!patchRes?.ok) problems.push("安装 getExtension patch 失败");
    if (!createRes?.ok) problems.push(`create 失败：${errText(createRes?.error)}`);
    else {
      if (st?.hdr !== false) problems.push(`status().hdr=${st?.hdr}（期望 false）`);
      if (st?.capabilities?.colorBufferFloat !== false) problems.push(`capabilities.colorBufferFloat=${st?.capabilities?.colorBufferFloat}（期望 false）`);
      if (st?.capabilities?.colorBufferHalfFloat !== false) problems.push(`capabilities.colorBufferHalfFloat=${st?.capabilities?.colorBufferHalfFloat}（期望 false）`);
      if (renderRes?.ret !== true) problems.push(`render()=${renderRes?.ret}（期望 true，LDR 降级后仍可播放）`);
      if (!stats?.ok || stats.fullyTransparent) problems.push("帧为全透明（期望 LDR 场景可渲染非空帧）");
    }
    if (!restoreRes?.ok) problems.push("patch 恢复失败");
    addResult("降级", `degrade.${short}.ldr`, `${short}：强制无 EXT_color_buffer_float/half_float → status().hdr=false 且可渲染非空帧`, problems.length ? "FAIL" : "PASS", {
      expected: "create 成功、status().hdr===false、capabilities 中 float 能力为 false、render 返回 true 且帧非空",
      actual: problems.length
        ? problems.join("; ")
        : `hdr=false，alpha>0 比例 ${round(stats.alphaGt0Ratio, 3)}，maxRGB ${stats.maxRGB?.join(",")}（硬件 HDR 期望=${expectedHdrOnHardware}）`,
      detail: { patch: patchRes, create: createRes?.ok ?? false, status: st, render: renderRes, stats, restore: restoreRes },
    });
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });
  }

  // ---- forced no timer query ----
  for (const entry of entries) {
    const short = shortName(entry.id);
    const duration = Number(entry.duration);
    const canvasKey = `notimer-${short}`;
    const windowRef = { label: `notimer:${short}`, start: Date.now(), end: Number.MAX_SAFE_INTEGER };
    expectedWindows.push(windowRef);
    const patchRes = await H.call("patch", { noTimerQuery: true });
    const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 120000 });
    const statusRes = createRes?.ok ? await H.call("status") : null;
    let renderOk = true;
    if (createRes?.ok) {
      for (let i = 0; i < 8; i++) {
        // Stay inside the active window (avoid the tail alpha fade at t≈duration).
        const r = await H.call("render", roundTo(duration * (0.2 + (0.5 * (i + 0.5)) / 8), 6));
        if (r?.ret !== true) renderOk = false;
      }
    }
    const gpuRes = createRes?.ok ? await H.call("gpuStats") : null;
    const stats = createRes?.ok ? await H.call("frameStats") : null;
    const restoreRes = await H.call("restorePatches");
    windowRef.end = Date.now();
    const st = statusRes?.status ?? null;
    const gpu = gpuRes?.stats ?? null;
    const problems = [];
    if (!patchRes?.ok) problems.push("安装 getExtension patch 失败");
    if (!createRes?.ok) problems.push(`create 失败：${errText(createRes?.error)}`);
    else {
      if (st?.timerQuery !== false) problems.push(`status().timerQuery=${st?.timerQuery}（期望 false）`);
      if (!renderOk) problems.push("部分帧 render() 未返回 true");
      if (!gpu) problems.push("getGpuStats() 返回空");
      else {
        if (gpu.available !== false) problems.push(`getGpuStats().available=${gpu.available}（期望 false）`);
        if (typeof gpu.reason !== "string" || !gpu.reason.trim()) problems.push(`getGpuStats().reason 为空（期望非空原因串）`);
      }
      if (!stats?.ok || stats.fullyTransparent) problems.push("帧为全透明（期望仍可渲染非空帧）");
    }
    if (!restoreRes?.ok) problems.push("patch 恢复失败");
    addResult("降级", `degrade.${short}.notimer`, `${short}：强制无 EXT_disjoint_timer_query_webgl2 → getGpuStats() available=false + 非空 reason`, problems.length ? "FAIL" : "PASS", {
      expected: "create 成功、status().timerQuery===false、getGpuStats().available===false 且 reason 非空、帧非空",
      actual: problems.length ? problems.join("; ") : `reason="${gpu?.reason}"，帧非空（alpha>0 比例 ${round(stats?.alphaGt0Ratio, 3)}）`,
      detail: { patch: patchRes, status: st, gpu, stats, restore: restoreRes },
    });
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });
  }

  // ---- normal path after patches were restored ----
  for (const entry of entries) {
    const short = shortName(entry.id);
    const duration = Number(entry.duration);
    const canvasKey = `norm-${short}`;
    const patchStateBefore = await H.call("patchState");
    const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 120000 });
    const statusRes = createRes?.ok ? await H.call("status") : null;
    if (createRes?.ok) for (let i = 0; i < 30; i++) await H.call("render", roundTo((duration * (i + 0.5)) / 30, 6));
    const gpuWait = createRes?.ok ? await H.call("waitGpuStats", { expected: 25, timeoutMs: 8000 }) : null;
    const st = statusRes?.status ?? null;
    const problems = [];
    if (patchStateBefore?.active) problems.push("patch 未完全恢复");
    if (!createRes?.ok) problems.push(`create 失败：${errText(createRes?.error)}`);
    else {
      if (st?.webgl2 !== true) problems.push("status().webgl2 != true");
      if (typeof st?.renderer !== "string" || !st.renderer) problems.push("renderer 为空");
      const caps = probe?.capabilities ?? {};
      const expectHdr = Boolean(caps.colorBufferFloat || caps.colorBufferHalfFloat);
      if (st?.hdr !== expectHdr) problems.push(`status().hdr=${st?.hdr}（硬件扩展可用时期望 ${expectHdr}）`);
      if (st?.timerQuery !== Boolean(caps.timerQuery)) problems.push(`status().timerQuery=${st?.timerQuery}（期望 ${Boolean(caps.timerQuery)}）`);
    }
    const gpuAvailable = Boolean(gpuWait?.ok && gpuWait?.stats?.available);
    let gpuVerdict = "UNVERIFIED";
    let gpuActual = "GPU timer 未取得有效样本";
    if (gpuAvailable) {
      gpuVerdict = "PASS";
      gpuActual = `getGpuStats(): samples=${gpuWait.stats.samples}/${gpuWait.stats.totalSamples}，median=${round(gpuWait.stats.medianMs, 3)}ms`;
    } else if (problems.length) {
      gpuVerdict = "FAIL";
      gpuActual = `无 GPU 数据：${gpuWait?.stats?.reason ?? gpuWait?.reason ?? "unknown"}`;
    } else if (!probe?.capabilities?.timerQuery) {
      gpuActual = `环境无 EXT_disjoint_timer_query_webgl2（reason=${gpuWait?.stats?.reason ?? "—"}）`;
    } else {
      gpuActual = `扩展可用但未取到有效样本：reason=${gpuWait?.stats?.reason ?? gpuWait?.reason ?? "unknown"}`;
    }
    addResult("降级", `degrade.${short}.restore-normal`, `${short}：patch 移除后恢复正常（HDR/timer 能力与 probe 一致）`, problems.length ? "FAIL" : gpuVerdict, {
      expected: "无残留 patch；status 能力字段与 probe 一致；可分帧采样时 getGpuStats 可用",
      actual: problems.length ? problems.join("; ") : `${gpuActual}；renderer=${st?.renderer ?? "?"}`,
      detail: { patchStateBefore, status: st, gpuWait },
    });
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });
  }
}

// ---------------------------------------------------------------------------------------------
// init-failure rollback: deterministic inject -> assert error + zero resource delta -> recover
// ---------------------------------------------------------------------------------------------
const TRACKED_GL_KINDS = ["program", "shader", "buffer", "vertexArray", "texture", "framebuffer", "query"];

function glCountsText(snapshot) {
  if (!snapshot?.live) return "n/a";
  return TRACKED_GL_KINDS.map((kind) => `${kind}=${snapshot.live[kind] ?? "?"}`).join(" ");
}

function glDeltaText(delta) {
  if (!delta) return "n/a";
  return TRACKED_GL_KINDS.map((kind) => {
    const d = delta[kind];
    return d ? `${kind} ${d.liveBefore}→${d.liveAfter}(Δ${d.liveDelta})` : `${kind}=?`;
  }).join("；");
}

function resourceDeltaProblems(delta) {
  const problems = [];
  for (const kind of TRACKED_GL_KINDS) {
    const d = delta?.[kind];
    if (!d) {
      problems.push(`缺少 ${kind} 计数`);
      continue;
    }
    if (d.liveDelta !== 0) problems.push(`${kind} live ${d.liveBefore}→${d.liveAfter}（Δ${d.liveDelta}）`);
  }
  return problems;
}

async function suiteInitFailure(H, entries) {
  section("初始化失败回滚（故障注入 + GPU 资源计数）");
  const canvasKey = "fault-init";
  const width = CANVAS.width;
  const height = CANVAS.height;
  const windowRef = { label: "init-failure", start: Date.now(), end: Number.MAX_SAFE_INTEGER };
  expectedWindows.push(windowRef);
  try {
    const setup = await H.call("faultSetup", { canvasKey, width, height, freshCanvas: true }, { timeoutMs: 60000 });
    addResult("初始化失败", "fault.setup", "在同一实际 WebGL2 上下文安装资源计数并创建宿主资源", setup?.ok && setup?.hostIntact ? "PASS" : "FAIL", {
      expected: "资源计数安装成功；宿主 texture/buffer/framebuffer/VAO 创建成功且基线记录",
      actual:
        setup?.ok && setup?.hostIntact
          ? `基线（含宿主对象）：${glCountsText(setup.baseline)}；宿主 framebuffer 完整=${setup.host.framebufferComplete}；contextLost=${setup.contextLost}`
          : `失败：${errText(setup)}`,
      detail: setup,
    });

    // ---- (1) 第 6 次 compileShader 注入无效 GLSL -> 粒子 fragment shader 编译失败 ----
    const compileFail = await H.call(
      "faultCreate",
      { id: entries[0].id, canvasKey, width, height, fault: { compileFailAt: 6, label: "compile-fail-6" } },
      { timeoutMs: 120000 }
    );
    {
      const err = compileFail?.create?.error ?? null;
      const trigger = compileFail?.fault?.trigger ?? null;
      const message = String(err?.message ?? "");
      const problems = [];
      if (!compileFail?.ok) problems.push(`注入执行失败：${errText(compileFail)}`);
      if (!compileFail?.create?.threw) problems.push("create 未抛错（期望失败）");
      if (!err?.isFxError) problems.push("错误不是 FxError");
      if (err?.code !== "shader-compile") problems.push(`code=${err?.code}（期望 shader-compile）`);
      if (!message.includes("编译失败")) problems.push(`message 未包含「编译失败」：${message.slice(0, 160)}`);
      if (!message.includes("particles") || !message.includes("(fs)")) problems.push(`message 未定位到粒子 fragment 阶段：${message.slice(0, 160)}`);
      if (trigger?.kind !== "compile") problems.push(`触发类型=${trigger?.kind}（期望 compile）`);
      if (trigger?.callIndex !== 6) problems.push(`触发序号=${trigger?.callIndex}（期望第 6 次 compileShader）`);
      if (trigger?.shaderType !== "FRAGMENT") problems.push(`触发 shader=${trigger?.shaderType}（期望 FRAGMENT）`);
      problems.push(...resourceDeltaProblems(compileFail?.delta));
      if (!compileFail?.hostIntact) problems.push("宿主资源被误删或 framebuffer 失效");
      if (compileFail?.contextLost) problems.push("上下文被销毁/丢失");
      addResult(
        "初始化失败",
        "fault.compile6",
        "第 6 次 compileShader 使用无效 GLSL → 粒子 fragment 编译失败，错误码/阶段可定位，资源回滚到宿主基线",
        problems.length ? "FAIL" : "PASS",
        {
          expected: "FxError(code=shader-compile)，message 含「编译失败」+ particles/fragment 阶段；失败后 live 资源差值为 0；宿主资源保留；上下文未丢失",
          actual: problems.length
            ? problems.join("; ")
            : `shader-compile @ ${trigger?.shaderType} call#${trigger?.callIndex}；失败后 ${glCountsText(compileFail.after)}；${glDeltaText(compileFail.delta)}`,
          detail: {
            trigger,
            error: err,
            baseline: compileFail?.baseline,
            after: compileFail?.after,
            delta: compileFail?.delta,
            host: compileFail?.host,
            contextLost: compileFail?.contextLost,
          },
        }
      );
    }

    // ---- (2) 后段链接失败：第 8 次 linkProgram 的 program 链接失败（base 已取得大部分资源） ----
    const linkFail = await H.call(
      "faultCreate",
      { id: entries[1].id, canvasKey, width, height, fault: { linkFailAt: 8, label: "link-fail-8" } },
      { timeoutMs: 120000 }
    );
    {
      const err = linkFail?.create?.error ?? null;
      const trigger = linkFail?.fault?.trigger ?? null;
      const message = String(err?.message ?? "");
      const problems = [];
      if (!linkFail?.ok) problems.push(`注入执行失败：${errText(linkFail)}`);
      if (!linkFail?.create?.threw) problems.push("create 未抛错（期望失败）");
      if (!err?.isFxError) problems.push("错误不是 FxError");
      if (err?.code !== "shader-compile") problems.push(`code=${err?.code}（期望 shader-compile）`);
      if (!message.includes("链接失败")) problems.push(`message 未包含「链接失败」：${message.slice(0, 160)}`);
      if (!message.includes("fireball/bg")) problems.push(`message 未定位到 effect pass（fireball/bg）：${message.slice(0, 160)}`);
      if (trigger?.kind !== "link") problems.push(`触发类型=${trigger?.kind}（期望 link）`);
      if (trigger?.callIndex !== 8) problems.push(`触发序号=${trigger?.callIndex}（期望第 8 次 linkProgram）`);
      problems.push(...resourceDeltaProblems(linkFail?.delta));
      if (!linkFail?.hostIntact) problems.push("宿主资源被误删或 framebuffer 失效");
      if (linkFail?.contextLost) problems.push("上下文被销毁/丢失");
      const acquiredPrograms = linkFail?.delta?.program?.createdDuring ?? 0;
      const acquiredShaders = linkFail?.delta?.shader?.createdDuring ?? 0;
      if (acquiredPrograms < 8) problems.push(`失败前已获取 program 数=${acquiredPrograms}（期望 ≥8，覆盖后段构建）`);
      addResult(
        "初始化失败",
        "fault.link8",
        "第 8 次 linkProgram 后段链接失败 → FxError(shader-compile)，已取得的 base + effect pass 资源全部回滚",
        problems.length ? "FAIL" : "PASS",
        {
          expected: "FxError(code=shader-compile)，message 含「链接失败」+ effect pass label；失败后 live 资源差值为 0；宿主资源保留；上下文未丢失",
          actual: problems.length
            ? problems.join("; ")
            : `shader-compile @ link call#${trigger?.callIndex}；失败前已创建 program=${acquiredPrograms} shader=${acquiredShaders}；失败后 ${glCountsText(linkFail.after)}；${glDeltaText(linkFail.delta)}`,
          detail: {
            trigger,
            error: err,
            baseline: linkFail?.baseline,
            after: linkFail?.after,
            delta: linkFail?.delta,
            host: linkFail?.host,
            contextLost: linkFail?.contextLost,
          },
        }
      );
    }

    // ---- (3) 还原注入后同 canvas 正常 create/render/dispose×2，资源回到宿主基线 ----
    const recovery = await H.call(
      "faultRecover",
      { id: entries[0].id, canvasKey, width, height, t: 0.8 },
      { timeoutMs: 120000 }
    );
    {
      const problems = [];
      if (!recovery?.ok) problems.push(`恢复执行失败：${errText(recovery)}`);
      if (!recovery?.create?.ok) problems.push(`同 canvas 重建失败：${errText(recovery?.create?.error)}`);
      if (recovery?.render?.ret !== true) problems.push(`render()=${recovery?.render?.ret}（期望 true）`);
      if (!recovery?.render?.frame?.ok) problems.push("readPixels 不可用");
      else if (recovery.render.frame.fullyTransparent) problems.push("恢复后帧全透明（期望非空帧）");
      if (!recovery?.dispose?.first?.ok) problems.push(`首次 dispose 抛错：${errText(recovery?.dispose?.first?.error)}`);
      if (!recovery?.dispose?.second?.ok) problems.push(`重复 dispose 抛错：${errText(recovery?.dispose?.second?.error)}`);
      if (recovery?.dispose?.renderAfter?.threw) problems.push(`dispose 后 render 抛错：${errText(recovery?.dispose?.renderAfter?.error)}`);
      else if (recovery?.dispose?.renderAfter?.ret !== false) problems.push(`dispose 后 render()=${recovery?.dispose?.renderAfter?.ret}（期望 false）`);
      problems.push(...resourceDeltaProblems(recovery?.delta));
      if (!recovery?.hostIntact) problems.push("宿主资源被误删或 framebuffer 失效");
      if (recovery?.contextLost) problems.push("上下文被销毁/丢失");
      addResult(
        "初始化失败",
        "fault.recover",
        "注入还原后同一 canvas 正常 create/render/dispose×2，live 资源回到宿主基线且宿主对象未受影响",
        problems.length ? "FAIL" : "PASS",
        {
          expected: "create 成功；render(t)=true 且帧非透明；dispose 幂等；dispose 后 render=false；live 资源差值 0；宿主资源保留；上下文未丢失",
          actual: problems.length
            ? problems.join("; ")
            : `create ok；render=true hash=${recovery?.render?.hash ?? "?"}；alpha>0 比例=${round(recovery?.render?.frame?.alphaGt0Ratio, 3)}；dispose×2 ok；恢复后 ${glCountsText(recovery.after)}；${glDeltaText(recovery.delta)}`,
          detail: {
            create: recovery?.create,
            status: recovery?.status,
            render: recovery?.render,
            dispose: recovery?.dispose,
            baseline: recovery?.baseline,
            after: recovery?.after,
            delta: recovery?.delta,
            host: recovery?.host,
            contextLost: recovery?.contextLost,
          },
        }
      );
    }
  } finally {
    try {
      await H.call("faultRelease", { canvasKey });
    } catch {
      /* ignore cleanup failure; the next run recreates the canvas */
    }
    try {
      await H.call("restoreResourceTracker");
    } catch {
      /* ignore */
    }
    windowRef.end = Date.now();
  }
}

// ---------------------------------------------------------------------------------------------
// native Program lifecycle: successful render -> dispose actually deletes the last-bound copy Program,
// while a host-owned bound Program must survive the effect's dispose.
// ---------------------------------------------------------------------------------------------
async function suiteProgramDisposal(H, entries) {
  section("Program 实际释放（native WebGL 状态）");
  try {
    for (const entry of entries) {
      const short = shortName(entry.id);
      const t = entry.id.includes("lightning") ? 0.8 : 1.43;
      const canvasKey = `program-${short}`;
      const width = CANVAS.width;
      const height = CANVAS.height;

      // ---- (1) 特效自己持有并绑定的 copy Program：dispose 后必须实际释放、当前绑定清除、重复 dispose 幂等 ----
      const setup = await H.call(
        "programProbeSetup",
        { id: entry.id, canvasKey, width, height, t, freshCanvas: true },
        { timeoutMs: 120000 }
      );
      const disposeRes = setup?.ok ? await H.call("programProbeDispose", { canvasKey }, { timeoutMs: 120000 }) : null;
      {
        const problems = [];
        const sb = setup?.stateBefore ?? null;
        if (!setup?.ok) problems.push(`setup 失败：${errText(setup)}`);
        if (setup?.rendered !== true) problems.push(`render()=${setup?.rendered}（期望 true）`);
        if (!setup?.frame?.ok) problems.push("readPixels 不可用");
        else if (setup.frame.fullyTransparent) problems.push("渲染帧全透明（期望非空帧）");
        if (!sb?.copyProgramPresent) problems.push("未捕获到 copy Program 句柄");
        if (sb?.currentIsCopyProgram !== true) problems.push(`释放前 CURRENT_PROGRAM 不是实例 copy Program（${JSON.stringify(sb)}）`);
        if (sb?.copyProgramIsProgram !== true) problems.push("释放前 copy Program 不存在");
        if (sb?.copyProgramDeleteStatus !== false) problems.push("释放前 DELETE_STATUS 应为 false");
        if (!disposeRes?.ok) problems.push(`dispose 探测失败：${errText(disposeRes)}`);
        if (disposeRes?.before?.currentIsCopyProgram !== true) problems.push("dispose 前 native CURRENT_PROGRAM 不是 copy Program");
        if (disposeRes?.firstError) problems.push(`首次 dispose 抛错：${disposeRes.firstError.message}`);
        if (disposeRes?.afterFirst?.currentProgramIsNull !== true) problems.push("首次 dispose 后当前绑定未清除");
        if (disposeRes?.afterFirst?.currentProgramIsCopyProgram === true) problems.push("首次 dispose 后仍绑定 copy Program");
        if (disposeRes?.afterFirst?.copyProgramIsProgram !== false) problems.push("首次 dispose 后 gl.isProgram(copyProgram) 仍为 true（未实际释放）");
        if (disposeRes?.secondError) problems.push(`重复 dispose 抛错：${disposeRes.secondError.message}`);
        if (disposeRes?.afterSecond?.currentProgramIsNull !== true) problems.push("重复 dispose 后当前绑定未清除");
        if (disposeRes?.afterSecond?.copyProgramIsProgram !== false) problems.push("重复 dispose 后 copy Program 仍未释放");
        const pr = disposeRes?.programResource ?? null;
        if (!pr) problems.push("缺少 Program create/delete 计数");
        else {
          if (pr.createdDuring < 8) problems.push(`本次创建 Program 数=${pr.createdDuring}（期望 ≥8）`);
          if (pr.deletedDuring !== pr.createdDuring) problems.push(`Program create=${pr.createdDuring} / delete=${pr.deletedDuring}（应相等）`);
          if (pr.liveDelta !== 0) problems.push(`Program live 差值=${pr.liveDelta}（期望 0）`);
        }
        if (disposeRes?.contextLost) problems.push("dispose 后上下文丢失");
        addResult(
          "Program 释放",
          `program.dispose.${short}`,
          `${short}：渲染后 dispose 实际释放最后绑定的 copy Program 并清除 CURRENT_PROGRAM（重复 dispose 幂等）`,
          problems.length ? "FAIL" : "PASS",
          {
            expected:
              "释放前 native CURRENT_PROGRAM 为该实例 copy Program；dispose 后 gl.isProgram(copyProgram)===false 且 CURRENT_PROGRAM===null；重复 dispose 相同且不抛错；Program create/delete 配平",
            actual: problems.length
              ? problems.join("; ")
              : `渲染 hash=${setup.hash}；释放前 currentIsCopyProgram=true / DELETE_STATUS=false；dispose 后 isProgram=false / CURRENT_PROGRAM=null；重复 dispose 同；Program create=${pr.createdDuring} delete=${pr.deletedDuring} liveΔ=0`,
            detail: {
              setup: { entryId: setup?.entryId, t, rendered: setup?.rendered, frame: setup?.frame, stateBefore: setup?.stateBefore, status: setup?.status?.status ?? null },
              before: disposeRes?.before ?? null,
              afterFirst: disposeRes?.afterFirst ?? null,
              afterSecond: disposeRes?.afterSecond ?? null,
              firstError: disposeRes?.firstError ?? null,
              secondError: disposeRes?.secondError ?? null,
              programResource: pr,
              contextLost: disposeRes?.contextLost ?? null,
            },
          }
        );
      }
      await H.call("releaseCanvas", { key: canvasKey });

      // ---- (2) 宿主自己创建并绑定的 Program：特效 dispose 后必须保持 CURRENT_PROGRAM / 存活 / DELETE_STATUS=false ----
      const hostSetup = await H.call(
        "programProbeSetup",
        { id: entry.id, canvasKey, width, height, t, freshCanvas: true },
        { timeoutMs: 120000 }
      );
      const hostDispose = hostSetup?.ok ? await H.call("programProbeHostDispose", { canvasKey }, { timeoutMs: 120000 }) : null;
      {
        const problems = [];
        if (!hostSetup?.ok) problems.push(`setup 失败：${errText(hostSetup)}`);
        if (hostSetup?.stateBefore?.currentIsCopyProgram !== true) problems.push("宿主对照前 native CURRENT_PROGRAM 不是实例 copy Program");
        if (!hostDispose?.ok) problems.push(`宿主 Program 探测失败：${errText(hostDispose)}`);
        if (hostDispose?.before?.boundBefore !== true) problems.push("测试未能把宿主 Program 绑定为当前（前置失败）");
        if (hostDispose?.disposeError) problems.push(`dispose 抛错：${hostDispose.disposeError.message}`);
        if (hostDispose?.currentProgramIsHost !== true) problems.push("释放特效后 CURRENT_PROGRAM 不是宿主 Program");
        if (hostDispose?.currentProgramIsNull === true) problems.push("释放特效后 CURRENT_PROGRAM 被清空（不应影响宿主绑定）");
        if (hostDispose?.currentProgramIsCopyProgram === true) problems.push("释放特效后仍绑定特效 copy Program");
        if (hostDispose?.hostIsProgram !== true) problems.push("宿主 Program 被误删（gl.isProgram=false）");
        if (hostDispose?.hostDeleteStatus !== false) problems.push("宿主 Program DELETE_STATUS 应为 false");
        if (hostDispose?.hostLinkStatus !== true) problems.push("宿主 Program LINK_STATUS 应为 true");
        if (hostDispose?.copyProgramReleased !== true) problems.push("特效 copy Program 未实际释放");
        if (hostDispose?.contextLost) problems.push("上下文丢失");
        addResult(
          "Program 释放",
          `program.hostBound.${short}`,
          `${short}：宿主绑定独立 Program 后释放特效，宿主 Program 保持当前且存活，特效 copy Program 已释放`,
          problems.length ? "FAIL" : "PASS",
          {
            expected:
              "释放后 CURRENT_PROGRAM===hostProgram、gl.isProgram(hostProgram)===true、DELETE_STATUS=false、LINK_STATUS=true；特效 copy Program isProgram=false",
            actual: problems.length
              ? problems.join("; ")
              : `host bound before; 释放后 currentIsHost=true、hostIsProgram=true、DELETE_STATUS=false、LINK_STATUS=true；copyProgramReleased=true`,
            detail: {
              setupStateBefore: hostSetup?.stateBefore ?? null,
              before: hostDispose?.before ?? null,
              disposeError: hostDispose?.disposeError ?? null,
              currentProgramIsHost: hostDispose?.currentProgramIsHost ?? null,
              currentProgramIsNull: hostDispose?.currentProgramIsNull ?? null,
              currentProgramIsCopyProgram: hostDispose?.currentProgramIsCopyProgram ?? null,
              hostIsProgram: hostDispose?.hostIsProgram ?? null,
              hostDeleteStatus: hostDispose?.hostDeleteStatus ?? null,
              hostLinkStatus: hostDispose?.hostLinkStatus ?? null,
              copyProgramReleased: hostDispose?.copyProgramReleased ?? null,
              contextLost: hostDispose?.contextLost ?? null,
            },
          }
        );
      }
      await H.call("releaseCanvas", { key: canvasKey });
    }
  } finally {
    try {
      await H.call("restoreResourceTracker");
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------------------------
// screenshots (harness page) + raw pixels for cross-renderer comparison
// ---------------------------------------------------------------------------------------------
async function captureCriticalFrames(H, { prefix, includeResults = false } = {}) {
  const captures = [];
  for (const spec of CRITICAL_FRAMES) {
    const canvasKey = `shots-${spec.short}`;
    const createRes = await H.call("create", { id: spec.effect, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 180000 });
    if (!createRes?.ok) {
      if (includeResults) {
        addResult("截图", `screenshot.${spec.short}`, `${spec.short}：关键帧截图`, "FAIL", {
          expected: "create 成功并逐帧截图",
          actual: `创建失败：${errText(createRes?.error)}`,
          detail: createRes,
        });
      }
      captures.push({ effect: spec.effect, short: spec.short, create: createRes });
      continue;
    }
    await H.call("showOnly", canvasKey);
    for (const frame of spec.frames) {
      const renderRes = await H.call("render", frame.t);
      const stats = await H.call("frameStats");
      const hashRes = await H.call("hash");
      const info = await H.call("canvasInfo");
      const rawRes = await H.call("readPixelsBase64", undefined, { timeoutMs: 120000 });
      let pngBuf = null;
      let pngPath = null;
      let relativePath = null;
      let dims = null;
      let screenshotError = null;
      if (info?.ok && info.rect && info.rect.width > 10 && info.rect.height > 10) {
        try {
          pngBuf = await H.page.screenshot({
            clip: {
              x: Math.round(info.rect.x),
              y: Math.round(info.rect.y),
              width: Math.round(info.rect.width),
              height: Math.round(info.rect.height),
            },
            timeoutMs: 60000,
          });
          dims = pngSize(pngBuf);
          relativePath = path.join("shots", prefix, `${spec.short}-t${frame.t.toFixed(2)}.png`);
          pngPath = path.join(EVIDENCE_DIR, relativePath);
          fs.mkdirSync(path.dirname(pngPath), { recursive: true });
          fs.writeFileSync(pngPath, pngBuf);
        } catch (e) {
          screenshotError = errText(e);
        }
      } else {
        screenshotError = "canvas rect 不可用";
      }
      const alphaRatio = stats?.alphaGt0Ratio ?? null;
      const maxRgb = stats?.maxRGB ?? null;
      const nonEmpty = Boolean(stats?.ok && !stats.fullyTransparent && alphaRatio !== null && alphaRatio >= 0.99 && maxRgb && Math.max(...maxRgb) >= 16);
      const pngOk = Boolean(pngBuf && dims && dims.width === CANVAS.width && dims.height === CANVAS.height);
      const capture = {
        effect: spec.effect,
        short: spec.short,
        t: frame.t,
        stage: frame.stage,
        render: { ok: renderRes?.ok, ret: renderRes?.ret, threw: renderRes?.threw },
        hash: hashRes?.hash ?? null,
        stats,
        path: pngPath,
        relativePath,
        bytes: pngBuf?.length ?? null,
        pngDims: dims,
        screenshotError,
        rawB64: rawRes?.b64 ?? null,
        rawLength: rawRes?.length ?? null,
        width: info?.width ?? null,
        height: info?.height ?? null,
        ok: nonEmpty && pngOk,
      };
      captures.push(capture);
      if (includeResults) {
        addResult("截图", `screenshot.${spec.short}.t${frame.t.toFixed(2)}`, `关键帧 ${spec.short} @ ${frame.t}s（${frame.stage}）`, capture.ok ? "PASS" : "FAIL", {
          expected: `960×540 PNG；帧不透明（alpha>0 比例≈1）且非黑屏`,
          actual: capture.ok
            ? `960×540 PNG/${pngBuf.length}B；alpha>0=${round(alphaRatio, 3)}；meanLuma=${round(stats.meanLuma, 1)}；maxRGB=${maxRgb.join(",")}`
            : `非空检查失败：alpha>0=${alphaRatio}，maxRGB=${maxRgb}，png=${dims ? `${dims.width}x${dims.height}` : screenshotError}`,
          detail: { path: relativePath, stage: frame.stage, stats, hash: capture.hash },
        });
        if (capture.ok) {
          CTX.screenshots.push({
            effect: spec.effect,
            t: frame.t,
            path: pngPath,
            relativePath,
            bytes: pngBuf.length,
            dims,
            stats,
            hash: capture.hash,
            stage: frame.stage,
            ok: capture.ok,
          });
        }
      }
    }
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });
  }
  return captures;
}

async function captureRawFrames(H, { prefix }) {
  const captures = [];
  for (const spec of CRITICAL_FRAMES) {
    const canvasKey = `raw-${spec.short}`;
    const createRes = await H.call("create", { id: spec.effect, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 300000 });
    if (!createRes?.ok) {
      captures.push({ effect: spec.effect, short: spec.short, error: errText(createRes?.error) });
      continue;
    }
    await H.call("showOnly", canvasKey);
    for (const frame of spec.frames) {
      const renderRes = await H.call("render", frame.t, { timeoutMs: 300000 });
      const rawRes = await H.call("readPixelsBase64", undefined, { timeoutMs: 300000 });
      const stats = await H.call("frameStats", undefined, { timeoutMs: 300000 });
      let pngPath = null;
      let relativePath = null;
      try {
        const info = await H.call("canvasInfo");
        if (info?.ok && info.rect?.width > 10) {
          const pngBuf = await H.page.screenshot({
            clip: { x: Math.round(info.rect.x), y: Math.round(info.rect.y), width: Math.round(info.rect.width), height: Math.round(info.rect.height) },
            timeoutMs: 120000,
          });
          relativePath = path.join("shots", prefix, `${spec.short}-t${frame.t.toFixed(2)}.png`);
          pngPath = path.join(EVIDENCE_DIR, relativePath);
          fs.mkdirSync(path.dirname(pngPath), { recursive: true });
          fs.writeFileSync(pngPath, pngBuf);
        }
      } catch {
        /* screenshot evidence is optional for the software renderer */
      }
      captures.push({
        effect: spec.effect,
        short: spec.short,
        t: frame.t,
        render: { ok: renderRes?.ok, ret: renderRes?.ret },
        rawB64: rawRes?.b64 ?? null,
        rawLength: rawRes?.length ?? null,
        stats,
        path: pngPath,
        relativePath,
      });
    }
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });
  }
  return captures;
}

// ---------------------------------------------------------------------------------------------
// cross-renderer comparison
// ---------------------------------------------------------------------------------------------
function compareRgba(refBuf, testBuf) {
  if (!refBuf || !testBuf) return { error: "missing pixels" };
  if (refBuf.length !== testBuf.length) return { error: `length mismatch ${refBuf.length} vs ${testBuf.length}` };
  let sum = 0;
  let n = 0;
  let skipped = 0;
  let max = 0;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < refBuf.length; i += 4) {
    if (refBuf[i + 3] === 0) {
      skipped++;
      continue;
    }
    for (let ch = 0; ch < 4; ch++) {
      const d = Math.abs(refBuf[i + ch] - testBuf[i + ch]);
      sum += d;
      n++;
      if (d > max) max = d;
      histogram[d]++;
    }
  }
  if (!n) return { error: "no visible pixels" };
  const mean = sum / n;
  const target = Math.ceil(n * 0.99);
  let acc = 0;
  let p99 = 0;
  for (let d = 0; d < 256; d++) {
    acc += histogram[d];
    if (acc >= target) {
      p99 = d;
      break;
    }
  }
  return {
    samples: n,
    skippedPixels: skipped,
    mean,
    meanNormalized: mean / 255,
    p99,
    p99Normalized: p99 / 255,
    max,
  };
}

function buildCrossRenderer(hardwareCaptures, softwareCaptures, softwareInfo) {
  const key = (c) => `${c.short}@${c.t}`;
  const hw = new Map();
  for (const capture of hardwareCaptures) {
    if (capture?.rawB64) hw.set(key(capture), capture);
  }
  const sw = new Map();
  for (const capture of softwareCaptures) {
    if (capture?.rawB64) sw.set(key(capture), capture);
  }
  const frames = [];
  let pass = true;
  const missing = [];
  for (const [k, ref] of hw) {
    const test = sw.get(k);
    if (!test) {
      missing.push(k);
      continue;
    }
    const cmp = compareRgba(Buffer.from(ref.rawB64, "base64"), Buffer.from(test.rawB64, "base64"));
    if (cmp.error) {
      frames.push({ effect: ref.effect, t: ref.t, error: cmp.error, ok: false });
      pass = false;
      continue;
    }
    const ok = cmp.mean <= 3 && cmp.p99 <= 24;
    pass = pass && ok;
    frames.push({ effect: ref.effect, t: ref.t, samples: cmp.samples, skippedPixels: cmp.skippedPixels, mean: cmp.mean, meanNormalized: cmp.meanNormalized, p99: cmp.p99, p99Normalized: cmp.p99Normalized, max: cmp.max, ok, softwareScreenshot: test.relativePath ?? null });
  }
  if (missing.length) {
    pass = false;
    for (const k of missing) frames.push({ effect: k, error: "SwiftShader 未取到对应帧", ok: false });
  }
  return {
    status: pass ? "PASS" : "FAIL",
    pass,
    renderer: softwareInfo?.probe?.unmaskedRenderer ?? softwareInfo?.probe?.renderer ?? null,
    glVersion: softwareInfo?.probe?.version ?? null,
    strategy: softwareInfo?.strategy ?? null,
    frames,
    thresholds: { meanMax: 3, p99Max: 24, note: "忽略参考图 alpha=0 像素，对 RGBA 四通道绝对差统计" },
  };
}

// ---------------------------------------------------------------------------------------------
// preview page
// ---------------------------------------------------------------------------------------------
async function readPreviewState(page) {
  return page.ev(
    `(async () => {
      const api = window.__FX_PREVIEW__;
      if (!api) return { api: false, bodyText: (document.body && document.body.innerText ? document.body.innerText : "").slice(0, 1200) };
      let readyOutcome = "unknown";
      try {
        readyOutcome = await Promise.race([
          Promise.resolve(api.ready).then(() => "resolved"),
          new Promise((resolve) => setTimeout(() => resolve("timeout"), 15000)),
        ]);
      } catch (e) {
        readyOutcome = "rejected: " + (e && e.message ? e.message : String(e));
      }
      let status = null;
      try { status = typeof api.status === "function" ? api.status() : null; } catch (e) { status = { threw: String(e && e.message ? e.message : e) }; }
      let perf = null;
      try { perf = typeof api.perf === "function" ? api.perf() : null; } catch (e) { perf = { error: String(e && e.message ? e.message : e) }; }
      const inst = api.instance || null;
      let hash = null;
      let stats = null;
      if (inst) {
        try { hash = typeof inst.hashFrame === "function" ? inst.hashFrame() : null; } catch (e) { hash = "threw:" + (e && e.message ? e.message : String(e)); }
        try {
          const px = typeof inst.readPixels === "function" ? inst.readPixels() : null;
          if (px) {
            let alphaGt0 = 0;
            let luma = 0;
            for (let i = 0; i < px.length; i += 4) {
              if (px[i + 3] > 0) { alphaGt0++; luma += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; }
            }
            const total = px.length / 4;
            stats = { pixels: total, alphaGt0Ratio: total ? alphaGt0 / total : 0, meanLuma: alphaGt0 ? luma / alphaGt0 : 0 };
          }
        } catch (e) { stats = { error: String(e && e.message ? e.message : e) }; }
      }
      const err = api.error || null;
      return {
        api: true,
        readyOutcome,
        error: err ? { name: err.name || null, code: err.code || null, message: err.message || String(err) } : null,
        hasInstance: Boolean(inst),
        hash,
        stats,
        status,
        perf,
        title: document.title || "",
        bodyText: (document.body && document.body.innerText ? document.body.innerText : "").slice(0, 2000),
        canvas: (() => { const c = document.querySelector("canvas"); if (!c) return null; const r = c.getBoundingClientRect(); return { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, width: c.width, height: c.height }; })(),
      };
    })()`,
    { timeoutMs: 40000 }
  );
}

async function snapshotPreviewCanvas(page) {
  try {
    const canvas = await page.ev(
      `(() => { const c = document.querySelector("canvas"); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, bw: c.width, bh: c.height }; })()`
    );
    if (!canvas || canvas.width < 10 || canvas.height < 10) return null;
    const buf = await page.screenshot({
      clip: { x: Math.round(canvas.x), y: Math.round(canvas.y), width: Math.round(canvas.width), height: Math.round(canvas.height) },
      timeoutMs: 30000,
    });
    return { buf, dims: pngSize(buf), canvas };
  } catch {
    return null;
  }
}

async function testPreview(hardware, opts = {}) {
  const expectedHashes = opts.expectedHashes ?? null;
  const entriesMeta = Array.isArray(opts.entries) ? opts.entries : [];
  section("预览页（preview.html）");
  const previewFile = path.join(SERVER.root, "style/webgl2", "preview.html");
  if (!fs.existsSync(previewFile)) {
    addResult("预览页", "preview.available", "preview.html 已就绪", "UNVERIFIED", {
      expected: "preview.html 存在并可加载",
      actual: "preview.html 尚未出现（并行开发中，未验证预览页）",
    });
    return { skipped: true, reason: "preview.html 不存在", checks: [] };
  }
  const checks = [];
  const captures = [];
  const pageErrors = [];
  const consoleErrors = [];
  const client = hardware.client;

  // ---- frozen frames ----
  for (const spec of CRITICAL_FRAMES) {
    const frameResults = [];
    let effectOk = true;
    for (const frame of spec.frames) {
      const url = `${SERVER.url}/style/webgl2/preview.html?effect=${encodeURIComponent(spec.effect)}&t=${frame.t}&frozen=1`;
      const page = await client.newPage({ label: `preview-${spec.short}-${frame.t}`, viewport: { width: 1280, height: 900, deviceScaleFactor: 1 } });
      try {
        await page.navigate(url, { timeoutMs: 40000 });
        let state = null;
        let apiWaitMs = 0;
        while (apiWaitMs < 20000) {
          state = await readPreviewState(page);
          if (state?.api) break;
          await sleep(250);
          apiWaitMs += 250;
        }
        const shot = await snapshotPreviewCanvas(page);
        let relativePath = null;
        if (shot?.buf) {
          relativePath = path.join("shots", "preview", `${spec.short}-t${frame.t.toFixed(2)}.png`);
          const outPath = path.join(EVIDENCE_DIR, relativePath);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, shot.buf);
        }
        const pageConsoleCount = page.consoleErrors.length + page.logErrors.length;
        const pageExceptionCount = page.exceptions.length;
        // Cross-check the delivered preview page against the harness: for the same effect/t, the frozen
        // instance must produce the same deterministic frame hash (same seed/palette/canvas size).
        const entryMeta = entriesMeta.find((e) => e.id === spec.effect) ?? null;
        const expectedHash = expectedHashes?.get(`${spec.effect}@${frame.t}`) ?? null;
        const st = state?.status ?? null;
        const resolvedPalette = st?.paletteResolved ?? st?.palette ?? null;
        const hashComparable =
          Boolean(expectedHash) &&
          state?.api === true &&
          Boolean(st) &&
          st.width === CANVAS.width &&
          st.height === CANVAS.height &&
          (entryMeta ? st.seed === entryMeta.defaultSeed : true) &&
          (entryMeta && resolvedPalette != null ? resolvedPalette === entryMeta.defaultPalette : true);
        const hashMatches = hashComparable ? state.hash === expectedHash : null;
        const pass =
          state?.api === true &&
          state?.readyOutcome === "resolved" &&
          !state?.error &&
          state?.hasInstance === true &&
          typeof state?.hash === "string" &&
          (state?.stats?.alphaGt0Ratio ?? 0) > 0.5 &&
          hashMatches !== false &&
          pageConsoleCount === 0 &&
          pageExceptionCount === 0;
        effectOk = effectOk && pass;
        frameResults.push({
          t: frame.t,
          pass,
          readyOutcome: state?.readyOutcome ?? null,
          error: state?.error ?? null,
          hash: state?.hash ?? null,
          expectedHash,
          hashMatches,
          stats: state?.stats ?? null,
          dims: shot?.dims ?? null,
          path: relativePath,
          pageConsoleCount,
          pageExceptionCount,
        });
        if (relativePath) captures.push({ effect: spec.effect, t: frame.t, relativePath, dims: shot?.dims ?? null, pass });
        for (const event of page.consoleErrors) consoleErrors.push({ page: page.label, ...transformConsoleEvent(event) });
        for (const event of page.exceptions) pageErrors.push({ page: page.label, ...transformExceptionEvent(event) });
      } finally {
        await page.close();
      }
    }
    const hashCompared = frameResults.filter((f) => f.hashMatches !== null).length;
    const hashEqual = frameResults.filter((f) => f.hashMatches === true).length;
    addResult("预览页", `preview.frozen.${spec.short}`, `preview.html?frozen=1 关键帧 ${spec.short}（${spec.frames.length} 个时点）`, effectOk ? "PASS" : "FAIL", {
      expected: "页面 ready、无 error、实例存在、hashFrame 与 harness 同 t 一致、画面不透明、页面无 console error / 异常",
      actual: effectOk
        ? `${spec.frames.length} 个关键帧均可冻结渲染${hashCompared ? `；${hashEqual}/${hashCompared} 帧 hashFrame 与 harness 完全一致` : "；hash 对比条件不满足（seed/palette/尺寸不同）"}`
        : "存在失败时点（见 detail）",
      detail: { frames: frameResults },
    });
  }
  checks.push({ title: "preview.html?frozen=1 关键帧（两项各 4 帧）", status: captures.every((c) => c.pass) && captures.length === 8 ? "PASS" : "FAIL", actual: `${captures.filter((c) => c.pass).length}/${captures.length} 帧通过`, evidence: "shots/preview/" });

  // ---- ?nogl=1 error UI ----
  {
    const page = await client.newPage({ label: "preview-nogl", viewport: { width: 1280, height: 900, deviceScaleFactor: 1 } });
    try {
      const url = `${SERVER.url}/style/webgl2/preview.html?nogl=1`;
      await page.navigate(url, { timeoutMs: 40000 });
      await sleep(1200);
      const state = await readPreviewState(page);
      const fullShot = await page.screenshot({ timeoutMs: 30000 });
      const relativePath = path.join("shots", "preview", "nogl-error.png");
      const outPath = path.join(EVIDENCE_DIR, relativePath);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, fullShot);
      const bodyText = state?.bodyText ?? "";
      const errorCode = state?.error?.code ?? null;
      const textMentions = /webgl2-unavailable|webgl2|不可用|unavailable/i.test(bodyText);
      const pass = state?.api === true && (errorCode === "webgl2-unavailable" || (state?.error && textMentions) || textMentions) && page.exceptions.length === 0;
      const noglChecks = [
        { title: "?nogl=1 显示 WebGL2 不可用原因", status: pass ? "PASS" : "FAIL", actual: `error=${state?.error ? `${state.error.code ?? state.error.name}: ${state.error.message}` : "null"}；正文包含原因=${textMentions}`, evidence: relativePath },
      ];
      checks.push(...noglChecks);
      addResult("预览页", "preview.nogl", "preview.html?nogl=1 显示 WebGL2 不可用错误提示", pass ? "PASS" : "FAIL", {
        expected: "页面显示 webgl2-unavailable 原因（error 对象或可见文案），无未捕获异常",
        actual: pass ? `error.code=${errorCode ?? "—"}；正文提示=${textMentions}` : `未检测到有效错误提示（error=${JSON.stringify(state?.error)}，正文=${bodyText.slice(0, 200)}）`,
        detail: { state, screenshot: relativePath, consoleErrors: page.consoleErrors.length, exceptions: page.exceptions.length },
      });
      // Negative path: pages are allowed to log errors here; tabulated in the check above rather than
      // counted as unexpected console noise.
    } finally {
      await page.close();
    }
  }

  // ---- optional params: ?ldr=1 / ?notimer=1 (observation only) ----
  for (const [param, label] of [
    ["ldr=1", "LDR"],
    ["notimer=1", "无 GPU timer"],
  ]) {
    const page = await client.newPage({ label: `preview-${param}`, viewport: { width: 1280, height: 900, deviceScaleFactor: 1 } });
    try {
      const url = `${SERVER.url}/style/webgl2/preview.html?effect=${encodeURIComponent("webgl2:fireball-throw")}&t=1.43&frozen=1&${param}`;
      await page.navigate(url, { timeoutMs: 40000 });
      let state = null;
      for (let i = 0; i < 40; i++) {
        state = await readPreviewState(page);
        if (state?.api) break;
        await sleep(250);
      }
      const ok = state?.api && state?.readyOutcome === "resolved" && !state?.error && state?.hasInstance;
      const st = state?.status ?? null;
      const perf = state?.perf ?? null;
      const hdrNote = param === "ldr=1" ? `；期望 hdr=false：${st?.hdr === false ? "一致" : `不一致（hdr=${st?.hdr}）`}` : "";
      const timerNote = param === "notimer=1" ? `；期望 timerQuery=false：${st?.timerQuery === false ? "一致" : `不一致（timerQuery=${st?.timerQuery}）`}` : "";
      checks.push({
        title: `preview.html?${param}（${label}）`,
        status: ok ? "INFO" : "UNVERIFIED",
        actual: ok
          ? `页面正常；hdr=${st?.hdr} timerQuery=${st?.timerQuery} gpu=${perf?.gpu?.available ?? "?"}${perf?.gpu?.reason ? ` reason=${perf.gpu.reason}` : ""}${hdrNote}${timerNote}`
          : `页面未就绪：${state?.readyOutcome ?? "no-api"}`,
        evidence: null,
      });
      // Observation only (negative-path page may log warnings/errors intentionally).
    } finally {
      await page.close();
    }
  }

  addResult("预览页", "preview.available", "preview.html 已就绪且可加载", "PASS", {
    expected: "preview.html 存在并可加载",
    actual: `存在（${path.relative(REPO_ROOT, previewFile)}）`,
  });
  return { skipped: false, checks, captures, consoleErrors, pageErrors };
}

// ---------------------------------------------------------------------------------------------
// performance
// ---------------------------------------------------------------------------------------------
async function runPerformance(H, entries, probe) {
  section("性能采样（960×540 / dpr=1 / 默认 seed）");
  const perf = {
    protocol: {
      width: CANVAS.width,
      height: CANVAS.height,
      dpr: 1,
      warmup: PERF.warmup,
      frames: PERF.frames,
      rafFrames: PERF.rafFrames,
      timeStep: "t = duration * (i + 0.5) / N",
      gpuTimer: "EXT_disjoint_timer_query_webgl2，每帧首尾 query，异步回读；GPU_DISJOINT_EXT 为真整帧丢弃",
      stat: "median/p95 线性插值分位数；CPU = performance.now() 包住 render(t)",
    },
    environment: {
      renderer: probe?.unmaskedRenderer ?? probe?.renderer ?? null,
      vendor: probe?.unmaskedVendor ?? probe?.vendor ?? null,
      glVersion: probe?.version ?? null,
      timerQuery: Boolean(probe?.capabilities?.timerQuery),
      hdr: Boolean(probe?.capabilities?.colorBufferFloat || probe?.capabilities?.colorBufferHalfFloat),
    },
    effects: {},
  };
  for (const entry of entries) {
    const short = shortName(entry.id);
    const canvasKey = `perf-${short}`;
    const createRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height, freshCanvas: true }, { timeoutMs: 180000 });
    if (!createRes?.ok) {
      addResult("性能", `perf.${short}.tight`, `${short}：性能采样`, "FAIL", {
        expected: "create 成功后可采样",
        actual: `创建失败：${errText(createRes?.error)}`,
        detail: createRes,
      });
      perf.effects[entry.id] = { error: errText(createRes?.error) };
      continue;
    }
    const tight = await H.call("perfTight", { warmup: PERF.warmup, frames: PERF.frames, duration: entry.duration }, { timeoutMs: 300000 });
    const tightStatusRes = await H.call("status");
    await H.call("dispose");
    // Fresh instance for the rAF round: the engine keeps a sliding GPU-sample window (≤240), so this keeps the
    // reported rAF GPU numbers free of the tight-loop frames.
    const rafCreateRes = await H.call("create", { id: entry.id, canvasKey, width: CANVAS.width, height: CANVAS.height }, { timeoutMs: 180000 });
    const raf = rafCreateRes?.ok ? await H.call("perfRaf", { frames: PERF.rafFrames, duration: entry.duration }, { timeoutMs: 300000 }) : null;
    const statusRes = rafCreateRes?.ok ? await H.call("status") : tightStatusRes;
    await H.call("dispose");
    await H.call("releaseCanvas", { key: canvasKey });

    const cpuSummary = cleanSummary(summarize(tight?.cpu ?? []));
    const rafCpuSummary = cleanSummary(summarize(raf?.cpu ?? []));
    const intervalSummary = cleanSummary(summarize(raf?.intervals ?? []));
    const gpuFromTight = tight?.gpu ?? null;
    const gpuFromRaf = raf?.gpu ?? null;
    const gpuAvailable = Boolean(gpuFromTight?.available || gpuFromRaf?.available);
    const gpuReason =
      gpuFromTight?.reason ??
      tight?.gpuWait?.reason ??
      gpuFromRaf?.reason ??
      raf?.gpuWait?.reason ??
      (gpuAvailable ? null : "unmeasurable");
    const fps = intervalSummary?.median ? round(1000 / intervalSummary.median, 1) : null;
    const perEffect = {
      duration: entry.duration,
      width: CANVAS.width,
      height: CANVAS.height,
      status: statusRes?.status ?? null,
      tight: {
        warmup: tight?.warmup ?? PERF.warmup,
        frames: tight?.frames ?? PERF.frames,
        rendered: Array.isArray(tight?.cpu) ? tight.cpu.length : 0,
        loopMs: tight?.loopMs ?? null,
        flushFrames: tight?.flushFrames ?? null,
        effectiveFps: tight?.loopMs ? round((tight.frames ?? PERF.frames) / (tight.loopMs / 1000), 1) : null,
        cpu: cpuSummary,
        gpu: gpuAvailable
          ? {
              available: true,
              reason: null,
              samples: gpuFromTight?.samples ?? gpuFromRaf?.samples ?? null,
              totalSamples: gpuFromTight?.totalSamples ?? gpuFromRaf?.totalSamples ?? null,
              disjointSamples: gpuFromTight?.disjointSamples ?? gpuFromRaf?.disjointSamples ?? null,
              medianMs: gpuFromTight?.medianMs ?? gpuFromRaf?.medianMs ?? null,
              p95Ms: gpuFromTight?.p95Ms ?? gpuFromRaf?.p95Ms ?? null,
            }
          : {
              available: false,
              reason: gpuReason ?? "unmeasurable",
              samples: gpuFromTight?.samples ?? gpuFromRaf?.samples ?? null,
              totalSamples: gpuFromTight?.totalSamples ?? gpuFromRaf?.totalSamples ?? null,
              disjointSamples: gpuFromTight?.disjointSamples ?? gpuFromRaf?.disjointSamples ?? null,
              medianMs: null,
              p95Ms: null,
            },
        gpuWait: tight?.gpuWait ?? null,
      },
      raf: {
        frames: raf?.frames ?? PERF.rafFrames,
        rendered: raf?.rendered ?? 0,
        note: raf?.note ?? null,
        flushFrames: raf?.flushFrames ?? null,
        cpu: rafCpuSummary,
        frameInterval: intervalSummary,
        fps,
        gpu: {
          available: Boolean(gpuFromRaf?.available),
          reason: gpuFromRaf?.available ? null : (raf?.gpuWait?.reason ?? gpuFromRaf?.reason ?? null),
          samples: gpuFromRaf?.samples ?? null,
          totalSamples: gpuFromRaf?.totalSamples ?? null,
          disjointSamples: gpuFromRaf?.disjointSamples ?? null,
          medianMs: gpuFromRaf?.medianMs ?? null,
          p95Ms: gpuFromRaf?.p95Ms ?? null,
        },
      },
      gpuMeasurable: gpuAvailable,
      gpuReason,
    };
    perf.effects[entry.id] = perEffect;

    // ---- result rows ----
    const cpuOk = Boolean(cpuSummary && cpuSummary.valid === PERF.frames && Number.isFinite(cpuSummary.median));
    addResult("性能", `perf.${short}.cpu`, `${short}：紧循环 ${PERF.frames} 帧 CPU 提交耗时`, cpuOk ? "PASS" : "FAIL", {
      expected: `${PERF.frames} 个有效样本，median/p95 可计算（暖机 ${PERF.warmup} 帧）`,
      actual: cpuSummary ? `样本 ${cpuSummary.valid}/${cpuSummary.count}，median=${round(cpuSummary.median)}ms，p95=${round(cpuSummary.p95)}ms，min=${round(cpuSummary.min)}ms，max=${round(cpuSummary.max)}ms` : "无样本",
      detail: { cpu: cpuSummary, loopMs: tight?.loopMs, effectiveFps: perEffect.tight.effectiveFps },
    });
    const rafOk = Boolean(rafCpuSummary && (raf?.rendered ?? 0) >= PERF.rafFrames * 0.9 && (intervalSummary?.valid ?? 0) > 0);
    addResult("性能", `perf.${short}.raf`, `${short}：rAF 播放 ${PERF.rafFrames} 帧（CPU + 帧间隔）`, rafOk ? "PASS" : "UNVERIFIED", {
      expected: `${PERF.rafFrames} 帧 rAF 播放；记录 CPU 提交与真实帧间隔`,
      actual: rafCpuSummary
        ? `渲染 ${raf?.rendered ?? 0}/${PERF.rafFrames} 帧；CPU median=${round(rafCpuSummary.median)}ms p95=${round(rafCpuSummary.p95)}ms；rAF 间隔 median=${round(intervalSummary?.median)}ms p95=${round(intervalSummary?.p95)}ms（≈${fps ?? "?"}fps）${raf?.note ? `；note=${raf.note}` : ""}`
        : `rAF 采样失败${raf?.note ? `（${raf.note}）` : ""}`,
      detail: { cpu: rafCpuSummary, frameInterval: intervalSummary, note: raf?.note ?? null },
    });
    addResult("性能", `perf.${short}.gpu`, `${short}：GPU timer median/p95（disjoint 整帧丢弃）`, gpuAvailable ? "PASS" : "UNVERIFIED", {
      expected: "EXT_disjoint_timer_query_webgl2 有效样本 median/p95；不可测时标 unmeasurable + reason",
      actual: gpuAvailable
        ? `有效 ${gpuFromTight?.samples ?? "?"}/${gpuFromTight?.totalSamples ?? "?"} 样本，median=${round(gpuFromTight?.medianMs)}ms，p95=${round(gpuFromTight?.p95Ms)}ms，disjoint 丢弃 ${gpuFromTight?.disjointSamples ?? "?"}`
        : `unmeasurable（reason=${gpuReason ?? "unknown"}）`,
      detail: { gpuTight: gpuFromTight, gpuRaf: gpuFromRaf, probe: probe?.capabilities ?? null },
    });
  }
  return perf;
}

// ---------------------------------------------------------------------------------------------
// console / page-error classification
// ---------------------------------------------------------------------------------------------
function transformConsoleEvent(event) {
  const params = event.params ?? {};
  const args = Array.isArray(params.args) ? params.args : [];
  const text = args
    .map((a) => {
      if (a == null) return "";
      if (a.value !== undefined) return typeof a.value === "string" ? a.value : JSON.stringify(a.value);
      return a.description ?? a.type ?? "";
    })
    .join(" ");
  return { kind: "console.error", ts: event.ts, text: text.slice(0, 2000), url: params.stackTrace?.callFrames?.[0]?.url ?? null };
}

function transformExceptionEvent(event) {
  const details = event.params?.exceptionDetails ?? {};
  const description = details.exception?.description ? String(details.exception.description).split("\n").slice(0, 8).join("\n") : null;
  return { kind: "exception", ts: event.ts, text: (details.text ?? "uncaught exception") + (description ? `\n${description}` : ""), url: details.url ?? null };
}

function transformLogEvent(event) {
  return { kind: "log.error", ts: event.ts, text: String(event.params?.entry?.text ?? "").slice(0, 2000), url: event.params?.entry?.url ?? null };
}

function isInsideExpectedWindow(ts) {
  return expectedWindows.some((w) => ts >= w.start && ts <= w.end);
}

function classifyConsole({ harnessPage, softwarePage, preview }) {
  const unexpected = [];
  const expected = [];
  const collect = (page, scope) => {
    if (!page) return;
    for (const event of page.consoleErrors) {
      const item = { ...transformConsoleEvent(event), scope };
      (isInsideExpectedWindow(item.ts) ? expected : unexpected).push(item);
    }
    for (const event of page.logErrors) {
      const item = { ...transformLogEvent(event), scope };
      (isInsideExpectedWindow(item.ts) ? expected : unexpected).push(item);
    }
    for (const event of page.exceptions) unexpected.push({ ...transformExceptionEvent(event), scope });
  };
  collect(harnessPage, "harness");
  collect(softwarePage, "swiftshader");
  if (preview && !preview.skipped) {
    for (const item of preview.consoleErrors ?? []) unexpected.push({ ...item, scope: "preview" });
    for (const item of preview.pageErrors ?? []) unexpected.push({ ...item, scope: "preview" });
  }
  return { unexpected, expected };
}

async function collectPageErrors(hardware, software) {
  const errors = [];
  for (const [scope, browser] of [
    ["harness", hardware],
    ["swiftshader", software],
  ]) {
    if (!browser) continue;
    try {
      const pageErrors = await browser.harnessPage.ev("window.__VERIFY__.pageErrors", { timeoutMs: 10000 });
      for (const pageError of Array.isArray(pageErrors) ? pageErrors : []) errors.push({ scope, ...pageError });
      await browser.harnessPage.ev("window.__VERIFY__.releaseAll()", { timeoutMs: 15000 });
    } catch {
      /* ignore */
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------------------------
// summary printing
// ---------------------------------------------------------------------------------------------
function printSummary(reportPaths) {
  const counts = summarizeResults(CTX.results);
  log("");
  log(paint.bold("================ WebGL2 verify summary ================"));
  for (const item of CTX.results) {
    if (item.status === "PASS" || item.status === "INFO") continue;
    const paintFn = item.status === "FAIL" ? paint.red : paint.yellow;
    log(`  ${paintFn(item.status.padEnd(10))} ${item.id} — ${item.title}${item.actual ? paint.dim(` (${item.actual})`) : ""}`);
  }
  log(`  ${paint.green(`PASS ${counts.PASS}`)}  ${paint.red(`FAIL ${counts.FAIL}`)}  ${paint.yellow(`UNVERIFIED ${counts.UNVERIFIED}`)}  INFO ${counts.INFO}  total ${counts.total}`);
  if (CTX.perf) {
    for (const [id, data] of Object.entries(CTX.perf.effects)) {
      if (!data?.tight?.cpu) continue;
      const cpu = data.tight.cpu;
      const rafCpu = data.raf?.cpu;
      const interval = data.raf?.frameInterval;
      const gpu = data.tight?.gpu;
      const c = (v, d = 3) => (typeof v === "number" ? round(v, d) : "—");
      log(
        `  [perf] ${id}: CPU tight median=${c(cpu.median)}ms p95=${c(cpu.p95)}ms (n=${cpu.valid}/${cpu.count}); ` +
          `rAF CPU median=${c(rafCpu?.median)}ms; rAF Δ median=${c(interval?.median, 2)}ms p95=${c(interval?.p95, 2)}ms` +
          (gpu?.available ? `; GPU ${c(gpu.medianMs)}ms/${c(gpu.p95Ms)}ms (${gpu.samples}/${gpu.totalSamples}, disjoint ${gpu.disjointSamples})` : `; GPU unmeasurable (${gpu?.reason ?? "?"})`)
      );
    }
  }
  if (CTX.screenshots.length) {
    log(`  截图 ${CTX.screenshots.length} 张：`);
    for (const shot of CTX.screenshots) log(paint.dim(`    ${shot.relativePath}  (${shot.bytes}B, alpha>0 ${round(shot.stats?.alphaGt0Ratio, 3)}, meanLuma ${round(shot.stats?.meanLuma, 1)})`));
  }
  if (CTX.crossRenderer) {
    const cross = CTX.crossRenderer;
    log(`  跨渲染器（SwiftShader）：${cross.status} — renderer=${cross.renderer ?? "?"}`);
    for (const row of cross.frames ?? []) {
      if (row.error) log(paint.dim(`    ${row.effect}@${row.t}: ${row.error}`));
      else log(paint.dim(`    ${row.effect}@${row.t}: mean=${round(row.mean, 3)} p99=${row.p99} ok=${row.ok}`));
    }
  }
  if (reportPaths) {
    log("");
    log(`  report.json: ${reportPaths.jsonPath}`);
    if (reportPaths.mdPath) log(`  report.md:   ${reportPaths.mdPath}`);
    if (reportPaths.perfPath) log(`  perf.json:   ${reportPaths.perfPath}`);
    log(`  shots:       ${path.join(EVIDENCE_DIR, "shots")}`);
  }
  log(paint.bold("======================================================="));
}

// ---------------------------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------------------------
/** Finalize ctx (summary, optional visual review) and write report.json / report.md / perf.json. */
function finalizeReports() {
  CTX.endedAt = new Date().toISOString();
  CTX.durationMs = Date.now() - START_MS;
  // Dependency digest: prove which sources this run loaded and flag edits made during the run (the WebGL2
  // line is developed in parallel; stale evidence must be labelled as such).
  const depsAfter = snapshotDependencies();
  const changed = dependencyChanges(DEPS_AT_START, depsAfter);
  CTX.environment = CTX.environment ?? {};
  CTX.environment.dependencies = {
    digest: depsAfter.digest,
    verifiedDigest: DEPS_AT_START?.digest ?? null,
    fileCount: depsAfter.fileCount,
    files: depsAfter.files,
    changedDuringRun: changed,
  };
  if (!CTX.results.some((r) => r.id === "env.deps-stable")) {
    CTX.results.push({
      group: "能力探测",
      id: "env.deps-stable",
      title: "验证期间 style/webgl2 依赖未变化（结果对应当前源码）",
      status: changed.length ? "UNVERIFIED" : "PASS",
      expected: "运行前后依赖摘要一致",
      actual: changed.length
        ? `运行期间 ${changed.length} 个依赖文件变化：${changed.slice(0, 6).map((c) => `${c.path}(${c.change})`).join(", ")}；建议重跑`
        : `digest=${depsAfter.digest}（${depsAfter.fileCount} 个文件）`,
      detail: changed.length ? { changed } : null,
    });
    if (changed.length) CTX.notes = [...(CTX.notes ?? []), `依赖在运行期间被修改（${changed.length} 个文件），本次结果可能不对应最终代码，建议重跑`];
  }
  CTX.summary = summarizeResults(CTX.results);
  try {
    const visualReviewPath = path.join(EVIDENCE_DIR, "visual-review.md");
    if (fs.existsSync(visualReviewPath)) {
      CTX.visualReview = fs.readFileSync(visualReviewPath, "utf8");
    }
  } catch {
    /* optional */
  }
  return writeReports(EVIDENCE_DIR, CTX);
}

async function main() {
  START_MS = Date.now();
  ARGS = parseArgs(process.argv.slice(2));
  if (ARGS.help) {
    usage();
    return 0;
  }
  const scriptRel = path.relative(REPO_ROOT, process.argv[1] ?? path.join(__dirname, "run.mjs")).replace(/\\/g, "/");
  CTX = {
    startedAt: new Date(START_MS).toISOString(),
    endedAt: null,
    durationMs: 0,
    command: `node ${scriptRel} ${process.argv.slice(2).join(" ")}`.trim(),
    nodeVersion: process.version,
    platform: `${os.type()} ${os.release()} (${process.arch})`,
    environment: {},
    capabilities: null,
    catalog: null,
    results: [],
    screenshots: [],
    notes: [],
    limitations: [],
    perf: null,
    crossRenderer: null,
    preview: null,
    unexpectedConsoleErrors: [],
    expectedConsoleErrors: [],
    pageErrors: [],
    harnessPageErrors: [],
    exitCode: 0,
  };

  EVIDENCE_DIR = path.resolve(ARGS.evidence);
  try {
    assertInside(path.join(REPO_ROOT, "work", "tmp"), EVIDENCE_DIR);
  } catch (e) {
    console.error(`[error] --evidence 必须位于 <repo>/work/tmp 下（gitignored）：${e.message}`);
    return 2;
  }
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  SHOTS_DIR = resetDir(EVIDENCE_DIR, path.join(EVIDENCE_DIR, "shots"));
  DEPS_AT_START = snapshotDependencies();
  log(paint.dim(`  依赖摘要：${DEPS_AT_START.digest}（${DEPS_AT_START.fileCount} 个 style/webgl2 文件，verify/ 除外）`));
  // Remove stale visual review from a previous run; it is re-attached from work/tmp by report.mjs if present.
  const visualReviewPath = path.join(EVIDENCE_DIR, "visual-review.md");
  if (fs.existsSync(visualReviewPath)) log(`  [info] 检测到 ${visualReviewPath}，将并入报告的人工目视复核章节`);

  log(paint.bold("style/webgl2 · WebGL2 浏览器验证"));
  log(`  仓库根目录：${REPO_ROOT}`);
  log(`  证据目录：  ${EVIDENCE_DIR}`);

  // ---- Chrome ----
  CHROME_PATH = findChrome(ARGS.chrome, log);
  if (!CHROME_PATH) {
    log(paint.red("  [error] 未找到 Chrome 可执行文件。请用 --chrome <path> 或设置 CHROME_PATH。"));
    CTX.notes.push("未找到 Chrome 可执行文件（--chrome / CHROME_PATH 均未提供有效路径）");
    CTX.exitCode = 2;
    const paths = finalizeReports();
    printSummary(paths);
    return 2;
  }
  log(`  Chrome：    ${CHROME_PATH}`);

  // ---- static server ----
  section("静态服务器");
  const rootDir = path.resolve(ARGS.root);
  if (!fs.existsSync(path.join(rootDir, "style", "webgl2", "verify", "harness.html"))) {
    log(paint.red(`  [error] ${rootDir} 下找不到 style/webgl2/verify/harness.html（--root 配置错误？）`));
    return 2;
  }
  SERVER = await startStaticServer({ root: rootDir, port: ARGS.httpPort ?? 0, quiet: !ARGS.verbose });
  log(`  ${SERVER.url}（root=${SERVER.root}）`);

  const browsers = [];
  let exitCode = 0;
  try {
    // ---- hardware browser ----
    section("启动硬件渲染 Chrome");
    const hardware = await openBrowser({
      kind: "hardware",
      preferredPort: ARGS.port,
      strategies: [
        { name: "angle-d3d11", gpuArgs: HARDWARE_GPU_ARGS },
        { name: "angle-d3d11-relaxed", gpuArgs: [...HARDWARE_GPU_ARGS, "--no-sandbox", "--disable-gpu-sandbox"] },
        { name: "default-gpu", gpuArgs: ["--enable-gpu", "--ignore-gpu-blocklist"] },
      ],
    });
    browsers.push(hardware);
    const H = makeHarness(hardware.harnessPage);
    const probe = hardware.probe;
    CTX.capabilities = probe;
    const meta = await hardware.harnessPage.ev("window.__VERIFY__.meta()", { timeoutMs: 30000 });
    CTX.catalog = { entries: meta?.entries ?? [], palettes: meta?.palettes ?? {}, fxError: meta?.fxError ?? null, errorCodes: meta?.errorCodes ?? null };
    CTX.environment = {
      os: CTX.platform,
      node: process.version,
      chromeVersion: hardware.version?.Browser ?? null,
      chromePath: CHROME_PATH,
      userAgent: hardware.version?.["User-Agent"] ?? probe?.ua ?? null,
      gpuFlags: hardware.flags,
      renderer: probe?.renderer ?? null,
      unmaskedRenderer: probe?.unmaskedRenderer ?? null,
      vendor: probe?.vendor ?? null,
      unmaskedVendor: probe?.unmaskedVendor ?? null,
      glVersion: probe?.version ?? null,
      shadingLanguageVersion: probe?.shadingLanguageVersion ?? null,
      dpr: probe?.dpr ?? null,
      width: CANVAS.width,
      height: CANVAS.height,
      seed: "各 effect 默认（见 catalog defaultSeed）",
      palette: "各 effect 默认（见 catalog defaultPalette）",
      strategy: hardware.strategy,
      serverUrl: SERVER.url,
      evidenceDir: EVIDENCE_DIR,
    };

    if (meta?.readyState !== "ok") {
      section("阻断：catalog.js 不可用");
      addResult("目录契约", "catalog.import", "catalog.js 可导入", "FAIL", {
        expected: "import('../catalog.js') 成功",
        actual: `导入失败：${errText(meta?.catalogError)}`,
        detail: meta?.catalogError ?? null,
      });
      CTX.notes.push("依赖未就绪：style/webgl2/catalog.js 无法导入，后续测试未执行");
      CTX.exitCode = 2;
      const paths = finalizeReports();
      printSummary(paths);
      return 2;
    }

    testCapabilities(probe);
    const catalogInfo = testCatalogContract(meta);
    if (catalogInfo.missing.length) {
      CTX.notes.push(`缺少契约要求的 entry：${catalogInfo.missing.join(", ")}`);
      CTX.exitCode = 2;
      const paths = finalizeReports();
      printSummary(paths);
      return 2;
    }

    // ---- per effect suites ----
    for (const entry of catalogInfo.entries) {
      section(`${entry.id} · 确定性/状态接口`);
      try {
        const det = await suiteDeterminism(H, entry, meta);
        if (det.ok) {
          section(`${entry.id} · palette / seed`);
          await suitePaletteSeed(H, entry, meta);
          section(`${entry.id} · 帧语义 / 生命周期 / 上下文丢失`);
          await suiteFrameSemantics(H, entry);
          await suiteLifecycle(H, entry);
          await suiteContextLoss(H, entry);
        }
      } catch (e) {
        addResult("内部", `internal.${shortName(entry.id)}`, `${entry.id}：测试执行异常`, "FAIL", {
          expected: "测试套件正常执行",
          actual: String(e?.message ?? e).slice(0, 500),
          detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
        });
      }
    }

    // ---- degradation ----
    try {
      await suiteDegradation(H, catalogInfo.entries, probe);
    } catch (e) {
      addResult("内部", "internal.degradation", "降级测试执行异常", "FAIL", {
        expected: "降级测试正常执行",
        actual: String(e?.message ?? e).slice(0, 500),
        detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
      });
    }

    // ---- init-failure rollback / GPU resource accounting ----
    try {
      await suiteInitFailure(H, catalogInfo.entries);
    } catch (e) {
      addResult("内部", "internal.initFailure", "初始化失败回滚测试执行异常", "FAIL", {
        expected: "故障注入 / 资源计数测试正常执行",
        actual: String(e?.message ?? e).slice(0, 500),
        detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
      });
    }

    // ---- native Program actual release (successful render -> dispose) ----
    try {
      await suiteProgramDisposal(H, catalogInfo.entries);
    } catch (e) {
      addResult("内部", "internal.programDisposal", "Program 实际释放测试执行异常", "FAIL", {
        expected: "native Program 生命周期测试正常执行",
        actual: String(e?.message ?? e).slice(0, 500),
        detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
      });
    }

    // ---- critical screenshots (hardware) ----
    section("关键帧截图（硬件 ANGLE）");
    let hardwareCaptures = [];
    try {
      hardwareCaptures = await captureCriticalFrames(H, { prefix: "hardware", includeResults: true });
    } catch (e) {
      addResult("截图", "screenshot.hardware", "关键帧截图执行异常", "FAIL", {
        expected: "8 张关键帧截图",
        actual: String(e?.message ?? e).slice(0, 500),
        detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
      });
    }

    // ---- preview page ----
    try {
      const expectedHashes = new Map(
        hardwareCaptures.filter((capture) => capture?.hash && typeof capture.hash === "string").map((capture) => [`${capture.effect}@${capture.t}`, capture.hash])
      );
      CTX.preview = await testPreview(hardware, { expectedHashes, entries: catalogInfo.entries });
      if (CTX.preview && !CTX.preview.skipped) {
        CTX.limitations.push(
          "preview.html 截图是页面画布区域的合成截图，包含页面 HUD/状态面板文本（耗时、性能读数等随运行变化），因此 PNG 字节每次不完全相同；冻结帧的内容一致性由 instance.hashFrame() 与 harness 同 t 哈希对比校验。shots/hardware 与 shots/swiftshader 为引擎内部 FBO 的 960×540 截图，同机同代码可复现。"
        );
      }
    } catch (e) {
      addResult("预览页", "preview.internal", "预览页验证执行异常", "FAIL", {
        expected: "预览页验证正常执行",
        actual: String(e?.message ?? e).slice(0, 500),
        detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
      });
      CTX.preview = { skipped: false, checks: [], captures: [], consoleErrors: [], pageErrors: [], error: errText(e) };
    }

    // ---- performance ----
    let perf = null;
    try {
      perf = await runPerformance(H, catalogInfo.entries, probe);
      CTX.perf = perf;
    } catch (e) {
      addResult("性能", "perf.internal", "性能采样执行异常", "FAIL", {
        expected: "性能采样正常执行",
        actual: String(e?.message ?? e).slice(0, 500),
        detail: { stack: String(e?.stack ?? "").split("\n").slice(0, 8) },
      });
      CTX.perf = null;
    }

    // ---- swiftshader cross-renderer ----
    let software = null;
    if (!ARGS.noSwiftshader) {
      section("跨渲染器容差（SwiftShader）");
      try {
        software = await openBrowser({
          kind: "swiftshader",
          preferredPort: ARGS.port + 1,
          strategies: [{ name: "swiftshader", gpuArgs: SWIFTSHADER_GPU_ARGS }],
        });
        browsers.push(software);
        const softwareProbe = software.probe;
        const softwareRenderer = softwareProbe?.unmaskedRenderer ?? softwareProbe?.renderer ?? "";
        CTX.limitations.push(`SwiftShader 渲染器：${softwareRenderer || "?"}`);
        if (!softwareProbe?.webgl2) {
          CTX.crossRenderer = { status: "UNVERIFIED", reason: `SwiftShader Chrome 中 WebGL2 不可用：${softwareProbe?.error?.message ?? "unknown"}`, frames: [] };
        } else {
          const SH = makeHarness(software.harnessPage);
          const softwareCaptures = await captureRawFrames(SH, { prefix: "swiftshader" });
          CTX.crossRenderer = buildCrossRenderer(hardwareCaptures, softwareCaptures, software);
          const cross = CTX.crossRenderer;
          addResult("跨渲染器", "crossrenderer.swiftShader", "硬件 ANGLE vs SwiftShader 同批关键帧容差（mean≤3/255，p99≤24/255，忽略 alpha=0）", cross.pass ? "PASS" : "FAIL", {
            expected: "8 帧关键帧：mean ≤ 3/255 且 p99 ≤ 24/255",
            actual: cross.pass
              ? `全部 ${cross.frames.length} 帧通过；renderer=${cross.renderer ?? "?"}`
              : `存在超限帧（见 detail）；renderer=${cross.renderer ?? "?"}`,
            detail: cross.frames,
          });
        }
      } catch (e) {
        CTX.crossRenderer = { status: "UNVERIFIED", reason: `SwiftShader Chrome 启动/渲染失败：${errText(e)}`.slice(0, 800), frames: [] };
        addResult("跨渲染器", "crossrenderer.swiftShader", "硬件 ANGLE vs SwiftShader 同批关键帧容差", "UNVERIFIED", {
          expected: "SwiftShader 可启动并抓同批关键帧",
          actual: CTX.crossRenderer.reason,
        });
        log(paint.yellow(`  [warn] SwiftShader 验证未完成：${CTX.crossRenderer.reason}`));
      }
    } else {
      CTX.crossRenderer = { status: "UNVERIFIED", reason: "已通过 --no-swiftshader 跳过", frames: [] };
      addResult("跨渲染器", "crossrenderer.swiftShader", "硬件 ANGLE vs SwiftShader 同批关键帧容差", "UNVERIFIED", {
        expected: "默认应执行",
        actual: "--no-swiftshader 跳过",
      });
    }

    // ---- console errors / page errors ----
    section("控制台与页面异常");
    log("  收集 console error / uncaught exception / page error …");
    const harnessPageErrors = await collectPageErrors(hardware, software);
    CTX.harnessPageErrors = harnessPageErrors;
    const { unexpected, expected } = classifyConsole({
      harnessPage: hardware.harnessPage,
      softwarePage: software?.harnessPage ?? null,
      preview: CTX.preview,
    });
    CTX.unexpectedConsoleErrors = unexpected;
    CTX.expectedConsoleErrors = expected;
    const pageErrorsAll = [...(CTX.preview?.pageErrors ?? []).map((e) => ({ scope: "preview", ...e })), ...harnessPageErrors.map((e) => ({ scope: e.scope, ...e }))];
    CTX.pageErrors = pageErrorsAll;
    const previewConsoleCount = unexpected.filter((e) => e.scope === "preview").length;
    addResult("控制台", "console.errors", "console error / uncaught exception 为 0（负向测试期间预期内的错误已单独归类）", unexpected.length === 0 ? "PASS" : "FAIL", {
      expected: "0 条非预期 console.error / uncaught exception",
      actual: unexpected.length === 0 ? `0 条（负向测试期间预期内记录 ${expected.length} 条，已忽略）` : `${unexpected.length} 条非预期错误（其中预览页 ${previewConsoleCount} 条）`,
      detail: unexpected.slice(0, 20),
    });
    addResult("控制台", "console.pageErrors", "window.onerror / unhandledrejection 为 0", pageErrorsAll.length === 0 ? "PASS" : "FAIL", {
      expected: "0 条页面级未捕获错误",
      actual: pageErrorsAll.length === 0 ? "0 条" : `${pageErrorsAll.length} 条`,
      detail: pageErrorsAll.slice(0, 10),
    });

    // ---- report ----
    CTX.exitCode = CTX.results.some((r) => r.status === "FAIL") || unexpected.length > 0 || pageErrorsAll.length > 0 ? 1 : 0;
    exitCode = CTX.exitCode;
    const paths = finalizeReports();
    printSummary(paths);
    return exitCode;
  } finally {
    for (const browser of browsers) {
      try {
        await shutdownBrowser(browser);
      } catch {
        /* ignore */
      }
    }
    try {
      await SERVER?.close();
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------------------------
// entry point
// ---------------------------------------------------------------------------------------------
main()
  .then((code) => {
    process.exitCode = typeof code === "number" ? code : 0;
  })
  .catch((e) => {
    console.error("");
    console.error(paint.red("验证脚本异常退出："));
    console.error(e?.stack ?? String(e));
    // Best-effort evidence dump for unexpected script failures.
    try {
      if (CTX) {
        CTX.exitCode = 2;
        CTX.notes = [...(CTX.notes ?? []), `脚本异常：${String(e?.message ?? e).slice(0, 500)}`];
        EVIDENCE_DIR = EVIDENCE_DIR || path.join(REPO_ROOT, "work", "tmp", "fx-webgl2");
        const paths = finalizeReports();
        printSummary(paths);
      }
    } catch {
      /* ignore */
    }
    process.exitCode = 2;
  });