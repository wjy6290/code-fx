#!/usr/bin/env node
// 正式构建回归：新增自研离线条目（真实两帧 PNG 图集）必须能构建并在浏览器换帧；
// 保留 PNG 签名/IHDR/IEND、删除 IDAT 的坏图集必须在构建期被拒绝；内嵌 PNG 损坏同样被拒绝。
//
//   node gallery/test/offline-media.test.mjs            # 跑完整正反例（需要本机 Chrome）
//   node gallery/test/offline-media.test.mjs --keep     # 保留临时构建目录便于排查
//
// 做法：在 work/tmp/offline-media-test/root 组装一个隔离仓库副本（复制可变输入 + junction 复用
// node_modules/参考检出/沙箱），用真实 `node gallery/build.mjs` 构建，再用 headless Chrome 打开生成的
// 单文件画廊，核对 Image 解码尺寸与离线播放器 frameIndex 0→1。
// 不改动工作区里的画廊产物；失败时保留临时目录并打印路径。

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, cpSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUN_DIR = join(ROOT, "work", "tmp", "offline-media-test");
const TMP = join(RUN_DIR, "root");
const KEEP = process.argv.includes("--keep");
const PROBE_UID = "code-fx:canvas2d:offline-media-probe";
const PROBE_SOURCE = "style/canvas2d/effects/offline-media-probe.js";
const PROBE_MEDIA = "gallery/fixtures/offline-media/two-frame.png";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  join(process.env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const chrome = CHROME_CANDIDATES.find((file) => existsSync(file));

let checks = 0;
function ok(message) {
  checks++;
  console.log("ok " + message);
}
function fail(message) {
  console.error("FAIL " + message);
  process.exit(1);
}
function assert(condition, message) {
  if (!condition) fail(message);
}
function run(command, args, options = {}) {
  return spawnSync(command, args, { cwd: TMP, encoding: "utf8", timeout: 180000, windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...options });
}

function link(target, path, type = "junction") {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) symlinkSync(target, path, type);
}
function copy(rel) {
  const from = join(ROOT, rel);
  if (!existsSync(from)) fail(`缺少构建输入 ${rel}`);
  cpSync(from, join(TMP, rel), { recursive: true });
}

/** 组装隔离仓库：只复制可变输入，依赖目录用 junction 复用。 */
function prepareTree() {
  rmSync(RUN_DIR, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  const skip = new Set(["node_modules", "index.html", "manifest.json", ".gen", "media"]);
  cpSync(join(ROOT, "gallery"), join(TMP, "gallery"), {
    recursive: true,
    filter: (src) => {
      const rel = src.slice(join(ROOT, "gallery").length).replace(/^[/\\]/, "").split(/[/\\]/)[0];
      return !skip.has(rel);
    },
  });
  for (const rel of ["catalog", "style", "fx", "runtime", "tools", "work/oblique", "LICENSE", "NOTICE.md"]) copy(rel);
  link(join(ROOT, "gallery", "media"), join(TMP, "gallery", "media"));
  link(join(ROOT, "gallery", "node_modules"), join(TMP, "gallery", "node_modules"));
  link(join(ROOT, "work", "pixelfx-sandbox"), join(TMP, "work", "pixelfx-sandbox"));
  link(join(ROOT, "work", "reference"), join(TMP, "work", "reference"));
  link(join(ROOT, "references", "pixelfx"), join(TMP, "references", "pixelfx"));
}

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const output = Buffer.alloc(body.length + 8);
  output.writeUInt32BE(data.length);
  body.copy(output, 4);
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  output.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return output;
}

/** 生成真实两帧 PNG：横向帧条，帧宽 80、帧高 48、共 2 帧。 */
function makeTwoFramePng() {
  const frameWidth = 80;
  const frameHeight = 48;
  const frames = 2;
  const width = frameWidth * frames;
  const height = frameHeight;
  const pixels = Buffer.alloc(width * height * 4);
  for (let frame = 0; frame < frames; frame++) {
    for (let y = 0; y < frameHeight; y++) {
      for (let x = 0; x < frameWidth; x++) {
        const offset = (y * width + frame * frameWidth + x) * 4;
        pixels[offset] = frame === 0 ? 240 : 30;
        pixels[offset + 1] = frame === 0 ? 40 : 220;
        pixels[offset + 2] = 40;
        pixels[offset + 3] = 255;
      }
    }
  }
  const rows = [];
  for (let y = 0; y < height; y++) rows.push(Buffer.from([0]), pixels.subarray(y * width * 4, (y + 1) * width * 4));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return { png, frameWidth, frameHeight, frames, fps: 2, duration: frames / 2 };
}

/** 保留 PNG 签名/IHDR/其他 chunk、移除全部 IDAT：文件头仍然有效但 Chrome 无法解码。 */
function headerOnlyPng(png) {
  const parts = [png.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    if (type !== "IDAT") parts.push(png.subarray(offset, offset + 12 + length));
    offset += 12 + length;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

/** 在 IHDR 后插入一个 CRC 正确但未知的 PNG 关键块（Chrome 会拒绝解码）。 */
function unknownCriticalPng(png) {
  return Buffer.concat([png.subarray(0, 33), pngChunk("ZZZZ", Buffer.from([40])), png.subarray(33)]);
}

function prepareFixture() {
  const png = makeTwoFramePng();
  mkdirSync(join(TMP, "gallery", "fixtures", "offline-media"), { recursive: true });
  writeFileSync(join(TMP, PROBE_MEDIA), png.png);
  writeFileSync(join(TMP, PROBE_SOURCE), 'export const dots = [[12, 20], [46, 20]];\n');

  const catalogPath = join(TMP, "catalog", "references.json");
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const project = catalog.projects.find((entry) => entry.id === "code-fx");
  assert(project, "catalog 缺少 code-fx 项目");
  project.effects.push({
    id: "canvas2d:offline-media-probe",
    name: "Offline media probe",
    style: "cartoon",
    category: "other",
    sourcePath: PROBE_SOURCE,
    recommendedUse: "offline-preview",
  });
  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n");

  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  writeFileSync(
    join(TMP, "gallery", "sources", "media-code-fx.json"),
    JSON.stringify(
      {
        projectId: "code-fx",
        project: {
          repo: project.repo,
          commit: project.commit,
          license: "MIT",
          licenseText: readFileSync(join(TMP, "LICENSE"), "utf8"),
        },
        generator: "gallery/test/offline-media.test.mjs",
        assets: [
          {
            uid: PROBE_UID,
            sourceId: "canvas2d:offline-media-probe",
            file: PROBE_MEDIA,
            width: png.frameWidth,
            height: png.frameHeight,
            frames: png.frames,
            fps: png.fps,
            duration: png.duration,
            bytes: png.png.length,
            sourcePath: PROBE_SOURCE,
            sourceSha256: sha(readFileSync(join(TMP, PROBE_SOURCE))),
            frameHashes: [sha(png.png.subarray(0, 10)), sha(png.png.subarray(10))],
          },
        ],
      },
      null,
      2
    ) + "\n"
  );
  return png;
}

function build() {
  const result = run(process.execPath, [join(TMP, "gallery", "build.mjs")]);
  return result;
}

/** 注入真实浏览器探针：Image 解码尺寸 + 详情播放器 frameIndex 0→1。 */
function browserProbe() {
  const uid = PROBE_UID;
  const html = readFileSync(join(TMP, "gallery", "index.html"), "utf8");
  const injected = `<pre id="offline-media-probe">pending</pre>
<script>
(async () => {
  const out = document.getElementById("offline-media-probe");
  const result = { uid: ${JSON.stringify(uid)} };
  try {
    const boot = window.__GALLERY__;
    const url = boot.runtime.offline[result.uid].src;
    result.url = url;
    await new Promise((res) => {
      const img = new Image();
      img.onload = () => { result.decode = [img.naturalWidth, img.naturalHeight]; res(); };
      img.onerror = () => { result.decode = "error"; res(); };
      img.src = url;
    });
    boot.api.openDetail(result.uid);
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const state = boot.api.detailState();
      if (state && state.ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const detail = boot.state.detail;
    const detailState = boot.api.detailState();
    result.ready = !!(detailState && detailState.ready);
    result.status = (document.querySelector("#detailStatus") || {}).textContent || "";
    if (detail && detail.player) {
      detail.player.render(0.1);
      result.frameA = detail.player.frameIndex;
      detail.player.render(0.6);
      result.frameB = detail.player.frameIndex;
    }
  } catch (error) {
    result.error = String(error && error.stack ? error.stack : error);
  }
  out.textContent = JSON.stringify(result);
})();
</script>`;
  const artifact = join(TMP, "gallery", "offline-media-probe.html");
  writeFileSync(artifact, html.replace("</body>", injected + "\n</body>"));
  const profile = join(RUN_DIR, "chrome-profile");
  const result = run(
    chrome,
    [
      "--headless=new",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-gpu",
      "--user-data-dir=" + profile,
      "--dump-dom",
      "--virtual-time-budget=6000",
      pathToFileURL(artifact).href,
    ],
    { cwd: RUN_DIR, timeout: 90000 }
  );
  const raw = result.stdout && result.stdout.match(/<pre id="offline-media-probe">([\s\S]*?)<\/pre>/);
  assert(raw, "Chrome 未输出离线媒体探针结果（exit " + result.status + "）：" + String(result.stderr || "").split("\n").slice(-4).join(" | "));
  return JSON.parse(raw[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
}

(async () => {
  if (!chrome) {
    console.error("[offline-media] Chrome/Chromium not found; set CHROME_PATH and rerun");
    process.exit(2);
  }
  let success = false;
  try {
    prepareTree();
    const png = prepareFixture();
    const valid = build();
    assert(valid.status === 0, "真实两帧图集构建失败（exit " + valid.status + "）：" + String(valid.stdout || "").split("\n").slice(-6).join(" | "));
    const manifest = JSON.parse(readFileSync(join(TMP, "gallery", "manifest.json"), "utf8"));
    const entry = manifest.effects.find((item) => item.uid === PROBE_UID);
    assert(entry, "构建清单缺少离线探针条目 " + PROBE_UID);
    assert(entry.preview === "offline", "探针条目应为 offline，实际 " + entry.preview);
    assert(entry.media && entry.media.src === "fixtures/offline-media/two-frame.png", "探针清单媒体 src 不一致: " + JSON.stringify(entry.media));
    assert(entry.media.width === png.frameWidth && entry.media.height === png.frameHeight, "探针帧尺寸不一致");
    assert(entry.media.frames === png.frames && entry.media.fps === png.fps, "探针帧数/帧率不一致");
    const coverage = JSON.parse(readFileSync(join(TMP, "gallery", "coverage", "animation-coverage.json"), "utf8"));
    const record = coverage.records.find((item) => item.uid === PROBE_UID);
    assert(record && record.finalMode === "offline" && record.disposition === "new-offline", "覆盖账本未记录离线新增条目");
    ok(`真实两帧图集构建：1,755 条（offline ${png.frames} 帧 @${png.frameWidth}×${png.frameHeight}）`);

    const browser = browserProbe();
    assert(!browser.error, "浏览器探针报错：" + browser.error);
    assert(Array.isArray(browser.decode) && browser.decode[0] === png.frameWidth * png.frames && browser.decode[1] === png.frameHeight, "浏览器 Image 解码尺寸不符: " + JSON.stringify(browser.decode));
    assert(browser.ready === true, "详情离线播放器未 ready: " + JSON.stringify(browser));
    assert(browser.frameA === 0 && browser.frameB === 1, "浏览器未真实换帧: " + JSON.stringify(browser));
    ok(`浏览器真实换帧：Image ${browser.decode.join("×")} · frameIndex ${browser.frameA}→${browser.frameB} · ${browser.status}`);

    // 反例 1：外置图集保留签名/IHDR/IEND、移除 IDAT。
    writeFileSync(join(TMP, PROBE_MEDIA), headerOnlyPng(png.png));
    const badExternal = build();
    assert(badExternal.status !== 0, "只有文件头的坏图集竟然构建成功（exit 0）");
    const externalOutput = String(badExternal.stdout || "") + String(badExternal.stderr || "");
    assert(/离线媒体解码校验失败/.test(externalOutput) && /缺少 IDAT/.test(externalOutput), "坏图集构建失败信息不明确：" + externalOutput.slice(-500));
    ok("文件头坏图集构建被拦截：缺少 IDAT 图像数据");

    // 反例 2：IHDR 后插入 CRC 正确但未知的关键块：PNG 头/尺寸/图像数据都正常，Chrome 详情实际解码失败。
    writeFileSync(join(TMP, PROBE_MEDIA), png.png);
    const indexBefore = readFileSync(join(TMP, "gallery", "index.html"));
    const manifestBefore = readFileSync(join(TMP, "gallery", "manifest.json"));
    writeFileSync(join(TMP, PROBE_MEDIA), unknownCriticalPng(png.png));
    const badCritical = build();
    assert(badCritical.status !== 0, "未知 PNG 关键块图集竟然构建成功（exit 0）");
    const criticalOutput = String(badCritical.stdout || "") + String(badCritical.stderr || "");
    assert(/未知 PNG 关键块/.test(criticalOutput), "未知关键块构建失败信息不明确：" + criticalOutput.slice(-500));
    assert(readFileSync(join(TMP, "gallery", "index.html")).equals(indexBefore), "坏图集失败前不应写 gallery/index.html");
    assert(readFileSync(join(TMP, "gallery", "manifest.json")).equals(manifestBefore), "坏图集失败前不应写 gallery/manifest.json");
    ok("未知 PNG 关键块构建被拦截，且失败发生在生成画廊产物之前");

    // 反例 3：内嵌 PNG（原 8 条 Codex 预览之一）保持文件长度/索引一致，但把 IDAT 图像数据清零：
// 文件头像正常、大小也匹配，只有真正解压才发现不可解码（Chrome 同样会解码失败）。
    writeFileSync(join(TMP, PROBE_MEDIA), png.png);
    const previewFile = join(TMP, "gallery", "previews", "pixel-vfx-codex", "fireball.png");
    const previewPng = readFileSync(previewFile);
    const corruptedParts = [previewPng.subarray(0, 8)];
    {
      let offset = 8;
      while (offset + 12 <= previewPng.length) {
        const length = previewPng.readUInt32BE(offset);
        const type = previewPng.toString("latin1", offset + 4, offset + 8);
        const data = previewPng.subarray(offset + 8, offset + 8 + length);
        corruptedParts.push(type === "IDAT" ? pngChunk("IDAT", Buffer.alloc(length)) : previewPng.subarray(offset, offset + 12 + length));
        offset += 12 + length;
        if (type === "IEND") break;
      }
    }
    const corruptedPreview = Buffer.concat(corruptedParts);
    assert(corruptedPreview.length === previewPng.length, "内嵌坏 PNG 应保持文件长度以绕过旧的尺寸检查");
    writeFileSync(previewFile, corruptedPreview);
    const badEmbedded = build();
    assert(badEmbedded.status !== 0, "内嵌坏 PNG 竟然构建成功（exit 0）");
    const embeddedOutput = String(badEmbedded.stdout || "") + String(badEmbedded.stderr || "");
    assert(/离线媒体解码校验失败/.test(embeddedOutput) && /内嵌帧/.test(embeddedOutput), "内嵌坏 PNG 构建失败信息不明确：" + embeddedOutput.slice(-500));
    ok("内嵌坏 PNG 构建被拦截：数据损坏的内嵌帧无法解码");
    success = true;
  } finally {
    if (success && !KEEP) {
      rmSync(RUN_DIR, { recursive: true, force: true });
    } else {
      console.error("[offline-media] 临时构建目录保留：" + RUN_DIR);
    }
  }
  console.log(`[offline-media] ok ${checks} checks · 0 failures`);
})().catch((error) => {
  console.error("FAIL " + (error && error.stack ? error.stack : error));
  process.exit(1);
});