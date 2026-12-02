#!/usr/bin/env node
// style/canvas2d/verify.mjs — 卡通风格线两个新特效的可重复浏览器验证入口（零依赖，Node + Chrome DevTools Protocol）。
//
// 做什么：
//   1) Node 侧先 import style/canvas2d/catalog.js，校验两条注册记录的字段/ID/时长/锚点；
//   2) 起一个静态服务器（style/canvas2d/serve.mjs）和 headless Chrome（复用已开的 CDP 端口也行）；
//   3) 在 preview.html 里跑页面自检（确定性 / seek / 换 seed / 换配色 / 空帧 / 缩放 / 反复创建释放 / JS 错误）；
//   4) 通过 window.__PREVIEW__ 独立复算关键帧指标 + 保存关键帧 PNG（透明特效层 + 背景合成）；
//   5) 跑 960×540 紧循环 bench（shadowBlur 开/关）；
//   6) 回访 demo.html，确认现有 Ember Slash 入口与页面自检未被破坏；
//   7) 结果写 work/tmp/canvas2d-fx-verify/report.json，失败返回非零。
//
// 用法：
//   node style/canvas2d/verify.mjs                 # 全量（两项特效 + Ember 回归）
//   node style/canvas2d/verify.mjs --only lightning
//   node style/canvas2d/verify.mjs --only lightning --out work/tmp/verify-lightning
//   node style/canvas2d/verify.mjs --server-port 8131 --cdp-port 9334 --chrome "C:\\...\\chrome.exe" --keep-open
//
// 说明：截图 / 日志 / report.json 都在 gitignore 的 work/tmp/ 下，可随时再生。
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, normalize, sep } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url)); // style/canvas2d
const ROOT = join(HERE, "..", "..");
const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : dflt;
};
const outArg = arg("--out", "");
const OUT = outArg ? (isAbsolute(outArg) ? outArg : join(ROOT, outArg)) : join(ROOT, "work", "tmp", "canvas2d-fx-verify");
const runStartMs = Date.now();
/** 报告里的证据路径统一按「本次实际保存到的位置」记录：仓库内给相对路径，仓库外给绝对路径（正斜杠）。 */
const relPath = (p) => (p.startsWith(ROOT + sep) ? p.slice(ROOT.length + 1) : p).replaceAll("\\", "/");
const absPath = (p) => (isAbsolute(p) ? p : join(ROOT, p));
const flag = (name) => args.includes(name);
const ONLY = arg("--only", "all"); // all | lightning | fireball
const SERVER_PORT = Number(arg("--server-port", "0")) || 0; // 0 = 自动挑空闲端口
const CDP_PORT = Number(arg("--cdp-port", "9334"));
const CHROME = arg("--chrome", process.env.CHROME_PATH || "");
const KEEP_OPEN = flag("--keep-open");

const FX_KEYS = { lightning: "canvas2d:lightning-strike", fireball: "canvas2d:fireball-throw" };
const wanted = ONLY === "all" ? Object.values(FX_KEYS) : [FX_KEYS[ONLY]].filter(Boolean);
if (!wanted.length) {
  console.error(`[verify] --only 只接受 lightning | fireball | all（收到 ${ONLY}）`);
  process.exit(2);
}

const say = (...a) => console.log(...a);
mkdirSync(OUT, { recursive: true });
const failures = [];
const results = { startedAt: new Date().toISOString(), only: ONLY, browser: null, checks: [], effects: {}, perf: {}, emberDemo: null, consoleErrors: [], screenshots: {}, node: {} };
function fail(scope, msg) {
  failures.push(`${scope}: ${msg}`);
  console.error(`[FAIL] ${scope}: ${msg}`);
}
function pass(scope, msg) {
  say(`[pass] ${scope}: ${msg}`);
}

// ==============================================================================================
// 0) Node 侧：构建期 import 契约（画廊构建在 Node 里 import catalog.js，不能碰 DOM）
// ==============================================================================================
const catalogURL = pathToFileURL(join(HERE, "catalog.js")).href;
let catalog;
try {
  catalog = await import(catalogURL);
} catch (e) {
  console.error("[verify] Node import catalog.js 失败：", e);
  process.exit(1);
}
const catalogEntries = catalog.entries ?? [];
results.node = {
  importedInNode: true,
  entryCount: catalogEntries.length,
  ids: catalogEntries.map((e) => e.id),
  presets: Object.keys(catalog.PALETTE_PRESETS ?? {}),
};
for (const id of wanted) {
  const e = catalogEntries.find((x) => x.id === id);
  if (!e) { fail("node", `catalog.entries 缺少 ${id}`); continue; }
  const need = ["id", "name", "category", "duration", "loop", "size", "origin", "tags", "referenceEffectId", "create"];
  const missing = need.filter((k) => e[k] === undefined);
  if (missing.length) fail("node", `${id} 缺字段 ${missing.join(",")}`);
  if (e.loop !== false) fail("node", `${id} loop 应为 false`);
  if (!Array.isArray(e.size) || e.size.length !== 2) fail("node", `${id} size 非法`);
  if (!Array.isArray(e.origin) || e.origin.length !== 2) fail("node", `${id} origin 非法`);
  if (typeof e.duration !== "number" || e.duration <= 0) fail("node", `${id} duration 非法`);
  if (!Array.isArray(e.tags) || !e.tags.length) fail("node", `${id} tags 非法`);
  const refOk = id.includes("lightning") ? e.referenceEffectId === "pixelfx:lightning/lightning-strike" : e.referenceEffectId === "pixelfx:moves/fireball-throw";
  if (!refOk) fail("node", `${id} referenceEffectId=${e.referenceEffectId}`);
  results.node[id] = { name: e.name, category: e.category, duration: e.duration, size: e.size, origin: e.origin, referenceEffectId: e.referenceEffectId, marks: e.marks, anchors: e.anchors };
}
if (!failures.length) pass("node", `catalog.js 可被 Node import：${catalogEntries.length} 条记录`);

// ==============================================================================================
// 1) 静态服务器（仓库根目录；优先复用 8124 上已经在跑的 demo 服务器）
// ==============================================================================================
let server = null;
let serverPort = SERVER_PORT;
async function startServer(port) {
  if (!port) {
    server = createServer(serveHandler);
    await new Promise((res, rej) => { server.once("error", rej); server.listen(0, "127.0.0.1", res); });
    return server.address().port;
  }
  try {
    const r = await fetch(`http://127.0.0.1:${port}/style/canvas2d/preview.html`, { method: "HEAD" });
    if (r.ok || r.status === 405) return port; // 已有服务器
  } catch { /* 没有就自己起 */ }
  server = createServer(serveHandler);
  await new Promise((res, rej) => { server.once("error", rej); server.listen(port, "127.0.0.1", res); });
  return port;
}
async function serveHandler(req, res) {
  let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) { res.writeHead(403).end("forbidden"); return; }
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".md": "text/plain; charset=utf-8" };
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found: " + path);
  }
}
serverPort = await startServer(Number(process.env.CANVAS2D_SERVER_PORT || SERVER_PORT));
say(`[verify] static server: http://127.0.0.1:${serverPort}/`);

// ==============================================================================================
// 2) Chrome/CDP：优先复用本机已有 CDP 端口，否则启动 headless Chrome
// ==============================================================================================
function findChrome() {
  if (CHROME && existsSync(CHROME)) return CHROME;
  const cands = [];
  if (process.platform === "win32") {
    for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]) {
      if (base) cands.push(join(base, "Google", "Chrome", "Application", "chrome.exe"), join(base, "Microsoft", "Edge", "Application", "msedge.exe"));
    }
  } else if (process.platform === "darwin") {
    cands.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium");
  } else {
    cands.push("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium");
  }
  return cands.find((p) => existsSync(p)) || null;
}
async function probeCdp(port, timeoutMs = 1200) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}
let chromeProc = null;
let browserVersion = await probeCdp(CDP_PORT);
if (!browserVersion) {
  const exe = findChrome();
  if (!exe) {
    console.error(`[verify] 找不到 Chrome（或用 --chrome 指定）。也可以先手动启动：chrome --headless=new --remote-debugging-port=${CDP_PORT}`);
    process.exit(2);
  }
  const profile = join(OUT, "chrome-profile");
  say(`[verify] 启动 headless Chrome: ${exe} (CDP :${CDP_PORT})`);
  const chromeArgs = [
    "--headless=new", `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--hide-scrollbars",
    "about:blank",
  ];
  chromeProc = spawn(exe, chromeArgs, { stdio: "ignore", detached: false });
  for (let i = 0; i < 100 && !browserVersion; i++) { await sleep(120); browserVersion = await probeCdp(CDP_PORT); }
  if (!browserVersion) {
    console.error("[verify] headless Chrome 在 12s 内没有起来（CDP 不可达）");
    process.exit(2);
  }
}
results.browser = { userAgent: browserVersion.UserAgent, browser: browserVersion.Browser };
say(`[verify] browser: ${browserVersion.Browser}`);

// ---- 极简 CDP 客户端 ----
const ws = new WebSocket(browserVersion.webSocketDebuggerUrl);
const pending = new Map();
const events = [];
const consoleErrors = [];
let seq = 0;
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    return;
  }
  if (m.method === "Runtime.exceptionThrown") consoleErrors.push("EXCEPTION " + JSON.stringify(m.params.exceptionDetails).slice(0, 500));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push("console.error " + JSON.stringify(m.params.args).slice(0, 300));
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") consoleErrors.push("log " + String(m.params.entry.text).slice(0, 300));
  events.push(m);
});
await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const waitEvent = async (method, sessionId, timeout = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const i = events.findIndex((e) => e.method === method && (!sessionId || e.sessionId === sessionId));
    if (i >= 0) return events.splice(i, 1)[0];
    await sleep(40);
  }
  return null;
};
async function openPage(url, { width = 1440, height = 1100 } = {}) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const s = sessionId;
  await send("Page.enable", {}, s);
  await send("Runtime.enable", {}, s);
  await send("Log.enable", {}, s);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, s);
  await send("Page.navigate", { url }, s);
  await waitEvent("Page.loadEventFired", s);
  const page = {
    sessionId: s,
    targetId,
    async eval(expression) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, s);
      if (r.exceptionDetails) throw new Error("page eval exception: " + JSON.stringify(r.exceptionDetails).slice(0, 600));
      return r.result?.value;
    },
    async waitFor(expression, timeout = 20000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { if (await page.eval(expression)) return true; } catch { /* page 还没就绪 */ }
        await sleep(120);
      }
      throw new Error("waitFor timeout: " + expression);
    },
    async screenshot(path) {
      const r = await send("Page.captureScreenshot", { format: "png", fromSurface: true }, s);
      writeFileSync(path, Buffer.from(r.data, "base64"));
    },
    async close() { try { await send("Target.closeTarget", { targetId }); } catch { /* ignore */ } },
  };
  return page;
}

// ==============================================================================================
// 3) preview.html：页面自检 + 关键帧证据 + 独立复算 + bench
// ==============================================================================================
const BASE = `http://127.0.0.1:${serverPort}/style/canvas2d/preview.html`;
const preview = await openPage(`${BASE}?fx=${encodeURIComponent(wanted[0])}&play=0&t=0`, { width: 1440, height: 1100 });
await preview.waitFor("!!(window.__PREVIEW__ && window.__PREVIEW__.ready)");
const pageErrorsBefore = (await preview.eval("window.__PREVIEW__.errors().length"));
if (pageErrorsBefore) fail("preview", `启动阶段 JS 错误 ${pageErrorsBefore}`);

// 3a) 页面内自检（等待它跑完；--only 时只看范围内的特效 + 契约/环境检查）
say("[verify] 运行页面自检 …");
const allChecks = await preview.eval("window.__PREVIEW__.runChecks().then((r) => r)");
const wantedSet = new Set(wanted);
const scopedChecks = allChecks.filter((c) => c.effect === "契约" || c.effect === "环境" || c.effect === "宿主画布" || wantedSet.has(c.effect));
results.checks = scopedChecks;
results.checksAll = allChecks;
for (const c of scopedChecks) {
  const line = `${c.effect} · ${c.name} — ${c.detail}`;
  c.pass ? pass("check", line) : fail("check", line);
}
const passed = scopedChecks.filter((c) => c.pass).length;
say(`[verify] 页面自检（范围内）${passed}/${scopedChecks.length} PASS；全页 ${allChecks.filter((c) => c.pass).length}/${allChecks.length}`);

// 3b) 关键帧证据：PNG + 独立复算指标（在页面里 setEffect/render 后再取）
const kfs = await preview.eval("window.__PREVIEW__.keyframes");
const defaults = await preview.eval("window.__PREVIEW__.defaults");
for (const id of wanted) {
  const slug = id.split(":").pop();
  const dir = join(OUT, slug);
  mkdirSync(dir, { recursive: true });
  const fxDefaults = defaults[id] ?? {};
  const effectKey = id.includes("lightning") ? "lightning" : "fireball";
  results.effects[slug] = { id, name: await preview.eval(`window.__PREVIEW__.entries().find((e) => e.id === ${JSON.stringify(id)}).name`), keyframes: {}, defaults: fxDefaults };
  const list = kfs[id] ?? [];
  for (const kf of list) {
    const png = await preview.eval(`window.__PREVIEW__.framePNG(${JSON.stringify(id)}, ${kf.t}, {bg: true, w: 960, h: 540, seed: ${fxDefaults.seed}, palette: ${JSON.stringify(fxDefaults.palette)}})`);
    const file = join(dir, `${String(list.indexOf(kf)).padStart(2, "0")}-${kf.name}-t${kf.t}.png`);
    writeFileSync(file, Buffer.from(png.dataURL.split(",")[1], "base64"));
    results.screenshots[`${slug}/${kf.name}`] = relPath(file);
    // 仅特效层（透明背景）指标：供跨风格对齐/回归用
    const stats = await preview.eval(`window.__PREVIEW__.frameStats(${JSON.stringify(id)}, ${kf.t}, {seed: ${fxDefaults.seed}, palette: ${JSON.stringify(fxDefaults.palette)}})`);
    results.effects[slug].keyframes[kf.name] = { t: kf.t, desc: kf.desc, file: results.screenshots[`${slug}/${kf.name}`], opaque: stats.opaque, hash: stats.hash, centroid: stats.centroid, bbox: stats.bbox };
    const empty = kf.name === "end" || kf.t >= (await preview.eval(`window.__PREVIEW__.entries().find((e) => e.id === ${JSON.stringify(id)}).duration`));
    if (empty) {
      if (stats.opaque === 0) pass("keyframe", `${slug}/${kf.name} t=${kf.t} 为空帧（符合单次特效契约）`);
      else fail("keyframe", `${slug}/${kf.name} t=${kf.t} 应为空帧，实测 ${stats.opaque}px`);
    } else {
      if (stats.opaque > 200) pass("keyframe", `${slug}/${kf.name} t=${kf.t} 非空 ${stats.opaque}px，质心 ${stats.centroid?.map((v) => v.toFixed(0))}`);
      else fail("keyframe", `${slug}/${kf.name} t=${kf.t} 只有 ${stats.opaque}px（期望 >200）`);
    }
  }
  // 独立复算：顺序 vs 倒序关键帧必须一致（容差判定；浏览器 GPU 光栅化 AA 噪声见 README）
  const times = list.filter((k) => k.name !== "end").map((k) => k.t);
  const order = await preview.eval(`window.__PREVIEW__.compareSequence(${JSON.stringify(id)}, ${JSON.stringify(times)}, { seed: ${fxDefaults.seed}, palette: ${JSON.stringify(fxDefaults.palette)} })`);
  results.effects[slug].seek = order;
  order.pass ? pass("seek", `${slug} 顺序/倒序 seek 逐帧一致（${order.pairs.length} 帧容差内）`) : fail("seek", `${slug} 顺序/倒序 seek 不一致：${JSON.stringify(order.pairs.filter((p) => !p.pass))}`);

  // 独立复算：同 seed/t 两次（不同 canvas 实例）、换 seed、换配色
  const determinism = await preview.eval(`(() => {
    const P = window.__PREVIEW__, id = ${JSON.stringify(id)}, seed = ${fxDefaults.seed}, palette = ${JSON.stringify(fxDefaults.palette)};
    const mainT = ${JSON.stringify(id.includes("lightning") ? 0.78 : 1.43)};
    const same = P.compareFrames(id, { t: mainT, seed, palette }, { t: mainT, seed, palette });
    const a = P.frameStats(id, mainT, { seed, palette });
    const c = P.frameStats(id, mainT, { seed: seed + 7, palette });
    const d = P.frameStats(id, mainT, { seed, palette: "frost" });
    const randomT = ${JSON.stringify(id.includes("lightning") ? 0.95 : 1.75)};
    const r1 = P.frameStats(id, randomT, { seed, palette });
    const r2 = P.frameStats(id, randomT, { seed: seed + 7, palette });
    return { same, a, c, d, r1, r2 };
  })()`);
  const sameOk = determinism.same.pass;
  const sameDetail = determinism.same.diff.diffPx === 0 ? "逐字节一致" : `${determinism.same.diff.diffPx}px 差异，最大 ${determinism.same.diff.maxd}/255（容差内）`;
  sameOk ? pass("determinism", `${slug} 同 seed/t 两次一致：${sameDetail}`) : fail("determinism", `${slug} 同 seed/t 两次不一致：${sameDetail}`);
  const seedDiff = determinism.r1.hash !== determinism.r2.hash && determinism.r1.opaque > 20 && determinism.r2.opaque > 20;
  seedDiff ? pass("seed", `${slug} 换 seed 在随机阶段产生差异`) : fail("seed", `${slug} 换 seed 未产生差异`);
  const palDiff = determinism.a.hash !== determinism.d.hash && determinism.d.opaque > 20;
  palDiff ? pass("palette", `${slug} 换配色产生可见差异`) : fail("palette", `${slug} 换配色未产生差异`);
  results.effects[slug].determinism = { sameOk, sameDetail, seedDiff, palDiff, main: determinism.a, seeded: determinism.r1 };

  // 独立复算：到时长后的透明空帧
  const dur = await preview.eval(`window.__PREVIEW__.entries().find((e) => e.id === ${JSON.stringify(id)}).duration`);
  const empty = await preview.eval(`(() => { const P = window.__PREVIEW__, id = ${JSON.stringify(id)}; return [${dur}, ${dur} + 0.5, -0.5].map((t) => P.frameStats(id, t, { seed: ${fxDefaults.seed}, palette: ${JSON.stringify(fxDefaults.palette)} }).opaque); })()`);
  if (empty.every((n) => n === 0)) pass("empty", `${slug} t=${dur}/${dur + 0.5}/-0.5 均为空帧`);
  else fail("empty", `${slug} 超时长空帧检查失败：${JSON.stringify(empty)}`);

  // 窗口缩放（活画布路径）：setSize 后仍能画出内容，回 960×540 后与快照容差一致
  const mainT = id.includes("lightning") ? 0.78 : 1.43;
  await preview.eval(`(() => { const P = window.__PREVIEW__; P.setEffect(${JSON.stringify(id)}); P.setSeed(${fxDefaults.seed}); P.setPalette(${JSON.stringify(fxDefaults.palette)}); P.setSize(960, 540); P.renderAt(${mainT}); return P.liveSave("resize-base"); })()`);
  const small = await preview.eval(`(() => { const P = window.__PREVIEW__; const r = P.setSize(480, 270); P.renderAt(${mainT}); return r; })()`);
  const large = await preview.eval(`(() => { const P = window.__PREVIEW__; const r = P.setSize(1440, 810); P.renderAt(${mainT}); return r; })()`);
  const back = await preview.eval(`(() => { const P = window.__PREVIEW__; const r = P.setSize(960, 540); P.renderAt(${mainT}); return r; })()`);
  const backCmp = await preview.eval(`window.__PREVIEW__.liveCompare("resize-base")`);
  if (small.opaque > 10 && large.opaque > 100 && back.opaque > 100 && backCmp.pass) pass("resize", `${slug} 480×270 / 1440×810 / 回 960×540 均正常（活画布，快照容差一致）`);
  else fail("resize", `${slug} 缩放路径异常 small=${small.opaque} large=${large.opaque} back=${back.opaque} same=${JSON.stringify(backCmp)}`);
  results.effects[slug].resize = { small, large, back, backSameAsInitial: backCmp.pass, backDiff: backCmp.diff };

  // 实例反复创建/释放（活画布路径）：20 轮
  const cycles = await preview.eval(`(() => {
    const P = window.__PREVIEW__;
    try {
      P.setEffect(${JSON.stringify(id)});
      for (let i = 0; i < 20; i++) { P.replay(); P.pause(); P.renderAt(0.5); }
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  })()`);
  cycles.ok ? pass("lifecycle", `${slug} 反复创建/释放 20 轮无异常`) : fail("lifecycle", `${slug} 生命周期失败：${cycles.error}`);
  results.effects[slug].lifecycle = cycles;
}
await preview.eval("window.__PREVIEW__.setSize(960, 540)");

// 3c) 播放 / 暂停 / 重播（走真实 rAF 调度，而不是只调 render(t)）
say("[verify] 播放/暂停/重播检查 …");
const playback = {};
for (const id of wanted) {
  const slug = id.split(":").pop();
  await preview.eval(`(() => { const P = window.__PREVIEW__; P.setEffect(${JSON.stringify(id)}); P.setSize(960, 540); P.setTime(0); return P.play(); })()`);
  await sleep(500);
  const tPlay = await preview.eval("window.__PREVIEW__.getTime()");
  await preview.eval("window.__PREVIEW__.pause()");
  const tPause = await preview.eval("window.__PREVIEW__.getTime()");
  await sleep(250);
  const tAfterPause = await preview.eval("window.__PREVIEW__.getTime()");
  const playingAfterPause = await preview.eval("window.__PREVIEW__.state().playing");
  await preview.eval("window.__PREVIEW__.replay()");
  await sleep(220);
  const tReplay = await preview.eval("window.__PREVIEW__.getTime()");
  const playingAfterReplay = await preview.eval("window.__PREVIEW__.state().playing");
  await preview.eval("window.__PREVIEW__.pause()");
  const ok = tPlay > 0.15 && Math.abs(tAfterPause - tPause) < 0.05 && !playingAfterPause && tReplay > 0.02 && tReplay < 1.2 && playingAfterReplay;
  playback[slug] = { tPlay, tPause, tAfterPause, tReplay, playingAfterPause, playingAfterReplay, ok };
  ok
    ? pass("playback", `${slug} 播放推进（0→${tPlay.toFixed(2)}s）/ 暂停停住 / 重播归零并继续（${tReplay.toFixed(2)}s）`)
    : fail("playback", `${slug} 播放控制异常：${JSON.stringify(playback[slug])}`);
}
results.playback = playback;

// 3c) bench：960×540，shadowBlur 开/关
say("[verify] 运行 960×540 紧循环 bench ×150（shadowBlur 开/关）…");
const benchAll = await preview.eval("window.__PREVIEW__.benchAll()");
const bench = Object.fromEntries(Object.entries(benchAll).filter(([id]) => wantedSet.has(id)));
results.perf = { canvas: "960×540", dpr: 1, frames: 150, note: "紧循环每帧 clear，只量 draw（不含背景）；viewport deviceScaleFactor=1", bench, benchAll };
for (const [id, b] of Object.entries(bench)) {
  const ok = b.shadow.avg < 4 && b.noShadow.avg < 4;
  const msg = `${id} shadowOn ${b.shadow.avg.toFixed(3)}ms（p90 ${b.shadow.p90.toFixed(3)} / max ${b.shadow.max.toFixed(3)}）· shadowOff ${b.noShadow.avg.toFixed(3)}ms`;
  ok ? pass("perf", msg) : fail("perf", msg + "（>4ms 门限）");
}
// 3d) 分阶段耗时：对每个关键帧时点做固定时点紧循环（找「哪个阶段出现明显慢帧」）
say("[verify] 关键帧逐点耗时（固定 t ×100）…");
const phases = {};
for (const id of wanted) {
  const slug = id.split(":").pop();
  const list = (kfs[id] ?? []).filter((k) => k.name !== "end");
  phases[slug] = {};
  for (const kf of list) {
    const b = await preview.eval(`window.__PREVIEW__.benchAt(${JSON.stringify(id)}, ${kf.t}, { frames: 100 })`);
    phases[slug][kf.name] = b;
    say(`  ${slug}/${kf.name} t=${kf.t}: avg ${b.avg.toFixed(3)}ms p90 ${b.p90.toFixed(3)} max ${b.max.toFixed(3)}`);
  }
}
results.perf.phases = phases;
const phaseRows = Object.entries(phases).flatMap(([slug, m]) => Object.entries(m).map(([name, b]) => ({ slug, name, ...b }))).sort((a, b) => b.avg - a.avg);
results.perf.worstPhase = phaseRows[0] ?? null;
if (phaseRows[0]) say(`[verify] 最重阶段: ${phaseRows[0].slug}/${phaseRows[0].name} t=${phaseRows[0].t} avg ${phaseRows[0].avg.toFixed(3)}ms`);

// 页面截图（含 UI 与当前特效）
await preview.eval(`(() => { const P = window.__PREVIEW__; P.setEffect(${JSON.stringify(wanted[0])}); P.setPalette(P.state().palette); P.setTime(0.78); return true; })()`);
await sleep(300);
await preview.screenshot(join(OUT, "preview-page.png"));
results.screenshots["preview-page"] = relPath(join(OUT, "preview-page.png"));
const pageErrorsAfter = await preview.eval("window.__PREVIEW__.errors().length");
if (pageErrorsAfter) fail("preview", `preview 页面 JS 错误 ${pageErrorsAfter}：${JSON.stringify(await preview.eval("window.__PREVIEW__.errors()"))}`);
else pass("preview", "preview 页面无 JS 错误");
await preview.close();

// ==============================================================================================
// 4) 回归：现有 Ember Slash demo 仍可用（入口/自检/播放）
// ==============================================================================================
say("[verify] 回归检查 demo.html（Ember Slash）…");
const demo = await openPage(`http://127.0.0.1:${serverPort}/style/canvas2d/demo.html?view=solo&t=0.46&play=0`, { width: 1500, height: 1100 });
try {
  await demo.waitFor("!!(window.__CANVAS2D__ && window.__CANVAS2D__.stats)");
  await sleep(1200);
  const info = await demo.eval("({ duration: window.__CANVAS2D__.duration, checks: window.__CANVAS2D__.checks, stats: window.__CANVAS2D__.stats() })");
  const allPass = Array.isArray(info.checks) && info.checks.length >= 4 && info.checks.every((c) => c.ok);
  results.emberDemo = { duration: info.duration, checks: info.checks, perf: info.stats?.hero, errors: info.stats?.errors };
  allPass ? pass("ember", `现有 Ember Slash 页面自检 ${info.checks.filter((c) => c.ok).length}/${info.checks.length} PASS`) : fail("ember", "现有 Ember Slash 页面自检未全部通过");
  if (info.stats?.errors) fail("ember", `demo 页面 JS 错误 ${info.stats.errors}`);
  await demo.screenshot(join(OUT, "ember-slash-regression.png"));
  results.screenshots["ember-slash-regression"] = relPath(join(OUT, "ember-slash-regression.png"));
} catch (e) {
  fail("ember", "demo.html 回归失败：" + e.message);
} finally {
  await demo.close();
}

// ==============================================================================================
// 5) 汇总
// ==============================================================================================
results.consoleErrors = consoleErrors;
// 证据自检：报告里记录的每张截图都必须存在、非空，并且是本次运行生成的（防止默认目录残留旧图冒名顶替）
const shotProblems = [];
for (const [name, p] of Object.entries(results.screenshots)) {
  const file = absPath(p);
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size === 0) shotProblems.push(`${name}: 文件为空 (${p})`);
    else if (st.mtimeMs < runStartMs - 1000) shotProblems.push(`${name}: 不是本次生成 (${p}, mtime=${new Date(st.mtimeMs).toISOString()})`);
  } catch {
    shotProblems.push(`${name}: 文件不存在 (${p})`);
  }
}
results.screenshotChecks = { count: Object.keys(results.screenshots).length, runStartMs, problems: shotProblems };
if (shotProblems.length) for (const p of shotProblems) fail("screenshots", p);
else pass("screenshots", `${results.screenshotChecks.count} 张证据截图均为本次生成且可定位`);
results.failures = failures;
results.finishedAt = new Date().toISOString();
results.screenshotsDir = relPath(OUT);
writeFileSync(join(OUT, "report.json"), JSON.stringify(results, null, 2));
if (consoleErrors.length) {
  console.error("[verify] 浏览器控制台错误：");
  for (const e of consoleErrors.slice(0, 10)) console.error("  " + e);
}

say("");
say("================ 验证汇总 ================");
say(`catalog 记录: ${results.node.entryCount} 条（${results.node.ids.join(", ")}）`);
say(`页面自检: ${scopedChecks.filter((c) => c.pass).length}/${scopedChecks.length} PASS（范围内；全页 ${allChecks.filter((c) => c.pass).length}/${allChecks.length}）`);
for (const [slug, e] of Object.entries(results.effects)) {
  const kf = Object.entries(e.keyframes).map(([k, v]) => `${k}:${v.opaque}px`).join(" ");
  say(`  ${slug}: 关键帧 ${kf}`);
}
const perfLine = Object.entries(results.perf.bench ?? {}).map(([id, b]) => `${id.split(":").pop()} shadowOn=${b.shadow.avg.toFixed(3)}ms/off=${b.noShadow.avg.toFixed(3)}ms`).join(" · ");
say(`性能（960×540）: ${perfLine}`);
say(`Ember Slash 回归: ${results.emberDemo ? "自检 " + (results.emberDemo.checks || []).filter((c) => c.ok).length + "/" + (results.emberDemo.checks || []).length : "无数据"}`);
say(`证据目录: ${OUT.replace(ROOT + sep, "").replaceAll("\\", "/")}/`);
say(failures.length ? `结果: FAIL（${failures.length} 项）` : "结果: PASS");
say("=========================================");

if (!KEEP_OPEN) {
  try { ws.close(); } catch { /* ignore */ }
  if (chromeProc) { try { spawnSync("taskkill", ["/pid", String(chromeProc.pid), "/t", "/f"], { stdio: "ignore" }); } catch { try { chromeProc.kill(); } catch { /* ignore */ } } }
  if (server) server.close();
}
process.exit(failures.length ? 1 : 0);