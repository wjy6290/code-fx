#!/usr/bin/env node
// Pixelbolt / SpriteFX / BeanFX 离线动画媒体（横向 PNG 帧条 + gallery/sources/media-*.json）自检。
//
//   node gallery/test/media-sources.test.mjs
//   node gallery/test/media-sources.test.mjs --checkout "<refs-parent>"
//   MEDIA_CHECKOUT="D:\\shared\\code-fx\\work\\reference" node gallery/test/media-sources.test.mjs
//   node gallery/test/media-sources.test.mjs --no-rebake        # 跳过 --check 重烘焙（仅结构校验）
//
// 覆盖：
//   1. 三个 media index 的契约字段：projectId / project（repo、完整 SHA、MIT 全文、署名）/ generator /
//      generation（fps=12、maxFrames、maxWidth、Pillow）/ coverage；Pixelbolt 27 条 fx 与 BeanFX 2 条 canvas
//      demo 另带 nativeGenerator + generation.native（原生烘焙说明）；JSON 里没有时间戳类易漂移字段；
//   2. 与 catalog/references.json 的映射一致性：每个 asset 的 uid/sourceId/name/loop/sourcePath 对应固定版本
//      条目；coverage 把每条 catalog 特效都归入 assets / unmatched（现为 0）/ excluded（BeanFX 3 条 eval-*）；
//      Pixelbolt 27 条由 fx-render 原生媒体覆盖（coverage.nativeRendered），SpriteFX 6 条由 Python pipeline 渲染；
//   3. PNG 资产：存在、尺寸 = frames×width × height、字节数与 JSON 一致、8-bit color type 2/3、无 tEXt/tIME、
//      实到字节；逐帧切分后重算 frameHashes（sha256(RGBA) 前 16 位）与 JSON 完全一致；
//   4. 每资产 >=2 帧非空（帧内至少两种不同颜色）且不同帧哈希 >=2；抽样打印前/中/后帧哈希与非空比例；
//   5. 许可：licenseText 与固定检出 LICENSE 全文逐字一致（有 checkout 时），署名/仓库/提交号齐全；
//   6. 固定版本 checkout 的 git HEAD == catalog commit，每个 sourceSha256 与 checkout 里的源 GIF/JSON 一致
//      （spritefx 渲染条目核对 render 命令与画布；Pixelbolt 原生条目核对 fx recipe + CLI 命令；
//      BeanFX 原生条目核对 demo JSON + color/light sheet + docs/beanfx.js 的 SHA）；checkout 不被写入；
//   7. 可重复烘焙：`python gallery/tools/bake-gif-previews.py --check --checkout ...` 退出 0 且与已提交产物
//      逐字节一致（GIF 部分；Pixelbolt/BeanFX 原生部分合并校验）；两个 Node 原生烘焙工具的 --check 由
//      gallery/test/pixelbolt-native.test.mjs / gallery/test/beanfx-native.test.mjs 负责。
//      负例（PNG 字节漂移 / JSON 内容漂移 / 多余文件 / 缺失文件）必须被 --check 拦截；
//   8. 本项目产出的媒体总字节 <= 10 MiB；Pixelbolt 27 条原生帧条新增字节 <= 3 MiB。
//
// 未匹配清单（现为 0）/ 原生帧条清单（Pixelbolt 27、BeanFX 2）/ SpriteFX 6 条渲染结果打印到 stdout，并写入
// work/tmp/media-coverage/（已 gitignore）的 coverage-report.md / media-sources-test.json / media-sources-test.log。
//
// 失败（任一断言不通过 / 烘焙不可复现 / 负例未被拦截）退出码 1；缺少固定版本 checkout 时只做结构校验并
// 明确 SKIP 需要 checkout 的用例（不伪造通过）。

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const PROJECTS = ["pixelbolt", "spritefx", "beanfx"];
const GENERATOR = "gallery/tools/bake-gif-previews.py";
const BAKER = join(ROOT, GENERATOR);
const CATALOG_PATH = join(ROOT, "catalog", "references.json");
const SOURCES_DIR = join(ROOT, "gallery", "sources");
const MEDIA_DIR = join(ROOT, "gallery", "media");
const EVIDENCE_DIR = join(ROOT, "work", "tmp", "media-coverage");
const TMP_OUT = join(EVIDENCE_DIR, "tmp-check");
const MEDIA_BUDGET_BYTES = 10 * 1024 * 1024;
const PIXELBOLT_NATIVE_BUDGET_BYTES = 3 * 1024 * 1024;
const PYTHON = process.env.PYTHON || "python";
// 原生烘焙（不走 Pillow GIF 路径）的两个来源：Pixelbolt fx recipe（自带 Node CLI）与 BeanFX canvas demo（headless Chrome）。
const NATIVE_GENERATORS = {
  pixelbolt: "gallery/tools/bake-pixelbolt-native.mjs",
  beanfx: "gallery/tools/bake-beanfx-native.mjs",
};
const NATIVE_SOURCE_KINDS = { pixelbolt: "fx-render", beanfx: "canvas2d-render" };
const NATIVE_MAX_FRAMES = { pixelbolt: 60, beanfx: 48 };
const NATIVE_SAMPLE_UIDS = {
  pixelbolt: ["water", "frost-nova"],
  beanfx: ["meteor_rite", "sigil_thunder_strike"],
};
// 每项目的固定参数契约（与 bake-gif-previews.py 一致；原生资产有单独的帧上限）
const PROJECT_SPEC = {
  pixelbolt: { maxFrames: 40, maxWidth: 160 },
  spritefx: { maxFrames: 40, maxWidth: 160 },
  beanfx: { maxFrames: 48, maxWidth: 240 },
};
const FPS = 12;
// 抽样打印前/中/后帧：覆盖循环小图、长动画压缩采样、横向缩放、start/loop/end、JSON 渲染、RGB 大图、
// Pixelbolt 原生 fx（recipe 首个动画、非 12 fps）与 BeanFX 原生 canvas demo（12 fps 压缩预览）。
const SAMPLE_UIDS = [
  "pixelbolt:aquarium",
  "pixelbolt:campfire",
  "pixelbolt:hut-fire",
  "pixelbolt:water",
  "pixelbolt:frost-nova",
  "spritefx:black_hole",
  "spritefx:staff_charge",
  "beanfx:caster-staff-heavenly-tribulation",
  "beanfx:meteor_rite",
  "beanfx:sigil_thunder_strike",
];

/** catalog 条目是否由原生工具（Pixelbolt Node CLI / BeanFX headless Chrome）烘焙。 */
function nativeEffect(effect, projectId) {
  const sourcePath = typeof effect.sourcePath === "string" ? effect.sourcePath : "";
  if (projectId === "pixelbolt") return effect.kind === "fx" && sourcePath.endsWith(".fx.json");
  if (projectId === "beanfx") return sourcePath.startsWith("docs/demo/") && sourcePath.endsWith(".json");
  return false;
}

/** 非 GIF 来源（原生渲染）的 sourceKind。 */
function expectedSourceKind(effect, projectId) {
  if (nativeEffect(effect, projectId)) return NATIVE_SOURCE_KINDS[projectId];
  if (projectId === "spritefx" && !effect.previewUrl) return "json-render";
  return "gif";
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

const evidence = {
  generator: "gallery/test/media-sources.test.mjs",
  root: ROOT,
  checkout: null,
  rebake: null,
  results: [],
  summary: {},
  coverage: {},
  samples: {},
  negativeChecks: [],
};
const logLines = [];
const log = (line) => {
  console.log(line);
  logLines.push(line);
};
let failed = 0;
async function run(name, fn) {
  const started = performance.now();
  try {
    const detail = await fn();
    const ms = Math.round(performance.now() - started);
    evidence.results.push({ name, ok: true, detail: detail || null, ms });
    log(`PASS ${name}${detail ? `  — ${detail}` : ""}`);
  } catch (err) {
    failed++;
    const message = String((err && err.message) || err);
    const ms = Math.round(performance.now() - started);
    evidence.results.push({ name, ok: false, error: message, ms });
    log(`FAIL ${name}\n     ${message.split("\n").join("\n     ")}`);
  }
}

const sha16 = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const readText = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const formatBytes = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`);

function cliValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const NO_REBAKE = process.argv.includes("--no-rebake");

// ---- 轻量 PNG 解码（仅支持本烘焙脚本产物：8-bit、非隔行、color type 2/3；filter 0..4 全支持） ----

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(file) {
  const buf = readFileSync(file);
  assert(buf.length > 33, `${file}: 文件太小`);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < signature.length; i++) assert(buf[i] === signature[i], `${file}: PNG 签名错误`);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let bitDepth = -1;
  let interlace = -1;
  let palette = null;
  const idat = [];
  const chunkTypes = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    chunkTypes.push(type);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "PLTE") {
      palette = Buffer.from(data);
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }
  assert(bitDepth === 8, `${file}: bitDepth=${bitDepth}，期望 8`);
  assert(interlace === 0, `${file}: 不应隔行`);
  const channels = colorType === 3 ? 1 : colorType === 2 ? 3 : 0;
  assert(channels > 0, `${file}: 不支持的 colorType=${colorType}`);
  if (colorType === 3) {
    assert(palette && palette.length >= 3 && palette.length <= 768, `${file}: 索引 PNG 的 PLTE 异常`);
  } else {
    assert(palette === null, `${file}: 真彩色 PNG 不应带 PLTE`);
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  assert(raw.length === (stride + 1) * height, `${file}: IDAT 解压长度 ${raw.length} != ${(stride + 1) * height}`);
  const pixels = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row];
    const line = pixels.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const value = raw[row + 1 + x];
      const left = x >= channels ? line[x - channels] : 0;
      const up = y > 0 ? prev[x] : 0;
      const upLeft = y > 0 && x >= channels ? prev[x - channels] : 0;
      let out;
      switch (filter) {
        case 0: out = value; break;
        case 1: out = value + left; break;
        case 2: out = value + up; break;
        case 3: out = value + ((left + up) >> 1); break;
        case 4: out = value + paeth(left, up, upLeft); break;
        default: throw new AssertionError(`${file}: 第 ${y} 行未知 filter=${filter}`);
      }
      line[x] = out & 255;
    }
    pixels.set(line, y * stride);
    prev = Buffer.from(line);
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += channels) {
    const d = i * 4;
    if (colorType === 3) {
      const slot = pixels[p];
      assert(slot * 3 + 2 < palette.length, `${file}: 调色板索引 ${slot} 越界`);
      rgba[d] = palette[slot * 3];
      rgba[d + 1] = palette[slot * 3 + 1];
      rgba[d + 2] = palette[slot * 3 + 2];
    } else {
      rgba[d] = pixels[p];
      rgba[d + 1] = pixels[p + 1];
      rgba[d + 2] = pixels[p + 2];
    }
    rgba[d + 3] = 255;
  }
  return { width, height, colorType, bitDepth, chunkTypes, palette, rgba };
}

/** 从横向帧条里按矩形切出每一帧（RGBA）。 */
function extractFrames(rgba, width, height, count) {
  const stripWidth = width * count;
  assertEqual(rgba.length, stripWidth * height * 4, "帧条 RGBA 字节数");
  const frameBytes = width * height * 4;
  const frames = [];
  for (let f = 0; f < count; f++) {
    const frame = Buffer.alloc(frameBytes);
    for (let y = 0; y < height; y++) {
      const src = (y * stripWidth + f * width) * 4;
      rgba.copy(frame, y * width * 4, src, src + width * 4);
    }
    frames.push(frame);
  }
  return frames;
}

/** 非空帧：帧内至少两种不同 RGB 颜色（纯色帧视为空白）。 */
function frameIsUniform(frame) {
  const r = frame[0];
  const g = frame[1];
  const b = frame[2];
  for (let i = 4; i < frame.length; i += 4) {
    if (frame[i] !== r || frame[i + 1] !== g || frame[i + 2] !== b) return false;
  }
  return true;
}

/** 相对帧内最常见颜色（背景）不同的像素数；用于抽样帧的可读性证据。 */
function nonBackgroundPixels(frame) {
  const counts = new Map();
  for (let i = 0; i < frame.length; i += 4) {
    const key = (frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let bg = 0;
  let best = -1;
  for (const [key, n] of counts) if (n > best) { best = n; bg = key; }
  let count = 0;
  for (let i = 0; i < frame.length; i += 4) {
    if (((frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2]) !== bg) count++;
  }
  return { count, total: frame.length / 4 };
}

function pixelDiffRatio(a, b) {
  assert(a.length === b.length, "帧字节数不同");
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff++;
  }
  return diff / (a.length / 4);
}

/** 递归收集 JSON key，确认没有生成时间戳类易漂移字段。 */
function collectKeys(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      out.add(key);
      collectKeys(child, out);
    }
  }
  return out;
}

// ---- 定位固定版本 checkout --------------------------------------------------

function findCheckoutParent() {
  const cli = cliValue("--checkout") || process.env.MEDIA_CHECKOUT || "";
  const candidates = [];
  if (cli) candidates.push(resolve(cli));
  candidates.push(join(ROOT, "work", "reference"));
  // worktree 与主检出同级时，共享只读检出通常在主检出的 work/reference（本机任务布局）。
  candidates.push(join(ROOT, "..", "code-fx", "work", "reference"));
  let explicitBroken = null;
  for (const parent of candidates) {
    if (!existsSync(parent)) {
      if (cli && candidates[0] === parent) explicitBroken = parent;
      continue;
    }
    const ok = PROJECTS.every((projectId) => existsSync(join(parent, projectId)));
    if (ok) return parent;
    if (cli && candidates[0] === parent) explicitBroken = parent;
  }
  if (explicitBroken) {
    console.error(
      `[media-sources.test] --checkout/MEDIA_CHECKOUT 指向 ${explicitBroken}，但它下面没有 ${PROJECTS.join("/")} 三个固定版本检出。`
    );
    process.exit(1);
  }
  return null;
}

function gitHead(dir) {
  const result = spawnSync("git", ["-c", `safe.directory=${dir}`, "-C", dir, "rev-parse", "HEAD"], {
    encoding: "utf8",
    timeout: 60000,
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

function runBakeCheck({ project, checkoutParent, outRoot, timeout = 300000 }) {
  const args = [BAKER, "--check", "--checkout", checkoutParent, "--out", outRoot];
  if (project) args.push("--project", project);
  return spawnSync(PYTHON, args, { cwd: ROOT, encoding: "utf8", timeout, maxBuffer: 64 * 1024 * 1024 });
}

// ---- 载入 catalog / media index ---------------------------------------------

const catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
const catalogProjects = new Map(catalog.projects.map((project) => [project.id, project]));
const indexes = new Map();
const indexPathByProject = new Map();

for (const projectId of PROJECTS) {
  const file = join(SOURCES_DIR, `media-${projectId}.json`);
  if (!existsSync(file)) {
    console.error(`[media-sources.test] 缺少 ${relative(ROOT, file)}（先运行 python ${GENERATOR} --checkout <refs-parent>）`);
    process.exit(1);
  }
  indexes.set(projectId, JSON.parse(readFileSync(file, "utf8")));
  indexPathByProject.set(projectId, file);
}

const checkoutParent = findCheckoutParent();
evidence.checkout = checkoutParent;
const decoded = new Map(); // uid -> { asset, projectId, frames, frameHashes }

// ---- 1. media index 契约与 catalog 映射 ------------------------------------

await run("media index 契约字段 / 许可 / generation 参数", () => {
  const notes = [];
  for (const projectId of PROJECTS) {
    const index = indexes.get(projectId);
    const catalogProject = catalogProjects.get(projectId);
    assert(index, `${projectId}: media index 未载入`);
    assertEqual(index.projectId, projectId, `${projectId}: projectId`);
    assert(index.project && typeof index.project === "object", `${projectId}: 缺少 project 对象`);
    assertEqual(index.project.repo, catalogProject.repo, `${projectId}: project.repo 与 catalog 一致`);
    assertEqual(index.project.commit, catalogProject.commit, `${projectId}: project.commit 与 catalog 固定版本一致`);
    assert(/^[0-9a-f]{40}$/.test(index.project.commit), `${projectId}: commit 应为 40 位 SHA`);
    assertEqual(index.project.license, "MIT", `${projectId}: license`);
    assert(typeof index.project.licenseText === "string" && index.project.licenseText.length > 900, `${projectId}: licenseText 过短`);
    assert(index.project.licenseText.includes("MIT License"), `${projectId}: licenseText 缺 MIT License 标题`);
    assert(index.project.licenseText.includes("Permission is hereby granted"), `${projectId}: licenseText 缺授权原文`);
    assert(/Copyright \(c\) \d{4}/.test(index.project.licenseText), `${projectId}: licenseText 缺版权行`);
    assert(typeof index.project.attribution === "string" && index.project.attribution.length > 20, `${projectId}: attribution 缺失`);
    assert(index.project.attribution.includes(catalogProject.repo), `${projectId}: attribution 应含仓库地址`);
    assert(index.project.attribution.includes(GENERATOR), `${projectId}: attribution 应含烘焙脚本名`);
    assert(index.project.attribution.includes("MIT"), `${projectId}: attribution 应说明 MIT 许可`);
    assertEqual(index.generator, GENERATOR, `${projectId}: generator`);
    const gen = index.generation || {};
    assertEqual(gen.fps, FPS, `${projectId}: generation.fps`);
    assertEqual(gen.maxFrames, PROJECT_SPEC[projectId].maxFrames, `${projectId}: generation.maxFrames`);
    assertEqual(gen.maxWidth, PROJECT_SPEC[projectId].maxWidth, `${projectId}: generation.maxWidth`);
    assert(typeof gen.tool === "string" && gen.tool.includes("Pillow"), `${projectId}: generation.tool 应含 Pillow`);
    assert(typeof gen.method === "string" && gen.method.includes("horizontal PNG strip"), `${projectId}: generation.method`);
    assert(typeof gen.frameHash === "string" && gen.frameHash.includes("sha256"), `${projectId}: generation.frameHash 说明`);
    // Pixelbolt 27 条 fx / BeanFX 2 条 canvas demo：原生烘焙说明与 coverage 清单（不在 Pillow GIF 路径里）。
    const coverage = index.coverage || {};
    if (NATIVE_GENERATORS[projectId]) {
      const nativeGenerator = NATIVE_GENERATORS[projectId];
      const expectedNativeIds = catalogProject.effects.filter((effect) => nativeEffect(effect, projectId)).map((effect) => effect.id);
      assertEqual(index.nativeGenerator, nativeGenerator, `${projectId}: nativeGenerator`);
      assert(index.project.attribution.includes(nativeGenerator), `${projectId}: attribution 应含原生烘焙脚本名`);
      assert(gen.native && typeof gen.native === "object", `${projectId}: generation.native 缺失`);
      assertEqual(gen.native.generator, nativeGenerator, `${projectId}: generation.native.generator`);
      assert(typeof (gen.native.commands || gen.native.command) === "string", `${projectId}: generation.native 缺少命令说明`);
      assert(
        /native|fx-render|canvas|Chrome|pixelbolt\.js|toDataURL/i.test(JSON.stringify(gen.native)),
        `${projectId}: generation.native 应说明原生烘焙方式`
      );
      assertDeepEqual(coverage.nativeRendered || [], expectedNativeIds, `${projectId}: coverage.nativeRendered 应与 catalog 原生条目一致`);
    } else {
      assertEqual(index.nativeGenerator, undefined, `${projectId}: 不应有 nativeGenerator`);
    }
    // 不写生成时间戳/路径等易漂移字段
    const keys = collectKeys(index);
    for (const banned of ["generatedAt", "generated", "timestamp", "date", "buildTime", "checkoutPath", "outDir"]) {
      assert(!keys.has(banned), `${projectId}: media index 不应含易漂移字段 ${banned}`);
    }
    assert(Array.isArray(index.assets) && index.assets.length > 0, `${projectId}: assets 为空`);
    notes.push(`${projectId} ${index.assets.length}`);
  }
  return notes.join(" · ");
});

await run("catalog 映射与 coverage 归账（Pixelbolt 76 / SpriteFX 6 条渲染 / BeanFX 5+3 排除）", () => {
  const problems = [];
  const allUids = new Set();
  const isBeanfxGif = (effect) => effect.sourcePath.startsWith("docs/media/") && effect.sourcePath.endsWith(".gif");
  const expected = {
    pixelbolt: {
      // 49 条 showcase GIF + 27 条 examples/*.fx.json 原生渲染 = 76/76，未匹配为 0。
      assets: () => true,
      unmatched: () => false,
      excluded: () => false,
      sourcePath: (effect) =>
        nativeEffect(effect, "pixelbolt")
          ? effect.sourcePath
          : `showcase/${effect.kind === "fluid" ? "fluid" : effect.kind === "powder" ? "powder" : "waves"}/${effect.id}.gif`,
    },
    spritefx: {
      assets: () => true,
      unmatched: () => false,
      excluded: () => false,
      sourcePath: (effect) => (effect.previewUrl ? `docs/gallery/${effect.id}.gif` : effect.sourcePath),
    },
    beanfx: {
      assets: (effect) => isBeanfxGif(effect) || nativeEffect(effect, "beanfx"),
      unmatched: () => false,
      excluded: (effect) => !isBeanfxGif(effect) && !nativeEffect(effect, "beanfx"),
      sourcePath: (effect) => effect.sourcePath,
    },
  };
  for (const projectId of PROJECTS) {
    const index = indexes.get(projectId);
    const catalogProject = catalogProjects.get(projectId);
    const coverage = index.coverage || {};
    assertEqual(coverage.catalogEffects, catalogProject.effects.length, `${projectId}: coverage.catalogEffects`);
    assertEqual(coverage.assets, index.assets.length, `${projectId}: coverage.assets 与 assets 长度一致`);
    const rule = expected[projectId];
    const expectedAssets = catalogProject.effects.filter(rule.assets);
    const expectedUnmatched = catalogProject.effects.filter(rule.unmatched).map((effect) => effect.id);
    const expectedExcluded = catalogProject.effects.filter(rule.excluded).map((effect) => effect.id);
    assertDeepEqual(index.assets.map((asset) => asset.uid), expectedAssets.map((effect) => `${projectId}:${effect.id}`), `${projectId}: asset 顺序与 catalog 映射不一致`);
    assertDeepEqual(coverage.unmatched || [], expectedUnmatched, `${projectId}: coverage.unmatched`);
    assertDeepEqual((coverage.excluded || []).map((item) => item.id), expectedExcluded, `${projectId}: coverage.excluded`);
    assertEqual(
      (coverage.unmatched || []).length + index.assets.length + (coverage.excluded || []).length,
      catalogProject.effects.length,
      `${projectId}: catalog 归账总数`
    );
    if (NATIVE_GENERATORS[projectId]) {
      const expectedNative = catalogProject.effects.filter((effect) => nativeEffect(effect, projectId)).map((effect) => effect.id);
      assertDeepEqual(coverage.nativeRendered || [], expectedNative, `${projectId}: coverage.nativeRendered`);
    }
    for (const asset of index.assets) {
      const effect = catalogProject.effects.find((item) => item.id === asset.sourceId);
      assert(effect, `${projectId}:${asset.sourceId}: catalog 里不存在该条目`);
      assertEqual(asset.uid, `${projectId}:${asset.sourceId}`, `${projectId}:${asset.sourceId}: uid 规则`);
      assertEqual(asset.name, effect.name, `${projectId}:${asset.sourceId}: name 取自 catalog`);
      assertEqual(asset.sourcePath, rule.sourcePath(effect), `${projectId}:${asset.sourceId}: sourcePath`);
      const sourceKind = expectedSourceKind(effect, projectId);
      assertEqual(asset.sourceKind, sourceKind, `${projectId}:${asset.sourceId}: sourceKind`);
      if (projectId === "pixelbolt" && sourceKind === "fx-render") {
        // 原生 fx：loop 来自 recipe 动画（不是 catalog 默认值），命令/动画名/帧数需完整记录。
        assert(typeof asset.loop === "boolean", `pixelbolt:${asset.sourceId}: loop 应为 boolean`);
        assertEqual(asset.loop, asset.render.loop, `pixelbolt:${asset.sourceId}: loop 应等于 render.loop（recipe 动画）`);
        assert(String(asset.render.compileCommand).includes("bin/pixelbolt.js"), `pixelbolt:${asset.sourceId}: 缺少 CLI compile 命令`);
        assert(String(asset.render.renderCommand).includes("bin/pixelbolt.js"), `pixelbolt:${asset.sourceId}: 缺少 CLI render 命令`);
        assert(typeof asset.render.animation === "string" && asset.render.animation.length > 0, `pixelbolt:${asset.sourceId}: 缺少动画名`);
        assertEqual(asset.render.nativeFrames, asset.sourceFrames, `pixelbolt:${asset.sourceId}: nativeFrames`);
        assert(Number(asset.render.sourceFps) > 0, `pixelbolt:${asset.sourceId}: sourceFps`);
      } else if (projectId === "beanfx" && sourceKind === "canvas2d-render") {
        assertEqual(asset.loop, typeof effect.loop === "boolean" ? effect.loop : true, `${projectId}:${asset.sourceId}: loop 取 catalog`);
        assert(String(asset.render.command).includes(NATIVE_GENERATORS.beanfx), `beanfx:${asset.sourceId}: 缺少原生烘焙命令`);
        const paths = (asset.sourceFiles || []).map((file) => file.path);
        for (const required of ["docs/beanfx.js", effect.sourcePath, effect.sourcePath.replace(/\.json$/, "_color.png"), effect.sourcePath.replace(/\.json$/, "_light.png")]) {
          assert(paths.includes(required), `beanfx:${asset.sourceId}: sourceFiles 缺少 ${required}`);
        }
        assertEqual(asset.render.canvas[0], asset.sourceWidth, `beanfx:${asset.sourceId}: render.canvas 宽`);
        assertEqual(asset.render.canvas[1], asset.sourceHeight, `beanfx:${asset.sourceId}: render.canvas 高`);
      } else if (sourceKind === "json-render") {
        assert(asset.render && asset.render.command.includes(`python -m fx render ${effect.sourcePath}`), `spritefx:${asset.sourceId}: render.command`);
      } else {
        const loop = typeof effect.loop === "boolean" ? effect.loop : true;
        assertEqual(asset.loop, loop, `${projectId}:${asset.sourceId}: loop 优先 catalog（无则 true）`);
      }
      assert(!allUids.has(asset.uid), `重复 uid ${asset.uid}`);
      allUids.add(asset.uid);
      assertEqual(asset.file, `gallery/media/${projectId}/${asset.sourceId}.png`, `${projectId}:${asset.sourceId}: file 应为 repo 相对路径`);
    }
    if (projectId === "spritefx") {
      const rendered = coverage.renderedFromJson || [];
      const expectedRendered = catalogProject.effects.filter((effect) => !effect.previewUrl).map((effect) => effect.id);
      assertDeepEqual(rendered, expectedRendered, "spritefx: coverage.renderedFromJson 应为无 gallery GIF 的 6 条");
      assertEqual(rendered.length, 6, "spritefx: 应有 6 条 JSON 渲染条目");
    }
    evidence.coverage[projectId] = {
      catalogEffects: catalogProject.effects.length,
      assets: index.assets.length,
      unmatched: coverage.unmatched || [],
      excluded: (coverage.excluded || []).map((item) => item.id),
      renderedFromJson: coverage.renderedFromJson || [],
      nativeRendered: coverage.nativeRendered || [],
    };
  }
  return `${allUids.size} 条 uid 覆盖 3 个项目（含 Pixelbolt 27 + BeanFX 2 条原生帧条）`;
});

// ---- 2. PNG 资产、尺寸、字节、逐帧哈希 -------------------------------------

await run("PNG 存在 / 尺寸=frames×width / colorType / 无 tEXt·tIME / 逐帧 frameHashes 一致", () => {
  const problems = [];
  let totalPngBytes = 0;
  let totalFrames = 0;
  for (const projectId of PROJECTS) {
    const index = indexes.get(projectId);
    const dir = join(MEDIA_DIR, projectId);
    assert(existsSync(dir), `${projectId}: 缺少媒体目录 gallery/media/${projectId}`);
    const files = readdirSync(dir).filter((file) => file.endsWith(".png")).sort();
    assertEqual(files.length, index.assets.length, `${projectId}: gallery/media/${projectId} PNG 数量`);
    const expectedFiles = new Set(index.assets.map((asset) => `${asset.sourceId}.png`));
    assertDeepEqual(files.filter((file) => !expectedFiles.has(file)), [], `${projectId}: 媒体目录有 JSON 未登记的多余 PNG`);
    for (const asset of index.assets) {
      const file = join(ROOT, asset.file);
      if (!existsSync(file)) { problems.push(`${asset.uid}: 文件缺失 ${asset.file}`); continue; }
      const size = statSync(file).size;
      if (size !== asset.bytes) problems.push(`${asset.uid}: bytes ${asset.bytes} != 实际 ${size}`);
      if (asset.colorType !== 3 && asset.colorType !== 2) problems.push(`${asset.uid}: colorType 应为 3 或 2，实际 ${asset.colorType}`);
      if (!Number.isInteger(asset.frames) || asset.frames < 2) problems.push(`${asset.uid}: frames 应为 >=2 的整数`);
      const maxFrames = asset.sourceKind === "gif" ? PROJECT_SPEC[projectId].maxFrames : NATIVE_MAX_FRAMES[projectId];
      if (maxFrames && asset.frames > maxFrames) problems.push(`${asset.uid}: frames ${asset.frames} 超过 maxFrames ${maxFrames}`);
      if (asset.width <= 0 || asset.height <= 0) problems.push(`${asset.uid}: 帧尺寸非法`);
      if (asset.sourceKind === "gif") {
        if (asset.fps !== FPS) problems.push(`${asset.uid}: GIF 帧条 fps 应为 ${FPS}`);
      } else {
        // 原生帧条按原生时间轴：fps = frames / duration（Pixelbolt fx 12.05~20.3 fps；BeanFX 固定 12 fps）。
        if (!(Number(asset.fps) > 0)) problems.push(`${asset.uid}: 原生帧条 fps 非法`);
      }
      if (Math.abs(asset.duration - asset.frames / asset.fps) > 1e-9) problems.push(`${asset.uid}: duration 应等于 frames/fps`);
      if (!/^[0-9a-f]{64}$/.test(asset.sourceSha256 || "")) problems.push(`${asset.uid}: sourceSha256 非法`);
      if (!(asset.sourceWidth > 0 && asset.sourceHeight > 0)) problems.push(`${asset.uid}: sourceWidth/Height 非法`);
      if (!(asset.sourceDurationMs > 0)) problems.push(`${asset.uid}: sourceDurationMs 非法`);
      if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) { problems.push(`${asset.uid}: frameHashes 数量不等于 frames`); continue; }
      let png;
      try {
        png = decodePng(file);
      } catch (err) {
        problems.push(`${asset.uid}: PNG 解码失败 ${String(err && err.message || err)}`);
        continue;
      }
      if (png.width !== asset.frames * asset.width) problems.push(`${asset.uid}: PNG 宽 ${png.width} != frames×width ${asset.frames * asset.width}`);
      if (png.height !== asset.height) problems.push(`${asset.uid}: PNG 高 ${png.height} != ${asset.height}`);
      if (png.colorType !== asset.colorType) problems.push(`${asset.uid}: PNG colorType ${png.colorType} != JSON ${asset.colorType}`);
      const allowed = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);
      const badChunks = png.chunkTypes.filter((type) => !allowed.has(type));
      if (badChunks.length) problems.push(`${asset.uid}: PNG 含不允许的 chunk ${badChunks.join(",")}`);
      const frames = extractFrames(png.rgba, asset.width, asset.height, asset.frames);
      const recomputed = frames.map(sha16);
      if (recomputed.join(",") !== asset.frameHashes.join(",")) problems.push(`${asset.uid}: frameHashes 与 PNG 解码内容不一致`);
      const sample = recomputed[0];
      if (!/^[0-9a-f]{16}$/.test(sample)) problems.push(`${asset.uid}: frameHash 格式错误`);
      totalPngBytes += size;
      totalFrames += asset.frames;
      decoded.set(asset.uid, { projectId, asset, frames, frameHashes: recomputed });
    }
    if (problems.length) break;
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 8).join("\n"));
  evidence.summary = {
    ...evidence.summary,
    totalAssets: decoded.size,
    totalFrames,
    totalPngBytes,
  };
  return `${decoded.size} 个 PNG · ${totalFrames} 帧 · ${formatBytes(totalPngBytes)} · 逐帧哈希一致`;
});

// ---- 3. 非空帧 / 不同帧哈希 / 抽样前中后帧 --------------------------------

await run("每资产 >=2 帧非空且不同帧哈希 >=2", () => {
  const problems = [];
  let minNonEmpty = { value: Infinity };
  let minUnique = { value: Infinity };
  for (const [uid, entry] of decoded) {
    const nonEmpty = entry.frames.filter((frame) => !frameIsUniform(frame)).length;
    const unique = new Set(entry.frameHashes).size;
    if (nonEmpty < 2) problems.push(`${uid}: 非空帧仅 ${nonEmpty}/${entry.asset.frames}`);
    if (unique < 2) problems.push(`${uid}: 只有 ${unique} 个不同帧哈希`);
    if (nonEmpty < minNonEmpty.value) minNonEmpty = { value: nonEmpty, uid, frames: entry.asset.frames };
    if (unique < minUnique.value) minUnique = { value: unique, uid, frames: entry.asset.frames };
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 8).join("\n"));
  return `最少非空帧 ${minNonEmpty.value}/${minNonEmpty.frames}（${minNonEmpty.uid}）· 最少不同哈希 ${minUnique.value}（${minUnique.uid}）`;
});

await run("抽样前/中/后帧：哈希、非空比例与变化", () => {
  const problems = [];
  const samples = {};
  for (const uid of SAMPLE_UIDS) {
    const entry = decoded.get(uid);
    assert(entry, `${uid}: 不在已烘焙资产里`);
    const frames = entry.frames;
    const mid = frames.length >> 1;
    const picks = { front: frames[0], mid: frames[mid], back: frames[frames.length - 1] };
    const record = { projectId: entry.projectId, frames: entry.asset.frames, width: entry.asset.width, height: entry.asset.height, picks: {} };
    for (const [label, frame] of Object.entries(picks)) {
      const { count, total } = nonBackgroundPixels(frame);
      record.picks[label] = {
        hash: sha16(frame),
        nonBackgroundPx: count,
        nonBackgroundRatio: +(count / total).toFixed(4),
      };
    }
    // start/loop/end 类循环 GIF 的末帧可以是深色空帧（如 black_hole 的 630 ms 空舞台保持），
    // 只要前/中/后三种抽样里仍有 >=2 帧有内容即可；空的那帧在证据里如实记录。
    const nonEmptyPicks = Object.values(record.picks).filter((pick) => pick.nonBackgroundPx > 0).length;
    if (nonEmptyPicks < 2) problems.push(`${uid}: 前/中/后帧只有 ${nonEmptyPicks}/3 帧非空`);
    const diffFrontMid = pixelDiffRatio(picks.front, picks.mid);
    const diffMidBack = pixelDiffRatio(picks.mid, picks.back);
    record.diff = { frontToMid: +diffFrontMid.toFixed(4), midToBack: +diffMidBack.toFixed(4) };
    if (new Set([record.picks.front.hash, record.picks.mid.hash, record.picks.back.hash]).size < 2) {
      problems.push(`${uid}: 前/中/后帧哈希完全相同`);
    }
    if (Math.max(diffFrontMid, diffMidBack) <= 0.002) problems.push(`${uid}: 前/中/后帧几乎没有变化`);
    samples[uid] = record;
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 8).join("\n"));
  evidence.samples = samples;
  return SAMPLE_UIDS.map((uid) => {
    const sample = samples[uid];
    return `${uid} ${sample.picks.front.nonBackgroundRatio}/${sample.picks.mid.nonBackgroundRatio}/${sample.picks.back.nonBackgroundRatio} · Δ${(sample.diff.frontToMid * 100).toFixed(1)}%/${(sample.diff.midToBack * 100).toFixed(1)}%`;
  }).join("  ·  ");
});

// ---- 4. 固定版本 checkout 与许可证全文（需要 checkout） ---------------------

await run("固定版本 checkout：HEAD / 源 SHA256 / LICENSE 全文 / 只读", () => {
  if (!checkoutParent) return "SKIP（未提供固定版本 checkout：--checkout 或 MEDIA_CHECKOUT）";
  const problems = [];
  for (const projectId of PROJECTS) {
    const index = indexes.get(projectId);
    const catalogProject = catalogProjects.get(projectId);
    const dir = join(checkoutParent, projectId);
    assert(existsSync(dir), `${projectId}: checkout 目录不存在 ${dir}`);
    const head = gitHead(dir);
    if (head && head !== index.project.commit) problems.push(`${projectId}: checkout HEAD ${head} != ${index.project.commit}`);
    // LICENSE 全文逐字一致（换行按 LF 归一化）
    const licensePath = catalogProject.license && catalogProject.license.path ? catalogProject.license.path : "LICENSE";
    if (existsSync(join(dir, licensePath))) {
      const actual = readText(join(dir, licensePath));
      if (actual !== index.project.licenseText) problems.push(`${projectId}: licenseText 与 checkout LICENSE 全文不一致`);
    } else {
      problems.push(`${projectId}: checkout 缺少 LICENSE`);
    }
    for (const asset of index.assets) {
      const source = join(dir, asset.sourcePath);
      if (!existsSync(source)) { problems.push(`${projectId}:${asset.sourceId}: 源文件缺失 ${asset.sourcePath}`); continue; }
      const actual = sha256(readFileSync(source));
      if (actual !== asset.sourceSha256) problems.push(`${projectId}:${asset.sourceId}: sourceSha256 与 checkout 源文件不一致`);
      if (asset.sourceKind === "gif" && !asset.sourcePath.endsWith(".gif")) problems.push(`${projectId}:${asset.sourceId}: gif 来源应以 .gif 结尾`);
      if (asset.sourceKind === "json-render") {
        if (!asset.sourcePath.endsWith(".json")) problems.push(`${projectId}:${asset.sourceId}: 渲染来源应以 .json 结尾`);
        if (!asset.render || !Array.isArray(asset.render.canvas)) problems.push(`${projectId}:${asset.sourceId}: 缺少 render.canvas`);
        else if (asset.render.canvas[0] !== asset.sourceWidth || asset.render.canvas[1] !== asset.sourceHeight) {
          problems.push(`${projectId}:${asset.sourceId}: render.canvas 与 sourceWidth/Height 不一致`);
        }
      } else if (asset.sourceKind === "fx-render") {
        // Pixelbolt 原生 fx：sourcePath 是 examples/*.fx.json recipe；recipe 需经检出 CLI compile + render。
        if (projectId !== "pixelbolt") problems.push(`${projectId}:${asset.sourceId}: fx-render 只应出现在 pixelbolt`);
        if (!asset.sourcePath.endsWith(".fx.json")) problems.push(`${projectId}:${asset.sourceId}: fx-render 来源应以 .fx.json 结尾`);
        if (!asset.render || typeof asset.render.animation !== "string") problems.push(`${projectId}:${asset.sourceId}: 缺少 render.animation`);
        else if (!String(asset.render.compileCommand || "").includes("bin/pixelbolt.js")) problems.push(`${projectId}:${asset.sourceId}: compileCommand 应来自出检出自带 CLI`);
      } else if (asset.sourceKind === "canvas2d-render") {
        // BeanFX 原生 canvas demo：demo JSON + color/light sheet + docs/beanfx.js 都是烘焙输入，逐个核对 SHA。
        if (projectId !== "beanfx") problems.push(`${projectId}:${asset.sourceId}: canvas2d-render 只应出现在 beanfx`);
        if (!asset.sourcePath.endsWith(".json")) problems.push(`${projectId}:${asset.sourceId}: demo 来源应以 .json 结尾`);
        const files = asset.sourceFiles || [];
        const required = [
          asset.sourcePath,
          asset.sourcePath.replace(/\.json$/, "_color.png"),
          asset.sourcePath.replace(/\.json$/, "_light.png"),
          "docs/beanfx.js",
        ];
        for (const rel of required) {
          const entry = files.find((file) => file.path === rel);
          if (!entry) { problems.push(`${projectId}:${asset.sourceId}: sourceFiles 缺少 ${rel}`); continue; }
          const abs = join(dir, rel);
          if (!existsSync(abs)) { problems.push(`${projectId}:${asset.sourceId}: checkout 缺少 ${rel}`); continue; }
          if (sha256(readFileSync(abs)) !== entry.sha256) problems.push(`${projectId}:${asset.sourceId}: ${rel} 的 sha256 与 checkout 不一致`);
          if (statSync(abs).size !== entry.bytes) problems.push(`${projectId}:${asset.sourceId}: ${rel} 的字节数与 checkout 不一致`);
        }
        if (!asset.render || !asset.render.runtime) problems.push(`${projectId}:${asset.sourceId}: 缺少 render.runtime（docs/beanfx.js）`);
        if (!asset.render || !Array.isArray(asset.render.canvas)) problems.push(`${projectId}:${asset.sourceId}: 缺少 render.canvas`);
        else if (asset.render.canvas[0] !== asset.sourceWidth || asset.render.canvas[1] !== asset.sourceHeight) {
          problems.push(`${projectId}:${asset.sourceId}: render.canvas 与 sourceWidth/Height 不一致`);
        }
      }
    }
    // 共享检出必须只读：SpriteFX pipeline 调用不得留下 __pycache__，git 工作区应干净
    const dirty = spawnSync("git", ["-c", `safe.directory=${dir}`, "-C", dir, "status", "--porcelain"], {
      encoding: "utf8",
      timeout: 60000,
    });
    if (dirty.status === 0 && dirty.stdout.trim()) problems.push(`${projectId}: checkout git 工作区不干净（只读约定被破坏）：${dirty.stdout.trim().split("\n").slice(0, 3).join(" | ")}`);
    if (projectId === "spritefx") {
      const pycache = spawnSync("git", ["-c", `safe.directory=${dir}`, "-C", dir, "status", "--ignored", "--porcelain"], {
        encoding: "utf8",
        timeout: 60000,
      });
      if (pycache.status === 0 && /__pycache__/.test(pycache.stdout)) {
        problems.push("spritefx: checkout 里出现了 __pycache__（Python pipeline 调用应设置 PYTHONDONTWRITEBYTECODE=1）");
      }
    }
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 8).join("\n"));
  return "3 个固定版本 HEAD 一致 · 逐资产源 SHA256 一致 · LICENSE 全文一致 · checkout 未写入";
});

await run("覆盖报告：Pixelbolt 27 条原生 fx / BeanFX 2 条原生 demo / SpriteFX 6 条渲染结果", () => {
  const pixelbolt = indexes.get("pixelbolt");
  const beanfx = indexes.get("beanfx");
  const spritefx = indexes.get("spritefx");
  const catalogPixelbolt = catalogProjects.get("pixelbolt");
  const catalogBeanfx = catalogProjects.get("beanfx");
  const problems = [];

  // Pixelbolt：未匹配 0；27 条 kind=fx 的 examples/*.fx.json 由 fx-render 原生媒体覆盖。
  const unmatched = (pixelbolt.coverage && pixelbolt.coverage.unmatched) || [];
  assertDeepEqual(unmatched, [], "Pixelbolt coverage.unmatched 应为 0（27 条 fx 已由原生媒体覆盖）");
  const pixelboltNative = (pixelbolt.coverage && pixelbolt.coverage.nativeRendered) || [];
  const expectedPixelboltNative = catalogPixelbolt.effects.filter((effect) => effect.kind === "fx").map((effect) => effect.id);
  assertEqual(expectedPixelboltNative.length, 27, "catalog 应有 27 条 Pixelbolt fx 条目");
  assertDeepEqual(pixelboltNative, expectedPixelboltNative, "Pixelbolt coverage.nativeRendered 应为全部 27 条 fx");
  const pixelboltNativeRows = [];
  for (const id of pixelboltNative) {
    const asset = pixelbolt.assets.find((item) => item.sourceId === id);
    if (!asset) { problems.push(`pixelbolt:${id}: 缺少 asset`); continue; }
    if (asset.sourceKind !== "fx-render") problems.push(`pixelbolt:${id}: sourceKind 应为 fx-render`);
    if (!asset.sourcePath.endsWith(".fx.json")) problems.push(`pixelbolt:${id}: sourcePath 应为 examples/*.fx.json`);
    if (!asset.render || !asset.render.animation) problems.push(`pixelbolt:${id}: 缺少 render.animation`);
    pixelboltNativeRows.push({
      uid: asset.uid, sourcePath: asset.sourcePath, animation: asset.render && asset.render.animation,
      sourceFrames: asset.sourceFrames, frames: asset.frames, width: asset.width, height: asset.height,
      bytes: asset.bytes, colorType: asset.colorType, fps: asset.fps, duration: asset.duration,
    });
  }

  // BeanFX：3 条 GIF + 2 条 canvas 原生 = 5；排除只剩 3 条 eval-* index-only brief。
  const beanfxExcluded = ((beanfx.coverage && beanfx.coverage.excluded) || []).map((item) => item.id);
  const expectedBeanfxExcluded = catalogBeanfx.effects.filter((effect) => !nativeEffect(effect, "beanfx") && !effect.sourcePath.endsWith(".gif")).map((effect) => effect.id);
  assertDeepEqual(beanfxExcluded, expectedBeanfxExcluded, "BeanFX coverage.excluded 只应剩 eval-* index-only brief");
  assertEqual(beanfxExcluded.length, 3, "BeanFX excluded 应为 3 条");
  for (const id of beanfxExcluded) if (!/^eval-/.test(id)) problems.push(`beanfx:${id}: excluded 应全部是 eval-*`);
  const beanfxNative = (beanfx.coverage && beanfx.coverage.nativeRendered) || [];
  const expectedBeanfxNative = catalogBeanfx.effects.filter((effect) => nativeEffect(effect, "beanfx")).map((effect) => effect.id);
  assertDeepEqual(beanfxNative, expectedBeanfxNative, "BeanFX coverage.nativeRendered 应为 meteor_rite + sigil_thunder_strike");
  const beanfxNativeRows = [];
  for (const id of beanfxNative) {
    const asset = beanfx.assets.find((item) => item.sourceId === id);
    if (!asset) { problems.push(`beanfx:${id}: 缺少 asset`); continue; }
    if (asset.sourceKind !== "canvas2d-render") problems.push(`beanfx:${id}: sourceKind 应为 canvas2d-render`);
    if (!asset.render || !asset.render.command) problems.push(`beanfx:${id}: 缺少 render.command`);
    beanfxNativeRows.push({
      uid: asset.uid, sourcePath: asset.sourcePath, frames: asset.frames, width: asset.width, height: asset.height,
      bytes: asset.bytes, colorType: asset.colorType, sourceDurationMs: asset.sourceDurationMs,
    });
  }

  const renderedIds = (spritefx.coverage && spritefx.coverage.renderedFromJson) || [];
  assertEqual(renderedIds.length, 6, "SpriteFX JSON 渲染条目数");
  for (const id of renderedIds) {
    const asset = spritefx.assets.find((item) => item.sourceId === id);
    assert(asset, `SpriteFX 渲染条目 ${id} 缺少 asset`);
    if (asset.sourceKind !== "json-render") problems.push(`spritefx:${id}: sourceKind 应为 json-render`);
    if (!asset.render || !asset.render.command) problems.push(`spritefx:${id}: 缺少 render.command`);
  }
  if (problems.length) throw new AssertionError(problems.slice(0, 8).join("\n"));
  evidence.summary.pixelboltUnmatched = unmatched;
  evidence.summary.pixelboltNative = pixelboltNativeRows;
  evidence.summary.beanfxNative = beanfxNativeRows;
  evidence.summary.spritefxRendered = renderedIds.map((id) => {
    const asset = spritefx.assets.find((item) => item.sourceId === id);
    return {
      uid: asset.uid,
      sourcePath: asset.sourcePath,
      command: asset.render.command,
      sourceFrames: asset.render.sourceFrames,
      canvas: asset.render.canvas,
      frames: asset.frames,
      width: asset.width,
      height: asset.height,
      bytes: asset.bytes,
      colorType: asset.colorType,
    };
  });
  const nativeBytes = pixelboltNativeRows.reduce((sum, row) => sum + row.bytes, 0);
  return `Pixelbolt 未匹配 ${unmatched.length} 条 · 原生 fx ${pixelboltNative.length} 条（${formatBytes(nativeBytes)}）· ` +
    `BeanFX 原生 demo ${beanfxNative.length} 条 / excluded ${beanfxExcluded.length} 条 · SpriteFX 渲染 ${renderedIds.length} 条`;
});

// ---- 5. 可重复烘焙：--check 逐字节一致 + 负例 -------------------------------

await run("bake-gif-previews.py --check：重烘焙与已提交产物逐字节一致", () => {
  if (!checkoutParent) return "SKIP（未提供固定版本 checkout）";
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const result = runBakeCheck({ checkoutParent, outRoot: ROOT });
  if (result.error) throw new AssertionError(`无法运行 ${PYTHON}：${result.error.message}（可用 PYTHON=<exe> 指定）`);
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  if (result.status !== 0) throw new AssertionError(`--check 退出码 ${result.status}\n${output.split("\n").slice(-12).join("\n")}`);
  if (!output.includes("--check ok")) throw new AssertionError(`--check 未报告成功：\n${output.split("\n").slice(-12).join("\n")}`);
  evidence.rebake = {
    command: `${PYTHON} ${GENERATOR} --check --checkout <checkout> --out <repo>`,
    exitCode: result.status,
    okLine: output.split("\n").filter((line) => line.includes("--check ok")).pop(),
  };
  return evidence.rebake.okLine;
});

await run("负例：PNG 字节 / JSON 内容 / 缺失 / 多余文件漂移必须被 --check 拦截", () => {
  if (!checkoutParent) return "SKIP（未提供固定版本 checkout）";
  if (NO_REBAKE) return "SKIP（--no-rebake）";
  const project = "beanfx";
  const committedMedia = join(MEDIA_DIR, project);
  const committedIndex = join(SOURCES_DIR, `media-${project}.json`);
  const resetTmp = () => {
    rmSync(TMP_OUT, { recursive: true, force: true });
    mkdirSync(join(TMP_OUT, "gallery", "media", project), { recursive: true });
    mkdirSync(join(TMP_OUT, "gallery", "sources"), { recursive: true });
    for (const file of readdirSync(committedMedia).filter((name) => name.endsWith(".png"))) {
      copyFileSync(join(committedMedia, file), join(TMP_OUT, "gallery", "media", project, file));
    }
    copyFileSync(committedIndex, join(TMP_OUT, "gallery", "sources", `media-${project}.json`));
  };
  const check = () => runBakeCheck({ project, checkoutParent, outRoot: TMP_OUT, timeout: 180000 });
  const problems = [];
  const record = (name, result, expectStatus, needle) => {
    const output = `${result.stdout || ""}\n${result.stderr || ""}`;
    evidence.negativeChecks.push({ name, exitCode: result.status, expectStatus, matched: output.includes(needle) });
    if (result.error) { problems.push(`${name}: 无法运行 --check：${result.error.message}`); return; }
    if (expectStatus === 0 && result.status !== 0) problems.push(`${name}: 期望 --check 退出 0，实际 ${result.status}`);
    if (expectStatus !== 0 && result.status === 0) problems.push(`${name}: --check 未拦截漂移（退出 0）`);
    if (expectStatus !== 0 && !output.includes(needle)) problems.push(`${name}: 输出未包含 ${needle}`);
  };

  resetTmp();
  record("基线（临时副本）", check(), 0, "--check ok");

  resetTmp();
  {
    // 字节漂移落在 Python 重烘焙的 GIF 帧条上：--check 必须用重烘焙字节拦截。
    const asset = indexes.get(project).assets.find((item) => item.sourceKind === "gif");
    const file = join(TMP_OUT, "gallery", "media", project, `${asset.sourceId}.png`);
    const bytes = readFileSync(file);
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(file, bytes);
  }
  record("PNG 字节漂移", check(), 1, "DIFF");

  resetTmp();
  {
    // JSON 漂移落在 GIF 资产条目（Python 从 catalog 重建）；原生条目由两个 Node 工具的 --check 负责。
    const target = indexes.get(project).assets.find((item) => item.sourceKind === "gif");
    const file = join(TMP_OUT, "gallery", "sources", `media-${project}.json`);
    const index = JSON.parse(readFileSync(file, "utf8"));
    const entry = index.assets.find((item) => item.uid === target.uid);
    entry.name = `${entry.name} (drift)`;
    writeFileSync(file, JSON.stringify(index, null, 1) + "\n");
  }
  record("media index 内容漂移", check(), 1, `media-${project}.json`);

  resetTmp();
  {
    const asset = indexes.get(project).assets[0];
    rmSync(join(TMP_OUT, "gallery", "media", project, `${asset.sourceId}.png`));
  }
  record("PNG 缺失", check(), 1, "MISSING");

  resetTmp();
  {
    const asset = indexes.get(project).assets[0];
    copyFileSync(
      join(TMP_OUT, "gallery", "media", project, `${asset.sourceId}.png`),
      join(TMP_OUT, "gallery", "media", project, "stale-extra.png")
    );
  }
  record("多余 PNG 文件", check(), 1, "STALE");

  rmSync(TMP_OUT, { recursive: true, force: true });
  if (problems.length) throw new AssertionError(problems.join("\n"));
  return "基线通过；PNG 字节 / JSON 内容 / 缺失 / 多余文件四类漂移全部被拦截";
});

// ---- 6. 预算与汇总 ---------------------------------------------------------

await run("媒体预算：三项目合计 <= 10 MiB + Pixelbolt 原生 <= 3 MiB，逐项目汇总", () => {
  const rows = [];
  let totalBytes = 0;
  let totalFrames = 0;
  for (const projectId of PROJECTS) {
    const index = indexes.get(projectId);
    const bytes = index.assets.reduce((sum, asset) => sum + asset.bytes, 0);
    const frames = index.assets.reduce((sum, asset) => sum + asset.frames, 0);
    const nativeAssets = index.assets.filter((asset) => asset.sourceKind !== "gif");
    const nativeBytes = nativeAssets.reduce((sum, asset) => sum + asset.bytes, 0);
    const biggest = index.assets.reduce((best, asset) => (!best || asset.bytes > best.bytes ? asset : best), null);
    totalBytes += bytes;
    totalFrames += frames;
    rows.push({
      projectId,
      assets: index.assets.length,
      frames,
      bytes,
      nativeAssets: nativeAssets.length,
      nativeBytes,
      maxAsset: { uid: biggest.uid, bytes: biggest.bytes, frames: biggest.frames, width: biggest.width, height: biggest.height },
      colorTypes: [...new Set(index.assets.map((asset) => asset.colorType))].sort(),
    });
    if (bytes !== index.assets.reduce((sum, asset) => sum + statSync(join(ROOT, asset.file)).size, 0)) {
      throw new AssertionError(`${projectId}: 汇总字节与磁盘文件不一致`);
    }
  }
  assert(totalBytes <= MEDIA_BUDGET_BYTES, `媒体总字节 ${formatBytes(totalBytes)} 超过预算 ${formatBytes(MEDIA_BUDGET_BYTES)}`);
  const pixelboltRow = rows.find((row) => row.projectId === "pixelbolt");
  assert(pixelboltRow, "缺少 pixelbolt 汇总");
  assertEqual(pixelboltRow.nativeAssets, 27, "Pixelbolt 原生 fx 资产数");
  assert(
    pixelboltRow.nativeBytes <= PIXELBOLT_NATIVE_BUDGET_BYTES,
    `Pixelbolt 27 条原生帧条 ${formatBytes(pixelboltRow.nativeBytes)} 超过预算 ${formatBytes(PIXELBOLT_NATIVE_BUDGET_BYTES)}`
  );
  evidence.summary.projects = rows;
  evidence.summary.totalBytes = totalBytes;
  evidence.summary.totalFrames = totalFrames;
  evidence.summary.pixelboltNativeBytes = pixelboltRow.nativeBytes;
  return rows.map((row) => `${row.projectId} ${row.assets} assets/${row.frames}f/${formatBytes(row.bytes)}（原生 ${row.nativeAssets} 条 ${formatBytes(row.nativeBytes)}）最大 ${row.maxAsset.uid}`).join("  ·  ") +
    `  ·  合计 ${formatBytes(totalBytes)}`;
});

// ---- 证据与覆盖报告（无论成败都写） ---------------------------------------

function writeEvidence() {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const summary = {
    ok: failed === 0,
    failed,
    results: evidence.results,
    checkout: evidence.checkout,
    rebake: evidence.rebake,
    summary: evidence.summary,
    coverage: evidence.coverage,
    samples: evidence.samples,
    negativeChecks: evidence.negativeChecks,
  };
  writeFileSync(join(EVIDENCE_DIR, "media-sources-test.json"), JSON.stringify(summary, null, 1) + "\n");
  writeFileSync(join(EVIDENCE_DIR, "media-sources-test.log"), logLines.join("\n") + "\n");

  const pixelbolt = evidence.coverage.pixelbolt || { unmatched: [], nativeRendered: [] };
  const beanfx = evidence.coverage.beanfx || { excluded: [], nativeRendered: [] };
  const spritefx = evidence.coverage.spritefx || { renderedFromJson: [] };
  const lines = [];
  lines.push("# 动画媒体覆盖报告（Pixelbolt / SpriteFX / BeanFX）", "");
  lines.push("由 `node gallery/test/media-sources.test.mjs` 生成（证据目录 `work/tmp/media-coverage/`，已 gitignore）。", "");
  lines.push("## 汇总", "");
  lines.push("| project | catalog | assets | unmatched | excluded | renderedFromJson | native | 帧数 | 字节 |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const projectId of PROJECTS) {
    const coverage = evidence.coverage[projectId] || {};
    const project = (evidence.summary.projects || []).find((row) => row.projectId === projectId);
    lines.push(
      `| ${projectId} | ${coverage.catalogEffects ?? "?"} | ${coverage.assets ?? "?"} | ${(coverage.unmatched || []).length} | ${(coverage.excluded || []).length} | ${(coverage.renderedFromJson || []).length} | ${(coverage.nativeRendered || []).length} | ${project ? project.frames : "?"} | ${project ? formatBytes(project.bytes) : "?"} |`
    );
  }
  lines.push("");
  lines.push("## Pixelbolt 27 条原生 fx 帧条（examples/*.fx.json -> 检出 Node CLI compile + render）", "");
  lines.push("49 条 showcase GIF 仍走 `bake-gif-previews.py`；27 条 catalog 里只有 examples/*.fx.json recipe 的条目由 `gallery/tools/bake-pixelbolt-native.mjs` 调用固定检出**自带**的 Node CLI（`bin/pixelbolt.js`，零依赖、离线）离线编译 + 渲染，取 recipe 首个动画的原生帧，深色底 #1a1220、最近邻缩放后横向拼条。未匹配 0 条。", "");
  lines.push("| sourceId | sourcePath | recipe 动画 | 原生帧 → 帧条帧 | 帧尺寸 | fps / duration | 输出 |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const item of evidence.summary.pixelboltNative || []) {
    lines.push(
      `| ${item.uid.split(":")[1]} | ${item.sourcePath} | ${item.animation} | ${item.sourceFrames} → ${item.frames} | ${item.width}×${item.height} | ${item.fps.toFixed(2)} / ${item.duration.toFixed(3)}s | gallery/media/pixelbolt/${item.uid.split(":")[1]}.png（${formatBytes(item.bytes)}） |`
    );
  }
  lines.push("");
  lines.push("## BeanFX 2 条原生 canvas demo 帧条（docs/beanfx.js + docs/demo/*.json，headless Chrome）", "");
  lines.push("3 条 README GIF 仍走 `bake-gif-previews.py`；meteor_rite / sigil_thunder_strike 由 `gallery/tools/bake-beanfx-native.mjs` 在 headless Chrome 里用官方 `docs/beanfx.js` 运行时按 dt=1/12 s 逐帧渲染（canvas 透明背景，帧条合成到 #1a1220，宽 ≤240）。excluded 只剩 3 条 eval-* index-only brief。", "");
  lines.push("| sourceId | sourcePath | 帧数 | 帧尺寸 | 模拟时长 | 输出 |");
  lines.push("|---|---|---|---|---|---|");
  for (const item of evidence.summary.beanfxNative || []) {
    lines.push(
      `| ${item.uid.split(":")[1]} | ${item.sourcePath} | ${item.frames} | ${item.width}×${item.height} | ${item.sourceDurationMs}ms | gallery/media/beanfx/${item.uid.split(":")[1]}.png（${formatBytes(item.bytes)}） |`
    );
  }
  lines.push("");
  lines.push("## SpriteFX 无 gallery GIF 的 6 条：Python pipeline 渲染结果", "");
  lines.push("命令形态：`python -m fx render <examples/*.json> --out <tmp>`（固定版本检出里的 SpriteFX `fx` 包；渲染缓冲为 NPZ，帧条由 `gallery/tools/bake-gif-previews.py` 读取后重新采样/缩放）。", "");
  lines.push("| sourceId | sourcePath | command | canvas | sourceFrames → frames | 输出 |");
  lines.push("|---|---|---|---|---|---|");
  for (const item of evidence.summary.spritefxRendered || []) {
    lines.push(`| ${item.uid.split(":")[1]} | ${item.sourcePath} | \`${item.command}\` | ${item.canvas.join("×")} | ${item.sourceFrames} → ${item.frames} | gallery/media/spritefx/${item.uid.split(":")[1]}.png（${formatBytes(item.bytes)}） |`);
  }
  lines.push("");
  lines.push("## 抽样前/中/后帧", "");
  lines.push("| uid | 非空比例 front/mid/back | 帧间差异 front→mid / mid→back |");
  lines.push("|---|---|---|");
  for (const [uid, sample] of Object.entries(evidence.samples || {})) {
    lines.push(`| ${uid} | ${sample.picks.front.nonBackgroundRatio}/${sample.picks.mid.nonBackgroundRatio}/${sample.picks.back.nonBackgroundRatio} | ${(sample.diff.frontToMid * 100).toFixed(1)}% / ${(sample.diff.midToBack * 100).toFixed(1)}% |`);
  }
  lines.push("");
  lines.push("## 用例结果", "");
  for (const result of evidence.results) {
    lines.push(`- ${result.ok ? "PASS" : "FAIL"} ${result.name}${result.detail ? ` — ${result.detail}` : ""}${result.error ? ` — ${result.error.replace(/\n/g, " ")}` : ""}`);
  }
  lines.push("");
  writeFileSync(join(EVIDENCE_DIR, "coverage-report.md"), lines.join("\n"));
}

try {
  writeEvidence();
} catch (err) {
  console.error(`[media-sources.test] 写证据失败：${String((err && err.message) || err)}`);
}

// ---- 最终汇总 --------------------------------------------------------------

const totalPngBytes = evidence.summary.totalPngBytes || 0;
const totalFrames = evidence.summary.totalFrames || 0;
const projectRows = evidence.summary.projects || [];
console.log("");
console.log("=== 动画媒体覆盖 ===");
for (const row of projectRows) {
  console.log(
    `  ${row.projectId.padEnd(9)} ${String(row.assets).padStart(3)} assets · ${String(row.frames).padStart(4)} 帧 · ${formatBytes(row.bytes).padStart(8)} · colorType ${row.colorTypes.join("/")} · 最大 ${row.maxAsset.uid}（${formatBytes(row.maxAsset.bytes)}）`
  );
}
if (projectRows.length) console.log(`  合计 ${formatBytes(totalPngBytes || projectRows.reduce((n, row) => n + row.bytes, 0))} / 预算 ${formatBytes(MEDIA_BUDGET_BYTES)} · ${totalFrames} 帧`);
const pixelboltCoverage = evidence.coverage.pixelbolt;
if (pixelboltCoverage) {
  console.log(
    `  Pixelbolt 未匹配 ${pixelboltCoverage.unmatched.length} 条 · 原生 fx ${pixelboltCoverage.nativeRendered.length} 条` +
      `（${formatBytes(evidence.summary.pixelboltNativeBytes || 0)}）：${pixelboltCoverage.nativeRendered.join(", ")}`
  );
}
const beanfxCoverage = evidence.coverage.beanfx;
if (beanfxCoverage) {
  console.log(`  BeanFX 原生 canvas demo ${beanfxCoverage.nativeRendered.length} 条：${beanfxCoverage.nativeRendered.join(", ")} · excluded ${beanfxCoverage.excluded.length} 条（${beanfxCoverage.excluded.map((id) => id).join(", ")}）`);
  for (const item of evidence.summary.beanfxNative || []) {
    console.log(`    ${item.uid.split(":")[1]}: ${item.sourcePath} -> ${item.width}x${item.height} ${item.frames}f（${formatBytes(item.bytes)}）`);
  }
}
const spritefxCoverage = evidence.coverage.spritefx;
if (spritefxCoverage) {
  console.log(`  SpriteFX 无 gallery GIF、由 Python pipeline 渲染 ${spritefxCoverage.renderedFromJson.length} 条：${spritefxCoverage.renderedFromJson.join(", ")}`);
  for (const item of evidence.summary.spritefxRendered || []) {
    console.log(`    ${item.uid.split(":")[1]}: ${item.sourcePath} -> ${item.canvas.join("x")} ${item.sourceFrames}f → ${item.frames}f（${formatBytes(item.bytes)}）`);
  }
}
console.log(`  证据：${relative(ROOT, EVIDENCE_DIR).replace(/\\/g, "/")}/coverage-report.md + media-sources-test.json + media-sources-test.log`);
console.log("");
if (failed) {
  console.error(`[media-sources.test] 失败：${failed} 个用例未通过（详见上面的 FAIL）`);
  process.exit(1);
}
console.log(`[media-sources.test] 通过：${evidence.results.length} 个用例全部通过`);