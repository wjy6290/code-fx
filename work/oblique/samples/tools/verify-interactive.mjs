#!/usr/bin/env node
// Real-control browser regression for the oblique sample preview.
//
//   node work/oblique/samples/tools/verify-interactive.mjs [--chrome <path>] [--port <n>] [--debug-port <n>]
//
// Unlike tools/verify-preview.mjs (static URL scenarios), this drives the actual DOM controls in headless Chrome
// over the DevTools protocol with real mouse input:
//   * click Play and prove the animation time keeps advancing (the old build froze after one frame because render()
//     assigned to a getter-only `window.__OBLIQUE__.state` and threw);
//   * pause, drag the time slider, switch sample, switch facing;
//   * rapidly toggle the side-view reference off/on (deferred runtime/player.js load race) and assert no stale
//     failure + the reference stays in sync with the oblique stage;
//   * jump to the original fireball tail (> oblique duration) and assert a real 3.5s+ side-view frame is painted;
//   * run the page's real-Canvas probes: Canvas path isolation between two items, actor-relative layer occlusion,
//     and eight-direction hand/hit anchor alignment evidence.
//
// Zero npm deps: a tiny CDP client over Node's global WebSocket. Requires Chrome/Chromium and a DOM-capable
// environment (same as verify-preview.mjs). Evidence goes to work/tmp/oblique-shots/.
//
//   node .../verify-interactive.mjs
//   → ok ... interactive checks, 0 failures (report: work/tmp/oblique-shots/interactive-report.json)

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");
const OUT = resolve(REPO_ROOT, "work/tmp/oblique-shots");
const args = process.argv.slice(2);
const argOf = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const PORT = Number(argOf("--port") ?? 8238);
const DEBUG_PORT = Number(argOf("--debug-port") ?? 9338);
const CHROME =
  argOf("--chrome") ??
  process.env.CHROME ??
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/Application/chrome.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].find((path) => path && existsSync(path));

const PAGE_URL = `http://127.0.0.1:${PORT}/work/oblique/samples/preview.html?sample=heal-aoe&t=0&seed=6&paused=1`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const failures = [];
let stepIndex = 0;
const check = (name, ok, detail = "") => {
  results.push({ step: ++stepIndex, name, ok: !!ok, detail });
  if (!ok) failures.push(`${name}${detail ? ` (${detail})` : ""}`);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.ready = new Promise((resolveReady, reject) => {
      this.ws.addEventListener("open", () => resolveReady(this));
      this.ws.addEventListener("error", (event) => reject(new Error(`WebSocket error: ${event.message ?? event}`)));
    });
    this.ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject: rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(`${msg.error.message} (${msg.error.code})`));
        else res(msg.result);
        return;
      }
      if (msg.method === "Runtime.exceptionThrown") this.exceptions.push(msg.params?.exceptionDetails?.exception?.description ?? msg.params?.exceptionDetails?.text ?? "exception");
      if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") this.exceptions.push((msg.params.args ?? []).map((a) => a.value ?? a.description ?? "").join(" "));
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolveSend, reject) => {
      this.pending.set(id, { resolve: resolveSend, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(`evaluate failed: ${result.exceptionDetails.text ?? result.exceptionDetails.exception?.description}`);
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

async function waitForServer() {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/work/oblique/samples/index.mjs`, { method: "HEAD" });
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(120);
  }
  return false;
}

async function waitForDevTools() {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl && String(t.url).includes("preview.html"));
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* devtools not up yet */
    }
    await sleep(150);
  }
  return null;
}

async function main() {
  if (!CHROME) {
    console.error("verify-interactive: no Chrome/Chromium found; pass --chrome <path> or set CHROME");
    process.exit(2);
  }
  mkdirSync(OUT, { recursive: true });
  const profile = join(OUT, ".chrome-interactive-profile");
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });
  const server = spawn(process.execPath, [join(REPO_ROOT, "runtime/serve.mjs"), String(PORT)], { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", () => {});
  server.stderr.on("data", (d) => process.stderr.write(`[serve] ${d}`));
  let chrome = null;
  let cdp = null;
  const report = { pageUrl: PAGE_URL, chrome: CHROME, checks: results, failures, screenshots: [], anchorEvidence: null, probes: {} };
  try {
    if (!(await waitForServer())) throw new Error(`static server did not start on ${PORT}`);
    chrome = spawn(
      CHROME,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--window-size=1600,1000",
        `--user-data-dir=${profile}`,
        `--remote-debugging-port=${DEBUG_PORT}`,
        PAGE_URL,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    chrome.stderr.on("data", () => {});
    const wsUrl = await waitForDevTools();
    if (!wsUrl) throw new Error(`DevTools target not found on port ${DEBUG_PORT}`);
    cdp = await new CDP(wsUrl).ready;
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");

    const waitFor = async (expression, timeout = 10000, label = expression) => {
      const started = Date.now();
      while (Date.now() - started < timeout) {
        try {
          if (await cdp.eval(expression)) return true;
        } catch {
          /* keep polling */
        }
        await sleep(80);
      }
      throw new Error(`timeout waiting for: ${label}`);
    };
    const state = () => cdp.eval("window.__OBLIQUE__.state");
    const rectOf = async (selector, index = 0) =>
      cdp.eval(`(() => { const els = document.querySelectorAll(${JSON.stringify(selector)}); const el = els[${index}]; if (!el) return null; el.scrollIntoView({ block: "center", inline: "nearest" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, left: r.x, top: r.y, visible: r.width > 0 && r.height > 0 }; })()`);
    const mouse = async (type, x, y, extra = {}) => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
    const click = async (selector, index = 0) => {
      const r = await rectOf(selector, index);
      if (!r || !r.visible) throw new Error(`control not visible: ${selector}[${index}]`);
      await sleep(80); // let scrollIntoView settle before resolving the click point
      const fresh = await rectOf(selector, index);
      await mouse("mousePressed", fresh.x, fresh.y);
      await mouse("mouseReleased", fresh.x, fresh.y);
      await sleep(120);
    };
    const screenshot = async (name) => {
      await cdp.eval("window.scrollTo(0, 0)");
      await sleep(120);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      const file = join(OUT, `${name}.png`);
      writeFileSync(file, Buffer.from(shot.data, "base64"));
      report.screenshots.push(file);
      return file;
    };

    await waitFor("document.body.dataset.ready === '1' && !!window.__OBLIQUE__ && window.__OBLIQUE__.ready", 20000, "preview boot");
    const boot = await state();
    check("page booted with oblique + reference players", !!boot && boot.refReady === true, `sample=${boot?.sample} t=${boot?.t} refReady=${boot?.refReady}`);

    // ---- 1. play actually advances the animation clock -------------------------------------------
    const t0 = (await state()).t;
    await click("#btn-play");
    await sleep(700);
    const playing = await state();
    check("click Play advances time continuously", playing.playing === true && playing.t >= t0 + 0.35 && playing.t > 0.3, `t ${t0} -> ${playing.t}`);
    await screenshot("interactive-01-playing");

    // ---- 2. pause freezes the clock --------------------------------------------------------------
    await click("#btn-play");
    const paused = await state();
    await sleep(320);
    const stillPaused = await state();
    check("click Pause freezes time", stillPaused.playing === false && Math.abs(stillPaused.t - paused.t) < 0.02, `t ${paused.t} -> ${stillPaused.t}`);

    // ---- 3. drag the time slider -----------------------------------------------------------------
    const beforeDrag = (await state()).t;
    const slider = await rectOf("#time");
    if (!slider) throw new Error("time slider missing");
    const y = slider.top + slider.h / 2;
    await mouse("mousePressed", slider.left + slider.w * 0.2, y);
    await mouse("mouseMoved", slider.left + slider.w * 0.4, y, { buttons: 1 });
    await mouse("mouseMoved", slider.left + slider.w * 0.65, y, { buttons: 1 });
    await mouse("mouseReleased", slider.left + slider.w * 0.65, y);
    await sleep(250);
    const dragged = await state();
    check("dragging the time slider seeks the frame", Math.abs(dragged.t - beforeDrag) > 0.3 && dragged.t > 0.5, `t ${beforeDrag} -> ${dragged.t}`);
    await screenshot("interactive-02-slider");

    // ---- 4. switch sample -----------------------------------------------------------------------
    await click("#sample-buttons button", 1); // fireball-throw
    await waitFor("window.__OBLIQUE__.state && window.__OBLIQUE__.state.sample === 'fireball-throw' && window.__OBLIQUE__.state.refReady", 15000, "fireball sample + reference");
    const fireball = await state();
    check("switching sample rebuilds both stages", fireball.sample === "fireball-throw" && fireball.refReady === true && fireball.refDuration > 6.5, `sample=${fireball.sample} refDur=${fireball.refDuration}`);

    // ---- 5. switch facing ------------------------------------------------------------------------
    await click("#facing-buttons button.face", 4); // west
    await waitFor("window.__OBLIQUE__.state.facingIndex === 4", 5000, "facing 4");
    const faced = await state();
    check("facing buttons update the oblique direction", faced.facingIndex === 4, `facingIndex=${faced.facingIndex}`);

    // ---- 6. rapid reference off/on (deferred-load race) ------------------------------------------
    await click("#show-ref");
    await sleep(40);
    await click("#show-ref");
    await waitFor("window.__OBLIQUE__.state && window.__OBLIQUE__.state.showRef === true && window.__OBLIQUE__.state.refReady === true", 15000, "reference reload after rapid toggle");
    const toggled = await state();
    check("rapid reference off/on leaves a healthy player and no stale failure", toggled.refReady === true && toggled.errors === 0, `refReady=${toggled.refReady} errors=${toggled.errors}`);

    // ---- 7. switch sample while the reference is loading, then toggle again -----------------------
    await click("#sample-buttons button", 2); // afterimage-recall
    await click("#show-ref"); // off while loading
    await sleep(30);
    await click("#show-ref"); // on again
    await waitFor("window.__OBLIQUE__.state && window.__OBLIQUE__.state.sample === 'afterimage-recall' && window.__OBLIQUE__.state.refReady === true", 15000, "afterimage sample + reference after race");
    const raced = await state();
    check("sample switch during reference load does not leave a stale failure", raced.sample === "afterimage-recall" && raced.refReady === true && raced.errors === 0, `sample=${raced.sample} errors=${raced.errors}`);

    // ---- 8. dual-column sync ---------------------------------------------------------------------
    const synced = await state();
    check("both stages share the timeline (refT ≈ t)", Math.abs((synced.refT ?? -1) - synced.t) < 0.01, `t=${synced.t} refT=${synced.refT}`);

    // ---- 9. afterimage facing-north layer evidence (screenshot) ----------------------------------
    await click("#facing-buttons button.face", 6); // north
    await click("#overlay"); // show anchor overlay
    const slider2 = await rectOf("#time");
    const y2 = slider2.top + slider2.h / 2;
    await mouse("mousePressed", slider2.left + slider2.w * (0.33 / Math.max(0.001, synced.timelineEnd)), y2);
    await mouse("mouseReleased", slider2.left + slider2.w * (0.33 / Math.max(0.001, synced.timelineEnd)), y2);
    await sleep(250);
    const northHold = await state();
    await screenshot("interactive-03-afterimage-north-hold");
    check("afterimage hold frame reachable through controls", Math.abs(northHold.t - 0.33) < 0.06, `t=${northHold.t}`);

    // ---- 10. fireball sample, original tail via the tail control ---------------------------------
    await click("#sample-buttons button", 1); // fireball-throw again
    await waitFor("window.__OBLIQUE__.state.sample === 'fireball-throw' && window.__OBLIQUE__.state.refDuration > 6.5", 15000, "fireball reference duration");
    const tailVisible = await cdp.eval("document.querySelector('#btn-tail').classList.contains('on')");
    check("original-tail control is available when the reference is longer", tailVisible === true);
    await click("#btn-tail");
    await sleep(350);
    const tail = await state();
    const tailProbe = await cdp.eval("window.__OBLIQUE__.refProbe()");
    const endedVisible = await cdp.eval("document.querySelector('#ended-note').classList.contains('on')");
    check("original tail: shared timeline runs past the oblique sample", tail.t > tail.duration + 0.05 && tail.sampleEnded === true, `t=${tail.t} sampleDur=${tail.duration}`);
    check("original tail: side-view canvas has a real 3.5s+ frame", tailProbe.ready === true && tailProbe.t > 3.4 && tailProbe.nonBackground > 50 && typeof tailProbe.hash === "number", `refT=${tailProbe.t} nonBg=${tailProbe.nonBackground}`);
    check("original tail: stage clearly shows the oblique sample ended", endedVisible === true);
    await screenshot("interactive-04-original-tail");

    // ---- 10b. fireball charge follows the hand (south facing evidence screenshot) ----------------
    await click("#facing-buttons button.face", 2); // south
    await click("#keyframes button", 1); // the 0.75s "满蓄力" keyframe chip
    await sleep(200);
    const chargeState = await state();
    await screenshot("interactive-05-fireball-charge-south");
    check("fireball charge frame reachable through keyframe controls", Math.abs(chargeState.t - 0.75) < 0.02 && chargeState.facingIndex === 2, `t=${chargeState.t} facing=${chargeState.facingIndex}`);

    // ---- 11. real-Canvas path isolation ---------------------------------------------------------
    const pathProbe = await cdp.eval("window.__OBLIQUE__.pathIsolation()");
    report.probes.pathIsolation = pathProbe;
    check("Canvas path isolation between consecutive items", pathProbe.isolated === true && pathProbe.white === 64 && pathProbe.red === 0, `white=${pathProbe.white} red=${pathProbe.red}`);

    // ---- 12. real-Canvas actor-relative layer occlusion ------------------------------------------
    const layerProbe = await cdp.eval("window.__OBLIQUE__.layerOcclusion()");
    report.probes.layerOcclusion = layerProbe;
    check("relativeOrder -1 is occluded by the actor, +1 occludes it", layerProbe.ok === true, JSON.stringify(layerProbe));

    // ---- 13. afterimage spawn-time anchors / frozen positions / layer split ----------------------
    const afterimageEv = await cdp.eval("window.__OBLIQUE__.afterimageEvidence()");
    report.probes.afterimage = afterimageEv;
    check("afterimage: every crescent locks the hand anchor queried at its own spawn time", afterimageEv.spawnOk === true, `${afterimageEv.movedCount}/6 anchors moved vs the static sweep`);
    check("afterimage: moving the caster 60 units during the sweep moves all six frozen anchors (old bug: they coincided)", afterimageEv.movedCount === 6, JSON.stringify(afterimageEv.perGhost.map((g) => g.delta)));
    check("afterimage: ghosts stay frozen after the hold (0.33s == 0.42s anchors)", afterimageEv.frozen === true);
    check("afterimage: facing north puts the whole arc behind the actor; facing east crosses both layers", afterimageEv.northAllBehind === true && afterimageEv.eastBothLayers === true, `north=${JSON.stringify(afterimageEv.northOrders)} east=${JSON.stringify(afterimageEv.eastOrders)}`);

    // ---- 13b. LIVE blade layering + real pixel-overlap regression --------------------------------
    const sweepEv = await cdp.eval("window.__OBLIQUE__.sweepEvidence()");
    report.probes.sweep = sweepEv;
    check("live sweep north 0.205s: only the back layer, drawn before the caster sprite", sweepEv.north.sweepItems.length === 1 && sweepEv.north.sweepItems[0].relativeOrder === -1 && sweepEv.north.sweepBeforeActor === true, JSON.stringify(sweepEv.north.sweepItems));
    check("live sweep east 0.20s: the arc crossing splits into front+back layers", sweepEv.east.bothLayers === true && Math.abs(sweepEv.east.splitBoundary ?? 1) < 1e-6, `items=${JSON.stringify(sweepEv.east.sweepItems)} boundary=${sweepEv.east.splitBoundary}`);
    check("live sweep east: back segment before actor, front segment after actor", sweepEv.east.backBeforeActor === true && sweepEv.east.frontAfterActor === true, sweepEv.east.planOrder.join(" > "));
    const northTips = sweepEv.north.sweepItems.filter((item) => item.tip).length;
    const eastTips = sweepEv.east.sweepItems.filter((item) => item.tip).length;
    check("live sweep tip is owned exactly once per frame", northTips === 1 && eastTips === 1, `northTips=${northTips} eastTips=${eastTips}`);
    const occlusion = await cdp.eval("window.__OBLIQUE__.sweepOcclusion()");
    report.probes.sweepOcclusion = occlusion;
    check("live blade pixel occlusion (NW 0.215s, depth 0.15/height 0.7)", occlusion.ok === true, `legacyCovered=${occlusion.legacyCoveredPixels} (wanted 17) backOverlap=${occlusion.backOverlap} backVisibleFixed=${occlusion.backVisibleInFixedFrame} frontOverlap=${occlusion.front.frontOverlap} frontStillCovers=${occlusion.front.frontStillCoversActor}`);

    // ---- 14. eight-direction anchor evidence -----------------------------------------------------
    const anchor = await cdp.eval("window.__OBLIQUE__.anchorEvidence()");
    report.anchorEvidence = anchor;
    const bad = (anchor.facings ?? []).filter((f) => !f.ok).map((f) => f.facingIndex);
    check("eight-direction hand/hit/charge/recall pixel evidence", anchor.allOk === true && bad.length === 0, bad.length ? `failing facings ${bad.join(",")}` : `8/8 facings aligned`);

    // ---- 15. final zero-error check + screenshot -------------------------------------------------
    const final = await state();
    check("no script errors after all real control interactions", final.errors === 0 && cdp.exceptions.length === 0, `pageErrors=${final.errors} cdpExceptions=${cdp.exceptions.length}`);
    await screenshot("interactive-06-final");
  } catch (error) {
    check("interactive run completed without throwing", false, error && error.stack ? error.stack.split("\n")[0] : String(error));
    console.error(error && error.stack ? error.stack : error);
  } finally {
    if (cdp) cdp.close();
    if (chrome) chrome.kill();
    server.kill();
  }
  writeFileSync(join(OUT, "interactive-report.json"), JSON.stringify(report, null, 2));
  console.log(`\nreport: ${join(OUT, "interactive-report.json")}`);
  if (failures.length) {
    console.error(`\nFAILED ${failures.length} interactive check(s)`);
    process.exitCode = 1;
  } else {
    console.log(`ok ${results.length} interactive checks, 0 failures`);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});