#!/usr/bin/env node
// Canvas Confetti 10 条离线动画帧条 + media index 的自检（失败退出码非 0）。
//
//   node gallery/test/canvas-confetti.test.mjs
//   node gallery/test/canvas-confetti.test.mjs --checkout "<共享 refs 父目录或 canvas-confetti 目录>"
//   CANVAS_CONFETTI_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/canvas-confetti.test.mjs
//
// 覆盖：
//   1. 固定版本 checkout：git HEAD == PINNED_COMMIT，index.html / src/confetti.js / LICENSE 存在；
//      media index 里的 sourceSha256 与磁盘 index.html 一致，licenseText 与 LICENSE 全文一致（LF 契约）；
//   2. media index 契约：projectId / project{repo,commit,license,licenseText,attribution} / generator /
//      generation{fps,maxFrames,width,height,method} / assets[] 字段齐全且与常量一致；JSON 无时间戳字段；
//   3. 10 个 UID 与 catalog/references.json 的 canvas-confetti 10 条 effects 一一对应
//      （sourceId 顺序、uid 命名空间、name、previewUrl 锚点）；
//   4. sourcePath 行号来自固定版本 index.html 的 `var modes = {...}` 原文：行号切片确实是 modes.<key> 函数体，
//      且每个模式的关键参数/行为 marker（particleCount/spread/shapeFromPath/🦄/setInterval/...）都在该切片里
//      —— 证明参数不是二次抄写、可回溯到固定版本行号；
//   5. PNG 帧条：宽 = frames*width、高 = height，无 tIME/tEXt 等时间戳/元数据块；文件字节 == index.bytes；
//      逐帧解码并重算 RGBA sha256(frameHashes)；帧数/fps/duration/loop 口径一致；
//   6. 10 条全部是真实动画：每资产 ≥2 帧非空且不同，首/中/末帧非空，相邻帧均不同；保留透明背景（RGBA）；
//   7. 全部资产 ≤ BUDGET_BYTES（2.5 MiB）；
//   8. 烘焙可重复：spawn gallery/tools/bake-canvas-confetti.mjs --check，断言退出码 0 且输出 "check ok"
//      （只读重烘焙 + 逐字节/逐帧哈希比对）。
//
// 证据写入 work/tmp/canvas-confetti/（已 gitignore）。

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  BAKER_CMD,
  BAKER_REL,
  BUDGET_BYTES,
  CHECKOUT_ENV,
  FPS,
  HEIGHT,
  INDEX_FILE,
  MAX_FRAMES,
  MEDIA_DIR,
  MODES,
  MODULE_ROOT,
  PINNED_COMMIT,
  PROJECT_ID,
  REPO,
  WIDTH,
  decodePng,
  expectedIndexJson,
  extractDemoModes,
  extractStripFrames,
  hashRgbaFrames,
  normalizeLf,
  readCatalogEffects,
  sha256Hex,
  verifyCheckout,
} from "../tools/bake-canvas-confetti.mjs";

const ROOT = MODULE_ROOT;
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "canvas-confetti");
const MAX_FRAME_BYTES = WIDTH * HEIGHT * 4;

// ---- 参数：--checkout <dir> 或 CANVAS_CONFETTI_CHECKOUT --------------------

function parseCheckoutArg(argv) {
  let checkoutDir;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--checkout" || argv[i] === "--checkout-dir") {
      checkoutDir = argv[++i];
      if (!checkoutDir || checkoutDir.startsWith("--")) {
        console.error("[confetti.test] --checkout 需要一个目录参数");
        process.exit(2);
      }
    } else if (argv[i] === "--help" || argv[i] === "-h") {
      console.log("用法：node gallery/test/canvas-confetti.test.mjs [--checkout <共享 refs 父目录或 canvas-confetti 目录>]");
      process.exit(0);
    } else {
      console.error(`[confetti.test] 未知参数：${argv[i]}`);
      process.exit(2);
    }
  }
  return checkoutDir;
}

// ---- 迷你断言与用例框架 ----------------------------------------------------

class AssertionError extends Error {}
const assert = (cond, message) => {
  if (!cond) throw new AssertionError(message);
};
const assertEqual = (actual, expected, message) => {
  if (actual !== expected) throw new AssertionError(`${message}（实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}）`);
};
const assertDeepEqual = (actual, expected, message) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new AssertionError(`${message}\n  实际 ${a}\n  期望 ${b}`);
};

const results = [];
let failed = 0;
async function run(name, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail, ms: Math.round(performance.now() - started) });
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    failed++;
    const message = String((err && err.message) || err);
    results.push({ name, ok: false, error: message, ms: Math.round(performance.now() - started) });
    console.error(`FAIL ${name}\n     ${message.split("\n").join("\n     ")}`);
  }
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const sha16 = (buf) => sha256(buf).slice(0, 16);
const readText = (file) => normalizeLf(readFileSync(file, "utf8"));

// ---- PNG 分块扫描（验证没有 tIME/tEXt 等非确定性/元数据块） -----------------

function pngChunks(buffer) {
  assert(buffer.length > 8, "PNG 文件太小");
  const expectedSignature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < expectedSignature.length; i++) assert(buffer[i] === expectedSignature[i], "PNG 签名错误");
  const chunks = [];
  let pos = 8;
  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString("ascii", pos + 4, pos + 8);
    chunks.push({ type, length });
    if (type === "IEND") break;
    pos += 12 + length;
  }
  return chunks;
}

// ---- 帧内容统计 -----------------------------------------------------------

/** alpha>0 的像素数；顺便统计全不透明帧。 */
function frameStats(frame) {
  let visible = 0;
  for (let i = 3; i < frame.length; i += 4) if (frame[i] > 0) visible++;
  return { visible, pixels: frame.length / 4 };
}

function pixelDiff(a, b) {
  assert(a.length === b.length, "帧字节数不同");
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) diff++;
  }
  return diff;
}

// ---- 固定版本与产物加载（失败直接给修复命令） -----------------------------

const checkoutArg = parseCheckoutArg(process.argv.slice(2));
mkdirSync(EVIDENCE_DIR, { recursive: true });

let checkout;
let index;
let html;
try {
  checkout = verifyCheckout({ root: ROOT, checkoutDir: checkoutArg });
  const indexPath = join(ROOT, INDEX_FILE);
  assert(existsSync(indexPath), `缺少 ${INDEX_FILE}；先运行 ${BAKER_CMD} --checkout <共享 refs 目录>`);
  index = JSON.parse(readText(indexPath));
  html = readText(join(checkout.dir, "index.html"));
} catch (err) {
  console.error(`[confetti.test] 失败：${String((err && err.message) || err)}`);
  console.error(
    `\n[confetti.test] 需要固定版本 canvas-confetti 检出与已烘焙产物。准备：\n` +
      `  ${BAKER_CMD} --checkout "<共享 refs 父目录>"\n` +
      `  或指定 ${CHECKOUT_ENV}="<共享 refs 父目录>"，再运行本测试。`
  );
  process.exit(1);
}

const catalog = readCatalogEffects({ root: ROOT });
const assets = index.assets || [];
const assetByUid = new Map(assets.map((asset) => [asset.uid, asset]));
const evidence = {
  project: PROJECT_ID,
  checkout: { dir: checkout.dir, commit: checkout.commit, pinned: PINNED_COMMIT },
  generatedBy: BAKER_REL,
  checks: results,
};

// ---- 1. 固定版本 checkout / 许可原文 -------------------------------------

await run("checkout HEAD 等于固定版本，产物记录同源 SHA", () => {
  assertEqual(checkout.commit, PINNED_COMMIT, "checkout HEAD");
  const checkoutArgUsed = checkoutArg || process.env[CHECKOUT_ENV] || undefined;
  if (checkoutArgUsed) {
    // 允许传项目目录本身，或共享 refs 父目录（<parent>/canvas-confetti）
    const allowed = [resolve(checkoutArgUsed).toLowerCase(), resolve(checkoutArgUsed, PROJECT_ID).toLowerCase()];
    assert(allowed.includes(resolve(checkout.dir).toLowerCase()), "--checkout / 环境变量指定的目录必须被实际使用");
  }
  const indexSha = sha256Hex(Buffer.from(html));
  const recorded = new Set(assets.map((asset) => asset.sourceSha256));
  assertDeepEqual([...recorded], [indexSha], "所有资产的 sourceSha256 应等于固定版本 index.html 的 sha256");
  return `${checkout.commit.slice(0, 12)} · index.html ${indexSha.slice(0, 16)}`;
});

await run("LICENSE 全文与 ISC 许可原文一致（LF 契约）", () => {
  const licenseText = readText(join(checkout.dir, "LICENSE")).trim();
  assertEqual(normalizeLf(index.project.licenseText).trim(), licenseText, "media index licenseText 应等于固定版本 LICENSE 全文");
  for (const keyword of ["ISC License", "Copyright (c) 2020, Kiril Vatev", "Permission to use, copy, modify", "THE SOFTWARE IS PROVIDED \"AS IS\""]) {
    assert(licenseText.includes(keyword), `LICENSE 缺关键词：${keyword}`);
  }
  assert(index.project.attribution.includes("ISC") && index.project.attribution.includes("Kiril Vatev"), "attribution 应含 ISC / Kiril Vatev");
  assert(index.project.attribution.includes("bake-canvas-confetti.mjs"), "attribution 应说明由本仓库脚本离线烘焙");
  assert(index.project.attribution.includes("thenounproject"), "attribution 应标注 paths 模式 SVG 形状的 thenounproject 出处");
  assert(index.project.attribution.includes("emoji"), "attribution 应说明 emoji 由系统字体光栅化");
  evidence.license = { chars: licenseText.length, attributionChars: index.project.attribution.length };
  return `ISC ${licenseText.length} 字符 + 署名 ${index.project.attribution.length} 字符`;
});

// ---- 2. media index 契约 --------------------------------------------------

await run("media index 结构与 generation 口径完整", () => {
  assertEqual(index.projectId, PROJECT_ID, "projectId");
  assertEqual(index.project.repo, REPO, "project.repo");
  assertEqual(index.project.commit, PINNED_COMMIT, "project.commit");
  assertEqual(index.project.license, "ISC", "project.license");
  assertEqual(index.generator, BAKER_REL, "generator");
  assertDeepEqual(
    index.generation,
    { fps: FPS, maxFrames: MAX_FRAMES, width: WIDTH, height: HEIGHT, method: "deterministic virtual-clock canvas capture" },
    "generation 字段"
  );
  const json = readText(join(ROOT, INDEX_FILE));
  for (const marker of ['"generatedAt"', '"timestamp"', '"date"', '"builtAt"']) {
    assert(!json.includes(marker), `media index 不应包含时间戳字段 ${marker}`);
  }
  // 文本产物按 LF 契约稳定（Windows CRLF 检出归一化后仍应与生成器一致）
  assertEqual(normalizeLf(json), expectedIndexJson(index), "media index 应按 LF 契约与生成器输出一致");
  return `${Object.keys(index).join("/")} · generation 5 字段`;
});

// ---- 3. 10 个 UID 与 catalog 一一对应 ------------------------------------

await run("10 个 UID 与 catalog canvas-confetti 条目一一对应", async () => {
  assertEqual(catalog.project.id, PROJECT_ID, "catalog 项目 id");
  assertEqual(catalog.effects.length, 10, "catalog effects 条数");
  assertEqual(assets.length, 10, "media index assets 条数");
  const catalogIds = catalog.effects.map((effect) => effect.id);
  assertDeepEqual(
    assets.map((asset) => asset.sourceId),
    catalogIds,
    "assets 顺序应等于 catalog effects 顺序"
  );
  for (const asset of assets) {
    const effect = catalog.byId.get(asset.sourceId);
    assert(effect, `${asset.sourceId}: catalog 缺少该条目`);
    assertEqual(asset.uid, `${PROJECT_ID}:${asset.sourceId}`, `${asset.sourceId}: uid 命名空间`);
    assertEqual(asset.name, effect.name, `${asset.sourceId}: name 应取 catalog`);
    const anchor = new URL(effect.previewUrl).hash.replace(/^#/, "");
    assert(anchor.length > 0, `${asset.sourceId}: catalog previewUrl 应有锚点`);
    assert(asset.sourcePath.includes(`#${anchor}`), `${asset.sourceId}: sourcePath 锚点应等于 catalog previewUrl #${anchor}`);
    assert(assetByUid.get(asset.uid) === asset, `${asset.sourceId}: uid 重复`);
  }
  return `${assets.map((asset) => asset.sourceId).join(" / ")}`;
});

// ---- 4. sourcePath 行号指向固定版本 modes 函数体 + 参数 marker -----------

/** 每个模式的关键参数/行为 marker：证明帧条参数来自固定版本 index.html，而不是手写复制。 */
const MODE_PROVENANCE = {
  cannon: ["particleCount: 100", "spread: 70", "origin: { y: 0.6 }"],
  random: ["randomInRange(55, 125)", "randomInRange(50, 70)", "randomInRange(50, 100)"],
  realistic: ["var count = 200", "origin: { y: 0.7 }", "spread: 26", "spread: 60", "spread: 100", "spread: 120", "decay: 0.91", "decay: 0.92", "scalar: 0.8", "scalar: 1.2"],
  fireworks: ["15 * 1000", "setInterval", "250", "particleCount = 50 * (timeLeft / duration)"],
  stars: ["spread: 360", "ticks: 50", "gravity: 0", "decay: 0.94", "particleCount: 40", "shapes: ['star']", "setTimeout(shoot, 200)"],
  snow: ["particleCount: 1", "startVelocity: 0", "colors: ['#ffffff']", "gravity: randomInRange(0.4, 0.6)", "drift: randomInRange(-0.4, 0.4)"],
  continuous: ["15 * 1000", "angle: 60", "angle: 120", "var colors = ['#bb0000', '#ffffff']", "colors: colors"],
  paths: ["shapeFromPath", "pumpkin", "tree", "heart", "scalar: 2", "startVelocity: -35", "origin: { y: -0.1 }"],
  emoji: ["shapeFromText", "🦄", "spread: 360", "gravity: 0", "flat: true", "decay: 0.96"],
  custom: ["getElementById('my-canvas')", "confetti.create", "resize: true", "spread: 70", "origin: { y: 1.2 }"],
};

await run("sourcePath 行号 = 固定版本 modes 函数体，且关键参数 marker 命中", () => {
  const { objectSource, modes } = extractDemoModes(html);
  assert(objectSource.startsWith("{") && objectSource.endsWith("}"), "modes 对象原文提取");
  const htmlLines = html.split("\n");
  assertEqual(assets.length, MODES.length, "MODES 与 assets 数量");
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    const mode = MODES[i];
    assertEqual(asset.sourceId, mode.sourceId, `第 ${i} 条顺序`);
    const match = /\(modes\.([A-Za-z]+) L(\d+)-(\d+)\)$/.exec(asset.sourcePath);
    assert(match, `${asset.sourceId}: sourcePath 应形如 "index.html#anchor (modes.key Lx-y)"`);
    const [, modeKey, startText, endText] = match;
    assertEqual(modeKey, mode.modeKey, `${asset.sourceId}: sourcePath 的 modes 键`);
    const lines = modes.get(modeKey);
    assert(lines, `${asset.sourceId}: 固定版本 index.html 缺 modes.${modeKey}`);
    assertEqual(Number(startText), lines.startLine, `${asset.sourceId}: sourcePath 起始行号`);
    assertEqual(Number(endText), lines.endLine, `${asset.sourceId}: sourcePath 结束行号`);
    const body = htmlLines.slice(lines.startLine - 1, lines.endLine).join("\n");
    assert(body.includes(`${modeKey}: function`), `${asset.sourceId}: L${lines.startLine} 应包含 "${modeKey}: function"`);
    assert(/}\s*,?\s*$/.test(body.trimEnd()), `${asset.sourceId}: L${lines.endLine} 应是函数体结束行（末尾 '}' 或 '},'）`);
    for (const marker of MODE_PROVENANCE[modeKey]) {
      assert(body.includes(marker), `${asset.sourceId}: 函数体缺少参数 marker ${JSON.stringify(marker)}`);
    }
  }
  return `10 个模式函数体行号 + ${Object.values(MODE_PROVENANCE).reduce((sum, list) => sum + list.length, 0)} 个参数 marker 全部命中`;
});

// ---- 5. PNG 帧条尺寸 / 编码 / 帧哈希 -------------------------------------

const decoded = new Map(); // sourceId -> { info, frames }

await run("PNG 尺寸 = frames×width、文件字节与 index 一致、无时间戳/文本块", () => {
  for (const asset of assets) {
    assertEqual(asset.width, WIDTH, `${asset.sourceId}: width`);
    assertEqual(asset.height, HEIGHT, `${asset.sourceId}: height`);
    assertEqual(asset.fps, FPS, `${asset.sourceId}: fps`);
    assert(Number.isInteger(asset.frames) && asset.frames >= 1 && asset.frames <= MAX_FRAMES, `${asset.sourceId}: frames=${asset.frames} 超出 1..${MAX_FRAMES}`);
    assertEqual(asset.duration, asset.frames / FPS, `${asset.sourceId}: duration 应为 frames/fps`);
    assert(asset.loop === true, `${asset.sourceId}: loop 应为 true（代表循环段）`);
    assertEqual(asset.file, `${MEDIA_DIR}/${asset.sourceId}.png`, `${asset.sourceId}: file 路径`);
    const file = join(ROOT, asset.file);
    assert(existsSync(file), `${asset.sourceId}: 缺少 ${asset.file}`);
    const buffer = readFileSync(file);
    assertEqual(buffer.length, asset.bytes, `${asset.sourceId}: 磁盘字节数`);
    assert(buffer.length > 0, `${asset.sourceId}: PNG 为空`);
    const chunks = pngChunks(buffer);
    assertDeepEqual(
      chunks.map((chunk) => chunk.type),
      chunks.filter((chunk) => ["IHDR", "PLTE", "tRNS", "IDAT", "IEND"].includes(chunk.type)).map((chunk) => chunk.type),
      `${asset.sourceId}: PNG 含非预期块（tIME/tEXt 等会破坏可重复性）`
    );
    const info = decodePng(buffer);
    assertEqual(info.width, asset.frames * asset.width, `${asset.sourceId}: 帧条宽 = frames*width`);
    assertEqual(info.height, asset.height, `${asset.sourceId}: 帧条高`);
    assert(asset.colorType === info.colorType, `${asset.sourceId}: colorType=${asset.colorType} 与 PNG 实际 ${info.colorType} 不一致`);
    assert(asset.colorType === 3 || asset.colorType === 6, `${asset.sourceId}: colorType=${asset.colorType} 应为索引或 RGBA`);
    const frames = extractStripFrames(info.rgba, asset.width, asset.height, asset.frames);
    assertEqual(frames.length, asset.frames, `${asset.sourceId}: 解码帧数`);
    decoded.set(asset.sourceId, { info, frames });
  }
  return `${assets.length} 条 PNG 尺寸/字节/块类型全部核对`;
});

await run("逐帧解码重算 frameHashes 与 index 一致（16 位 sha256）", () => {
  for (const asset of assets) {
    const { frames } = decoded.get(asset.sourceId);
    for (const frame of frames) assertEqual(frame.length, MAX_FRAME_BYTES, `${asset.sourceId}: 帧字节数`);
    assertEqual(asset.frameHashes.length, asset.frames, `${asset.sourceId}: frameHashes 数量`);
    for (const hash of asset.frameHashes) assert(/^[0-9a-f]{16}$/.test(hash), `${asset.sourceId}: frameHash 格式 ${hash}`);
    const recomputed = hashRgbaFrames(frames);
    assertDeepEqual(recomputed, asset.frameHashes, `${asset.sourceId}: 磁盘 PNG 解码出的帧哈希`);
    // 再验一次 strip→frames 的切分本身：帧哈希应等于该帧独立 sha16
    for (let i = 0; i < frames.length; i++) assertEqual(sha16(frames[i]), asset.frameHashes[i], `${asset.sourceId}: 第 ${i} 帧哈希`);
  }
  return `${assets.reduce((sum, asset) => sum + asset.frames, 0)} 帧重算一致`;
});

// ---- 6. 真实动画：非空帧 + 帧间差异 + 透明背景 ---------------------------

await run("10 条都是真实动画：≥2 帧非空且不同、首/中/末帧非空、相邻帧均不同", () => {
  const metrics = {};
  for (const asset of assets) {
    const { frames } = decoded.get(asset.sourceId);
    const stats = frames.map(frameStats);
    const visibleFrames = stats.filter((stat) => stat.visible > 0).length;
    const hashes = asset.frameHashes;
    const distinct = new Set(hashes).size;
    const adjacentDiff = hashes.slice(1).filter((hash, i) => hash !== hashes[i]).length;
    const picks = { first: 0, mid: (frames.length / 2) | 0, last: frames.length - 1 };
    const pickStats = Object.fromEntries(Object.entries(picks).map(([label, index]) => [label, stats[index]]));
    assert(visibleFrames >= 2, `${asset.sourceId}: 只有 ${visibleFrames}/${frames.length} 帧非空`);
    assert(distinct >= 2, `${asset.sourceId}: 只有 ${distinct} 种不同帧`);
    assert(adjacentDiff === frames.length - 1, `${asset.sourceId}: ${frames.length - 1 - adjacentDiff} 对相邻帧完全相同（应为连续动画）`);
    for (const [label, stat] of Object.entries(pickStats)) {
      assert(stat.visible > 0, `${asset.sourceId}: ${label} 帧为空（alpha>0 像素 0/${stat.pixels}）`);
    }
    // 真实渲染必须保留透明背景（不能是整块不透明黑/白图）
    const alphaValues = new Set();
    for (let i = 3; i < frames[0].length; i += 4 * 97) alphaValues.add(frames[0][i]);
    const transparent = frames.some((frame) => {
      for (let i = 3; i < frame.length; i += 4) if (frame[i] === 0) return true;
      return false;
    });
    assert(transparent, `${asset.sourceId}: 帧内没有全透明像素（应保留 canvas 透明背景）`);
    metrics[asset.sourceId] = {
      frames: frames.length,
      visibleFrames,
      distinct,
      adjacentDiff,
      minVisiblePx: Math.min(...stats.map((stat) => stat.visible)),
      maxVisiblePx: Math.max(...stats.map((stat) => stat.visible)),
      firstVisiblePx: pickStats.first.visible,
      midVisiblePx: pickStats.mid.visible,
      lastVisiblePx: pickStats.last.visible,
    };
  }
  evidence.frameMetrics = metrics;
  return assets
    .map((asset) => {
      const metric = metrics[asset.sourceId];
      return `${asset.sourceId} ${metric.frames}f/${metric.visibleFrames}非空/差异 ${metric.adjacentDiff}`;
    })
    .join(" · ");
});

// ---- 7. 字节预算 ----------------------------------------------------------

await run("全部帧条合计 ≤ 2.5 MiB，逐文件字节与 index 一致", () => {
  let total = 0;
  let max = { sourceId: null, bytes: 0 };
  for (const asset of assets) {
    total += asset.bytes;
    if (asset.bytes > max.bytes) max = { sourceId: asset.sourceId, bytes: asset.bytes };
  }
  const diskTotal = assets.reduce((sum, asset) => sum + statSync(join(ROOT, asset.file)).size, 0);
  assertEqual(diskTotal, total, "磁盘文件总字节与 index.bytes 之和");
  assert(total <= BUDGET_BYTES, `合计 ${total} 字节超过预算 ${BUDGET_BYTES}（2.5 MiB）`);
  evidence.totalBytes = total;
  evidence.budgetBytes = BUDGET_BYTES;
  evidence.largestAsset = max;
  return `${(total / 1024).toFixed(1)} KiB / ${(BUDGET_BYTES / 1024).toFixed(0)} KiB（最大 ${max.sourceId} ${(max.bytes / 1024).toFixed(1)} KiB）`;
});

// ---- 8. 烘焙可重复：--check ----------------------------------------------

function runBakeCheck({ checkoutDir, timeoutMs = 240000 } = {}) {
  return new Promise((resolvePromise) => {
    const args = [join(ROOT, BAKER_REL), "--check"];
    if (checkoutDir) args.push("--checkout", checkoutDir);
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString("utf8")));
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      resolvePromise({ code: null, timedOut: true, stdout, stderr });
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code, timedOut: false, stdout, stderr });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ code: null, timedOut: false, stdout, stderr: stderr + String(error) });
    });
  });
}

await run("烘焙可重复：bake-canvas-confetti --check 逐字节一致（exit 0）", async () => {
  const checkoutDir = checkoutArg || process.env[CHECKOUT_ENV] || checkout.dir;
  const started = performance.now();
  const result = await runBakeCheck({ checkoutDir });
  const tail = (result.stdout + result.stderr).trim().split(/\r?\n/).slice(-3).join("\n");
  assert(!result.timedOut, `--check 超时（>240s）：\n${tail}`);
  assertEqual(result.code, 0, `--check 退出码（输出尾部：\n${tail}）`);
  assert(result.stdout.includes("check ok"), `--check 输出应包含 "check ok"，实际尾部：\n${tail}`);
  assert(result.stdout.includes(`${assets.length} 个 PNG`), `--check 应核对 ${assets.length} 个 PNG（输出尾部：\n${tail}）`);
  const chromeLine = (result.stdout.match(/\[bake-canvas-confetti\] headless Chrome .*/) || [])[0] || "";
  assert(chromeLine.length > 0, `--check 应打印实际使用的 headless Chrome（输出尾部：\n${tail}）`);
  evidence.bakeCheck = {
    command: `${BAKER_CMD} --check --checkout "<checkout>"`,
    chrome: chromeLine,
    ms: Math.round(performance.now() - started),
    outputTail: tail,
  };
  return `exit 0 · ${((performance.now() - started) / 1000).toFixed(1)}s · ${chromeLine.replace(/^\[bake-canvas-confetti\] /, "")}`;
});

// ---- 汇总与证据 -----------------------------------------------------------

evidence.summary = {
  commit: checkout.commit,
  project: PROJECT_ID,
  assets: assets.map((asset) => ({
    uid: asset.uid,
    frames: asset.frames,
    fps: asset.fps,
    duration: asset.duration,
    bytes: asset.bytes,
    colorType: asset.colorType,
    sourcePath: asset.sourcePath,
    firstHash: asset.frameHashes[0],
    lastHash: asset.frameHashes[asset.frameHashes.length - 1],
  })),
  totalBytes: index.assets.reduce((sum, asset) => sum + asset.bytes, 0),
  budgetBytes: BUDGET_BYTES,
  failed,
};
writeFileSync(join(EVIDENCE_DIR, "canvas-confetti-test-evidence.json"), JSON.stringify(evidence, null, 1) + "\n");
writeFileSync(
  join(EVIDENCE_DIR, "canvas-confetti-test.log"),
  results.map((result) => `${result.ok ? "PASS" : "FAIL"}\t${result.name}\t${result.ok ? result.detail || "" : result.error}\t${result.ms}ms`).join("\n") + "\n"
);

console.log(`\n[confetti.test] ${results.length - failed}/${results.length} 项通过`);
console.log(`[confetti.test] 证据：work/tmp/canvas-confetti/canvas-confetti-test-evidence.json + canvas-confetti-test.log`);
if (failed) {
  console.error(`[confetti.test] 失败 ${failed} 项`);
  process.exit(1);
}
console.log("[confetti.test] OK");