#!/usr/bin/env node
// Node verification for the Jeff FX gallery adapter.
//
//   node gallery/test/jeff.test.mjs
//
// Checks the pinned checkout SHA, the 31 generated entries, their metadata against a golden table,
// real frame output through the uniform player contract (fake Canvas2D), seed/palette pixel changes,
// duration/loop semantics, dispose idempotency, license notices, and the esbuild bundle (no demo-stage
// assets). Exits non-zero on the first failing test group; every check is printed as `ok` / `not ok`.
//
// The upstream checkout defaults to <repo>/work/reference/jeff-fx-forge; set JEFF_FX_CHECKOUT to point
// somewhere else (e.g. the shared read-only checkout from another worktree).

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EVIDENCE = join(ROOT, "work", "tmp", "jeff");
const PINNED_COMMIT = "692db658bed853ffb4258f47852253ffcd51c8a9";
const FIX_COMMAND =
  "git clone https://github.com/jeffstudio-dev/Jeff-FX-forge.git work/reference/jeff-fx-forge && " +
  "git -C work/reference/jeff-fx-forge checkout 692db658bed853ffb4258f47852253ffcd51c8a9";
const PROJECT_ID = "jeff-fx-forge";

// Golden metadata for the pinned commit (w × h, fps, frames, loop, duration, origin, part of the source).
// Derived from Jeff FX @ 692db658; the adapter must not drift from it.
const GOLDEN = [
  { id: "flying_dragon", jeff: "wuxia", category: "moves", w: 288, h: 280, fps: 30, frames: 72, loop: false, duration: 2.466666666666667, ox: 144, oy: 166.0399932861328, name: "飞龙在天", nameEn: "Soaring Dragon", sourcePath: "src/presets/wuxia.js" },
  { id: "double_dragon", jeff: "wuxia", category: "moves", w: 288, h: 280, fps: 30, frames: 72, loop: false, duration: 2.466666666666667, ox: 144, oy: 166.0399932861328, name: "双龙取水", nameEn: "Twin Dragons", sourcePath: "src/presets/wuxia.js" },
  { id: "dragon_claw", jeff: "wuxia", category: "moves", w: 264, h: 152, fps: 30, frames: 42, loop: false, duration: 1.5, ox: 66, oy: 76, name: "龙爪手", nameEn: "Dragon Claw", sourcePath: "src/presets/wuxia.js" },
  { id: "kunai", jeff: "wuxia", category: "moves", w: 300, h: 80, fps: 30, frames: 30, loop: false, duration: 1.0666666666666667, ox: 32, oy: 40, name: "苦无", nameEn: "Kunai", sourcePath: "src/presets/wuxia.js" },
  { id: "shuriken", jeff: "wuxia", category: "moves", w: 300, h: 80, fps: 30, frames: 37, loop: false, duration: 1.3, ox: 32, oy: 40, name: "手里剑·三连掷", nameEn: "Triple Shuriken", sourcePath: "src/presets/wuxia.js" },
  { id: "shuriken_lightning", jeff: "wuxia", category: "moves", w: 300, h: 80, fps: 30, frames: 34, loop: false, duration: 1.2, ox: 32, oy: 40, name: "雷光手里剑", nameEn: "Lightning Shuriken", sourcePath: "src/presets/wuxia.js" },
  { id: "feibiao", jeff: "wuxia", category: "moves", w: 300, h: 80, fps: 30, frames: 30, loop: false, duration: 1.0666666666666667, ox: 32, oy: 40, name: "飞镖", nameEn: "Dart", sourcePath: "src/presets/wuxia.js" },
  { id: "feibiao_volley", jeff: "wuxia", category: "moves", w: 300, h: 80, fps: 30, frames: 35, loop: false, duration: 1.2333333333333334, ox: 32, oy: 40, name: "飞镖·三连发", nameEn: "Dart Volley", sourcePath: "src/presets/wuxia.js" },
  { id: "lightning_lunge", jeff: "wuxia", category: "moves", w: 300, h: 112, fps: 30, frames: 73, loop: false, duration: 2.533333333333333, ox: 40, oy: 92, name: "雷光突刺", nameEn: "Lightning Lunge", sourcePath: "src/presets/wuxia.js" },
  { id: "wind_blade_orb", jeff: "wuxia", category: "moves", w: 232, h: 120, fps: 30, frames: 92, loop: false, duration: 3.1333333333333333, ox: 46.400001525878906, oy: 60, name: "风刃旋丸", nameEn: "Wind Blade Orb", sourcePath: "src/presets/wuxia.js" },
  { id: "taiji_formation", jeff: "wuxia", category: "moves", w: 384, h: 224, fps: 30, frames: 60, loop: false, duration: 2, ox: 192, oy: 114.23999786376953, name: "太极阵法", nameEn: "Taiji Formation", sourcePath: "src/presets/wuxia.js" },
  { id: "gatling_storm", jeff: "heavy", category: "explosions", w: 420, h: 240, fps: 30, frames: 96, loop: false, duration: 3.2, ox: 100, oy: 220, name: "弹雨加特林", nameEn: "Bullet Storm Gatling", sourcePath: "src/presets/heavy.js" },
  { id: "grenade_blaze", jeff: "heavy", category: "explosions", w: 512, h: 240, fps: 30, frames: 47, loop: false, duration: 1.5666666666666667, ox: 64, oy: 220, name: "烈焰手雷", nameEn: "Blaze Grenade", sourcePath: "src/presets/heavy.js" },
  { id: "grenade_frost", jeff: "heavy", category: "explosions", w: 512, h: 240, fps: 30, frames: 53, loop: false, duration: 1.7666666666666666, ox: 64, oy: 220, name: "霜冻手雷", nameEn: "Frost Grenade", sourcePath: "src/presets/heavy.js" },
  { id: "grenade_thunder", jeff: "heavy", category: "explosions", w: 512, h: 240, fps: 30, frames: 47, loop: false, duration: 1.5666666666666667, ox: 64, oy: 220, name: "雷暴手雷", nameEn: "Thunder Grenade", sourcePath: "src/presets/heavy.js" },
  { id: "firework_sphere", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 66, loop: false, duration: 3.3, ox: 88, oy: 228, name: "烟花·球形绽放", nameEn: "Sphere Burst", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_willow", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 88, loop: false, duration: 4.4, ox: 88, oy: 228, name: "烟花·垂柳绽放", nameEn: "Willow", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_palm", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 68, loop: false, duration: 3.4, ox: 88, oy: 228, name: "烟花·棕榈绽放", nameEn: "Palm", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_ring", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 64, loop: false, duration: 3.2, ox: 88, oy: 228, name: "烟花·圆环绽放", nameEn: "Ring", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_saturn", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 68, loop: false, duration: 3.4, ox: 88, oy: 228, name: "烟花·土星绽放", nameEn: "Saturn", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_crossette", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 68, loop: false, duration: 3.4, ox: 88, oy: 228, name: "烟花·十字分裂绽放", nameEn: "Crossette", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_multibreak", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 72, loop: false, duration: 3.6, ox: 88, oy: 228, name: "烟花·千轮绽放", nameEn: "Multi-break", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_crackle", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 64, loop: false, duration: 3.2, ox: 88, oy: 228, name: "烟花·碎裂绽放", nameEn: "Crackle", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_strobe", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 76, loop: false, duration: 3.8, ox: 88, oy: 228, name: "烟花·频闪绽放", nameEn: "Strobe", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_heart", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 64, loop: false, duration: 3.2, ox: 88, oy: 228, name: "烟花·心形绽放", nameEn: "Heart", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_star", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 64, loop: false, duration: 3.2, ox: 88, oy: 228, name: "烟花·星形绽放", nameEn: "Star", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_smile", jeff: "fireworks", category: "fireworks", w: 176, h: 240, fps: 20, frames: 64, loop: false, duration: 3.2, ox: 88, oy: 228, name: "烟花·笑脸绽放", nameEn: "Smiley", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_text", jeff: "fireworks", category: "fireworks", w: 352, h: 240, fps: 12, frames: 128, loop: false, duration: 10.666666666666666, ox: 176, oy: 228, name: "烟花·文字绽放", nameEn: "Text", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_fountain", jeff: "fireworks", category: "fireworks", w: 96, h: 128, fps: 20, frames: 24, loop: true, duration: 1.2, ox: 48, oy: 116, name: "烟花·地面喷泉", nameEn: "Ground Fountain", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_fan", jeff: "fireworks", category: "fireworks", w: 208, h: 200, fps: 20, frames: 52, loop: false, duration: 2.6, ox: 104, oy: 188, name: "烟花·扇形齐射", nameEn: "Fan Volley", sourcePath: "src/presets/fireworks.js" },
  { id: "firework_waterfall", jeff: "fireworks", category: "fireworks", w: 224, h: 160, fps: 20, frames: 30, loop: true, duration: 1.5, ox: 112, oy: 148, name: "烟花·瀑布垂落", nameEn: "Waterfall", sourcePath: "src/presets/fireworks.js" },
];

// A fake Canvas2D that records every drawing call, so the player can be verified without a browser.
function makeFakeCanvas(width = 0, height = 0) {
  const calls = [];
  const ctx = {
    createImageData(w, h) {
      calls.push({ type: "createImageData", w, h });
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(img, dx, dy) {
      calls.push({ type: "putImageData", w: img.width, h: img.height, dx, dy, data: img.data.slice() });
    },
    clearRect(x, y, w, h) {
      calls.push({ type: "clearRect", x, y, w, h });
    },
    drawImage() {
      calls.push({ type: "drawImage" });
    },
  };
  const canvas = {
    width,
    height,
    getContext(kind) {
      assert.equal(kind, "2d");
      return ctx;
    },
  };
  return { canvas, calls };
}

const draws = (calls) => calls.filter((c) => c.type === "putImageData");
const lastDraw = (calls) => {
  const list = draws(calls);
  assert.ok(list.length, "expected a putImageData call");
  return list[list.length - 1];
};
const alphaPixels = (data) => {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n++;
  return n;
};
const diffBytes = (a, b) => {
  assert.equal(a.length, b.length);
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
};
const isEqualBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// 10% / 40% / 60% of the duration: every pinned preset has visible pixels at these points (some
// fireworks burn out before their padded duration ends, so this is deliberately inside the live range).
const PROBE_FRACTIONS = [0.1, 0.4, 0.6];
const SAMPLE_IDS = ["flying_dragon", "taiji_formation", "grenade_frost", "firework_willow"];

const FIRE_PALETTE = ["#1a0505", "#5c0d0d", "#a81c14", "#e8481c", "#ff9a24", "#ffd35a", "#fff2b0", "#ffffff"];
const ICE_PALETTE = ["#050a1a", "#0d255c", "#1456a8", "#1c8ee8", "#4ec2ff", "#9ae0ff", "#d9f6ff", "#ffffff"];

let passed = 0;
let failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`ok - ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, error: err });
    console.error(`not ok - ${name}`);
    const detail = err && err.stack ? err.stack : String(err);
    console.error(
      detail
        .split("\n")
        .slice(0, 6)
        .map((line) => "    " + line)
        .join("\n"),
    );
  }
}

mkdirSync(EVIDENCE, { recursive: true });
// JEFF_FX_CHECKOUT may be absolute or relative; relative paths are resolved against the invocation cwd
// (process.cwd()), exactly like Node/path APIs do. The adapter, the import assertions and the pinned-HEAD
// check all use this single absolute representation.
function pathKey(p) {
  const absolute = normalize(resolve(p));
  // Windows paths are case-insensitive; POSIX paths are not.
  return process.platform === "win32" ? absolute.toLowerCase() : absolute;
}
const checkoutEnv = process.env.JEFF_FX_CHECKOUT || null;
const checkout = checkoutEnv ? resolve(checkoutEnv) : resolve(ROOT, "work", "reference", PROJECT_ID);
const adapterPath = join(ROOT, "gallery", "sources", "jeff-fx-forge.mjs");
const playerPath = join(ROOT, "gallery", "sources", "jeff-player.mjs");

// ---------------------------------------------------------------------------------------------
console.log(`# Jeff FX adapter — repo ${ROOT}`);
console.log(`# checkout: ${checkout}${checkoutEnv ? `（JEFF_FX_CHECKOUT=${checkoutEnv}，按 ${process.cwd()} 解析）` : "（默认路径）"}`);
assert.equal(typeof document, "undefined", "this test must run in Node (no DOM)");

const adapter = await import(pathToFileURL(adapterPath).href);
const player = await import(pathToFileURL(playerPath).href);

await test("adapter exports project identity", () => {
  assert.equal(adapter.PROJECT_ID, PROJECT_ID);
  assert.equal(adapter.REPO, "https://github.com/jeffstudio-dev/Jeff-FX-forge");
  assert.equal(adapter.PINNED_COMMIT, PINNED_COMMIT);
  assert.deepEqual(adapter.LICENSE, { id: "MIT", holder: "Jeff Studio" });
  assert.equal(typeof adapter.prepare, "function");
});

await test("upstream checkout is at the pinned commit", () => {
  assert.ok(existsSync(checkout), `checkout missing: ${checkout} (run: ${FIX_COMMAND})`);
  const res = spawnSync("git", ["-C", checkout, "rev-parse", "HEAD"], { encoding: "utf8", windowsHide: true });
  assert.equal(res.status, 0, `git rev-parse failed: ${res.stderr || res.error}`);
  assert.equal(String(res.stdout).trim(), PINNED_COMMIT);
});

let result;
try {
  // The checkout selected above (JEFF_FX_CHECKOUT or the default path) must be passed explicitly, so the
  // test reproduces the "only a shared checkout exists" setup instead of silently using a default copy.
  result = await adapter.prepare({ root: ROOT, checkoutDir: checkout });
} catch (err) {
  console.error("\nFATAL: prepare() failed:");
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
}

await test("prepare() uses the selected checkout (JEFF_FX_CHECKOUT honoured)", () => {
  const entryDir = dirname(result.runtimeModule);
  const source = readFileSync(result.runtimeModule, "utf8");
  const specifiers = [...source.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]).filter((s) => s.startsWith("."));
  const resolved = specifiers.map((s) => pathKey(join(entryDir, s)));
  const expected = pathKey(join(checkout, "src", "core", "renderer.js"));
  const rendererImport = specifiers.find((s) => pathKey(join(entryDir, s)) === expected);
  assert.ok(rendererImport, `generated entry must import src/core/renderer.js from the selected checkout: ${checkout}`);
  writeFileSync(
    join(EVIDENCE, "checkout-evidence.json"),
    JSON.stringify(
      {
        platform: process.platform,
        cwd: process.cwd(),
        jeffFxCheckoutEnv: checkoutEnv,
        resolvedCheckout: checkout,
        runtimeModule: result.runtimeModule,
        rendererImportSpecifier: rendererImport,
        rendererImportResolved: join(entryDir, rendererImport),
        expectedRendererPath: join(checkout, "src", "core", "renderer.js"),
      },
      null,
      1
    ) + "\n"
  );
  console.log(`# renderer import: ${join(entryDir, rendererImport)}`);
  if (checkoutEnv) {
    // The selected absolute path must equal the env value resolved from the invocation cwd — relative and
    // absolute forms of the same checkout are both supported.
    assert.equal(pathKey(checkout), pathKey(checkoutEnv), `JEFF_FX_CHECKOUT must be the checkout used: ${checkoutEnv} -> ${checkout}`);
  }
  return checkout + (checkoutEnv ? `（JEFF_FX_CHECKOUT=${checkoutEnv} 已生效）` : "（默认路径）");
});

await test("prepare() returns the contract shape", () => {
  assert.equal(result.commit, PINNED_COMMIT);
  assert.ok(Array.isArray(result.entries) && result.entries.length === 31, "expected 31 entries");
  assert.ok(existsSync(result.runtimeModule), "runtimeModule must exist");
  assert.equal(normalize(result.runtimeModule), normalize(join(ROOT, "gallery", ".gen", "jeff-entry.js")));
  assert.ok(Array.isArray(result.notices) && result.notices.length >= 2, "expected LICENSE + NOTICE texts");
  assert.ok(Array.isArray(result.warnings));
  assert.equal(result.stats.total, 31);
  assert.equal(result.stats.live, 31);
  assert.equal(result.stats.offline, 0);
  assert.deepEqual(result.stats.byCategory, { moves: 11, explosions: 4, fireworks: 16 });
  assert.equal(result.stats.frames, GOLDEN.reduce((a, g) => a + g.frames, 0));
  console.log(`# runtime module: ${result.runtimeModule}`);
  console.log(`# stats: ${JSON.stringify(result.stats)}`);
});

await test("prepare() rejects a missing checkout with a copyable fix command", async () => {
  const missing = join(ROOT, "work", "tmp", "jeff", "definitely-missing-checkout");
  await assert.rejects(
    () => adapter.prepare({ root: ROOT, checkoutDir: missing }),
    (err) => {
      assert.match(String(err && err.message), /missing/i);
      assert.ok(String(err.message).includes(FIX_COMMAND), "error must contain the copyable fix command");
      return true;
    },
  );
});

await test("generated entry exports the live entries and imports no demo stage", async () => {
  const entrySource = readFileSync(result.runtimeModule, "utf8");
  const importLines = entrySource.split(/\r?\n/).filter((line) => /^\s*import\b/.test(line));
  assert.ok(importLines.length >= 15, "expected renderer/modules/presets imports");
  for (const line of importLines) {
    assert.ok(!/src[\\/]stage[\\/]/.test(line), `entry must not import src/stage: ${line}`);
    assert.ok(!/src[\\/]index\.js/.test(line), `entry must not import src/index.js: ${line}`);
  }
  assert.ok(importLines.some((line) => /core[\\/]renderer\.js/.test(line)), "entry must import the renderer directly");
  for (const category of ["wuxia", "heavy", "fireworks"]) {
    assert.ok(importLines.some((line) => new RegExp(`src/presets/${category}\\.js`).test(line)), `entry must import presets/${category}.js`);
  }
  const entryModule = await import(pathToFileURL(result.runtimeModule).href);
  assert.ok(Array.isArray(entryModule.entries));
  assert.equal(entryModule.entries.length, 31);
  const buildIds = result.entries.map((e) => e.id).join(",");
  const runtimeIds = entryModule.entries.map((e) => e.id).join(",");
  assert.equal(runtimeIds, buildIds, "build-time and runtime entry ids must match");
});

await test("31 entries match the pinned golden metadata (ids/sizes/durations/loop/fps/source)", () => {
  assert.equal(result.entries.length, GOLDEN.length);
  const ids = result.entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "entry ids must be unique");
  for (let i = 0; i < GOLDEN.length; i++) {
    const entry = result.entries[i];
    const golden = GOLDEN[i];
    const id = `${PROJECT_ID}:${golden.id}`;
    assert.equal(entry.id, id, `entry #${i} id`);
    assert.equal(entry.sourceId, golden.id);
    assert.ok(entry.id.startsWith(PROJECT_ID + ":"), "external ids are namespaced");
    assert.equal(entry.name, golden.name, `${id} name`);
    assert.equal(entry.nameEn, golden.nameEn, `${id} nameEn`);
    assert.equal(entry.category, golden.category, `${id} category`);
    assert.deepEqual(entry.size, [golden.w, golden.h], `${id} size`);
    assert.equal(entry.fps, golden.fps, `${id} fps`);
    assert.equal(entry.frameCount, golden.frames, `${id} frameCount`);
    assert.equal(entry.loop, golden.loop, `${id} loop`);
    assert.ok(Math.abs(entry.duration - golden.duration) < 1e-9, `${id} duration ${entry.duration} != ${golden.duration}`);
    assert.ok(Math.abs(entry.origin[0] - golden.ox) < 0.01, `${id} origin.x`);
    assert.ok(Math.abs(entry.origin[1] - golden.oy) < 0.01, `${id} origin.y`);
    assert.equal(entry.style, "pixel", `${id} style`);
    assert.equal(entry.fps, golden.fps);
    assert.equal(entry.sourcePath, golden.sourcePath, `${id} sourcePath`);
    assert.ok(existsSync(join(checkout, golden.sourcePath)), `${id} sourcePath must exist in the checkout`);
    assert.deepEqual(entry.license, { id: "MIT", holder: "Jeff Studio" });
    assert.deepEqual(entry.capabilities, { seed: true, palette: true });
    assert.equal(typeof entry.create, "function");
    // tags: work-tag, upstream category, gallery category, both names, unique
    assert.ok(Array.isArray(entry.tags) && entry.tags.length >= 6, `${id} tags`);
    assert.equal(new Set(entry.tags).size, entry.tags.length, `${id} tags must be unique`);
    for (const tag of ["jeff", `jeff:${golden.jeff}`, golden.category, golden.name, golden.nameEn]) {
      assert.ok(entry.tags.includes(tag), `${id} missing tag ${JSON.stringify(tag)}`);
    }
    // frame weights → duration
    assert.equal(entry.frameDurations.length, golden.frames);
    const sum = entry.frameDurations.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum / entry.fps - entry.duration) < 1e-9, `${id} frame durations inconsistent`);
  }
  const loops = result.entries.filter((e) => e.loop).map((e) => e.sourceId);
  assert.deepEqual(loops, ["firework_fountain", "firework_waterfall"]);
});

await test("license notices carry the upstream texts verbatim", () => {
  const licenseText = readFileSync(join(checkout, "LICENSE"), "utf8").replace(/\r\n/g, "\n").trim();
  const noticeText = readFileSync(join(checkout, "NOTICE.md"), "utf8").replace(/\r\n/g, "\n").trim();
  const licenseNotice = result.notices.find((n) => n.text.includes("MIT License"));
  const noticeNotice = result.notices.find((n) => n.text.includes("Notices") || n.text.includes("NOTICE"));
  assert.ok(licenseNotice, "MIT LICENSE notice is missing");
  assert.equal(licenseNotice.text, licenseText, "LICENSE notice must be the verbatim file text");
  assert.ok(licenseText.includes("Copyright (c) 2026 Jeff Studio"));
  assert.ok(licenseNotice.text.includes("THE SOFTWARE IS PROVIDED"));
  assert.ok(noticeNotice, "NOTICE.md text is missing");
  assert.equal(noticeNotice.text, noticeText, "NOTICE notice must be the verbatim file text");
  for (const needle of ["CC0 1.0", "straw target", "pixelfx", "Sprite Fusion", "Hollow Crown", "dragon_claw_map"]) {
    assert.ok(noticeText.includes(needle), `NOTICE.md must mention ${needle}`);
  }
});

await test("makeEntries() maps upstream categories explicitly and refuses unknown ones", () => {
  assert.deepEqual(player.GALLERY_CATEGORY, { wuxia: "moves", heavy: "explosions", fireworks: "fireworks" });
  assert.throws(
    () => player.makeEntries({ makeJob: () => { throw new Error("unused"); }, presetGroups: [{ category: "unknown", sourcePath: "x", presets: [{}] }] }),
    /no gallery category mapping/,
  );
  const withApi = player.makeEntries({
    makeJob: () => makeFakeJob({ w: 16, h: 16, frameCount: 4, fps: 10, loop: false }),
    license: { id: "MIT", holder: "Jeff Studio" },
    presetGroups: [{ category: "wuxia", sourcePath: "src/presets/wuxia.js", presets: [{ id: "fake", name: "假", name_en: "Fake", desc: "d", tags: [], tags_en: [] }] }],
  });
  assert.equal(withApi.length, 1);
  assert.equal(withApi[0].id, `${PROJECT_ID}:fake`);
  assert.equal(withApi[0].category, "moves");
  assert.equal(withApi[0].duration, 0.4);
});

function makeFakeJob({ w, h, frameCount, fps, loop }) {
  const durations = new Float32Array(frameCount).fill(1);
  return { w, h, frameCount, fps, loop, origin: [w / 2, h / 2], durations, frame: () => ({ pixels: new Uint8ClampedArray(w * h * 4) }) };
}

// ---------------------------------------------------------------------------------------------
// Player contract: real frames through a fake Canvas2D.
await test("every entry renders non-empty, different early/mid/late frames", () => {
  for (const entry of result.entries) {
    const { canvas, calls } = makeFakeCanvas();
    const instance = entry.create({ canvas, seed: 12345 });
    assert.equal(canvas.width, entry.size[0], `${entry.id} canvas width`);
    assert.equal(canvas.height, entry.size[1], `${entry.id} canvas height`);
    const frames = [];
    for (const fraction of PROBE_FRACTIONS) {
      const before = draws(calls).length;
      instance.render(entry.duration * fraction);
      assert.equal(draws(calls).length, before + 1, `${entry.id} should draw at t=${(entry.duration * fraction).toFixed(3)}s`);
      const draw = lastDraw(calls);
      assert.equal(draw.w, entry.size[0]);
      assert.equal(draw.h, entry.size[1]);
      assert.ok(draw.data.length === entry.size[0] * entry.size[1] * 4, `${entry.id} frame byte size`);
      assert.ok(alphaPixels(draw.data) > 0, `${entry.id} frame at ${fraction} is empty`);
      // every frame must be cleared exactly once before it is put
      const events = calls.slice(-2).map((c) => c.type);
      assert.deepEqual(events, ["clearRect", "putImageData"], `${entry.id} must clear before drawing`);
      const clear = calls[calls.length - 2];
      assert.deepEqual([clear.x, clear.y, clear.w, clear.h], [0, 0, entry.size[0], entry.size[1]]);
      frames.push(draw.data);
    }
    assert.ok(!isEqualBytes(frames[0], frames[1]), `${entry.id} early and mid frames must differ`);
    assert.ok(!isEqualBytes(frames[1], frames[2]), `${entry.id} mid and late frames must differ`);
    instance.dispose();
  }
});

await test("rendering the same frame twice does not re-render; rewinding re-renders", () => {
  for (const entry of result.entries) {
    const { canvas, calls } = makeFakeCanvas();
    const instance = entry.create({ canvas, seed: 3 });
    instance.render(entry.duration * 0.3);
    const once = draws(calls).length;
    instance.render(entry.duration * 0.3);
    assert.equal(draws(calls).length, once, `${entry.id} duplicate frame must be a no-op`);
    const midPixels = lastDraw(calls).data;
    instance.render(entry.duration * 0.1);
    assert.equal(draws(calls).length, once + 1, `${entry.id} rewinding must draw`);
    instance.render(entry.duration * 0.3);
    assert.equal(draws(calls).length, once + 2, `${entry.id} forward jump must draw`);
    assert.ok(isEqualBytes(lastDraw(calls).data, midPixels), `${entry.id} same seed+t must render identical pixels`);
    instance.dispose();
  }
});

await test("one-shot entries stop drawing at t >= duration; loops keep cycling", () => {
  for (const entry of result.entries) {
    const { canvas, calls } = makeFakeCanvas();
    const instance = entry.create({ canvas, seed: 5 });
    instance.render(entry.duration * 0.5);
    const before = draws(calls).length;
    if (entry.loop) {
      instance.render(entry.duration + 0.25);
      assert.equal(draws(calls).length, before + 1, `${entry.id} loop must draw when cycling past the end`);
    } else {
      instance.render(entry.duration);
      instance.render(entry.duration + 0.25);
      assert.equal(draws(calls).length, before, `${entry.id} must not draw at t >= duration`);
    }
    instance.dispose();
  }
});

await test("dispose() is idempotent and rendering after dispose is harmless", () => {
  for (const entry of result.entries) {
    const { canvas, calls } = makeFakeCanvas();
    const instance = entry.create({ canvas });
    instance.render(entry.duration * 0.2);
    const count = draws(calls).length;
    instance.dispose();
    instance.dispose();
    instance.dispose();
    instance.render(entry.duration * 0.6);
    assert.equal(draws(calls).length, count, `${entry.id} must not draw after dispose`);
  }
});

await test("create() resizes a canvas to the native size and tolerates invalid seed/palette", () => {
  const entry = result.entries[0];
  const { canvas, calls } = makeFakeCanvas(10, 10);
  const instance = entry.create({ canvas, seed: "not-a-number", palette: ["not-a-colour", "#ffffff"] });
  assert.equal(canvas.width, entry.size[0]);
  assert.equal(canvas.height, entry.size[1]);
  instance.render(entry.duration * 0.4);
  assert.equal(draws(calls).length, 1);
  assert.ok(alphaPixels(lastDraw(calls).data) > 0);
  instance.dispose();
});

await test("seed changes real pixels for the 4 sample effects", () => {
  const byId = new Map(result.entries.map((e) => [e.sourceId, e]));
  for (const id of SAMPLE_IDS) {
    const entry = byId.get(id);
    assert.ok(entry, `missing sample ${id}`);
    const run = (seed) => {
      const { canvas, calls } = makeFakeCanvas();
      const instance = entry.create({ canvas, seed });
      const buffers = PROBE_FRACTIONS.map((f) => {
        instance.render(entry.duration * f);
        return lastDraw(calls).data;
      });
      instance.dispose();
      return buffers;
    };
    const a = run(7);
    const b = run(8);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff += diffBytes(a[i], b[i]);
    assert.ok(diff > 1000, `${id} seed change must alter real pixels (diffed ${diff} bytes)`);
    const again = run(7);
    for (let i = 0; i < a.length; i++) assert.ok(isEqualBytes(a[i], again[i]), `${id} same seed must be deterministic`);
    console.log(`# seed pixel diff ${id}: ${diff} bytes`);
  }
});

await test("palette changes real pixels for the 4 sample effects", () => {
  const byId = new Map(result.entries.map((e) => [e.sourceId, e]));
  for (const id of SAMPLE_IDS) {
    const entry = byId.get(id);
    const run = (palette) => {
      const { canvas, calls } = makeFakeCanvas();
      const instance = entry.create({ canvas, seed: 7, palette });
      const buffers = PROBE_FRACTIONS.map((f) => {
        instance.render(entry.duration * f);
        return lastDraw(calls).data;
      });
      instance.dispose();
      return buffers;
    };
    const a = run(FIRE_PALETTE);
    const b = run(ICE_PALETTE);
    let diff = 0;
    let nonEmpty = 0;
    for (let i = 0; i < a.length; i++) {
      diff += diffBytes(a[i], b[i]);
      nonEmpty += alphaPixels(a[i]) + alphaPixels(b[i]);
    }
    assert.ok(diff > 1000, `${id} palette change must alter real pixels (diffed ${diff} bytes)`);
    assert.ok(nonEmpty > 0, `${id} palette render must not be empty`);
    console.log(`# palette pixel diff ${id}: ${diff} bytes`);
  }
  // invalid palette degrades to the preset defaults instead of throwing
  const entry = byId.get(SAMPLE_IDS[0]);
  const { canvas, calls } = makeFakeCanvas();
  const instance = entry.create({ canvas, palette: ["nope"] });
  instance.render(entry.duration * 0.3);
  assert.ok(alphaPixels(lastDraw(calls).data) > 0);
  instance.dispose();
});

// ---------------------------------------------------------------------------------------------
// Bundle: the generated entry must bundle without any demo-stage art.
await test("esbuild bundle is stage-free and carries all 31 presets", async () => {
  const esbuildEntry = join(ROOT, "gallery", "node_modules", "esbuild", "lib", "main.js");
  assert.ok(existsSync(esbuildEntry), "gallery/node_modules/esbuild is required");
  const esbuild = await import(pathToFileURL(esbuildEntry).href);
  const build = await esbuild.build({
    entryPoints: [result.runtimeModule],
    bundle: true,
    write: false,
    format: "iife",
    target: ["es2020"],
    minify: true,
    charset: "utf8",
    legalComments: "none",
    metafile: true,
    logLevel: "silent",
  });
  const text = build.outputFiles[0].text;
  assert.ok(text.length > 100_000, `bundle suspiciously small: ${text.length} bytes`);
  const inputs = Object.keys(build.metafile.inputs).map((p) => p.split(sep).join("/").replace(/\\/g, "/"));
  const stageInputs = inputs.filter((p) => /\/src\/stage\//.test(p));
  assert.deepEqual(stageInputs, [], "bundle must not include src/stage files");
  assert.ok(inputs.some((p) => p.endsWith("/src/core/renderer.js")), "renderer must be bundled");
  assert.ok(inputs.some((p) => p.endsWith("/src/modules/grenade.js")), "modules must be bundled");
  for (const category of ["wuxia", "heavy", "fireworks"]) {
    assert.ok(inputs.some((p) => p.endsWith(`/src/presets/${category}.js`)), `preset file ${category}.js must be bundled`);
  }
  for (const junk of ["hero_atlas", "straw_target", "src/stage/demo", "hero atlas", "straw target"]) {
    assert.ok(!text.includes(junk), `bundle text must not contain ${JSON.stringify(junk)}`);
  }
  for (const id of GOLDEN.map((g) => g.id)) assert.ok(text.includes(id), `bundle must contain preset id ${id}`);
  writeFileSync(join(EVIDENCE, "test-bundle.min.js"), text);
  const utf8Bytes = Buffer.byteLength(text, "utf8");
  const stageBytes = 47085 + 10016 + 2820 + 13139;
  const summary = { bundleChars: text.length, bundleBytes: utf8Bytes, inputs: inputs.length, stageInputs: stageInputs.length, stageSourceBytesInCheckout: stageBytes };
  writeFileSync(join(EVIDENCE, "bundle-stats.json"), JSON.stringify(summary, null, 1) + "\n");
  console.log(
    `# bundle: ${text.length} chars / ${utf8Bytes} bytes (${(utf8Bytes / 1024).toFixed(1)} KiB), ${inputs.length} inputs, 0 stage inputs (stage sources total ${stageBytes} bytes)`,
  );
});

// ---------------------------------------------------------------------------------------------
console.log(`# ${passed} passed, ${failed} failed`);
if (failed) {
  writeFileSync(join(EVIDENCE, "test-failures.json"), JSON.stringify(failures.map((f) => ({ name: f.name, error: String(f.error && f.error.stack ? f.error.stack : f.error) })), null, 1) + "\n");
  process.exit(1);
}