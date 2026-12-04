#!/usr/bin/env node
// Tracked headless-Chrome verification for a DELIVERY BATCH of oblique samples.
//
//   node work/oblique/samples/tools/verify-delivery-browser.mjs --uids code-fx:oblique/heal-aoe,code-fx:oblique/big-explosion
//   node work/oblique/samples/tools/verify-delivery-browser.mjs --uids-file work/tmp/batch-uids.json
//   node work/oblique/samples/tools/verify-delivery-browser.mjs --samples campfire,rain
//   node work/oblique/samples/tools/verify-delivery-browser.mjs --group g2
//   ... [--report <path>] [--out-dir <dir>] [--http] [--keep] [--no-preview] [--require-uid-search] [--keep-uid]
//   CHROME="/path/to/chrome" node work/oblique/samples/tools/verify-delivery-browser.mjs --samples campfire
//
// What it proves, for every requested UID, in ONE real headless Chrome session:
//   GALLERY (always, loaded offline from file://gallery/index.html):
//     * the bundle boots with 0 JS/console errors and all cards rendered;
//     * the entry is findable by gallery search through the REAL search input (CDP keyboard events):
//       first the exact UID, then the entry id ("oblique/<sample>"), then the entry name; at least one of
//       them must leave the target card visible (--require-uid-search turns the exact-UID miss into a failure);
//     * the matching card is visible/clickable (data-uid) and a real mouse click opens the detail;
//     * detail title/info identify the entry and its `referenceEffectId`; the runtime detail uid matches;
//     * the detail player canvas really paints at 2+ sampled times (Canvas ImageData: opaque pixel count,
//       frame hash, changed pixels; plus the oblique player's effect-only measure() telemetry when present);
//     * the "打开横版原版 →" button targets the expected original UID, clicking it opens that horizontal
//       (non-oblique) entry and its canvas paints; the detail is then closed;
//     * a screenshot is written to <out-dir>/<sanitized-uid>.png (":" and "/" become "_", e.g.
//       code-fx_oblique_campfire.png; the report stores the exact path).
//   PREVIEW (on by default, --no-preview to skip) on the independent samples page
//     work/oblique/samples/preview.html?sample=<id>&paused=1&seed=<defaultSeed>&hash=1:
//     * file:// is tried first (ES-module imports are blocked there, so it normally falls back to the
//       repo-local zero-dependency server `runtime/serve.mjs` on a random port; both attempts are reported);
//     * sample id/name/referenceEffectId match the delivery, 0 page errors, timelineEnd >= sample.duration;
//     * the oblique stage canvas paints at 2+ sampled times and its frames change (ImageData pixels);
//     * the side-view original is actually playable: ready, matching duration, non-empty canvas at 2+ times;
//     * one-shots whose original is longer (e.g. fireball-throw 6.81s vs 2.9s) are navigated with `t=` beyond
//       the sample duration: sampleEnded === true, the original still paints past the sample end, the tail keeps
//       animating and timelineEnd >= the original duration.
//
// Exit codes: 0 = all queried UIDs PASS, 1 = any verification failure, 2 = setup/usage problem
// (missing manifest, no Chrome, bad arguments — always with an actionable message).
// The JSON report (default work/tmp/delivery-browser/report.json) is written even on failure.
//
// --group <id> convenience: reads a delivery manifest. Resolution order (first existing wins):
//   work/tmp/delivery-<id>.json, work/oblique/deliveries/<id>.json, work/oblique/samples/delivery-<id>.json,
//   work/tmp/batch-<id>.json
// The file may be a JSON array of UIDs, or an object with a `uids` (or `samples`/`sampleIds`) array.
//
// Chrome: `CHROME` env var, `--chrome <path>`, or the usual Windows/macOS/Linux install locations. Chrome is
// always killed on exit (also on failure / Ctrl+C); its throwaway --user-data-dir lives under the out dir and is
// removed unless --keep is passed (--keep keeps it for debugging). Screenshots are always kept.
//
// No npm dependencies. Reuses the proven CDP-over-global-WebSocket technique of
// work/oblique/samples/tools/verify-batch1-preview.mjs and the gallery DOM/search/detail contract used by
// work/gallery-test.mjs (card[data-uid], #q, #detail, #detailCanvas, #detailLinks, window.__GALLERY__ hooks) and
// the samples page telemetry (window.__OBLIQUE_PREVIEW__.payload: sampleId/sampleName/referenceEffectId/
// reference/sampleEnded/timelineEnd). It does not read gallery/index.html bundle internals.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
const j = (value) => JSON.stringify(value);
const r3 = (value) => Math.round(value * 1000) / 1000;

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const argOf = (flag) => {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
};
const OUT = resolve(ROOT, argOf("--out-dir") ?? "work/tmp/delivery-browser");
const REPORT_FILE = resolve(ROOT, argOf("--report") ?? join(OUT, "report.json"));
// Throwaway Chrome profiles always live under work/tmp (gitignored), independent of --out-dir.
const PROFILE_ROOT = join(ROOT, "work/tmp/delivery-browser");
const HTTP_GALLERY = has("--http");
const KEEP = has("--keep");
const NO_PREVIEW = has("--no-preview");
const REQUIRE_UID_SEARCH = has("--require-uid-search");
// G10 / GP1 keep-UID deliveries add NO new gallery card: their acceptance target is the EXISTING horizontal
// pixelfx card (searchable, playable, no oblique perspective). --keep-uid verifies that card instead.
const KEEP_UID = has("--keep-uid");
const WANT_HELP = has("--help") || has("-h");

const USAGE = `usage:
  node work/oblique/samples/tools/verify-delivery-browser.mjs --uids <uid,uid,...> [options]
  node work/oblique/samples/tools/verify-delivery-browser.mjs --uids-file <json-or-list-file> [options]
  node work/oblique/samples/tools/verify-delivery-browser.mjs --samples <sampleId,sampleId,...> [options]
  node work/oblique/samples/tools/verify-delivery-browser.mjs --group <delivery-group-id> [options]

options:
  --uids <list>          comma/space separated UIDs (code-fx:oblique/<sampleId>)
  --uids-file <path>     JSON array of UIDs, {"uids":[...]} object, or newline/space separated list
  --samples <list>       sampleIds; derives UIDs code-fx:oblique/<sampleId>
  --group <id>           read a delivery manifest lead file (see header comment for search paths)
  --report <path>        JSON report path (default work/tmp/delivery-browser/report.json)
  --out-dir <dir>        screenshots + default report dir (default work/tmp/delivery-browser)
  --http                 additionally smoke-test the gallery over the local HTTP server
  --keep                 keep the throwaway Chrome profile dir for debugging
  --no-preview           skip the samples preview page phase
  --require-uid-search   fail when the exact-UID gallery search finds no card (default: warning; the card is
                         still required to be findable by entry id/name)
  --keep-uid             keep-UID delivery mode (G10/GP1): the requested UIDs are EXISTING horizontal pixelfx
                         cards; verify they are searchable/playable and have no oblique perspective
  --chrome <path>        Chrome/Chromium executable (or CHROME env var)
  --help                 show this help`;

if (WANT_HELP) {
  console.log(USAGE);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// result bookkeeping
// ---------------------------------------------------------------------------
const report = {
  tool: "verify-delivery-browser",
  generatedAt: null,
  durationMs: null,
  command: [process.argv[0], ...process.argv.slice(1)].join(" "),
  cwd: process.cwd(),
  chrome: { path: null, debugPort: null },
  options: { http: HTTP_GALLERY, keep: KEEP, preview: !NO_PREVIEW, requireUidSearch: REQUIRE_UID_SEARCH, keepUid: KEEP_UID },
  gallery: { file: null, http: null },
  preview: { source: "skipped", fileAttempt: null, server: null, samples: [] },
  requested: [],
  summary: { total: 0, passed: 0, failed: 0, allPassed: false, checks: 0, checksPassed: 0 },
  findings: [],
  cases: [],
  fatalError: null,
};
const findings = [];
const addFinding = (message) => {
  if (!findings.includes(message)) findings.push(message);
};
const globalChecks = [];
function checkGlobal(name, ok, detail = "") {
  globalChecks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return !!ok;
}
function checkCase(kase, name, ok, detail = "") {
  kase.checks.push({ name, ok: !!ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return !!ok;
}
function noteCase(kase, name, detail = "") {
  kase.checks.push({ name, ok: true, info: true, detail });
  console.log(`  note ${name}${detail ? ` — ${detail}` : ""}`);
}

// ---------------------------------------------------------------------------
// request parsing
// ---------------------------------------------------------------------------
function splitList(raw) {
  return String(raw ?? "")
    .split(/[,\s]+/g)
    .map((value) => value.trim())
    .filter(Boolean);
}
function sanitizeForFilename(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
}
function readUidsFile(file) {
  const abs = isAbsolute(file) ? file : resolve(ROOT, file);
  if (!existsSync(abs)) throw new SetupError(`--uids-file not found: ${abs}`);
  const raw = readFileSync(abs, "utf8").trim();
  if (!raw) throw new SetupError(`--uids-file is empty: ${abs}`);
  if (raw.startsWith("[") || raw.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new SetupError(`--uids-file is not valid JSON (${abs}): ${error.message}`);
    }
    const values = Array.isArray(parsed) ? parsed : parsed.uids ?? parsed.sampleIds ?? parsed.samples;
    if (!Array.isArray(values)) throw new SetupError(`--uids-file JSON must be an array of UIDs or an object with a "uids" array: ${abs}`);
    return values.flatMap((value) => String(value).split(/[,\s]+/g)).filter(Boolean);
  }
  return splitList(raw);
}
function readGroupManifest(group) {
  const id = String(group).trim();
  if (!id) throw new SetupError("--group needs a non-empty group id");
  const candidates = [
    join(ROOT, "work/tmp", `delivery-${id}.json`),
    join(ROOT, "work/oblique/deliveries", `${id}.json`),
    join(ROOT, "work/oblique/samples", `delivery-${id}.json`),
    join(ROOT, "work/tmp", `batch-${id}.json`),
  ];
  const hit = candidates.find((file) => existsSync(file));
  if (!hit) {
    throw new SetupError(
      `--group ${id}: no delivery manifest found. Looked for (in order):\n` +
        candidates.map((file) => `  - ${file}`).join("\n") +
        `\nProvide --uids/--uids-file, or create one of those files as a JSON array of UIDs ` +
        `(or {"uids":[...]}).`,
    );
  }
  return { file: hit, uids: readUidsFile(hit) };
}

class SetupError extends Error {
  constructor(message) {
    super(message);
    this.name = "SetupError";
    this.exitCode = 2;
  }
}

const requestedUids = [];
const requestSources = [];
try {
  if (argOf("--uids")) {
    requestedUids.push(...splitList(argOf("--uids")));
    requestSources.push("--uids");
  }
  if (argOf("--uids-file")) {
    requestedUids.push(...readUidsFile(argOf("--uids-file")));
    requestSources.push(`--uids-file ${argOf("--uids-file")}`);
  }
  if (argOf("--samples")) {
    requestedUids.push(...splitList(argOf("--samples")).map((sampleId) => `code-fx:oblique/${sampleId}`));
    requestSources.push("--samples");
  }
  if (argOf("--group")) {
    const manifest = readGroupManifest(argOf("--group"));
    requestedUids.push(...manifest.uids);
    requestSources.push(`--group ${argOf("--group")} (${manifest.file})`);
  }
} catch (error) {
  console.error(`verify-delivery-browser: ${error.message}`);
  process.exit(error.exitCode ?? 2);
}
const uniqueRequested = [...new Set(requestedUids)];
report.requested = uniqueRequested;
if (!uniqueRequested.length) {
  console.error(`verify-delivery-browser: nothing to verify\n\n${USAGE}`);
  process.exit(2);
}

// ---------------------------------------------------------------------------
// Chrome discovery + CDP client
// ---------------------------------------------------------------------------
function findChrome(cliPath) {
  const candidates = [
    cliPath,
    process.env.CHROME,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
    this.loggedErrors = [];
    this.ready = new Promise((resolveReady, reject) => {
      this.ws.addEventListener("open", () => resolveReady(this));
      this.ws.addEventListener("error", (event) => reject(new Error(`WebSocket error: ${event.message ?? event}`)));
    });
    this.closed = new Promise((resolveClosed) => this.ws.addEventListener("close", () => resolveClosed(true)));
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
      if (message.method === "Log.entryAdded" && message.params?.entry?.level === "error") {
        this.loggedErrors.push(`${message.params.entry.source}: ${message.params.entry.text}`.slice(0, 400));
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
        throw new Error(`evaluate timeout (${timeoutMs}ms): ${expression.slice(0, 140)}`);
      }),
    ]);
    if (result.exceptionDetails) {
      throw new Error(`evaluate failed: ${result.exceptionDetails.text ?? result.exceptionDetails.exception?.description}`);
    }
    return result.result?.value;
  }
  mark() {
    return { exceptions: this.exceptions.length, consoleErrors: this.consoleErrors.length, loggedErrors: this.loggedErrors.length };
  }
  since(mark) {
    return {
      exceptions: this.exceptions.slice(mark.exceptions),
      consoleErrors: this.consoleErrors.slice(mark.consoleErrors),
      loggedErrors: this.loggedErrors.slice(mark.loggedErrors),
    };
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
// process lifecycle (Chrome + optional static server + profile dir)
// ---------------------------------------------------------------------------
let chromeChild = null;
let serverChild = null;
let chromeProfile = null;
let cdp = null;
let cleanedUp = false;
let serverPort = null;
let chromeDebugPort = null;

function killChildTree(child) {
  if (!child) return;
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  if (process.platform === "win32" && child.pid) {
    try {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } catch {
      /* ignore */
    }
  }
}
function cleanupSync() {
  if (cleanedUp) return;
  cleanedUp = true;
  try {
    cdp?.close();
  } catch {
    /* ignore */
  }
  // Kill the Chrome tree first so its socket goes away, then release the profile.
  killChildTree(chromeChild);
  killChildTree(serverChild);
  if (chromeProfile && !KEEP) {
    try {
      rmSync(chromeProfile, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
/** Async cleanup used by main(): let the DevTools WebSocket close handshake finish (Chrome is still alive), then
 * kill the browser tree. Closing the WS after SIGKILLing Chrome can leave Node's WebSocket close timer alive for
 * its default 30s timeout, which makes the CLI linger even though all work is done (observed on Windows). */
async function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  try {
    cdp?.close();
  } catch {
    /* ignore */
  }
  if (cdp?.closed) await Promise.race([cdp.closed, sleep(1200)]);
  killChildTree(chromeChild);
  killChildTree(serverChild);
  if (chromeProfile && !KEEP) {
    try {
      rmSync(chromeProfile, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
process.on("exit", cleanupSync);
process.on("SIGINT", () => {
  cleanupSync();
  process.exit(130);
});
process.on("SIGTERM", () => {
  cleanupSync();
  process.exit(143);
});

function freePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => resolvePort(port));
    });
  });
}
async function waitForServer(port, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/work/oblique/samples/index.mjs`, { method: "HEAD" });
      if (response.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(120);
  }
  return false;
}
async function ensureHttpServer() {
  if (serverChild) return { port: serverPort, output: "" };
  let lastOutput = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const port = await freePort();
    const child = spawn(process.execPath, [join(ROOT, "runtime/serve.mjs"), String(port)], {
      cwd: ROOT,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk.toString()));
    child.stderr.on("data", (chunk) => (output += chunk.toString()));
    if (await waitForServer(port)) {
      serverChild = child;
      serverPort = port;
      report.preview.server = { port, pid: child.pid };
      return { port, output };
    }
    lastOutput = output;
    killChildTree(child);
  }
  throw new SetupError(`could not start the repo-local HTTP server (runtime/serve.mjs) on a free port:\n${lastOutput}`);
}
async function waitForDevTools(timeoutMs = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${chromeDebugPort}/json/list`)).json();
      const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* devtools not up yet */
    }
    if (chromeChild && chromeChild.exitCode !== null) {
      throw new SetupError(
        `Chrome exited early (code ${chromeChild.exitCode}) before DevTools came up. ` +
          `Set CHROME=<path to chrome.exe> or pass --chrome <path>; if it keeps failing try a non-sandboxed run.`,
      );
    }
    await sleep(150);
  }
  return null;
}
async function launchChrome(chromePath) {
  chromeDebugPort = await freePort();
  mkdirSync(OUT, { recursive: true });
  mkdirSync(PROFILE_ROOT, { recursive: true });
  chromeProfile = join(PROFILE_ROOT, `.chrome-profile-${process.pid}-${chromeDebugPort}`);
  if (existsSync(chromeProfile)) rmSync(chromeProfile, { recursive: true, force: true });
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--window-size=1600,1200",
    `--user-data-dir=${chromeProfile}`,
    `--remote-debugging-port=${chromeDebugPort}`,
    "about:blank",
  ];
  chromeChild = spawn(chromePath, args, { stdio: ["ignore", "pipe", "pipe"] });
  chromeChild.stdout.on("data", () => {});
  chromeChild.stderr.on("data", () => {});
  let launchError = null;
  chromeChild.on("error", (error) => (launchError = error));
  const wsUrl = await waitForDevTools();
  if (launchError) {
    throw new SetupError(
      `Chrome launch failed for "${chromePath}": ${launchError.message}. Set CHROME=<path to chrome.exe> or pass --chrome <path>.`,
    );
  }
  if (!wsUrl) throw new SetupError(`DevTools target not found on port ${chromeDebugPort} (Chrome may be sandboxed). Set CHROME=<path>.`);
  cdp = await new CDP(wsUrl).ready;
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1200, deviceScaleFactor: 1, mobile: false });
  report.chrome = { path: chromePath, debugPort: chromeDebugPort };
  console.log(`chrome: ${chromePath} (CDP ${chromeDebugPort}, profile ${KEEP ? chromeProfile : "(cleaned)"})`);
}

async function waitFor(expression, timeout, label) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeout) {
    try {
      const value = await cdp.evaluate(expression, Math.min(5000, timeout));
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(90);
  }
  throw new Error(`timeout (${timeout}ms) waiting for ${label}${lastError ? ` (last error: ${lastError.message})` : ""}`);
}

// ---------------------------------------------------------------------------
// manifest / sample metadata (host side, before the browser runs)
// ---------------------------------------------------------------------------
function loadManifest() {
  const file = join(ROOT, "gallery/manifest.json");
  if (!existsSync(file)) {
    throw new SetupError(
      `gallery/manifest.json not found under ${ROOT}. Build the gallery first: node gallery/build.mjs`,
    );
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new SetupError(`gallery/manifest.json is not valid JSON: ${error.message}`);
  }
  if (!Array.isArray(manifest.effects)) throw new SetupError("gallery/manifest.json has no effects array; rebuild the gallery");
  return { file, manifest, byUid: new Map(manifest.effects.map((entry) => [entry.uid, entry])) };
}
function readDefaultSeed(entry) {
  try {
    if (entry.sourcePath) {
      const file = join(ROOT, entry.sourcePath);
      if (existsSync(file)) {
        const match = readFileSync(file, "utf8").match(/export const defaultSeed\s*=\s*(\d+)/);
        if (match) return Number(match[1]);
      }
    }
  } catch {
    /* fall back to 1 */
  }
  return 1;
}
function referenceEntryOf(byUid, entry) {
  if (!entry.referenceEffectId) return null;
  return byUid.get(entry.referenceEffectId) ?? null;
}
function isPlayable(entry) {
  return !!entry && (entry.preview === "live" || entry.preview === "offline" || entry.preview === "reuse");
}

// ---------------------------------------------------------------------------
// gallery: boot + search + card + detail + original + screenshot
// ---------------------------------------------------------------------------
async function bootGallery(url, label) {
  const mark = cdp.mark();
  await cdp.send("Page.navigate", { url });
  await waitFor(
    `!!(window.__GALLERY__ && window.__GALLERY__.effects && document.querySelector('#q') && document.querySelector('#grid'))`,
    45000,
    `${label}: gallery bundle boot`,
  );
  await waitFor(
    `document.querySelectorAll('.card').length === window.__GALLERY__.effects.length && window.__GALLERY__.effects.length > 1000`,
    30000,
    `${label}: all cards rendered`,
  );
  await sleep(250);
  const boot = await cdp.evaluate(`(() => {
    const g = window.__GALLERY__;
    return {
      url: location.href,
      effects: g.effects.length,
      cards: document.querySelectorAll('.card').length,
      countText: document.querySelector('#count').textContent,
      pageErrors: Array.isArray(window.__GALLERY_ERRORS__) ? window.__GALLERY_ERRORS__.slice() : [],
      hasSearch: !!document.querySelector('#q'),
      hasDetail: !!document.querySelector('#detail'),
      hasDetailCanvas: !!document.querySelector('#detailCanvas'),
    };
  })()`);
  const errors = cdp.since(mark);
  const ok =
    boot.effects > 1000 &&
    boot.cards === boot.effects &&
    boot.hasSearch &&
    boot.hasDetail &&
    boot.hasDetailCanvas &&
    boot.pageErrors.length === 0 &&
    errors.exceptions.length === 0 &&
    errors.consoleErrors.length === 0;
  checkGlobal(`${label}: gallery boots (${boot.cards}/${boot.effects} cards, 0 boot errors)`, ok, ok ? `${boot.countText}` : `pageErrors=${j(boot.pageErrors.slice(0, 3))} exceptions=${j(errors.exceptions.slice(0, 3))} console=${j(errors.consoleErrors.slice(0, 3))}`);
  boot.consoleErrors = [...errors.exceptions, ...errors.consoleErrors];
  return boot;
}

async function typeSearch(query) {
  await cdp.evaluate(`(() => {
    const input = document.querySelector('#q');
    input.focus();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return document.activeElement === input;
  })()`);
  for (const char of String(query)) {
    await cdp.send("Input.dispatchKeyEvent", { type: "char", text: char, unmodifiedText: char });
  }
  await waitFor(`document.querySelector('#q').value === ${j(String(query))}`, 5000, `search input value ${j(String(query))}`);
  await sleep(160);
  return cdp.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.card')];
    const visible = cards.filter((card) => !card.hidden && getComputedStyle(card).display !== 'none');
    return {
      query: document.querySelector('#q').value,
      visibleCards: visible.length,
      visibleUids: visible.map((card) => card.dataset.uid),
      countText: document.querySelector('#count').textContent,
    };
  })()`);
}

async function screenshotPage(file) {
  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  const bytes = statSync(file).size;
  if (bytes < 1024) throw new Error(`screenshot too small: ${file} (${bytes} bytes)`);
  return { file, bytes };
}

async function runGalleryCase(kase, entry, meta, outDir) {
  const uid = entry.uid;
  const mark = cdp.mark();
  kase.galleryCase = { searches: [] };
  kase.consoleErrors = [];

  // ---- search: exact UID first, then the entry id, then the entry name -------------------
  const candidates = [
    { mode: "uid", query: uid },
    { mode: "id", query: entry.id },
    { mode: "name", query: entry.name },
  ].filter((candidate, index, list) => candidate.query && list.findIndex((item) => item.query === candidate.query) === index);
  let searchHit = null;
  for (const candidate of candidates) {
    const result = await typeSearch(candidate.query);
    const record = {
      mode: candidate.mode,
      query: candidate.query,
      visibleCards: result.visibleCards,
      found: result.visibleUids.includes(uid),
      countText: result.countText,
    };
    kase.galleryCase.searches.push(record);
    kase.searches = kase.galleryCase.searches;
    if (record.found) {
      searchHit = candidate;
      break;
    }
  }
  kase.galleryCase.searchHit = searchHit ? { mode: searchHit.mode, query: searchHit.query } : null;
  const uidExactHit = (kase.galleryCase.searches[0]?.mode === "uid" && kase.galleryCase.searches[0]?.found) === true;
  kase.uidExactSearch = uidExactHit;
  if (!uidExactHit) {
    addFinding(
      `gallery search by exact UID does not match any card: the generated searchText contains the entry id ` +
        `("oblique/<sample>") and name, but not the full "code-fx:oblique/<sample>" UID, so typing a delivery UID ` +
        `into #q yields 0 results. Cards are still findable by entry id/name (the fallback above); pass ` +
        `--require-uid-search to make the exact-UID miss a hard failure.`,
    );
  }
  if (REQUIRE_UID_SEARCH) {
    checkCase(kase, "gallery search: exact UID finds the card", uidExactHit, uidExactHit ? uid : `0 cards for ${j(uid)}`);
  } else if (!uidExactHit) {
    noteCase(kase, "gallery search: exact UID miss (warning; found via fallback)", `uid -> 0 cards, fallback -> ${searchHit ? `${searchHit.mode} ${j(searchHit.query)}` : "none"}`);
  }
  if (!searchHit) {
    checkCase(
      kase,
      "gallery search finds the delivered entry",
      false,
      `no card for ${j(uid)} via UID / entry id / entry name (${kase.galleryCase.searches.map((item) => `${item.mode}:${item.visibleCards}`).join(", ")})`,
    );
    kase.status = "FAIL";
    kase.consoleErrors = collectCaseErrors(mark);
    return;
  }
  checkCase(kase, "gallery search finds the delivered entry", true, `${searchHit.mode} ${j(searchHit.query)} -> card visible`);

  // ---- card visible + clickable (real mouse) ----------------------------------------------
  const cardProbe = await cdp.evaluate(`(() => {
    const uid = ${j(uid)};
    const card = document.querySelector('.card[data-uid="' + uid + '"]');
    if (!card) return { found: false };
    card.scrollIntoView({ block: 'center', inline: 'nearest' });
    const thumb = card.querySelector('.thumb');
    const thumbRect = thumb ? thumb.getBoundingClientRect() : null;
    const cardRect = card.getBoundingClientRect();
    return {
      found: true,
      hidden: card.hidden,
      display: getComputedStyle(card).display,
      hasThumb: !!thumb,
      cardRect: { x: cardRect.x, y: cardRect.y, width: cardRect.width, height: cardRect.height },
      thumbRect: thumbRect && { x: thumbRect.x, y: thumbRect.y, width: thumbRect.width, height: thumbRect.height },
      viewport: { width: innerWidth, height: innerHeight },
    };
  })()`);
  const thumbCenter = cardProbe.thumbRect
    ? { x: r3(cardProbe.thumbRect.x + cardProbe.thumbRect.width / 2), y: r3(cardProbe.thumbRect.y + cardProbe.thumbRect.height / 2) }
    : null;
  const cardUsable =
    cardProbe.found &&
    !cardProbe.hidden &&
    cardProbe.display !== "none" &&
    cardProbe.hasThumb &&
    cardProbe.thumbRect.width > 10 &&
    cardProbe.thumbRect.height > 10 &&
    thumbCenter.x >= 0 &&
    thumbCenter.x < cardProbe.viewport.width &&
    thumbCenter.y >= 0 &&
    thumbCenter.y < cardProbe.viewport.height;
  checkCase(kase, "matching card is visible and clickable", cardUsable, cardUsable ? `data-uid=${uid} thumb center (${thumbCenter.x}, ${thumbCenter.y})` : j(cardProbe));
  if (!cardUsable) {
    kase.status = "FAIL";
    kase.consoleErrors = collectCaseErrors(mark);
    return;
  }
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: thumbCenter.x, y: thumbCenter.y, button: "none" });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: thumbCenter.x, y: thumbCenter.y, button: "left", buttons: 1, clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: thumbCenter.x, y: thumbCenter.y, button: "left", buttons: 0, clickCount: 1 });
  let opened = null;
  try {
    opened = await waitFor(
      `(() => { const s = window.__GALLERY__ && window.__GALLERY__.api && window.__GALLERY__.api.detailState(); return s && s.uid === ${j(uid)} && s.uid; })()`,
      5000,
      `detail open for ${uid}`,
    );
  } catch {
    /* recorded below */
  }
  kase.galleryCase.cardClick = { method: "cdp-mouse", center: thumbCenter };
  checkCase(kase, "real mouse click opens the detail", opened === uid, opened === uid ? `detailState.uid=${uid}` : `detail did not open for ${uid}`);
  if (opened !== uid) {
    kase.status = "FAIL";
    kase.consoleErrors = collectCaseErrors(mark);
    return;
  }

  // ---- detail metadata --------------------------------------------------------------------
  const detail = await cdp.evaluate(`(() => {
    const api = window.__GALLERY__.api;
    const state = api.detailState();
    const title = document.querySelector('#detailTitle').textContent;
    const info = [...document.querySelectorAll('#detailInfo li')].map((item) => item.textContent);
    const buttons = [...document.querySelectorAll('#detailLinks button')].map((button) => ({ text: button.textContent, title: button.title || null, disabled: !!button.disabled }));
    const canvas = document.querySelector('#detailCanvas');
    return {
      open: document.querySelector('#detail').classList.contains('on'),
      state,
      title,
      info,
      status: document.querySelector('#detailStatus').textContent,
      buttons,
      canvas: canvas && { width: canvas.width, height: canvas.height, display: canvas.style.display },
    };
  })()`);
  kase.detail = { uid: detail.state?.uid ?? null, perspective: detail.state?.perspective ?? null, title: detail.title, info: detail.info, buttons: detail.buttons, canvas: detail.canvas };
  kase.titleMatched = !!detail.title && detail.title.includes(entry.name) && detail.title.includes(entry.id);
  checkCase(
    kase,
    "detail title identifies the delivered entry",
    kase.titleMatched,
    kase.titleMatched ? detail.title : `title=${j(detail.title)} expected name=${j(entry.name)} id=${j(entry.id)}`,
  );
  checkCase(kase, "detail runtime uid matches the requested UID", detail.state?.uid === uid, `detailState.uid=${j(detail.state?.uid)} expected=${j(uid)}`);
  const refInfo = entry.referenceEffectId ? detail.info.find((line) => line.includes("横版原版")) ?? null : null;
  const refInfoOk = !entry.referenceEffectId || (refInfo && refInfo.includes(entry.referenceEffectId));
  checkCase(
    kase,
    "detail info shows the referenceEffectId",
    refInfoOk,
    entry.referenceEffectId ? `info=${j(refInfo)} expected=${j(entry.referenceEffectId)}` : "entry has no referenceEffectId",
  );
  if (entry.perspective === "oblique") {
    const perspectiveInfo = detail.info.some((line) => /视角 斜俯视/.test(line));
    checkCase(kase, "detail info shows 视角 斜俯视", perspectiveInfo, perspectiveInfo ? "视角 斜俯视" : j(detail.info));
  }

  // ---- detail canvas pixels at 2+ times ---------------------------------------------------
  const duration = Number(entry.duration) || Number(meta.duration) || 1;
  const t1 = r3(duration * 0.3);
  const t2 = r3(duration * 0.7);
  let pixelProbe = null;
  try {
    pixelProbe = await cdp.evaluate(`(async () => {
      const api = window.__GALLERY__.api;
      const detail = window.__GALLERY__.state.detail;
      const player = detail && detail.player;
      const canvas = document.querySelector('#detailCanvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const read = () => {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let opaque = 0;
        let hash = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3]) opaque += 1;
          hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
        }
        return { data, opaque, hash };
      };
      const isOblique = !!(detail && detail.oblique);
      if (isOblique) api.setDetailTime(${t1});
      await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
      const a = read();
      const m1 = player && typeof player.measure === 'function' ? player.measure(${t1}) : null;
      if (isOblique) api.setDetailTime(${t2});
      else await new Promise((resolveSleep) => setTimeout(resolveSleep, 500));
      await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
      const b = read();
      const m2 = player && typeof player.measure === 'function' ? player.measure(${t2}) : null;
      const da = a.data;
      const db = b.data;
      let changed = 0;
      for (let i = 0; i < da.length; i += 4) {
        if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2] || da[i + 3] !== db[i + 3]) changed += 1;
      }
      const slim = (measure) => measure && ({
        effectHash: measure.effectHash,
        effectOpaque: measure.effectOpaque,
        fullHash: measure.fullHash,
        effectItems: measure.counts ? measure.counts.effectItems : null,
      });
      return {
        isOblique,
        t1: ${t1},
        t2: ${t2},
        a: { opaque: a.opaque, hash: a.hash },
        b: { opaque: b.opaque, hash: b.hash },
        changedPixels: changed,
        measure1: slim(m1),
        measure2: slim(m2),
        timeAfter: api.detailState() ? api.detailState().time : null,
        canvas: { width: canvas.width, height: canvas.height },
      };
    })()`, 30000);
  } catch (error) {
    checkCase(kase, "detail canvas pixel probe", false, error.message);
  }
  if (pixelProbe) {
    kase.detail.nonEmptyPixels = [
      { t: pixelProbe.t1, opaquePixels: pixelProbe.a.opaque, hash: pixelProbe.a.hash, width: pixelProbe.canvas.width, height: pixelProbe.canvas.height },
      { t: pixelProbe.t2, opaquePixels: pixelProbe.b.opaque, hash: pixelProbe.b.hash, width: pixelProbe.canvas.width, height: pixelProbe.canvas.height },
    ];
    kase.nonEmptyPixels = kase.detail.nonEmptyPixels;
    kase.detail.changedPixels = pixelProbe.changedPixels;
    kase.detail.telemetry = { measure1: pixelProbe.measure1, measure2: pixelProbe.measure2 };
    const populated = pixelProbe.a.opaque > 0 && pixelProbe.b.opaque > 0;
    const animated = pixelProbe.a.hash !== pixelProbe.b.hash && pixelProbe.changedPixels > 0;
    checkCase(
      kase,
      "detail canvas paints non-empty pixels at 2 sampled times",
      populated,
      `${pixelProbe.t1}s:${pixelProbe.a.opaque}px hash=${pixelProbe.a.hash} · ${pixelProbe.t2}s:${pixelProbe.b.opaque}px hash=${pixelProbe.b.hash}`,
    );
    checkCase(
      kase,
      "detail canvas really animates between the sampled times",
      animated,
      `${pixelProbe.changedPixels}px changed · hash ${pixelProbe.a.hash} -> ${pixelProbe.b.hash}`,
    );
    if (pixelProbe.measure1 && pixelProbe.measure2) {
      const effectPainted = (pixelProbe.measure1.effectOpaque > 0 || pixelProbe.measure2.effectOpaque > 0) && (pixelProbe.measure1.effectItems > 0 || pixelProbe.measure2.effectItems > 0);
      const effectAnimated = pixelProbe.measure1.effectHash !== pixelProbe.measure2.effectHash;
      checkCase(
        kase,
        "detail player effect-only telemetry shows a painted, changing effect body",
        effectPainted && effectAnimated,
        `effectItems=${pixelProbe.measure1.effectItems}/${pixelProbe.measure2.effectItems} effectOpaque=${pixelProbe.measure1.effectOpaque}/${pixelProbe.measure2.effectOpaque} effectHash=${pixelProbe.measure1.effectHash}/${pixelProbe.measure2.effectHash}`,
      );
    } else {
      noteCase(kase, "detail player measure() telemetry not available (old gallery bundle?)", "canvas ImageData evidence above is authoritative");
    }
  }
  noteCase(kase, "detail status", detail.status);

  // ---- screenshot -------------------------------------------------------------------------
  try {
    const file = join(outDir, `${sanitizeForFilename(uid)}.png`);
    const shot = await screenshotPage(file);
    kase.screenshots = [shot.file];
    kase.screenshotBytes = shot.bytes;
    checkCase(kase, "screenshot captured", true, `${shot.file} (${Math.round(shot.bytes / 1024)} KB)`);
  } catch (error) {
    checkCase(kase, "screenshot captured", false, error.message);
  }

  // ---- original horizontal link -----------------------------------------------------------
  const expectedRef = entry.referenceEffectId ?? null;
  const refEntry = referenceEntryOf(meta.byUid, entry);
  const refButton = detail.buttons.find((button) => (button.text || "").includes("打开横版原版"));
  kase.referenceTarget = {
    expected: expectedRef,
    expectedPlayable: isPlayable(refEntry),
    expectedPerspective: refEntry?.perspective ?? null,
    buttonText: refButton?.text ?? null,
    buttonTitle: refButton?.title ?? null,
    openedUid: null,
    openedPerspective: null,
    openedOpaquePixels: null,
  };
  if (!expectedRef) {
    noteCase(kase, "original link", "entry has no referenceEffectId (non-oblique UID?)");
  } else {
    checkCase(kase, "detail has the 打开横版原版 button for the expected original", !!refButton, refButton ? `${j(refButton.text)} title=${j(refButton.title)}` : `buttons=${j(detail.buttons.map((button) => button.text))}`);
    checkCase(kase, "original link targets the expected referenceEffectId", refButton?.title === expectedRef, `button.title=${j(refButton?.title)} expected=${j(expectedRef)}`);
    checkCase(
      kase,
      "expected original is a playable non-oblique horizontal entry",
      !!refEntry && isPlayable(refEntry) && (refEntry.perspective ?? null) === null,
      refEntry ? `uid=${refEntry.uid} preview=${refEntry.preview} perspective=${j(refEntry.perspective ?? null)}` : `referenceEffectId ${j(expectedRef)} not found in manifest`,
    );
    if (refButton && refButton.title === expectedRef) {
      const rect = await cdp.evaluate(`(() => {
        const button = [...document.querySelectorAll('#detailLinks button')].find((item) => (item.textContent || '').includes('打开横版原版'));
        if (!button) return null;
        button.scrollIntoView({ block: 'center', inline: 'nearest' });
        const r = button.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height };
      })()`);
      let clicked = false;
      if (rect && rect.width > 4 && rect.height > 4) {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y, button: "none" });
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rect.x, y: rect.y, button: "left", buttons: 1, clickCount: 1 });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rect.x, y: rect.y, button: "left", buttons: 0, clickCount: 1 });
        clicked = true;
      }
      let openedRef = null;
      try {
        openedRef = await waitFor(
          `(() => { const api = window.__GALLERY__ && window.__GALLERY__.api; const s = api && api.detailState(); return s && s.uid === ${j(expectedRef)} && s.uid; })()`,
          6000,
          `original detail ${expectedRef}`,
        );
      } catch {
        /* recorded below */
      }
      kase.referenceTarget.clicked = clicked;
      if (!clicked) checkCase(kase, "clicking the original button opens the expected original UID", false, "button had no clickable geometry");
      checkCase(kase, "clicking the original button opens the expected original UID", openedRef === expectedRef, `detailState.uid=${j(openedRef)} expected=${j(expectedRef)}`);
      if (openedRef === expectedRef) {
        const refDetail = await cdp.evaluate(`(() => {
          const api = window.__GALLERY__.api;
          const state = api.detailState();
          const canvas = document.querySelector('#detailCanvas');
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const read = () => {
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let opaque = 0;
            for (let i = 0; i < data.length; i += 4) if (data[i + 3]) opaque += 1;
            return { opaque, width: canvas.width, height: canvas.height };
          };
          const first = read();
          return {
            state,
            title: document.querySelector('#detailTitle').textContent,
            canvas: first,
            info: [...document.querySelectorAll('#detailInfo li')].map((item) => item.textContent),
          };
        })()`);
        kase.referenceTarget.openedUid = refDetail.state?.uid ?? null;
        kase.referenceTarget.openedPerspective = refDetail.state?.perspective ?? null;
        kase.referenceTarget.openedTitle = refDetail.title;
        checkCase(kase, "the opened original is horizontal (not oblique)", (refDetail.state?.perspective ?? null) === null, `perspective=${j(refDetail.state?.perspective ?? null)}`);
        const refPopulated = await (async () => {
          const deadline = Date.now() + 6000;
          let last = refDetail.canvas;
          while (Date.now() < deadline) {
            last = await cdp.evaluate(`(() => {
              const c = document.querySelector('#detailCanvas');
              const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
              let opaque = 0;
              for (let i = 0; i < d.length; i += 4) if (d[i + 3]) opaque += 1;
              return { opaque, width: c.width, height: c.height };
            })()`);
            if (last.opaque > 0) break;
            await sleep(180);
          }
          return last;
        })();
        kase.referenceTarget.openedOpaquePixels = refPopulated.opaque;
        checkCase(kase, "the original canvas paints non-empty pixels", refPopulated.opaque > 0, `${refPopulated.opaque}/${refPopulated.width * refPopulated.height} opaque px`);
        await sleep(200);
      }
    }
  }
  // close the detail so the next UID starts from the gallery grid
  try {
    await cdp.evaluate("window.__GALLERY__.api.closeDetail()");
    await waitFor(`!document.querySelector('#detail').classList.contains('on')`, 4000, "detail closed");
  } catch {
    /* the next case's search will close/replace it anyway; recorded in the next assertion if broken */
  }
  kase.consoleErrors = collectCaseErrors(mark);
  try {
    const pageErrors = await cdp.evaluate("Array.isArray(window.__GALLERY_ERRORS__) ? window.__GALLERY_ERRORS__.slice() : []");
    if (pageErrors.length) kase.consoleErrors.push(...pageErrors.map((error) => `[page] ${error}`));
  } catch {
    /* page may already be navigating; CDP errors above still apply */
  }
  checkCase(kase, "no page/console errors during this UID's gallery flow", kase.consoleErrors.length === 0, kase.consoleErrors.slice(0, 4).join(" | "));
  kase.status = kase.checks.some((check) => !check.ok) ? "FAIL" : "PASS";
}

function collectCaseErrors(mark) {
  const errors = cdp.since(mark);
  return [...errors.exceptions, ...errors.consoleErrors];
}

// ---------------------------------------------------------------------------
// preview page: file:// attempt, http fallback, per-sample assertions
// ---------------------------------------------------------------------------
function previewUrl(base, sampleId, seed, extra) {
  const query = [`sample=${encodeURIComponent(sampleId)}`, "paused=1", `seed=${seed}`, "hash=1"];
  if (extra) query.push(extra);
  // base is either an http origin (http://127.0.0.1:<port>) or the full file:// URL of preview.html.
  const href = base.startsWith("file:") ? base : `${base}/work/oblique/samples/preview.html`;
  return `${href}?${query.join("&")}`;
}
async function bootPreview(url, label, timeout = 30000) {
  const mark = cdp.mark();
  await cdp.send("Page.navigate", { url });
  await waitFor(
    `document.body.dataset.ready === '1' && !!window.__OBLIQUE_PREVIEW__ && window.__OBLIQUE_PREVIEW__.ready === true`,
    timeout,
    `${label}: preview boot`,
  );
  const payload = await waitFor(`window.__OBLIQUE_PREVIEW__.payload`, 10000, `${label}: payload`);
  return { payload, mark };
}
async function waitForPreviewReference(timeout = 25000, label = "preview reference") {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const payload = await cdp.evaluate("window.__OBLIQUE_PREVIEW__ && window.__OBLIQUE_PREVIEW__.payload");
    if (payload?.reference?.ready === true) return payload;
    if (payload?.reference?.status === "error") {
      throw new Error(`side-view original failed to load: ${payload.reference.error ?? "unknown error"}`);
    }
    if (payload?.errorsCount > 0) {
      throw new Error(`preview page recorded JS errors: ${j(payload.errorMessages)}`);
    }
    await sleep(120);
  }
  throw new Error(`timeout waiting for ${label} (reference.ready)`);
}

async function tryFilePreview(sampleId, seed) {
  const fileUrl = pathToFileURL(join(ROOT, "work/oblique/samples/preview.html")).href;
  const url = `${fileUrl}?sample=${encodeURIComponent(sampleId)}&paused=1&seed=${seed}&hash=1`;
  const mark = cdp.mark();
  const attempt = { attempted: true, url, booted: false, referenceReady: false, reason: null };
  try {
    await bootPreview(url, "preview file://", 8000);
    const payload = await waitForPreviewReference(8000, "preview file:// reference");
    attempt.booted = true;
    attempt.referenceReady = true;
    attempt.payload = { sampleId: payload.sampleId, sampleName: payload.sampleName, referenceEffectId: payload.referenceEffectId, tl: payload.timelineEnd };
  } catch (error) {
    attempt.reason = error.message;
  }
  const errors = cdp.since(mark);
  attempt.errors = [...errors.exceptions, ...errors.consoleErrors].slice(0, 5);
  return attempt;
}

const PREVIEW_STAGE_TIMES = [0.18, 0.42, 0.66, 0.84];
async function samplePreviewStage(sampleId, seed) {
  return cdp.evaluate(`(async () => {
    const api = window.__OBLIQUE_PREVIEW__;
    const read = (id) => {
      const canvas = document.getElementById(id);
      const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      let hash = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]) opaque += 1;
        hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
      }
      return { opaque, hash, width: canvas.width, height: canvas.height };
    };
    const out = [];
    for (const phase of ${j(PREVIEW_STAGE_TIMES)}) {
      const duration = api.payload.duration;
      const t = Math.round(duration * phase * 1000) / 1000;
      const payload = await api.select({ sampleId: ${j(sampleId)}, t, seed: ${seed}, facingId: 'e' });
      await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
      await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
      const stage = read('stage');
      const reference = read('reference');
      const counts = payload && payload.counts ? payload.counts : null;
      out.push({
        t: payload ? payload.t : t,
        stage,
        reference,
        hash: payload ? payload.hash : null,
        referenceHash: payload ? payload.referenceHash : null,
        effectItems: payload && Array.isArray(payload.itemIds) ? payload.itemIds.length : null,
        effectCounts: counts && {
          ground: counts.effectGround,
          world: counts.effectWorld,
          screen: counts.effectScreen,
          raw: counts.rawItems,
        },
      });
    }
    return { frames: out, payload: api.payload };
  })()`, 45000);
}

async function samplePreviewTail(sampleId, seed, targetT) {
  const url = previewUrl(previewBase, sampleId, seed, `t=${targetT}`);
  const { payload } = await bootPreview(url, `preview tail ${sampleId} @${targetT}s`, 30000);
  const readyPayload = await waitForPreviewReference(25000, "preview tail reference");
  await sleep(250);
  const tailProbe = await cdp.evaluate(`(async () => {
    const api = window.__OBLIQUE_PREVIEW__;
    const pick = (payload) => ({
      t: payload.t,
      sampleEnded: payload.sampleEnded,
      timelineEnd: payload.timelineEnd,
      reference: payload.reference,
      referenceHash: payload.referenceHash,
      endedNoteHidden: document.getElementById('ended-note').hidden,
    });
    const before = pick(api.payload);
    const read = () => {
      const canvas = document.getElementById('reference');
      const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      let hash = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]) opaque += 1;
        hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
      }
      return { opaque, hash, width: canvas.width, height: canvas.height };
    };
    const at = read();
    // Prove the original is a working timeline player past the sample end: seek BACK to an earlier frame and
    // require both a real image change and the player's internal clock to follow the seek (some originals hold
    // their final frame during the tail, so tail-vs-tail+0.25 can legitimately be identical).
    const earlyTime = Math.max(0, Math.min(api.payload.duration * 0.4, ${targetT} - 1));
    api.renderAt(earlyTime);
    await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
    await new Promise((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
    const early = read();
    const afterSeek = api.refProbe();
    return { before, at, early, earlyTime, afterSeek };
  })()`, 30000);
  return { url, payload: readyPayload, targetT, probe: tailProbe };
}

function attachPreviewToCases(sampleResult) {
  for (const kase of report.cases) {
    if (kase.sampleId === sampleResult.sampleId && kase.uid && kase.galleryCase) kase.preview = sampleResult;
  }
}

async function runPreviewSample(sampleId, seed, expected) {
  const sampleResult = {
    sampleId,
    name: expected.name,
    referenceEffectId: expected.referenceEffectId,
    source: previewBase?.startsWith("file:") ? "file" : "http",
    url: previewUrl(previewBase, sampleId, seed, null),
    checks: [],
    status: "FAIL",
    consoleErrors: [],
  };
  const check = (name, ok, detail = "") => {
    sampleResult.checks.push({ name, ok: !!ok, detail });
    console.log(`  ${ok ? "PASS" : "FAIL"} preview/${sampleId}: ${name}${detail ? ` — ${detail}` : ""}`);
    return !!ok;
  };
  const note = (name, detail = "") => {
    sampleResult.checks.push({ name, ok: true, info: true, detail });
    console.log(`  note preview/${sampleId}: ${name}${detail ? ` — ${detail}` : ""}`);
  };
  const mark = cdp.mark();
  let payload = null;
  try {
    ({ payload } = await bootPreview(sampleResult.url, `preview ${sampleId}`, 35000));
    payload = await waitForPreviewReference(25000, `preview/${sampleId} reference`).catch((error) => {
      sampleResult.referenceError = error.message;
      return cdp.evaluate("window.__OBLIQUE_PREVIEW__.payload");
    });
    await sleep(200);
  } catch (error) {
    check("preview page boots", false, error.message);
    sampleResult.errors = [...cdp.since(mark).exceptions, ...cdp.since(mark).consoleErrors].slice(0, 5);
    return sampleResult;
  }
  const final = payload ?? (await cdp.evaluate("window.__OBLIQUE_PREVIEW__.payload"));
  sampleResult.boot = {
    sampleId: final.sampleId,
    sampleName: final.sampleName,
    referenceEffectId: final.referenceEffectId,
    errorsCount: final.errorsCount,
    availableSamples: (final.availableSamples ?? []).length,
  };
  const fileAttempt = report.preview.fileAttempt;
  check(
    "preview page boots on the independent samples page",
    final.ready === undefined || final.errorsCount === 0,
    `source=${sampleResult.source}${fileAttempt ? ` (file:// attempt: ${fileAttempt.referenceReady ? "worked" : "fell back to HTTP"})` : ""}`,
  );
  check("preview sample id matches", final.sampleId === sampleId, `payload.sampleId=${j(final.sampleId)} expected=${j(sampleId)}`);
  check("preview sample name matches", final.sampleName === expected.name, `payload.sampleName=${j(final.sampleName)} expected=${j(expected.name)}`);
  check(
    "preview referenceEffectId matches",
    final.referenceEffectId === expected.referenceEffectId,
    `payload=${j(final.referenceEffectId)} expected=${j(expected.referenceEffectId)}`,
  );
  const selectValue = await cdp.evaluate("document.querySelector('#sample-select').value");
  check("preview sample selector shows the sample", selectValue === sampleId, `#sample-select=${j(selectValue)}`);
  check("preview page reports 0 JS errors", final.errorsCount === 0, `errorsCount=${final.errorsCount} ${j((final.errorMessages ?? []).slice(0, 3))}`);
  const duration = Number(expected.duration);
  const timelineEnd = Number(final.timelineEnd);
  check(
    "preview timelineEnd >= sample.duration",
    Number.isFinite(timelineEnd) && timelineEnd >= duration - 1e-6,
    `timelineEnd=${timelineEnd} duration=${duration}`,
  );
  sampleResult.timelineEnd = timelineEnd;
  sampleResult.duration = duration;

  // ---- stage + original pixels at multiple times -----------------------------------------
  try {
    const sampled = await samplePreviewStage(sampleId, seed);
    sampleResult.frames = sampled.frames;
    const frames = sampled.frames;
    const stagePopulated = frames.every((frame) => frame.stage.opaque > 0);
    const hashes = frames.map((frame) => frame.stage.hash);
    const stageAnimated = new Set(hashes).size >= 2;
    const effectBody = frames.some((frame) => (frame.effectItems ?? 0) > 0 || ((frame.effectCounts?.ground ?? 0) + (frame.effectCounts?.world ?? 0) + (frame.effectCounts?.screen ?? 0)) > 0);
    sampleResult.stageSamples = frames.map((frame) => ({ t: frame.t, opaquePixels: frame.stage.opaque, hash: frame.stage.hash, effectItems: frame.effectItems }));
    check(
      "preview stage canvas paints non-empty pixels at 2+ sampled times",
      stagePopulated && frames.length >= 2,
      frames.map((frame) => `${frame.t}s:${frame.stage.opaque}px`).join(" · "),
    );
    check("preview stage canvas really animates", stageAnimated, `hashes=${j(hashes)}`);
    check(
      "preview stage effect body is non-empty at a sampled time",
      effectBody,
      frames.map((frame) => `${frame.t}s:items=${frame.effectItems} fx=${j(frame.effectCounts)}`).join(" · "),
    );
    const refPopulated = frames.every((frame) => frame.reference.opaque > 0);
    const refHashes = frames.map((frame) => frame.reference.hash);
    const refAnimated = new Set(refHashes).size >= 2;
    sampleResult.referenceSamples = frames.map((frame) => ({ t: frame.t, opaquePixels: frame.reference.opaque, hash: frame.reference.hash }));
    check(
      "side-view original canvas paints non-empty pixels at 2+ sampled times",
      refPopulated && frames.length >= 2,
      frames.map((frame) => `${frame.t}s:${frame.reference.opaque}px`).join(" · "),
    );
    check("side-view original canvas really animates", refAnimated, `hashes=${j(refHashes)}`);
  } catch (error) {
    check("preview stage/original pixel sampling", false, error.message);
  }

  // ---- reference metadata / duration ------------------------------------------------------
  const reference = final.reference ?? {};
  sampleResult.reference = {
    ready: reference.ready === true,
    status: reference.status ?? null,
    error: reference.error ?? null,
    metaDuration: reference.metaDuration ?? null,
    metaSize: reference.metaSize ?? null,
    creates: reference.creates ?? null,
  };
  check("side-view original is ready", reference.ready === true && !reference.error, `status=${j(reference.status)} duration=${j(reference.metaDuration)} error=${j(reference.error)}`);
  const expectedRefDuration = Number.isFinite(expected.referenceDuration) ? expected.referenceDuration : null;
  if (expectedRefDuration !== null && Number.isFinite(reference.metaDuration)) {
    check(
      "side-view original duration matches the registered original",
      Math.abs(reference.metaDuration - expectedRefDuration) <= 0.02,
      `reference.metaDuration=${reference.metaDuration} manifest.duration=${expectedRefDuration}`,
    );
  }

  // ---- tail: original outlives the oblique sample on the shared timeline -----------------
  const refDuration = Number.isFinite(reference.metaDuration) ? reference.metaDuration : expectedRefDuration;
  const oneShot = expected.loop !== true;
  if (oneShot && Number.isFinite(refDuration) && refDuration > duration + 0.05) {
    const targetT = r3(duration + (refDuration - duration) * 0.55);
    try {
      const tail = await samplePreviewTail(sampleId, seed, targetT);
      const tailPayload = tail.probe.before;
      sampleResult.tail = {
        url: tail.url,
        targetT,
        t: tailPayload.t,
        sampleEnded: tailPayload.sampleEnded,
        timelineEnd: tailPayload.timelineEnd,
        referenceLastTime: tailPayload.reference?.lastTime ?? null,
        expectedOriginalDuration: refDuration,
        originalAtTail: tail.probe.at,
        originalAfterSeek: tail.probe.early,
        seekBackTo: tail.probe.earlyTime,
        endedNoteHidden: tailPayload.endedNoteHidden,
      };
      check("tail navigation keeps t beyond the sample duration", Math.abs(tailPayload.t - targetT) < 0.05, `t=${tailPayload.t} target=${targetT}`);
      check("tail: sampleEnded is true", tailPayload.sampleEnded === true, `sampleEnded=${j(tailPayload.sampleEnded)} duration=${duration}`);
      check(
        "tail: timelineEnd covers the original duration",
        Number.isFinite(tailPayload.timelineEnd) && tailPayload.timelineEnd >= refDuration - 0.02,
        `timelineEnd=${tailPayload.timelineEnd} original=${refDuration}`,
      );
      check(
        "tail: side-view original is playing past the sample end",
        tailPayload.reference?.ready === true && Math.abs((tailPayload.reference?.lastTime ?? -1) - targetT) < 0.2,
        `reference.lastTime=${tailPayload.reference?.lastTime} t=${targetT}`,
      );
      check("tail: original canvas paints non-empty pixels", tail.probe.at.opaque > 0, `${tail.probe.at.opaque}/${tail.probe.at.width * tail.probe.at.height} opaque px`);
      check(
        "tail: original player still seeks/renders timeline frames past the sample end",
        tail.probe.early.hash !== tail.probe.at.hash &&
          tail.probe.early.opaque > 0 &&
          Math.abs((tail.probe.afterSeek?.t ?? -1) - tail.probe.earlyTime) < 0.1,
        `tail frame hash=${tail.probe.at.hash}, seek ${tail.probe.earlyTime}s hash=${tail.probe.early.hash} (refT=${tail.probe.afterSeek?.t})`,
      );
    } catch (error) {
      check("tail: original remains playable past the sample end", false, error.message);
    }
  } else {
    note("tail assertion not applicable", oneShot ? `original duration ${refDuration} <= sample ${duration}` : "loop sample");
  }

  // ---- errors during preview --------------------------------------------------------------
  const errors = [...cdp.since(mark).exceptions, ...cdp.since(mark).consoleErrors];
  sampleResult.consoleErrors = errors.slice(0, 8);
  check("preview flow produced no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  sampleResult.status = sampleResult.checks.some((item) => !item.ok) ? "FAIL" : "PASS";
  return sampleResult;
}

// ---------------------------------------------------------------------------
// HTTP gallery smoke (optional --http)
// ---------------------------------------------------------------------------
async function runGalleryHttpSmoke(cases, base) {
  const label = `HTTP gallery (${base}/gallery/index.html)`;
  const result = { url: `${base}/gallery/index.html`, cases: [], boot: null };
  try {
    result.boot = await bootGallery(`${base}/gallery/index.html`, label);
  } catch (error) {
    checkGlobal(`${label}: boot`, false, error.message);
    return result;
  }
  for (const kase of cases) {
    const entry = meta.byUid.get(kase.uid);
    if (!entry) continue;
    const record = { uid: kase.uid, bootOk: result.boot.cards === result.boot.effects, searchHit: null, detailOpened: false, error: null };
    try {
      let found = false;
      for (const candidate of [{ mode: "uid", query: entry.uid }, { mode: "id", query: entry.id }, { mode: "name", query: entry.name }]) {
        const search = await typeSearch(candidate.query);
        if (search.visibleUids.includes(entry.uid)) {
          record.searchHit = { mode: candidate.mode, query: candidate.query };
          found = true;
          break;
        }
      }
      record.found = found;
      if (found) {
        const state = await cdp.evaluate(`(() => { const api = window.__GALLERY__.api; api.openDetail(${j(entry.uid)}); return api.detailState(); })()`);
        await sleep(500);
        record.detailOpened = state?.uid === entry.uid;
        record.title = await cdp.evaluate("document.querySelector('#detailTitle').textContent");
        record.referenceButton = await cdp.evaluate(`!![...document.querySelectorAll('#detailLinks button')].find((button) => (button.textContent || '').includes('打开横版原版'))`);
        await cdp.evaluate("window.__GALLERY__.api.closeDetail()");
        await sleep(120);
      }
      record.ok = found && record.detailOpened && record.referenceButton === true;
    } catch (error) {
      record.error = error.message;
      record.ok = false;
    }
    result.cases.push(record);
    checkGlobal(`${label}: ${kase.uid} findable + detail + original link`, record.ok, record.error ?? `search=${record.searchHit?.mode ?? "none"} title=${j(record.title)} refButton=${record.referenceButton}`);
  }
  return result;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
let meta = null;
let outDir = OUT;
let previewBase = null;

async function main() {
  const started = Date.now();
  mkdirSync(OUT, { recursive: true });
  outDir = OUT;

  meta = loadManifest();
  console.log(`manifest: ${meta.manifest.effects.length} entries (${meta.file})`);
  console.log(`request: ${uniqueRequested.length} UID(s) via ${requestSources.join(", ")}`);

  // resolve cases against the built manifest
  for (const uid of uniqueRequested) {
    const entry = meta.byUid.get(uid) ?? null;
    const sampleId = entry?.live?.sampleId ?? (uid.startsWith("code-fx:oblique/") ? uid.slice("code-fx:oblique/".length) : null);
    const kase = {
      uid,
      sampleId,
      name: entry?.name ?? null,
      referenceEffectId: entry?.referenceEffectId ?? null,
      status: "FAIL",
      skipReason: null,
      checks: [],
      consoleErrors: [],
      screenshots: [],
    };
    report.cases.push(kase);
    if (!entry) {
      kase.skipReason = "uid-not-in-manifest";
      checkGlobal(`UID ${uid}: manifest entry`, false, "not found in gallery/manifest.json");
      addFinding(
        `UID ${j(uid)} is not in gallery/manifest.json. Delivery UIDs must be registered (work/oblique/samples/index.mjs + ` +
          `gallery/sources/oblique.mjs) and the gallery rebuilt with node gallery/build.mjs.`,
      );
      continue;
    }
    if (entry.perspective !== "oblique" || entry.live?.kind !== "oblique") {
      if (KEEP_UID && (entry.perspective ?? null) === null && isPlayable(entry)) {
        kase.keepUid = true;
        checkGlobal(
          `UID ${uid}: kept horizontal card is still playable`,
          true,
          `preview=${j(entry.preview)} live.kind=${j(entry.live?.kind)} perspective=${j(entry.perspective ?? null)}`,
        );
      } else {
        kase.skipReason = "not-an-oblique-entry";
        addFinding(`UID ${j(uid)} is not an oblique live entry (perspective=${j(entry.perspective)}, live.kind=${j(entry.live?.kind)}); preview phase will be skipped for it.`);
      }
    }
  }
  const runnable = report.cases.filter((kase) => !kase.skipReason);

  // setup failure short-circuit: still write the report, exit 1 for unknown UIDs
  if (!runnable.length) {
    report.summary = {
      total: report.cases.length,
      passed: 0,
      failed: report.cases.length,
      allPassed: false,
      checks: globalChecks.length,
      checksPassed: globalChecks.filter((check) => check.ok).length,
    };
    report.findings = findings;
    report.durationMs = Date.now() - started;
    writeReport();
    console.error(`\nFAILED: none of the ${uniqueRequested.length} requested UID(s) is registered in the built gallery. See ${REPORT_FILE}`);
    finish(1);
    return;
  }

  const chromePath = findChrome(argOf("--chrome"));
  if (!chromePath) {
    const message =
      `no Chrome/Chromium found. Set CHROME=<path to chrome.exe> or pass --chrome <path>. ` +
      `Looked at $CHROME, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", Edge, and common Linux/macOS paths.`;
    addFinding(message);
    for (const kase of runnable) kase.skipReason = "chrome-not-found";
    report.fatalError = message;
    report.summary = { total: report.cases.length, passed: 0, failed: report.cases.length, allPassed: false, checks: globalChecks.length, checksPassed: globalChecks.filter((check) => check.ok).length };
    report.findings = findings;
    report.durationMs = Date.now() - started;
    writeReport();
    console.error(`\nFAILED (setup): ${message}\nreport: ${REPORT_FILE}`);
    finish(2);
    return;
  }

  try {
    await launchChrome(chromePath);
    console.log(`\n[gallery file://] ${pathToFileURL(join(ROOT, "gallery/index.html")).href}`);
    let boot = null;
    try {
      boot = await bootGallery(pathToFileURL(join(ROOT, "gallery/index.html")).href, "file://gallery/index.html");
      report.gallery.file = { url: boot.url, boot: { effects: boot.effects, cards: boot.cards, countText: boot.countText, pageErrors: boot.pageErrors, consoleErrors: boot.consoleErrors } };
    } catch (error) {
      report.gallery.file = { url: pathToFileURL(join(ROOT, "gallery/index.html")).href, error: error.message };
      checkGlobal("file://gallery/index.html: boot", false, error.message);
    }
    if (boot) {
      for (const kase of runnable) {
        const entry = meta.byUid.get(kase.uid);
        console.log(`\n[${report.cases.indexOf(kase) + 1}/${report.cases.length}] ${kase.uid} (sample ${kase.sampleId})`);
        try {
          await runGalleryCase(kase, entry, meta, outDir);
        } catch (error) {
          checkCase(kase, "gallery verification completed", false, error.message);
          kase.status = "FAIL";
          kase.consoleErrors = kase.consoleErrors ?? [];
        }
      }
    }

    // optional HTTP gallery smoke test
    if (HTTP_GALLERY) {
      try {
        const server = await ensureHttpServer();
        const base = `http://127.0.0.1:${server.port}`;
        report.gallery.http = await runGalleryHttpSmoke(runnable, base);
      } catch (error) {
        checkGlobal("HTTP gallery smoke test", false, error.message);
        report.gallery.http = { error: error.message };
      }
    }

    // preview phase (independent samples page)
    if (!NO_PREVIEW) {
      const previewCases = runnable.filter((kase) => meta.byUid.get(kase.uid)?.perspective === "oblique");
      const sampleIds = [...new Set(previewCases.map((kase) => kase.sampleId).filter(Boolean))];
      if (!sampleIds.length) {
        report.preview.source = "skipped";
        checkGlobal("preview phase", true, "no oblique sampleIds requested");
      } else {
        console.log(`\n[preview] ${sampleIds.length} sample(s): ${sampleIds.join(", ")}`);
        const firstSeed = readDefaultSeed(meta.byUid.get(`code-fx:oblique/${sampleIds[0]}`) ?? {});
        report.preview.fileAttempt = await tryFilePreview(sampleIds[0], firstSeed);
        if (report.preview.fileAttempt.referenceReady) {
          // base for previewUrl()/samplePreviewTail(): the full file:// URL of preview.html
          previewBase = pathToFileURL(join(ROOT, "work/oblique/samples/preview.html")).href;
          checkGlobal("preview source selected: file://", true, "file:// boots with the side-view original ready");
        } else {
          const server = await ensureHttpServer();
          previewBase = `http://127.0.0.1:${server.port}`;
          checkGlobal(
            "preview source selected: repo-local HTTP server",
            true,
            `file:// did not boot (${report.preview.fileAttempt.reason ?? "unknown"}); using ${previewBase} (runtime/serve.mjs)`,
          );
        }
        report.preview.source = previewBase.startsWith("file:") ? "file" : "http";
        for (const sampleId of sampleIds) {
          const sampleEntry = meta.byUid.get(`code-fx:oblique/${sampleId}`);
          const expected = {
            name: sampleEntry?.name ?? sampleId,
            duration: Number(sampleEntry?.duration),
            loop: !!sampleEntry?.loop,
            referenceEffectId: sampleEntry?.referenceEffectId ?? null,
            referenceDuration: Number.isFinite(Number(meta.byUid.get(sampleEntry?.referenceEffectId)?.duration)) ? Number(meta.byUid.get(sampleEntry?.referenceEffectId).duration) : null,
          };
          const seed = sampleEntry ? readDefaultSeed(sampleEntry) : 1;
          const result = await runPreviewSample(sampleId, seed, expected);
          report.preview.samples.push(result);
          attachPreviewToCases(result);
          // samples page navigates away from the gallery; bring the gallery back for the next UID
          // (only matters for the --http smoke which has already run, and for future previews the page reloads anyway)
        }
      }
    } else {
      report.preview.source = "skipped";
      checkGlobal("preview phase", true, "--no-preview");
    }
  } catch (error) {
      report.fatalError = error.message;
      checkGlobal("verification run completed without a fatal error", false, error.message);
      console.error(error?.stack ?? error);
      if (error instanceof SetupError) process.exitCode = 2;
    } finally {
    await cleanup();
  }

  // final summary + report
  for (const kase of report.cases) {
    const galleryOk = !!kase.galleryCase && kase.checks.every((check) => check.ok);
    const previewOk = !kase.preview || kase.preview.status === "PASS";
    const httpSmoke = report.gallery.http?.cases?.find((item) => item.uid === kase.uid);
    const httpOk = !HTTP_GALLERY || !httpSmoke || httpSmoke.ok === true;
    if (kase.skipReason === "uid-not-in-manifest" || kase.skipReason === "chrome-not-found" || kase.skipReason === "not-an-oblique-entry") {
      kase.status = "FAIL";
    } else {
      kase.status = galleryOk && previewOk && httpOk ? "PASS" : "FAIL";
    }
    if (!galleryOk && kase.skipReason === null && kase.checks.length === 0) kase.status = "FAIL";
  }
  const passed = report.cases.filter((kase) => kase.status === "PASS").length;
  const allChecks = [
    ...globalChecks,
    ...report.cases.flatMap((kase) => kase.checks),
    ...report.preview.samples.flatMap((sample) => sample.checks),
  ];
  report.summary = {
    total: report.cases.length,
    passed,
    failed: report.cases.length - passed,
    allPassed: passed === report.cases.length,
    checks: allChecks.length,
    checksPassed: allChecks.filter((check) => check.ok).length,
  };
  report.findings = findings;
  report.durationMs = Date.now() - started;
  writeReport();

  console.log(`\n${"=".repeat(78)}`);
  for (const kase of report.cases) {
    console.log(`${kase.status.padEnd(4)} ${kase.uid}${kase.skipReason ? ` (${kase.skipReason})` : ""}${kase.preview ? ` · preview ${kase.preview.status}` : ""}`);
  }
  if (findings.length) {
    console.log(`\nfindings (${findings.length}):`);
    for (const finding of findings) console.log(`  - ${finding}`);
  }
  console.log(`\n${report.summary.allPassed ? "PASS" : "FAIL"} ${passed}/${report.cases.length} UIDs · ${report.summary.checksPassed}/${report.summary.checks} checks · ${(report.durationMs / 1000).toFixed(1)}s`);
  console.log(`report: ${REPORT_FILE}`);
  console.log(`screenshots: ${outDir}`);
  if (report.fatalError) finish(process.exitCode === 2 ? 2 : 1);
  else finish(report.summary.allPassed ? 0 : 1);
}

function writeReport() {
  report.generatedAt = new Date().toISOString();
  report.findings = findings;
  try {
    mkdirSync(dirname(REPORT_FILE), { recursive: true });
    writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(`could not write report ${REPORT_FILE}: ${error.message}`);
  }
}

/**
 * Flush stdout/stderr, then exit explicitly. Node's global WebSocket keeps a ~30s close-handshake timer alive after
 * the DevTools target is torn down, which otherwise makes the CLI linger for half a minute after printing its
 * summary (observed on Windows); all real cleanup (Chrome tree, static server, profile dir) already happened.
 */
function finish(code) {
  let pending = 2;
  const exit = () => {
    pending -= 1;
    if (pending <= 0) process.exit(code);
  };
  try {
    process.stdout.write("", exit);
    process.stderr.write("", exit);
  } catch {
    process.exit(code);
  }
  setTimeout(() => process.exit(code), 1500).unref();
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  if (error instanceof SetupError) {
    report.fatalError = error.message;
    report.durationMs = report.durationMs ?? 0;
    writeReport();
    finish(2);
    return;
  }
  report.fatalError = error.message;
  writeReport();
  finish(1);
});