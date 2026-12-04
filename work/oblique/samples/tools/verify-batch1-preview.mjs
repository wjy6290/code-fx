#!/usr/bin/env node
// Headless-Chrome verification for the batch-1 samples preview page on the OFFICIAL scene host.
//
//   node work/oblique/samples/tools/verify-batch1-preview.mjs
//   node work/oblique/samples/tools/verify-batch1-preview.mjs --port 8246 --debug-port 9346 --out work/tmp/oblique-batch1-preview
//   CHROME="/path/to/chrome" node work/oblique/samples/tools/verify-batch1-preview.mjs
//
// What it proves (samples page = work/oblique/samples/preview.html, host = work/oblique/scene/index.mjs):
//   1. the page boots on the official host (23 samples, 0 JS errors, state JSON readable);
//   2. chain-lightning @0.41s: plan registers caster + target + target2 + target3, the three targets have their
//      fixed-time `hit` anchors from the CURRENT plan, the host actually PAINTS all four actors (per-entry offscreen
//      re-render diff + palette pixel evidence) and the three `chain-hit-*` world items exist;
//   3. sword-combo: `scene.caster.moveAt` really displaces the caster foot anchor over time (>20 world units);
//   4. disintegrate: the current plan uses the character-pixel takeover (`replaceActor: "caster"`, caster entry
//      replaced, `disintegrate-body` item and NOT the `disintegrate-burst` fallback);
//   5. waterfall: the real terrain prop `waterfall-cliff` is registered and painted, with `base` (z=0) / `top` (z>0)
//      anchors from the current plan;
//   6. the screen layer (damage-number) emits screen items that are really painted after the world pass;
//   7. the page keeps working like the old preview: sample selector, play/pause, seek, 8-direction switch, seed and
//      the side-view reference player on a shared timeline (same t), plus deterministic re-rendering.
//
// Zero npm dependencies. Starts runtime/serve.mjs, drives headless Chrome over the DevTools protocol (same tiny CDP
// client as work/oblique/samples/tools/verify-interactive.mjs), writes screenshots + verify-report.json under
// work/tmp/ (gitignored) and exits non-zero when a check fails.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");

const argv = process.argv.slice(2);
const argOf = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};
const PORT = Number(argOf("--port") ?? 8246);
const DEBUG_PORT = Number(argOf("--debug-port") ?? 9346);
const OUT = resolve(ROOT, argOf("--out") ?? "work/tmp/oblique-batch1-preview");

function findChrome() {
  const candidates = [
    process.env.CHROME,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

const CHROME = findChrome();
import { entries as obliqueEntries } from "../../../../gallery/sources/oblique.mjs";

// Registered oblique samples (source of truth): the page must list every registry entry; first-batch history is
// only a regression sub-set, so an extra registered sample must be accepted without editing this script.
const REGISTERED_OBLIQUE_COUNT = obliqueEntries.length;

const PAGE_URL = `http://127.0.0.1:${PORT}/work/oblique/samples/preview.html?sample=chain-lightning&t=0.41&paused=1&seed=3&facing=e&hash=1`;
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

const checks = [];
const failures = [];
function check(name, ok, detail = "") {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ""}`);
}
function expectCheck(name, fn) {
  try {
    const detail = fn();
    check(name, true, detail === undefined ? "" : String(detail));
    return true;
  } catch (error) {
    check(name, false, error?.message ?? String(error));
    return false;
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// tiny CDP client over Node's global WebSocket
// ---------------------------------------------------------------------------
class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
    this.ready = new Promise((resolveReady, reject) => {
      this.ws.addEventListener("open", () => resolveReady(this));
      this.ws.addEventListener("error", (event) => reject(new Error(`WebSocket error: ${event.message ?? event}`)));
    });
    this.ws.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.id && this.pending.has(message.id)) {
        const { res, rej } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) rej(new Error(`${message.error.message} (${message.error.code})`));
        else res(message.result);
        return;
      }
      if (message.method === "Runtime.exceptionThrown") {
        const details = message.params?.exceptionDetails;
        this.exceptions.push(details?.exception?.description ?? details?.text ?? "exception");
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params?.type === "error") {
        this.consoleErrors.push((message.params.args ?? []).map((arg) => arg.value ?? arg.description ?? "").join(" "));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression, timeoutMs = 30000) {
    const result = await Promise.race([
      this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }),
      sleep(timeoutMs).then(() => {
        throw new Error(`evaluate timeout (${timeoutMs}ms): ${expression.slice(0, 120)}`);
      }),
    ]);
    if (result.exceptionDetails) {
      throw new Error(`evaluate failed: ${result.exceptionDetails.text ?? result.exceptionDetails.exception?.description}`);
    }
    return result.result?.value;
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------
// static server + chrome lifecycle
// ---------------------------------------------------------------------------
function startServer() {
  const child = spawn(process.execPath, [join(ROOT, "runtime/serve.mjs"), String(PORT)], {
    cwd: ROOT,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));
  return { child, output: () => output };
}

async function waitForServer(timeoutMs = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/work/oblique/samples/index.mjs`, { method: "HEAD" });
      if (response.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(120);
  }
  return false;
}

async function waitForDevTools(timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* devtools not up yet */
    }
    await sleep(150);
  }
  return null;
}

// ---------------------------------------------------------------------------
// helpers used against the page
// ---------------------------------------------------------------------------
const anchorOf = (payload, actor, hook) => (payload?.anchors ?? []).find((entry) => entry.actor === actor && entry.hook === hook);
const round = (value) => Math.round(value * 1000) / 1000;
const distance3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

async function main() {
  if (!CHROME) {
    console.error("verify-batch1-preview: no Chrome/Chromium found; pass --chrome <path> or set CHROME");
    process.exitCode = 2;
    return;
  }
  if (!existsSync(join(ROOT, "runtime/serve.mjs"))) {
    console.error(`verify-batch1-preview: runtime/serve.mjs not found under ${ROOT}`);
    process.exitCode = 2;
    return;
  }
  mkdirSync(OUT, { recursive: true });
  const profile = join(OUT, ".chrome-profile");
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });

  console.log(`verify-batch1-preview: chrome=${CHROME}`);
  console.log(`  page=${PAGE_URL}`);
  console.log(`  out=${OUT}`);

  const server = startServer();
  const report = { page: PAGE_URL, chrome: CHROME, checks, failures, screenshots: [], report: null };
  let chrome = null;
  let cdp = null;
  try {
    if (!(await waitForServer())) throw new Error(`static server did not come up on port ${PORT}:\n${server.output()}`);
    chrome = spawn(
      CHROME,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--window-size=1600,1100",
        `--user-data-dir=${profile}`,
        `--remote-debugging-port=${DEBUG_PORT}`,
        PAGE_URL,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    chrome.stdout.on("data", () => {});
    chrome.stderr.on("data", () => {});
    const wsUrl = await waitForDevTools();
    if (!wsUrl) throw new Error(`DevTools target not found on port ${DEBUG_PORT}`);
    cdp = await new CDP(wsUrl).ready;
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1100, deviceScaleFactor: 1, mobile: false });

    const waitFor = async (expression, timeout = 20000, label = expression) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        try {
          if (await cdp.evaluate(expression)) return true;
        } catch {
          /* keep polling */
        }
        await sleep(100);
      }
      throw new Error(`timeout waiting for: ${label}`);
    };
    const payload = () => cdp.evaluate("window.__OBLIQUE_PREVIEW__.payload");
    const screenshot = async (name) => {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      const file = join(OUT, `${name}.png`);
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      const bytes = statSync(file).size;
      report.screenshots.push({ name, file, bytes });
      expectCheck(`截图 ${name}`, () => {
        assert(bytes > 1024, `screenshot too small: ${bytes} bytes`);
        return `${file} (${Math.round(bytes / 1024)} KB)`;
      });
      return file;
    };
    const select = async (options, timeout = 30000) => {
      const expression = `window.__OBLIQUE_PREVIEW__.select(${JSON.stringify(options)})`;
      const result = await cdp.evaluate(expression, timeout);
      await waitFor(
        `window.__OBLIQUE_PREVIEW__.payload && window.__OBLIQUE_PREVIEW__.payload.sampleId === ${JSON.stringify(options.sampleId ?? "")} && Math.abs(window.__OBLIQUE_PREVIEW__.payload.t - ${Number(options.t ?? 0)}) < 0.02`,
        timeout,
        `select ${JSON.stringify(options)}`,
      );
      return result ?? (await payload());
    };

    // ---- 1. boot on the official scene host ------------------------------------------------
    await waitFor("document.body.dataset.ready === '1' && !!window.__OBLIQUE_PREVIEW__ && window.__OBLIQUE_PREVIEW__.ready === true", 30000, "page boot");
    const boot = await payload();
    expectCheck(`页面在官方场景宿主上启动（${REGISTERED_OBLIQUE_COUNT} 个注册样板 / 0 JS 错误 / state JSON 可读）`, () => {
      assert(boot, "payload missing");
      assert(boot.page === "oblique-samples-preview", `page=${boot.page}`);
      assert(boot.host === "work/oblique/scene/index.mjs", `host=${boot.host}`);
      assert(boot.errorsCount === 0, `errorsCount=${boot.errorsCount}: ${JSON.stringify(boot.errorMessages)}`);
      assert(boot.availableSamples.length === REGISTERED_OBLIQUE_COUNT, `availableSamples=${boot.availableSamples.length} != registry ${REGISTERED_OBLIQUE_COUNT}`);
      assert(boot.sampleId === "chain-lightning", `sampleId=${boot.sampleId}`);
      return `samples=${boot.availableSamples.length} sample=${boot.sampleId} t=${boot.t} host=${boot.host}`;
    });
    const selectorOptions = await cdp.evaluate("Array.from(document.querySelectorAll('#sample-select option')).map((option) => option.value)");
    expectCheck(`样板选择器由 samples 数组填充（${REGISTERED_OBLIQUE_COUNT} 项，含本批验收样板）`, () => {
      assert(Array.isArray(selectorOptions) && selectorOptions.length === REGISTERED_OBLIQUE_COUNT, `options=${selectorOptions?.length} != registry ${REGISTERED_OBLIQUE_COUNT}`);
      for (const id of ["chain-lightning", "sword-combo", "disintegrate", "waterfall", "damage-number"]) {
        assert(selectorOptions.includes(id), `selector missing ${id}`);
      }
      return `${selectorOptions.length} options`;
    });

    // ---- 2. chain-lightning @0.41s: caster + 3 visible targets ------------------------------
    const chain = await select({ sampleId: "chain-lightning", t: 0.41, seed: 3, facingId: "e", debug: false });
    expectCheck("chain-lightning @0.41s：plan 注册 caster + target/target2/target3", () => {
      assert(chain.t === 0.41 || Math.abs(chain.t - 0.41) < 0.01, `t=${chain.t}`);
      const expected = ["caster", "target", "target2", "target3"];
      assert(JSON.stringify(chain.actorIds) === JSON.stringify(expected), `actorIds=${JSON.stringify(chain.actorIds)}`);
      const actorEntries = (chain.sceneEntries ?? []).filter((entry) => entry.kind === "actor").map((entry) => entry.actorId);
      assert(JSON.stringify(actorEntries.sort()) === JSON.stringify([...expected].sort()), `actor entries=${JSON.stringify(actorEntries)}`);
      return `actorIds=${chain.actorIds.join("/")} sceneEntries=${chain.sceneEntries.length}`;
    });
    expectCheck("chain-lightning @0.41s：三个目标命中挂点来自当前 plan 且位置互不相同", () => {
      const hits = ["target", "target2", "target3"].map((actor) => anchorOf(chain, actor, "hit"));
      hits.forEach((hit, index) => assert(hit, `missing hit anchor for ${["target", "target2", "target3"][index]}`));
      assert(hits.every((hit) => hit.world.z > 0), `hit z=${hits.map((hit) => hit.world.z).join(",")}`);
      for (let i = 0; i < hits.length; i += 1) {
        for (let j = i + 1; j < hits.length; j += 1) {
          assert(distance3(hits[i].world, hits[j].world) > 10, `target${i + 1}/target${j + 1} hit anchors too close`);
        }
      }
      const hitItems = (chain.itemIds ?? []).filter((id) => id && id.startsWith("chain-hit-"));
      assert(JSON.stringify(hitItems.sort()) === JSON.stringify(["chain-hit-target", "chain-hit-target2", "chain-hit-target3"]), `chain-hit items=${JSON.stringify(hitItems)}`);
      return hits.map((hit) => `${hit.actor}=(${hit.world.x}, ${hit.world.y}, ${hit.world.z})`).join(" ");
    });
    const chainEntries = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.probeSceneEntries()");
    const chainPixels = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.probeActorPixels()");
    expectCheck("chain-lightning @0.41s：官方宿主真的画出四个角色（离屏逐入口重绘差异）", () => {
      const byId = new Map((chainEntries ?? []).map((entry) => [entry.id, entry]));
      for (const id of ["caster", "target", "target2", "target3"]) {
        const entry = byId.get(id);
        assert(entry, `missing scene entry ${id}`);
        assert(entry.inFrame, `${id} sort anchor off-screen: ${JSON.stringify(entry.screen)}`);
        assert(entry.diffPixels >= 100, `${id} diffPixels=${entry.diffPixels} (host did not paint it)`);
      }
      return ["caster", "target", "target2", "target3"].map((id) => `${id}:${byId.get(id).diffPixels}px`).join(" ");
    });
    expectCheck("chain-lightning @0.41s：四个角色色板像素在画面内可见（真实画布取色）", () => {
      const byId = new Map((chainPixels ?? []).map((entry) => [entry.actorId, entry]));
      for (const id of ["caster", "target", "target2", "target3"]) {
        const entry = byId.get(id);
        assert(entry, `missing actor pixel entry ${id}`);
        assert(entry.inFrame, `${id} feet off-screen: ${JSON.stringify(entry.screen)}`);
        assert(entry.palettePixels > 0, `${id} palette pixels=${entry.palettePixels}`);
      }
      return ["caster", "target", "target2", "target3"].map((id) => `${id}:${byId.get(id).palettePixels}px`).join(" ");
    });
    const chainRefProbe = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.refProbe()");
    expectCheck("chain-lightning @0.41s：横版原版就绪并与斜俯视共用 t=0.41s", () => {
      assert(chainRefProbe.ready === true && chainRefProbe.status === "ready", `reference status=${chainRefProbe.status}`);
      assert(Math.abs(chainRefProbe.t - 0.41) < 0.02, `reference t=${chainRefProbe.t} (shared timeline)`);
      assert(typeof chainRefProbe.hash === "string" && chainRefProbe.hash.length === 8, `reference hash=${chainRefProbe.hash}`);
      return `ref t=${chainRefProbe.t} hash=${chainRefProbe.hash} error=${chainRefProbe.error}`;
    });
    await screenshot("01-chain-lightning-t041");

    // ---- 3. sword-combo: caster foot really moves -------------------------------------------
    const swordStart = await select({ sampleId: "sword-combo", t: 0.1, seed: 1, facingId: "e" });
    const swordEnd = await select({ sampleId: "sword-combo", t: 1.6, seed: 1, facingId: "e" });
    expectCheck("sword-combo：施法者脚点挂点随时间真实位移（>20 世界单位）", () => {
      const start = anchorOf(swordStart, "caster", "feet");
      const end = anchorOf(swordEnd, "caster", "feet");
      assert(start && end, "missing caster feet anchors");
      const delta = Math.hypot(end.world.x - start.world.x, end.world.y - start.world.y);
      assert(delta > 20, `displacement=${round(delta)} world units (expected >20)`);
      assert(delta < 80, `displacement=${round(delta)} is implausibly large`);
      return `t 0.1→1.6: (${start.world.x}, ${start.world.y}) → (${end.world.x}, ${end.world.y}) = ${round(delta)} world units`;
    });
    await select({ sampleId: "sword-combo", t: 0.62, seed: 1, facingId: "e" });
    await screenshot("02-sword-combo-t062");

    // ---- 4. disintegrate: character pixels / replaceActor takeover --------------------------
    const disintegrate = await select({ sampleId: "disintegrate", t: 1.1, seed: 5, facingId: "e" });
    const disintegrateEntries = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.probeSceneEntries()");
    expectCheck("disintegrate：当前 plan 使用 characterPixels + replaceActor 接管 caster 精灵", () => {
      assert(JSON.stringify(disintegrate.replacedActors) === JSON.stringify(["caster"]), `replacedActors=${JSON.stringify(disintegrate.replacedActors)}`);
      const replacements = (disintegrate.replaceActorItems ?? []).filter((item) => item.replaceActor === "caster");
      assert(replacements.length === 1, `replaceActor items=${JSON.stringify(disintegrate.replaceActorItems)}`);
      assert(replacements[0].id === "disintegrate-body", `replaceActor item id=${replacements[0].id}`);
      assert(replacements[0].layer === "world", `replaceActor item layer=${replacements[0].layer}`);
      assert((disintegrate.itemIds ?? []).includes("disintegrate-body"), "itemIds missing disintegrate-body");
      assert(!(disintegrate.itemIds ?? []).includes("disintegrate-burst"), "fallback burst item must not be used when characterPixels exists");
      const caster = (disintegrate.sceneEntries ?? []).find((entry) => entry.kind === "actor" && entry.actorId === "caster");
      assert(caster && caster.replaced === true, `caster entry replaced=${caster?.replaced}`);
      const casterPixels = (disintegrateEntries ?? []).find((entry) => entry.id === "caster");
      assert(casterPixels && casterPixels.diffPixels >= 100, `replaced caster slot diffPixels=${casterPixels?.diffPixels}`);
      return `replacedActors=${disintegrate.replacedActors.join(",")} item=${replacements[0].id} casterPx=${casterPixels.diffPixels}`;
    });
    await screenshot("03-disintegrate-t110");

    // ---- 5. waterfall: real terrain prop + base/top anchors ---------------------------------
    const waterfall = await select({ sampleId: "waterfall", t: 0.5, seed: 5, facingId: "e" });
    const waterfallEntries = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.probeSceneEntries()");
    expectCheck("waterfall：真实地形道具 waterfall-cliff 进入 scene 且 base/top 锚点正确", () => {
      assert((waterfall.propIds ?? []).includes("waterfall-cliff"), `propIds=${JSON.stringify(waterfall.propIds)}`);
      const base = anchorOf(waterfall, "waterfall-cliff", "base");
      const top = anchorOf(waterfall, "waterfall-cliff", "top");
      assert(base && top, "missing waterfall-cliff base/top anchors");
      assert(Math.abs(base.world.z) < 1e-6, `base z=${base.world.z} (must be ground level)`);
      assert(top.world.z > 50, `top z=${top.world.z} (high outlet expected)`);
      assert(base.world.x === top.world.x && base.world.y === top.world.y, "base/top must share the same world column");
      assert((waterfall.order ?? []).includes("waterfall-cliff"), `world order missing waterfall-cliff: ${JSON.stringify(waterfall.order)}`);
      const propEntry = (waterfallEntries ?? []).find((entry) => entry.id === "waterfall-cliff");
      assert(propEntry, "missing waterfall-cliff scene entry");
      assert(propEntry.inFrame && propEntry.diffPixels >= 500, `prop diffPixels=${propEntry?.diffPixels} inFrame=${propEntry?.inFrame}`);
      return `base z=${base.world.z} top z=${top.world.z} column=(${base.world.x}, ${base.world.y}) painted=${propEntry.diffPixels}px`;
    });
    await screenshot("04-waterfall-t050");

    // ---- 6. screen layer sample ------------------------------------------------------------
    const screen = await select({ sampleId: "damage-number", t: 0.5, seed: 1, facingId: "e" });
    const screenProbe = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.probeScreenEntries()");
    expectCheck("screen 层：damage-number 的屏幕项进入当前 plan 且被真正绘制", () => {
      assert((screen.counts?.effectScreen ?? 0) > 0, `effectScreen=${screen.counts?.effectScreen}`);
      assert((screen.screenOrder ?? []).length === screen.counts.effectScreen, `screenOrder=${JSON.stringify(screen.screenOrder)}`);
      assert(screenProbe.screenItems > 0, `probe screenItems=${screenProbe.screenItems}`);
      assert(screenProbe.diffPixels > 0, `probe screen diffPixels=${screenProbe.diffPixels} (not painted)`);
      return `screenItems=${screenProbe.screenItems} order=${screen.screenOrder.join(" < ")} painted=${screenProbe.diffPixels}px`;
    });
    await screenshot("05-damage-number-t050");

    // ---- 7. page controls still work -------------------------------------------------------
    await select({ sampleId: "chain-lightning", t: 0.2, seed: 3, facingId: "e" });
    await cdp.evaluate("document.getElementById('btn-play').click()");
    await sleep(800);
    const playing = await payload();
    await cdp.evaluate("document.getElementById('btn-play').click()");
    const paused = await payload();
    await sleep(300);
    const pausedAgain = await payload();
    expectCheck("播放/暂停控件：播放时 t 连续前进，暂停后冻结", () => {
      assert(playing.playing === true && playing.t > 0.35, `playing=${playing.playing} t=${playing.t}`);
      assert(paused.playing === false, `paused.playing=${paused.playing}`);
      assert(Math.abs(pausedAgain.t - paused.t) < 0.03, `t drifted after pause: ${paused.t} → ${pausedAgain.t}`);
      return `t 0.2 → ${playing.t}（播放）→ ${paused.t}（暂停冻结）`;
    });
    await cdp.evaluate(`(() => {
      const slider = document.getElementById('time');
      slider.value = '0.9';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(250);
    const sought = await payload();
    expectCheck("时间轴拖动控件：seek 到任意帧", () => {
      assert(Math.abs(sought.t - 0.9) < 0.02, `t=${sought.t} (wanted 0.9)`);
      assert(typeof sought.hash === "string" && sought.hash.length === 8, `canvas hash=${sought.hash}`);
      return `t=${sought.t} hash=${sought.hash}`;
    });
    const eastHand = anchorOf(sought, "caster", "hand");
    await cdp.evaluate("document.querySelector('#facing-buttons button[data-facing=\"w\"]').click()");
    await waitFor("window.__OBLIQUE_PREVIEW__.payload.facingId === 'w'", 8000, "facing west");
    const west = await payload();
    expectCheck("八方向按钮：切换朝向后 facing/挂点/画面都更新", () => {
      assert(west.facingId === "w" && west.facing.x === -1, `facingId=${west.facingId} facing=${JSON.stringify(west.facing)}`);
      const westHand = anchorOf(west, "caster", "hand");
      assert(eastHand && westHand, "missing caster hand anchors");
      assert(Math.abs(westHand.world.x - eastHand.world.x) > 5, `hand anchor did not rotate: ${eastHand.world.x} → ${westHand.world.x}`);
      assert(west.hash !== sought.hash, `canvas hash unchanged across facings (${west.hash})`);
      return `hand x ${eastHand.world.x} → ${westHand.world.x}, hash ${sought.hash} ≠ ${west.hash}`;
    });
    await screenshot("06-controls-facing-west");

    // ---- 8. determinism + zero errors ------------------------------------------------------
    const deterministicA = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.renderAt(0.41)");
    const hashA = deterministicA.hash;
    await cdp.evaluate("window.__OBLIQUE_PREVIEW__.renderAt(0.9)");
    const deterministicB = await cdp.evaluate("window.__OBLIQUE_PREVIEW__.renderAt(0.41)");
    expectCheck("确定性：同一 (sample,t,seed,facing) 重复渲染 hash 一致（0.41 → 0.9 → 0.41）", () => {
      assert(hashA && deterministicB.hash === hashA, `hash ${hashA} vs ${deterministicB.hash}`);
      return `hash=${hashA}`;
    });

    // ---- 9. every sample renders through the official host --------------------------------
    const sweep = await cdp.evaluate(`(async () => {
      const api = window.__OBLIQUE_PREVIEW__;
      const out = [];
      for (const sample of api.samples) {
        const t = Math.min(sample.duration * 0.4, sample.duration - 0.001);
        await api.select({ sampleId: sample.id, t, seed: sample.defaultSeed ?? 1, facingId: "e" });
        const payload = api.payload;
        out.push({
          id: sample.id,
          t: payload.t,
          items: payload.itemIds.length,
          screen: payload.counts.effectScreen,
          anchors: payload.anchors.length,
          actorIds: payload.actorIds,
          propIds: payload.propIds,
          replacedActors: payload.replacedActors,
          errors: payload.errorsCount,
          hash: payload.hash,
        });
      }
      return out;
    })()`, 120000);
    expectCheck(`全部 ${REGISTERED_OBLIQUE_COUNT} 个注册样板都能在官方场景宿主上渲染（多目标/道具/screen 描述符逐条生效）`, () => {
      assert(Array.isArray(sweep) && sweep.length === REGISTERED_OBLIQUE_COUNT, `rendered=${sweep?.length} != registry ${REGISTERED_OBLIQUE_COUNT}`);
      for (const entry of sweep) {
        assert(entry.errors === 0, `${entry.id}: errors=${entry.errors}`);
        const expectedAnchors = entry.actorIds.length * 3 + entry.propIds.length * 2;
        assert(entry.anchors === expectedAnchors, `${entry.id}: anchors=${entry.anchors} (expected ${expectedAnchors})`);
        assert(typeof entry.hash === "string" && entry.hash.length === 8, `${entry.id}: hash=${entry.hash}`);
      }
      const byId = new Map(sweep.map((entry) => [entry.id, entry]));
      assert(byId.get("chain-lightning").actorIds.includes("target2") && byId.get("chain-lightning").actorIds.includes("target3"), "chain-lightning lost its extra targets");
      assert(byId.get("laser-grid").propIds.includes("laser-post-a") && byId.get("laser-grid").propIds.includes("laser-post-b"), "laser-grid lost its real post props");
      assert(byId.get("waterfall").propIds.includes("waterfall-cliff"), "waterfall lost its cliff prop");
      assert(byId.get("damage-number").screen > 0, "damage-number lost its screen layer");
      assert(byId.get("rain").screen > 0, "rain lost its near screen layer");
      return `${sweep.length} samples, 0 render errors, extra targets/props/screen layers present`;
    });
    report.sweep = sweep;

    // ---- 6. fireball side-view original tail on the shared timeline (6.81s vs oblique 2.9s) ----
    const BASE_PAGE = PAGE_URL.split("?")[0];
    const navigateAndBoot = async (url) => {
      await cdp.send("Page.navigate", { url });
      await sleep(250);
      await waitFor("document.body.dataset.ready === '1' && !!window.__OBLIQUE_PREVIEW__ && window.__OBLIQUE_PREVIEW__.ready === true", 30000, `boot ${url}`);
      await waitFor(
        "window.__OBLIQUE_PREVIEW__.payload && window.__OBLIQUE_PREVIEW__.payload.reference && window.__OBLIQUE_PREVIEW__.payload.reference.ready === true",
        30000,
        `reference ready ${url}`,
      );
      return payload();
    };
    const tailBase = (extra) => `${BASE_PAGE}?sample=fireball-throw&paused=1&seed=1&hash=1&${extra}`;

    const tailUrl = await navigateAndBoot(tailBase("t=3.5"));
    expectCheck("URL ?t=3.5：共享时间轴 3.5s、斜俯视样板已结束、横版原版渲染 3.5s 尾部", () => {
      assert(Math.abs(tailUrl.t - 3.5) < 0.02, `t=${tailUrl.t}`);
      assert(tailUrl.sampleEnded === true, `sampleEnded=${tailUrl.sampleEnded}`);
      assert(tailUrl.timelineEnd >= 6.8, `timelineEnd=${tailUrl.timelineEnd} (fireball original is 6.81s)`);
      assert(tailUrl.reference && tailUrl.reference.ready === true, `reference=${JSON.stringify(tailUrl.reference)}`);
      assert(Math.abs((tailUrl.reference.lastTime ?? -1) - 3.5) < 0.1, `reference.lastTime=${tailUrl.reference.lastTime}`);
      assert(tailUrl.referenceHash && tailUrl.referenceHash !== "00000000", `referenceHash=${tailUrl.referenceHash}`);
      return `t=${tailUrl.t} sampleEnded=${tailUrl.sampleEnded} refT=${tailUrl.reference.lastTime} timelineEnd=${tailUrl.timelineEnd} refHash=${tailUrl.referenceHash}`;
    });
    await screenshot("07-fireball-tail-url-350");

    const tailDragBase = await navigateAndBoot(tailBase("t=1.2"));
    const dragged = await cdp.evaluate(`(() => {
      const slider = document.querySelector('#time');
      slider.value = '3.5';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return window.__OBLIQUE_PREVIEW__.payload;
    })()`);
    expectCheck("拖轴到 3.5s：t≈3.5、斜俯视样板结束、原版尾部继续渲染", () => {
      assert(dragged && Math.abs(dragged.t - 3.5) < 0.02, `t=${dragged?.t}`);
      assert(dragged.sampleEnded === true, `sampleEnded=${dragged?.sampleEnded}`);
      assert(Math.abs((dragged.reference?.lastTime ?? -1) - 3.5) < 0.1, `refT=${dragged?.reference?.lastTime}`);
      assert(dragged.referenceHash && dragged.referenceHash !== "00000000", `referenceHash=${dragged?.referenceHash}`);
      return `drag ${tailDragBase.t}→${dragged.t}s refT=${dragged.reference.lastTime} sampleEnded=${dragged.sampleEnded}`;
    });
    await screenshot("08-fireball-tail-drag-350");

    const playbackStart = await navigateAndBoot(tailBase("t=2.7"));
    await cdp.evaluate("document.querySelector('#btn-play').click()");
    let crossed = null;
    const playbackDeadline = Date.now() + 15000;
    while (Date.now() < playbackDeadline) {
      const snapshot = await payload();
      if (snapshot && snapshot.t > 3.0 && snapshot.sampleEnded === true && (snapshot.reference?.lastTime ?? 0) > 3.0) {
        crossed = snapshot;
        break;
      }
      await sleep(120);
    }
    expectCheck("正常播放跨过 2.9s：斜俯样板结束占位、横版原版继续推进到 3.0s+", () => {
      assert(crossed, `did not cross 2.9s within 15s (last=${JSON.stringify(playbackStart?.t)})`);
      assert(crossed.t > 3.0, `t=${crossed.t}`);
      assert(crossed.sampleEnded === true, `sampleEnded=${crossed.sampleEnded}`);
      assert((crossed.reference?.lastTime ?? 0) > 3.0, `refT=${crossed.reference?.lastTime}`);
      return `play ${playbackStart.t}s → t=${crossed.t}s refT=${crossed.reference.lastTime} timelineEnd=${crossed.timelineEnd}`;
    });
    await screenshot("09-fireball-tail-playback-crossed");
    report.fireballTail = { tailUrl, drag: dragged, playback: crossed };
    // Restore the primary page for the final no-error assertion.
    await navigateAndBoot(PAGE_URL);

    const final = await payload();
    expectCheck("全流程无 JS 错误（页面 error badge / CDP exception 均为 0）", () => {
      assert(final.errorsCount === 0, `page errorsCount=${final.errorsCount}: ${JSON.stringify(final.errorMessages)}`);
      assert(cdp.exceptions.length === 0, `CDP exceptions=${JSON.stringify(cdp.exceptions.slice(0, 3))}`);
      assert(cdp.consoleErrors.length === 0, `console errors=${JSON.stringify(cdp.consoleErrors.slice(0, 3))}`);
      return `pageErrors=0 cdpExceptions=0 consoleErrors=0`;
    });

    report.report = {
      generatedAt: new Date().toISOString(),
      boot,
      chainLightning: {
        t: chain.t,
        actorIds: chain.actorIds,
        sceneEntries: chain.sceneEntries,
        anchors: (chain.anchors ?? []).filter((entry) => ["target", "target2", "target3"].includes(entry.actor)),
        actorPixels: chainPixels,
        paintedEntries: chainEntries,
        hash: chain.hash,
        reference: chain.reference,
      },
      swordCombo: {
        start: anchorOf(swordStart, "caster", "feet"),
        end: anchorOf(swordEnd, "caster", "feet"),
      },
      disintegrate: {
        replacedActors: disintegrate.replacedActors,
        replaceActorItems: disintegrate.replaceActorItems,
        itemIds: disintegrate.itemIds,
      },
      waterfall: {
        propIds: waterfall.propIds,
        anchors: (waterfall.anchors ?? []).filter((entry) => entry.actor === "waterfall-cliff"),
        paintedProp: waterfallEntries.find((entry) => entry.id === "waterfall-cliff"),
      },
      screenLayer: { order: screen.screenOrder, probe: screenProbe },
    };
  } catch (error) {
    check("verification run completed without throwing", false, error?.stack ? error.stack.split("\n").slice(0, 3).join(" | ") : String(error));
    console.error(error?.stack ?? error);
  } finally {
    if (cdp) cdp.close();
    if (chrome) {
      chrome.kill();
      await sleep(300);
    }
    server.child.kill();
  }

  const reportFile = join(OUT, "verify-report.json");
  report.generatedAt = new Date().toISOString();
  report.checks = checks;
  report.failures = failures;
  writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.log(`\nreport: ${reportFile}`);
  console.log(`screenshots: ${OUT}`);
  if (failures.length) {
    console.error(`\nFAILED ${failures.length}/${checks.length} check(s)`);
    process.exitCode = 1;
  } else {
    console.log(`\nok: ${checks.length}/${checks.length} checks passed (samples preview on the official scene host)`);
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
