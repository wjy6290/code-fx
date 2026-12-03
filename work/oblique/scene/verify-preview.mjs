#!/usr/bin/env node
// 预览页无头浏览器验证脚本（零依赖，需要本机 Chrome/Edge）
//
//   node work/oblique/scene/verify-preview.mjs
//   node work/oblique/scene/verify-preview.mjs --port 8141 --out work/tmp/oblique-scene
//   CHROME="/path/to/chrome" node work/oblique/scene/verify-preview.mjs
//
// 做三件事：
//   1. 用现有 runtime/serve.mjs 起静态服务（服务仓库根）；
//   2. 用 Chrome headless 打开预览页的多个 URL，读取页面里的 <pre id="state-json">
//      （HTTP 状态、JS errors、排序顺序、canvas 像素 hash、浏览器自检结果）；
//   3. 断言确定性 / 任意时间跳转 / 八方向 / 石柱前后遮挡 / 一次结束为空，并保存截图。
//
// 截图默认写到 work/tmp/oblique-scene/（.gitignore 覆盖 work/tmp/）。

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..");

function parseArgs(argv) {
  const options = { port: 8137, out: join(ROOT, "work", "tmp", "oblique-scene") };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === "--port" || arg === "-p") && argv[i + 1]) options.port = Number(argv[i + 1]);
    else if ((arg === "--out" || arg === "-o") && argv[i + 1]) options.out = resolve(ROOT, argv[i + 1]);
  }
  return options;
}

function findChrome() {
  const candidates = [
    process.env.CHROME,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  for (const command of ["chrome", "google-chrome", "chromium", "msedge"]) {
    const probe = spawnSync(command, ["--version"], { encoding: "utf8", windowsHide: true });
    if (!probe.error && probe.status === 0) return command;
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function decodeHtml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractState(dom, url) {
  const match = dom.match(/<pre id="state-json"[^>]*>([\s\S]*?)<\/pre>/);
  if (!match) throw new Error(`${url}: 页面里没有 state-json（预览页可能未加载成功）`);
  const raw = decodeHtml(match[1]).trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${url}: state-json 不是合法 JSON：${error.message}\n${raw.slice(0, 500)}`);
  }
}

async function startServer(port) {
  const child = spawn(process.execPath, ["runtime/serve.mjs", String(port)], {
    cwd: ROOT,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    output += chunk.toString();
  });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (output.includes("serving repo root")) return { child, output: () => output };
    const exit = child.exitCode;
    if (exit !== null) throw new Error(`runtime/serve.mjs 启动失败（exit ${exit}）：\n${output}`);
    await sleep(60);
  }
  child.kill();
  throw new Error(`runtime/serve.mjs 启动超时：\n${output}`);
}

const CASES = [
  {
    name: "fireball-debug",
    url: "?sample=fixture-fireball&facing=se&t=1.2&paused=1&debug=1&seed=7&selftest=1&hash=1",
    expect: { sampleId: "fixture-fireball", t: 1.2, debug: true, selftest: true },
  },
  {
    name: "reference-ui-recovery",
    url: "?sample=fixture-fireball&facing=se&t=0.9&paused=1&hash=1&reftest=1",
    expect: { sampleId: "fixture-fireball", t: 0.9, referenceUiTest: true },
  },
  {
    name: "fireball-flight",
    url: "?sample=fixture-fireball&facing=e&t=1.18&paused=1&seed=7&hash=1",
    expect: { sampleId: "fixture-fireball", t: 1.18, debug: false },
  },
  {
    name: "occlusion-behind",
    url: "?sample=fixture-occlusion&facing=s&t=0.1&paused=1&debug=1&hash=1",
    expect: { sampleId: "fixture-occlusion", t: 0.1, debug: true, occlusion: "behind" },
  },
  {
    name: "occlusion-front",
    url: "?sample=fixture-occlusion&facing=s&t=1.6&paused=1&debug=1&hash=1",
    expect: { sampleId: "fixture-occlusion", t: 1.6, debug: true, occlusion: "front" },
  },
  {
    name: "direction-ne",
    url: "?sample=fixture-direction&facing=ne&t=0.75&paused=1&debug=0&hash=1",
    expect: { sampleId: "fixture-direction", t: 0.75, facingId: "ne" },
  },
  {
    name: "direction-sw",
    url: "?sample=fixture-direction&facing=sw&t=0.75&paused=1&debug=0&hash=1",
    expect: { sampleId: "fixture-direction", t: 0.75, facingId: "sw" },
  },
  {
    name: "pose-north",
    url: "?sample=fixture-direction&facing=n&t=0.38&paused=1&debug=1&hash=1",
    expect: { sampleId: "fixture-direction", t: 0.38, facingId: "n", debug: true },
  },
  {
    name: "pose-nw",
    url: "?sample=fixture-direction&facing=nw&t=0.38&paused=1&debug=1&hash=1",
    expect: { sampleId: "fixture-direction", t: 0.38, facingId: "nw", debug: true },
  },
  {
    name: "seek-a",
    url: "?sample=fixture-fireball&facing=e&t=0.2&paused=1&seed=3&hash=1",
    expect: { sampleId: "fixture-fireball", t: 0.2 },
  },
  {
    name: "seek-b",
    url: "?sample=fixture-fireball&facing=e&t=1.7&paused=1&seed=3&hash=1",
    expect: { sampleId: "fixture-fireball", t: 1.7 },
  },
  {
    name: "seek-a-again",
    url: "?sample=fixture-fireball&facing=e&t=0.2&paused=1&seed=3&hash=1",
    expect: { sampleId: "fixture-fireball", t: 0.2 },
  },
];

function chromeArgs(profileDir, extra) {
  return [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--hide-scrollbars",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profileDir}`,
    "--window-size=1440,1000",
    ...extra,
  ];
}

function runChrome(chrome, args, timeout = 90_000) {
  const result = spawnSync(chrome, args, { encoding: "utf8", timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`Chrome 启动失败：${result.error.message}`);
  if (result.status !== 0 && !result.stdout) {
    throw new Error(`Chrome 退出码 ${result.status}：${result.stderr || "(无输出)"}`);
  }
  return result;
}

function dumpDom(chrome, profileDir, url) {
  const result = runChrome(chrome, chromeArgs(profileDir, ["--virtual-time-budget=2500", "--dump-dom", url]));
  return result.stdout;
}

function screenshot(chrome, profileDir, url, filePath) {
  runChrome(chrome, chromeArgs(profileDir, ["--virtual-time-budget=2500", `--screenshot=${filePath}`, url]));
  if (!existsSync(filePath) || statSync(filePath).size < 1024) {
    throw new Error(`截图失败或文件过小：${filePath}`);
  }
}

// ---------------------------------------------------------------------------
// 断言
// ---------------------------------------------------------------------------

const checks = [];
function check(name, fn) {
  try {
    const detail = fn();
    checks.push({ name, ok: true, detail: detail === undefined ? "" : String(detail) });
    console.log(`ok   - ${name}${detail ? ` (${detail})` : ""}`);
  } catch (error) {
    checks.push({ name, ok: false, detail: error?.message ?? String(error) });
    console.error(`FAIL - ${name}\n       ${error?.message ?? error}`);
  }
}

function approx(actual, expected, epsilon = 1e-3) {
  return Math.abs(actual - expected) <= epsilon;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const chrome = findChrome();
  if (!chrome) {
    console.error("找不到 Chrome/Edge。请安装 Chrome，或通过 CHROME=/path/to/chrome 指定。");
    process.exitCode = 2;
    return;
  }
  console.log(`chrome: ${chrome}`);
  console.log(`端口: ${options.port}`);

  const stateByCase = new Map();
  const profileDir = mkdtempSync(join(tmpdir(), "oblique-preview-"));
  mkdirSync(options.out, { recursive: true });
  let server = null;
  try {
    server = await startServer(options.port);
    const base = `http://127.0.0.1:${options.port}/work/oblique/scene/preview.html`;

    for (const item of CASES) {
      const url = base + item.url;
      console.log(`\n# ${item.name}`);
      console.log(`  ${url}`);
      const dom = dumpDom(chrome, profileDir, url);
      const state = extractState(dom, url);
      stateByCase.set(item.name, state);

      check(`${item.name}: 页面无 JS 错误`, () => {
        if (state.errorsCount !== 0) throw new Error(`errorsCount=${state.errorsCount}: ${JSON.stringify(state.errorMessages)}`);
        if (state.ok !== true) throw new Error("state.ok 不为 true");
        return `selftest=${state.selftest ? state.selftest.length : 0} checks`;
      });
      check(`${item.name}: 样板/时间正确`, () => {
        if (state.sampleId !== item.expect.sampleId) throw new Error(`sampleId=${state.sampleId}`);
        if (!approx(state.t, item.expect.t)) throw new Error(`t=${state.t}`);
        if (item.expect.debug !== undefined && state.debug !== item.expect.debug) throw new Error(`debug=${state.debug}`);
        if (item.expect.facingId && state.facingId !== item.expect.facingId) throw new Error(`facingId=${state.facingId}`);
        return `t=${state.t} hash=${state.hash}`;
      });
      check(`${item.name}: 场景排序包含角色与石柱`, () => {
        for (const label of ["caster", "target", "pillar"]) {
          if (!state.worldOrder.includes(label)) throw new Error(`排序里缺少 ${label}: ${JSON.stringify(state.worldOrder)}`);
        }
        return state.worldOrder.join(" < ");
      });

      if (item.expect.occlusion) {
        check(`${item.name}: 石柱前后遮挡顺序正确`, () => {
          const pillar = state.worldOrder.indexOf("pillar");
          const wisp = state.worldOrder.indexOf("world#3");
          if (wisp < 0 || pillar < 0) throw new Error(`找不到灵体/石柱：${JSON.stringify(state.worldOrder)}`);
          if (item.expect.occlusion === "behind" && !(wisp < pillar)) throw new Error(`t=0.1 灵体应在柱后：${JSON.stringify(state.worldOrder)}`);
          if (item.expect.occlusion === "front" && !(wisp > pillar)) throw new Error(`t=1.6 灵体应在柱前：${JSON.stringify(state.worldOrder)}`);
          return `wisp=${wisp} pillar=${pillar}`;
        });
      }

      if (item.expect.selftest) {
        check(`${item.name}: 浏览器内自检全部通过`, () => {
          if (!Array.isArray(state.selftest) || state.selftest.length < 19) throw new Error(`selftest 数量=${state.selftest?.length}`);
          const failed = state.selftest.filter((entry) => !entry.ok);
          if (failed.length > 0) throw new Error(failed.map((entry) => `${entry.name}: ${entry.detail}`).join("; "));
          const names = state.selftest.map((entry) => entry.name).join(" | ");
          for (const keyword of [
            "手部/胸口",
            "靴底与脚点",
            "历史帧重绘",
            "路径隔离",
            "异步原版播放器生命周期",
            "真实 Canvas：慢 A 切快 B",
            "真实 Canvas：当前 ready 拒绝",
            "真实 Canvas：过期 ready 拒绝",
          ]) {
            if (!names.includes(keyword)) throw new Error(`自检缺少「${keyword}」回归项`);
          }
          return `${state.selftest.length}/${state.selftest.length} pass`;
        });
        check(`${item.name}: 调试叠层标记存在`, () => {
          if (!state.debugMarkers || !state.debugMarkers.sortAnchors) throw new Error("缺少 debugMarkers");
          return `排序锚点 ${state.debugMarkers.sortAnchors} / 地面投影 ${state.debugMarkers.worldProjections}`;
        });
      }

      check(`${item.name}: canvas 像素 hash 非空`, () => {
        if (typeof state.hash !== "string" || state.hash.length !== 8) throw new Error(`hash=${state.hash}`);
        if (item.expect.sampleId === "fixture-fireball" && !state.referenceHash) throw new Error("缺少横版原版 hash");
        return `oblique=${state.hash} reference=${state.referenceHash}`;
      });
      check(`${item.name}: 首屏原版播放器只创建一次且已就绪`, () => {
        const reference = state.reference;
        if (!reference) throw new Error("state 缺少 reference 统计");
        if (reference.initialCreates !== 1) throw new Error(`reference.initialCreates=${reference.initialCreates}（首屏应只创建一次）`);
        if (reference.status !== "ready" || reference.ready !== true) throw new Error(`reference.status=${reference.status}`);
        if (!reference.error) return `initialCreates=1 ready=${reference.ready}`;
        throw new Error(`reference.error=${reference.error}`);
      });
      if (item.expect.referenceUiTest) {
        check(`${item.name}: 页面级原版失败/恢复的覆盖层+快照+错误面板一致`, () => {
          const uiChecks = state.referenceUiChecks;
          if (!Array.isArray(uiChecks) || uiChecks.length < 4) throw new Error(`referenceUiChecks 数量=${uiChecks?.length}`);
          const failed = uiChecks.filter((entry) => !entry.ok);
          if (failed.length > 0) throw new Error(failed.map((entry) => `${entry.name}: ${entry.detail}`).join("; "));
          if (state.reference.status !== "ready" || state.reference.error !== null) {
            throw new Error(`恢复后 reference=${JSON.stringify(state.reference)}`);
          }
          if (state.errorsCount !== 0) throw new Error(`横版失败被计成 JS error：${state.errorsCount}`);
          return `${uiChecks.length}/${uiChecks.length} pass；status=${state.reference.status} error=null`;
        });
      }
    }

    // 跨页面稳定性 / 方向差异
    check("确定性：同 URL 两次加载得到同一像素 hash", () => {
      const a = stateByCase.get("seek-a");
      const again = stateByCase.get("seek-a-again");
      if (!a.hash || a.hash !== again.hash) throw new Error(`hash 不一致：${a.hash} vs ${again.hash}`);
      return a.hash;
    });
    check("任意时间跳转：0.2 / 1.7 / 0.2 的 hash 可复现且前后不同", () => {
      const a = stateByCase.get("seek-a");
      const b = stateByCase.get("seek-b");
      if (a.hash === b.hash) throw new Error("不同时间的 hash 不应相同");
      return `${a.hash} != ${b.hash}`;
    });
    check("八方向：ne 与 sw 在同一秒数下画面不同", () => {
      const ne = stateByCase.get("direction-ne");
      const sw = stateByCase.get("direction-sw");
      if (!ne.hash || !sw.hash || ne.hash === sw.hash) throw new Error("两个方向画面相同");
      return `${ne.hash} vs ${sw.hash}`;
    });
    check("样板清单包含 3 个独立夹具", () => {
      const state = stateByCase.get("fireball-debug");
      const fixtures = state.availableSamples.filter((sample) => sample.source === "fixture");
      if (fixtures.length !== 3) throw new Error(`夹具数量=${fixtures.length}`);
      return fixtures.map((sample) => sample.id).join(", ");
    });

    // 截图证据
    console.log("\n# 截图");
    const shotNames = [
      "fireball-debug",
      "fireball-flight",
      "occlusion-behind",
      "occlusion-front",
      "direction-ne",
      "direction-sw",
      "pose-north",
      "pose-nw",
    ];
    const screenshots = [];
    for (const name of shotNames) {
      const item = CASES.find((entry) => entry.name === name);
      const file = join(options.out, `${name}.png`);
      screenshot(chrome, profileDir, base + item.url, file);
      const size = statSync(file).size;
      console.log(`  ${file} (${Math.round(size / 1024)} KB)`);
      screenshots.push({ name, file, bytes: size });
      checks.push({ name: `截图 ${name}`, ok: true, detail: file });
    }

    const failed = checks.filter((entry) => !entry.ok);
    const report = {
      generatedAt: new Date().toISOString(),
      chrome,
      port: options.port,
      base,
      checks,
      failures: failed.map((entry) => ({ name: entry.name, detail: entry.detail })),
      states: [...stateByCase.entries()].map(([name, state]) => ({
        name,
        sampleId: state.sampleId,
        sampleSource: state.sampleSource,
        t: state.t,
        duration: state.duration,
        facingId: state.facingId,
        debug: state.debug,
        errorsCount: state.errorsCount,
        reference: state.reference,
        worldOrder: state.worldOrder,
        debugMarkers: state.debugMarkers,
        selftest: state.selftest,
        referenceUiChecks: state.referenceUiChecks,
        hash: state.hash,
        referenceHash: state.referenceHash,
      })),
      screenshots,
    };
    const reportFile = join(options.out, "verify-report.json");
    writeFileSync(reportFile, JSON.stringify(report, null, 2), "utf8");
    console.log(`\n报告：${reportFile}`);

    console.log(`\n${failed.length === 0 ? "✓" : "✗"} ${checks.length - failed.length}/${checks.length} checks passed`);
    if (failed.length > 0) process.exitCode = 1;
    console.log(`截图目录：${options.out}`);
  } finally {
    server?.child?.kill();
    await sleep(150);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* Chrome 可能仍占用 profile，忽略 */
    }
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});