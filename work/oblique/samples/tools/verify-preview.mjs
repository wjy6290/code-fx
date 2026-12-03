#!/usr/bin/env node
// Headless-browser verification for the oblique sample preview.
//
//   node work/oblique/samples/tools/verify-preview.mjs [--chrome <path>] [--out <dir>] [--port <n>] [--only <name>]
//
// Starts the repository's zero-dependency static server (runtime/serve.mjs) and drives headless Chrome over the
// standalone preview page:
//   * each scenario runs once with --dump-dom: asserts body[data-ready=1], JS errors badge = 0, the embedded
//     state JSON parses and matches the requested sample/time/seed/facing, and the host reports item/layer counts;
//   * each scenario runs once with --screenshot: evidence PNGs are written to work/tmp/oblique-shots/ (gitignored).
//
// Requires Chrome/Chromium (set CHROME or pass --chrome). Zero npm dependencies. Exits non-zero when a scenario
// fails. On Linux/macOS the same command works when a chrome/chromium binary is on PATH or CHROME is set.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../../..");
const OUT_DIR = resolve(REPO_ROOT, "work/tmp/oblique-shots");

const args = process.argv.slice(2);
const argOf = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const OUT = argOf("--out") ? resolve(argOf("--out")) : OUT_DIR;
const PORT = Number(argOf("--port") ?? 8237);
const ONLY = argOf("--only");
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

const scenarios = [
  { name: "heal-01-seed", sample: "heal-aoe", t: 0.12, seed: 6 },
  { name: "heal-02-release", sample: "heal-aoe", t: 0.3, seed: 6 },
  { name: "heal-03-ring", sample: "heal-aoe", t: 0.66, seed: 6 },
  { name: "heal-04-sweep", sample: "heal-aoe", t: 1.05, seed: 6 },
  { name: "heal-05-sprouts", sample: "heal-aoe", t: 1.62, seed: 6 },
  { name: "heal-06-fade", sample: "heal-aoe", t: 2.3, seed: 6 },
  { name: "fireball-01-charge", sample: "fireball-throw", t: 0.75, seed: 1 },
  { name: "fireball-02-throw", sample: "fireball-throw", t: 0.98, seed: 1 },
  { name: "fireball-03-flight", sample: "fireball-throw", t: 1.18, seed: 1, drift: 0 },
  { name: "fireball-04-hit", sample: "fireball-throw", t: 1.41, seed: 1 },
  { name: "fireball-05-blast", sample: "fireball-throw", t: 1.62, seed: 1 },
  { name: "fireball-06-drift", sample: "fireball-throw", t: 1.18, seed: 1, drift: 1 },
  { name: "fireball-07-overlay", sample: "fireball-throw", t: 1.18, seed: 1, overlay: 1 },
  { name: "fireball-08-ref-off", sample: "fireball-throw", t: 1.62, seed: 1, ref: false },
  { name: "fireball-09-original-tail", sample: "fireball-throw", t: 3.5, seed: 1 },
  { name: "afterimage-01-charge", sample: "afterimage-recall", t: 0.12, seed: 3 },
  { name: "afterimage-02-sweep", sample: "afterimage-recall", t: 0.2, seed: 3 },
  { name: "afterimage-03-hold", sample: "afterimage-recall", t: 0.33, seed: 3 },
  { name: "afterimage-04-recall", sample: "afterimage-recall", t: 0.52, seed: 3 },
  { name: "afterimage-05-mid", sample: "afterimage-recall", t: 0.85, seed: 3 },
  { name: "afterimage-06-burst", sample: "afterimage-recall", t: 1.25, seed: 3 },
  { name: "afterimage-07-facing-hold", sample: "afterimage-recall", t: 0.33, seed: 3, facing: 2 },
  { name: "afterimage-08-north-hold", sample: "afterimage-recall", t: 0.33, seed: 3, facing: 6, overlay: 1 },
  { name: "afterimage-09-live-sweep-north", sample: "afterimage-recall", t: 0.205, seed: 3, facing: 6, overlay: 1, expectSweep: [-1] },
  { name: "afterimage-10-live-sweep-east", sample: "afterimage-recall", t: 0.2, seed: 3, facing: 0, overlay: 1, expectSweep: [-1, 1] },
  { name: "afterimage-11-live-sweep-nw-occlusion", sample: "afterimage-recall", t: 0.215, seed: 3, facing: 5, overlay: 1, proj: "0.15,0.7", expectSweep: [-1] },
  ...Array.from({ length: 8 }, (_, i) => ({ name: `fireball-dir-${i}`, sample: "fireball-throw", t: 1.41, seed: 1, facing: i })),
];

const decodeEntities = (text) =>
  text
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

function startServer() {
  const child = spawn(process.execPath, [join(REPO_ROOT, "runtime/serve.mjs"), String(PORT)], {
    cwd: REPO_ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", () => {});
  child.stderr.on("data", (data) => process.stderr.write(`[serve] ${data}`));
  return child;
}

async function waitForServer(timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/work/oblique/samples/index.mjs`, { method: "HEAD" });
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await sleep(120);
  }
  return false;
}

function chromeArgs(url, extra) {
  return [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    "--window-size=1600,1000",
    `--user-data-dir=${join(OUT, ".chrome-profile")}`,
    "--virtual-time-budget=6000",
    ...extra,
    url,
  ];
}

function runChrome(args, timeoutMs = 45000) {
  return new Promise((resolvePromise) => {
    const child = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      resolvePromise({ code: -1, stdout, stderr: `${stderr}\n[timeout ${timeoutMs}ms]` });
    }, timeoutMs);
    child.stdout.on("data", (data) => (stdout += data.toString()));
    child.stderr.on("data", (data) => (stderr += data.toString()));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ code: -1, stdout, stderr: `${stderr}\nspawn error: ${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? -1, stdout, stderr });
    });
  });
}

const scenarioUrl = (scenario) => {
  const params = new URLSearchParams();
  params.set("sample", scenario.sample);
  params.set("t", String(scenario.t));
  params.set("seed", String(scenario.seed ?? 6));
  if (scenario.facing) params.set("facing", String(scenario.facing));
  if (scenario.drift !== undefined) params.set("drift", scenario.drift ? "1" : "0");
  if (scenario.overlay) params.set("overlay", "1");
  if (scenario.ref === false) params.set("ref", "0");
  if (scenario.proj) params.set("proj", scenario.proj);
  params.set("paused", "1");
  return `http://127.0.0.1:${PORT}/work/oblique/samples/preview.html?${params.toString()}`;
};

async function main() {
  if (!CHROME) {
    console.error("verify-preview: no Chrome/Chromium found; pass --chrome <path> or set CHROME");
    process.exit(2);
  }
  if (!existsSync(join(REPO_ROOT, "runtime/serve.mjs"))) {
    console.error(`verify-preview: runtime/serve.mjs not found under ${REPO_ROOT}`);
    process.exit(2);
  }
  mkdirSync(OUT, { recursive: true });
  const profile = join(OUT, ".chrome-profile");
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });

  const server = startServer();
  const report = { chrome: CHROME, baselineNote: "see header", scenarios: [], failures: [] };
  try {
    if (!(await waitForServer())) throw new Error(`static server did not come up on port ${PORT}`);
    const list = scenarios.filter((scenario) => !ONLY || scenario.name.includes(ONLY));
    console.log(`verify-preview: ${list.length} scenario(s), chrome: ${CHROME}`);
    for (const scenario of list) {
      const url = scenarioUrl(scenario);
      const dom = await runChrome(chromeArgs(url, ["--dump-dom"]));
      const checks = [];
      const fail = (message) => {
        checks.push({ ok: false, message });
        report.failures.push(`${scenario.name}: ${message}`);
      };
      const pass = (message) => checks.push({ ok: true, message });
      if (dom.code !== 0) fail(`dump-dom exited ${dom.code}`);
      const html = dom.stdout || "";
      const readyMatch = /<body[^>]*data-ready="([^"]+)"/.exec(html);
      if (!readyMatch) fail("body[data-ready] missing (page never booted)");
      else if (readyMatch[1] !== "1") fail(`body[data-ready=${readyMatch[1]}] (boot failed)`);
      else pass("body[data-ready=1]");
      if (!html.includes("JS errors: 0")) fail("JS errors badge is not 0");
      else pass("JS errors: 0");
      const jsonMatch = /<pre id="state-json">([\s\S]*?)<\/pre>/.exec(html);
      let state = null;
      if (!jsonMatch) fail("state-json missing");
      else {
        try {
          state = JSON.parse(decodeEntities(jsonMatch[1]));
          pass("state-json parsed");
        } catch (error) {
          fail(`state-json parse failed: ${error.message}`);
        }
      }
      if (state) {
        if (state.sample !== scenario.sample) fail(`state.sample=${state.sample}`);
        if (Math.abs(state.t - scenario.t) > 0.01) fail(`state.t=${state.t} (wanted ${scenario.t})`);
        if (state.seed !== (scenario.seed ?? 6)) fail(`state.seed=${state.seed} (wanted ${scenario.seed ?? 6})`);
        if (scenario.facing !== undefined && state.facingIndex !== scenario.facing) fail(`facingIndex=${state.facingIndex}`);
        if (state.errors !== 0) fail(`state.errors=${state.errors}`);
        if (!state.layers || !Number.isFinite(state.items)) fail("state layers/items missing");
        else if (state.layers.ground + state.layers.world + state.layers.attached !== state.items) {
          fail(`layer counts ${state.layers.ground}+${state.layers.world}+${state.layers.attached} != items ${state.items}`);
        }
        if (scenario.ref === false && state.refReady !== false) fail("reference player should be disabled (ref=0)");
        if (scenario.ref !== false && state.refReady !== true) fail("reference player not ready");
        if (scenario.overlay !== undefined && state.overlay !== !!scenario.overlay) fail(`state.overlay=${state.overlay}`);
        if (scenario.proj) {
          const [depth, height] = scenario.proj.split(",").map(Number);
          if (!state.projection || Math.abs(state.projection.depth - depth) > 1e-9 || Math.abs(state.projection.height - height) > 1e-9) {
            fail(`state.projection=${JSON.stringify(state.projection)} (wanted ${scenario.proj})`);
          } else pass(`custom projection ${scenario.proj}`);
        }
        if (scenario.expectSweep) {
          const orders = (state.sweep ?? []).map((item) => item.order).sort((a, b) => a - b);
          const expected = [...scenario.expectSweep].sort((a, b) => a - b);
          if (JSON.stringify(orders) !== JSON.stringify(expected)) fail(`live sweep orders ${JSON.stringify(orders)} (wanted ${JSON.stringify(expected)})`);
          else pass(`live sweep layers ${JSON.stringify(orders)}`);
          const tipItems = (state.sweep ?? []).filter((item) => item.tip);
          if (tipItems.length !== 1) fail(`live sweep tip owners ${tipItems.length} (wanted exactly 1)`);
          else pass(`single live-sweep tip owner ${tipItems[0].id}`);
        }
        if (scenario.t > state.duration + 0.01) {
          // after the oblique sample ends the shared timeline must keep running on the original reference
          if (state.sampleEnded !== true) fail("expected sampleEnded=true beyond the oblique duration");
          if (!(state.timelineEnd >= scenario.t - 0.01)) fail(`timelineEnd=${state.timelineEnd} does not cover t=${scenario.t}`);
          if (!(state.refT >= scenario.t - 0.05)) fail(`refT=${state.refT} (original tail not rendered at ${scenario.t})`);
          pass(`original tail: sampleEnded t=${state.t} refT=${state.refT} timelineEnd=${state.timelineEnd}`);
        } else if (state.sampleEnded === true) {
          fail("sampleEnded=true before the oblique duration");
        }
        pass(`t=${state.t} items=${state.items} ground=${state.layers.ground} world=${state.layers.world} attached=${state.layers.attached}`);
      }
      const shot = join(OUT, `${scenario.name}.png`);
      const shotRun = await runChrome(chromeArgs(url, [`--screenshot=${shot}`]));
      if (shotRun.code !== 0 || !existsSync(shot)) fail(`screenshot failed (exit ${shotRun.code})`);
      else pass(`screenshot ${shot}`);
      report.scenarios.push({ name: scenario.name, url, checks, state });
      console.log(`  ${checks.every((c) => c.ok) ? "ok  " : "FAIL"} ${scenario.name}${checks.every((c) => c.ok) ? "" : ` -> ${checks.filter((c) => !c.ok).map((c) => c.message).join("; ")}`}`);
    }
  } finally {
    server.kill();
  }
  writeFileSync(join(OUT, "verify-report.json"), JSON.stringify(report, null, 2));
  console.log(`\nreport: ${join(OUT, "verify-report.json")}`);
  if (report.failures.length) {
    console.error(`\nFAILED ${report.failures.length} check(s)`);
    process.exitCode = 1;
  } else {
    console.log(`ok ${report.scenarios.length} scenarios, 0 failures (evidence in ${OUT})`);
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});