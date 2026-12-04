#!/usr/bin/env node
// Headless-browser verification for the batch-1 additions to the SCENE preview page
// (`work/oblique/scene/preview.html` state JSON must expose the CURRENT frame render plan's anchors).
//
//   node work/oblique/scene/verify-batch1-anchors.mjs
//   node work/oblique/scene/verify-batch1-anchors.mjs --port 8138 --out work/tmp/oblique-batch1-scene
//   CHROME="/path/to/chrome" node work/oblique/scene/verify-batch1-anchors.mjs
//
// It loads `?sample=...&t=...&paused=1` URLs in headless Chrome, reads the page's `<pre id="state-json">` and asserts:
//   1. heavy-landing mid-jump (t=0.29s): the current plan's caster `feet` anchor has z > 0 (real airborne jump),
//      and the on-ground control frame (t=0.05s) has z = 0 — so the state JSON reads plan.anchors per frame;
//   2. chain-lightning (t=0.41s): the current plan registers target/target2/target3 and exposes all three `hit`
//      anchors (world positions distinct, z > 0), plus the four actor ids / world order and the expected anchor
//      count (actors × 3 hooks + props × 2 hooks);
//   3. the samples branch really loaded (`sampleSource === "samples"`, 23 samples available) and the page has no
//      JS errors in any scenario.
//
// Screenshots + verify-report.json are written under work/tmp/ (gitignored). Zero npm dependencies; needs Chrome/Edge.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..");

const argv = process.argv.slice(2);
const argOf = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};
const PORT = Number(argOf("--port") ?? 8138);
const OUT = resolve(ROOT, argOf("--out") ?? "work/tmp/oblique-batch1-scene");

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
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  for (const command of ["chrome", "google-chrome", "chromium", "msedge"]) {
    const probe = spawnSync(command, ["--version"], { encoding: "utf8", windowsHide: true });
    if (!probe.error && probe.status === 0) return command;
  }
  return null;
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

const checks = [];
const failures = [];
function check(name, fn) {
  try {
    const detail = fn();
    checks.push({ name, ok: true, detail: detail === undefined ? "" : String(detail) });
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (error) {
    checks.push({ name, ok: false, detail: error?.message ?? String(error) });
    failures.push(`${name}: ${error?.message ?? error}`);
    console.log(`FAIL ${name} — ${error?.message ?? error}`);
  }
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const CASES = [
  {
    name: "heavy-landing-mid-jump",
    url: "?sample=heavy-landing&t=0.29&paused=1&seed=14&facing=e&hash=1",
    expect: { sampleId: "heavy-landing", t: 0.29 },
  },
  {
    name: "heavy-landing-ground-control",
    url: "?sample=heavy-landing&t=0.05&paused=1&seed=14&facing=e&hash=1",
    expect: { sampleId: "heavy-landing", t: 0.05 },
  },
  {
    name: "chain-lightning-three-targets",
    url: "?sample=chain-lightning&t=0.41&paused=1&seed=3&facing=e&hash=1",
    expect: { sampleId: "chain-lightning", t: 0.41 },
  },
];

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
  if (!match) throw new Error(`${url}: page has no state-json (preview page probably failed to boot)`);
  const raw = decodeHtml(match[1]).trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${url}: state-json is not valid JSON: ${error.message}\n${raw.slice(0, 500)}`);
  }
}

async function startServer(port) {
  const child = spawn(process.execPath, [join(ROOT, "runtime/serve.mjs"), String(port)], {
    cwd: ROOT,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk.toString()));
  child.stderr.on("data", (chunk) => (output += chunk.toString()));
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/work/oblique/scene/preview.html`, { method: "HEAD" });
      if (response.ok) return { child, output: () => output };
    } catch {
      /* not up yet */
    }
    if (child.exitCode !== null) throw new Error(`runtime/serve.mjs exited ${child.exitCode}:\n${output}`);
    await sleep(120);
  }
  child.kill();
  throw new Error(`runtime/serve.mjs did not come up on port ${port}:\n${output}`);
}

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

function runChrome(chrome, profileDir, extra, timeout = 120_000) {
  const result = spawnSync(chrome, chromeArgs(profileDir, extra), {
    encoding: "utf8",
    timeout,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Chrome failed to start: ${result.error.message}`);
  return result;
}

function dumpDom(chrome, profileDir, url) {
  return runChrome(chrome, profileDir, ["--virtual-time-budget=10000", "--dump-dom", url]).stdout ?? "";
}

function screenshot(chrome, profileDir, url, filePath) {
  runChrome(chrome, profileDir, ["--virtual-time-budget=10000", `--screenshot=${filePath}`, url]);
  if (!existsSync(filePath) || statSync(filePath).size < 1024) {
    throw new Error(`screenshot missing or too small: ${filePath}`);
  }
  return statSync(filePath).size;
}

const anchorOf = (state, actor, hook) => (state.anchors ?? []).find((entry) => entry.actor === actor && entry.hook === hook);
const anchorCount = (state) => (state.actorIds?.length ?? 0) * 3 + (state.propIds?.length ?? 0) * 2;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

async function main() {
  const chrome = findChrome();
  if (!chrome) {
    console.error("verify-batch1-anchors: no Chrome/Chromium found; pass CHROME=/path/to/chrome");
    process.exitCode = 2;
    return;
  }
  if (!existsSync(join(ROOT, "runtime/serve.mjs"))) {
    console.error(`verify-batch1-anchors: runtime/serve.mjs not found under ${ROOT}`);
    process.exitCode = 2;
    return;
  }
  mkdirSync(OUT, { recursive: true });
  const profileDir = mkdtempSync(join(tmpdir(), "oblique-batch1-anchors-"));
  console.log(`verify-batch1-anchors: chrome=${chrome}`);
  console.log(`  out=${OUT}`);
  const report = { chrome, port: PORT, checks, failures, scenarios: [], screenshots: [] };
  let server = null;
  try {
    server = await startServer(PORT);
    const base = `http://127.0.0.1:${PORT}/work/oblique/scene/preview.html`;
    const states = new Map();

    for (const item of CASES) {
      const url = base + item.url;
      console.log(`\n# ${item.name}\n  ${url}`);
      const state = extractState(dumpDom(chrome, profileDir, url), url);
      states.set(item.name, state);
      report.scenarios.push({ name: item.name, url, state: { sampleId: state.sampleId, sampleSource: state.sampleSource, t: state.t, actorIds: state.actorIds, propIds: state.propIds, errorsCount: state.errorsCount } });

      check(`${item.name}: page booted with no JS errors and the requested frame`, () => {
        assert(state.ok === true, "state.ok is not true");
        assert(state.errorsCount === 0, `errorsCount=${state.errorsCount}: ${JSON.stringify(state.errorMessages)}`);
        assert(state.sampleId === item.expect.sampleId, `sampleId=${state.sampleId}`);
        assert(Math.abs(state.t - item.expect.t) < 0.001, `t=${state.t}`);
        return `sample=${state.sampleId} t=${state.t} hash=${state.hash}`;
      });
    }

    const heavyMid = states.get("heavy-landing-mid-jump");
    check("heavy-landing mid-jump: current plan exposes the airborne caster foot (z > 0)", () => {
      const feet = anchorOf(heavyMid, "caster", "feet");
      assert(feet, "missing caster feet anchor in state.anchors");
      assert(feet.world.z > 20, `feet z=${feet.world.z} (expected airborne z > 20)`);
      assert(feet.world.z < 60, `feet z=${feet.world.z} (expected jump peak ~46)`);
      assert(feet.world.x > -70 + 1, `feet x=${feet.world.x} (jump should move forward from -70)`);
      return `caster feet = (${feet.world.x}, ${feet.world.y}, ${feet.world.z})`;
    });
    const heavyGround = states.get("heavy-landing-ground-control");
    check("heavy-landing ground control: same anchor is exactly z = 0 before take-off (per-frame plan)", () => {
      const feet = anchorOf(heavyGround, "caster", "feet");
      assert(feet, "missing caster feet anchor");
      assert(Math.abs(feet.world.z) < 1e-6, `feet z=${feet.world.z} (expected 0 on the ground)`);
      assert(Math.abs(feet.world.x + 70) < 1e-6, `feet x=${feet.world.x} (expected start -70)`);
      return `caster feet = (${feet.world.x}, ${feet.world.y}, ${feet.world.z}) vs mid-jump z=${anchorOf(heavyMid, "caster", "feet").world.z}`;
    });
    check("heavy-landing: plan.anchors covers every actor hook and prop hook of the current plan", () => {
      assert(anchorCount(heavyMid) === heavyMid.anchors.length, `anchors=${heavyMid.anchors.length}, formula=${anchorCount(heavyMid)} (actors ${JSON.stringify(heavyMid.actorIds)} props ${JSON.stringify(heavyMid.propIds)})`);
      return `${heavyMid.anchors.length} anchors = ${heavyMid.actorIds.length} actors × 3 + ${heavyMid.propIds.length} props × 2`;
    });

    const chain = states.get("chain-lightning-three-targets");
    check("chain-lightning: samples branch loaded and the plan registers caster + three targets", () => {
      assert(chain.sampleSource === "samples", `sampleSource=${chain.sampleSource}`);
      assert(chain.samplesBranch?.loaded === true && chain.samplesBranch.count === 23, `samplesBranch=${JSON.stringify(chain.samplesBranch)}`);
      assert(JSON.stringify(chain.actorIds) === JSON.stringify(["caster", "target", "target2", "target3"]), `actorIds=${JSON.stringify(chain.actorIds)}`);
      assert(JSON.stringify(chain.propIds) === JSON.stringify(["pillar"]), `propIds=${JSON.stringify(chain.propIds)}`);
      assert(anchorCount(chain) === chain.anchors.length, `anchors=${chain.anchors.length}, formula=${anchorCount(chain)}`);
      return `actorIds=${chain.actorIds.join("/")} propIds=${chain.propIds.join("/")} anchors=${chain.anchors.length}`;
    });
    check("chain-lightning: state JSON exposes target/target2/target3 hit anchors from the current plan", () => {
      const hits = ["target", "target2", "target3"].map((actor) => {
        const hit = anchorOf(chain, actor, "hit");
        assert(hit, `missing ${actor} hit anchor`);
        assert(hit.world.z > 0, `${actor} hit z=${hit.world.z} (must be chest height)`);
        return hit;
      });
      for (let i = 0; i < hits.length; i += 1) {
        for (let j = i + 1; j < hits.length; j += 1) {
          assert(distance(hits[i].world, hits[j].world) > 10, `${hits[i].actor}/${hits[j].actor} hit anchors too close: ${JSON.stringify(hits[i].world)} vs ${JSON.stringify(hits[j].world)}`);
        }
      }
      const order = chain.worldOrder ?? [];
      for (const actor of ["target", "target2", "target3"]) assert(order.includes(actor), `worldOrder missing ${actor}: ${JSON.stringify(order)}`);
      return hits.map((hit) => `${hit.actor}=(${hit.world.x}, ${hit.world.y}, ${hit.world.z})`).join(" ");
    });

    console.log("\n# screenshots");
    for (const item of CASES) {
      const file = join(OUT, `${item.name}.png`);
      const bytes = screenshot(chrome, profileDir, base + item.url, file);
      report.screenshots.push({ name: item.name, file, bytes });
      check(`screenshot ${item.name}`, () => {
        assert(bytes > 1024, `too small: ${bytes}`);
        return `${file} (${Math.round(bytes / 1024)} KB)`;
      });
    }

    check("all scenarios: page has no JS errors", () => {
      for (const item of CASES) {
        const state = states.get(item.name);
        assert(state.errorsCount === 0, `${item.name}: errorsCount=${state.errorsCount}`);
      }
      return `${CASES.length}/${CASES.length} scenarios error-free`;
    });
  } catch (error) {
    check("verification run completed without throwing", () => {
      throw error;
    });
    console.error(error?.stack ?? error);
  } finally {
    server?.child?.kill();
    await sleep(200);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* Chrome may still hold the profile dir — harmless */
    }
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
    console.log(`\nok: ${checks.length}/${checks.length} checks passed (scene preview state JSON reads the current plan anchors)`);
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
