#!/usr/bin/env node
// 烘焙 BeanFX 两条交互式 canvas 2D demo（meteor_rite / sigil_thunder_strike）的离线动画帧条。
//
//   node gallery/tools/bake-beanfx-native.mjs                      # 只补齐缺失的原生资产（默认）
//   node gallery/tools/bake-beanfx-native.mjs --all                # 重烘焙全部原生资产
//   node gallery/tools/bake-beanfx-native.mjs --check              # 只读重烘焙并与已提交产物逐字节/逐哈希比对，失败 exit 1
//   node gallery/tools/bake-beanfx-native.mjs --checkout <dir> --out <worktree>
//
// 输入（只读）：固定版本检出 work/reference/beanfx（或 $BEANFX_CHECKOUT / $MEDIA_CHECKOUT / --checkout 指向检出或其父目录）。
// 用检出**自带**的 docs/beanfx.js（无依赖 ES module：fromJson/createFx）+ docs/demo/<id>.json + <id>_color.png/_light.png：
//   - 在 headless Chrome（--headless=new，本机临时 profile + 本地临时 file:// 页面，自行启停）里逐帧播放：
//     canvas 透明背景（不清底色），imageSmoothingEnabled=false，createFx({x:pivotX, y:pivotY, lightGain})，
//     按固定 dt=1/12 s 调 fx.update(dt) 直到 fx.done；每步 canvas.toDataURL("image/png") 采集一帧；
//   - 整段采集后在页面内均匀抽取 ≤ 每资产上限（meteor_rite 48 / sigil_thunder_strike 40）帧；
//   - Node 侧解码 Chrome 的 RGBA PNG，合成到画廊统一深色底 #1a1220，最近邻缩放（宽 ≤240），横向拼成 PNG 帧条。
//   画布 shake/flash 不烘焙（官方播放里那是相机/受击目标的表现，不属于特效帧本身）；hit-stop 由 runtime 的 fx.update 自然生效。
//
// 输出（可重复：同输入同字节，不写时间戳）：
//   gallery/media/beanfx/<id>.png              横向帧条，宽 = frames×width，高 = height；
//                                              整图 ≤256 色用索引 PNG（color type 3），否则 RGB（type 2）
//   gallery/sources/media-beanfx.json          与已有 3 条 GIF 资产合并后的统一 media index（5 个资产）
//
// JSON 契约：本工具只负责**重算原生 2 条的 asset 条目 + coverage 计数**；GIF 3 条资产、许可正文、署名与
// generation 说明都从已提交的 index 读取并校验（GIF 部分由 gallery/tools/bake-gif-previews.py 烘焙）。
// 首次生成/大改说明时先运行一次本工具写入，再运行 python gallery/tools/bake-gif-previews.py --check 复核。
//
// 许可：BeanFX（MIT，© bien）的 demo JSON/sheet 与运行时源码不复制进本仓库，只发布本工具烘焙的帧条。
// 依赖：Node 内置模块（fetch/WebSocket）+ 本机 Chrome/Chromium；不联网（Chrome 只加载本地 file:// 页面与 data: 图片）。

import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  decodePng,
  encodeStripPng,
  flattenToBackground,
  formatBytes,
  hashFramesRgb,
  normalizeLf,
  planFrameSize,
  scaleNearestRgba,
  sha256,
} from "./native-media-strip.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const PROJECT_ID = "beanfx";
export const MEDIA_DIR = "gallery/media/beanfx";
export const MEDIA_INDEX = "gallery/sources/media-beanfx.json";
export const GENERATOR = "gallery/tools/bake-beanfx-native.mjs";
export const GIF_GENERATOR = "gallery/tools/bake-gif-previews.py";
export const SOURCE_KIND = "canvas2d-render";
export const MAX_MEDIA_WIDTH = 240;
export const FPS = 12;
export const DT = 1 / FPS;
/** 每资产上限（任务给定：6s 的 meteor_rite ≤48 帧，3s 的 sigil_thunder_strike ≤40 帧）。 */
export const DEMO_MAX_FRAMES = { meteor_rite: 48, sigil_thunder_strike: 40 };
export const EXCLUDED_FALLBACK_REASON = "index-only prompt brief（只有提示词/规格、无官方播放输入；由目录索引处置，不烘焙帧）";
export const CHROME_FLAG = "--headless=new";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe") : null,
].filter(Boolean);

export class BakeError extends Error {}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ---------------------------------------------------------------------------
// CLI 参数 / 路径 / 固定版本检出
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { checkout: null, out: ROOT, check: false, all: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--checkout") options.checkout = argv[++i];
    else if (arg === "--out") options.out = argv[++i];
    else if (arg === "--check") options.check = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new BakeError(`未知参数 ${arg}（支持 --check --all --checkout <dir> --out <worktree>）`);
  }
  if (options.checkout === undefined || options.checkout === null || options.checkout === "") {
    options.checkout = process.env.BEANFX_CHECKOUT || null;
  }
  return options;
}

function referenceRoots(outRoot) {
  const roots = [join(outRoot, "work", "reference")];
  // worktree 与主检出同级时，共享只读检出通常在主检出的 work/reference。
  roots.push(join(outRoot, "..", "code-fx", "work", "reference"));
  return roots;
}

/** --checkout 可指向 beanfx 检出本身，也可指向包含 beanfx/ 的父目录。 */
export function resolveCheckout(outRoot, explicit) {
  const candidates = [];
  if (explicit) candidates.push(resolve(explicit));
  if (process.env.BEANFX_CHECKOUT) candidates.push(resolve(process.env.BEANFX_CHECKOUT));
  if (process.env.MEDIA_CHECKOUT) candidates.push(resolve(process.env.MEDIA_CHECKOUT));
  for (const reference of referenceRoots(outRoot)) candidates.push(reference, join(reference, PROJECT_ID));
  for (const candidate of candidates) {
    for (const dir of [candidate, join(candidate, PROJECT_ID)]) {
      if (existsSync(join(dir, "docs", "beanfx.js")) && existsSync(join(dir, "docs", "demo"))) return dir;
    }
  }
  throw new BakeError(
    `找不到 BeanFX 固定版本检出（需要 docs/beanfx.js + docs/demo/）：用 --checkout <dir>、BEANFX_CHECKOUT 或 MEDIA_CHECKOUT 指定，` +
      `默认查找 ${join(outRoot, "work", "reference", PROJECT_ID)}；准备命令：node tools/fetch-references.mjs --only beanfx --pinned`
  );
}

export function gitHead(dir) {
  const result = spawnSync("git", ["-c", `safe.directory=${dir}`, "-C", dir, "rev-parse", "HEAD"], {
    encoding: "utf8",
    timeout: 60000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

function verifyCheckoutCommit(checkout, expected) {
  const actual = gitHead(checkout);
  if (actual && actual !== expected) {
    throw new BakeError(
      `${PROJECT_ID}: 固定版本检出 HEAD=${actual} 与 catalog 记录 ${expected} 不一致；` +
        `请用 node tools/fetch-references.mjs --pinned 准备正确版本，或换 --checkout`
    );
  }
  if (!actual) console.error(`[beanfx-native] WARN 无法运行 git 核对检出 HEAD（${checkout}）；按 catalog commit ${expected} 继续`);
  return actual || expected;
}

export function findChrome() {
  for (const candidate of CHROME_CANDIDATES) if (candidate && existsSync(candidate)) return candidate;
  const fromPath = spawnSync("where", ["chrome.exe"], { encoding: "utf8", timeout: 30000 });
  if (!fromPath.error && fromPath.status === 0) {
    const first = String(fromPath.stdout || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0];
    if (first && existsSync(first)) return first;
  }
  return null;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function sha256File(file) {
  return sha256(readFileSync(file));
}

function readTextLf(file) {
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

// ---------------------------------------------------------------------------
// catalog
// ---------------------------------------------------------------------------

export function catalogProject(outRoot) {
  const catalog = readJson(join(outRoot, "catalog", "references.json"));
  const project = (catalog.projects || []).find((item) => item.id === PROJECT_ID);
  if (!project) throw new BakeError(`catalog/references.json 缺少项目 ${PROJECT_ID}`);
  return project;
}

/** catalog 里可由 docs/beanfx.js 运行时播放的 demo（sourcePath 为 docs/demo/*.json）。 */
export function nativeEffectIds(project) {
  return (project.effects || [])
    .filter(
      (effect) =>
        typeof effect.sourcePath === "string" && effect.sourcePath.startsWith("docs/demo/") && effect.sourcePath.endsWith(".json")
    )
    .map((effect) => effect.id);
}

export function gifEffectIds(project) {
  return (project.effects || [])
    .filter((effect) => typeof effect.sourcePath === "string" && effect.sourcePath.startsWith("docs/media/") && effect.sourcePath.endsWith(".gif"))
    .map((effect) => effect.id);
}

// ---------------------------------------------------------------------------
// 页面构建：把 beanfx.js（去掉 export）、demo JSON、color/light sheet 内联进本地 file:// 页面。
// 完全离线：不 fetch 任何外部资源，图片走 data: URL，因此不需要额外放开 file:// 跨域。
// ---------------------------------------------------------------------------

function stripModuleExports(source) {
  return source.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, "");
}

export function buildPage({ beanfxSource, demoJson, colorPng, lightPng, maxFrames, maxSeconds }) {
  const colorUrl = `data:image/png;base64,${colorPng.toString("base64")}`;
  const lightUrl = `data:image/png;base64,${lightPng.toString("base64")}`;
  return `<!doctype html><meta charset="utf-8"><title>beanfx native bake</title>
<script>
${stripModuleExports(beanfxSource)}
const DEMO = ${JSON.stringify({ json: demoJson, maxFrames, maxSeconds })};
// canvas 透明背景：只 clearRect，不填底色；每步 dt=1/12 s，直到 fx.done。
window.__bake = async function () {
  const spec = DEMO;
  const colorImg = await loadImage(${JSON.stringify(colorUrl)});
  const lightImg = await loadImage(${JSON.stringify(lightUrl)});
  const asset = fromJson(spec.json, { color: [colorImg], light: [lightImg] });
  const bfx = spec.json.meta.beanfx;
  const [w, h] = bfx.frameSize;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const fx = createFx(asset, { x: bfx.pivot[0], y: bfx.pivot[1], lightGain: bfx.light_gain ?? 1 });
  const frames = [];
  const grab = () => { frames.push(canvas.toDataURL("image/png")); };
  const draw = () => {
    ctx.clearRect(0, 0, w, h); // 透明背景
    ctx.imageSmoothingEnabled = false;
    fx.draw(ctx);
  };
  const dt = 1 / 12;
  draw();
  grab();
  let steps = 0;
  const maxSteps = Math.ceil(spec.maxSeconds * 12);
  while (!fx.done && steps < maxSteps) {
    fx.update(dt);
    steps += 1;
    if (fx.done) break;
    draw();
    grab();
  }
  const n = Math.min(spec.maxFrames, frames.length);
  const picked = [];
  for (let k = 0; k < n; k += 1) picked.push(frames[Math.min(frames.length - 1, Math.floor((k * frames.length) / n))]);
  return { width: w, height: h, collected: frames.length, steps, done: fx.done, picked };
};
</script>`;
}

// ---------------------------------------------------------------------------
// 极简 CDP（Chrome DevTools Protocol）客户端：启动 headless Chrome、加载本地页面、执行 __bake()
// ---------------------------------------------------------------------------

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = [];
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((done, fail) => {
      ws.onopen = done;
      ws.onerror = () => fail(new Error("CDP WebSocket 连接失败"));
    });
    const client = new CDP(ws);
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && client.pending.has(message.id)) {
        const { resolve: done, reject } = client.pending.get(message.id);
        client.pending.delete(message.id);
        if (message.error) reject(new Error(`CDP ${message.method || ""}: ${JSON.stringify(message.error)}`));
        else done(message.result);
      } else if (message.method) {
        for (const listener of client.listeners) listener(message);
      }
    };
    ws.onclose = () => {
      for (const { reject } of client.pending.values()) reject(new Error("CDP 连接已关闭"));
      client.pending.clear();
    };
    return client;
  }
  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((done, fail) => {
      this.pending.set(id, { resolve: done, reject: fail });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method, timeoutMs = 30000) {
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`等待 CDP 事件 ${method} 超时`)), timeoutMs);
      const listener = (message) => {
        if (message.method === method) {
          clearTimeout(timer);
          this.listeners = this.listeners.filter((item) => item !== listener);
          done(message.params);
        }
      };
      this.listeners.push(listener);
    });
  }
}

async function waitForDevToolsPort(profileDir, timeoutMs = 30000) {
  const portFile = join(profileDir, "DevToolsActivePort");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, "utf8").split(/\r?\n/);
      if (lines[0] && /^\d+$/.test(lines[0].trim())) return { port: Number(lines[0].trim()), wsPath: lines[1] };
    }
    await sleep(100);
  }
  throw new BakeError("headless Chrome 没有在 30s 内写出 DevToolsActivePort（Chrome 启动失败？）");
}

/**
 * 启动一次 headless Chrome，回调里按 demo 依次导航到本地页面并执行窗口里的 __bake()。
 * callback(bakePage) 里的 bakePage(pageFile, label) -> { pageResult, evaluateMs }。
 */
async function withChrome(chrome, workdir, callback) {
  const profileDir = mkdtempSync(join(workdir, "chrome-profile-"));
  const child = spawn(
    chrome,
    [
      CHROME_FLAG,
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--hide-scrollbars",
      "--mute-audio",
      `--user-data-dir=${profileDir}`,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore"], windowsHide: true }
  );
  try {
    const { port } = await waitForDevToolsPort(profileDir);
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = list.find((item) => item.type === "page");
    if (!target) throw new BakeError("headless Chrome 没有 page target");
    const cdp = await CDP.connect(target.webSocketDebuggerUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    const bakePage = async (pageFile, label) => {
      const loaded = cdp.once("Page.loadEventFired", 60000);
      await cdp.send("Page.navigate", { url: "file:///" + pageFile.replace(/\\/g, "/") });
      await loaded;
      const started = Date.now();
      const result = await cdp.send("Runtime.evaluate", {
        expression: "window.__bake()",
        awaitPromise: true,
        returnByValue: true,
        timeout: 180000,
      });
      const evaluateMs = Date.now() - started;
      if (result.exceptionDetails) {
        const detail = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
        throw new BakeError(`${label}: 页面执行 __bake() 抛异常：${String(detail || JSON.stringify(result.exceptionDetails)).slice(0, 1500)}`);
      }
      return { pageResult: result.result.value, evaluateMs };
    };
    return await callback(bakePage);
  } finally {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    await sleep(200);
    rmSync(profileDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 单资产烘焙
// ---------------------------------------------------------------------------

/**
 * 渲染一条 demo：返回 { asset, png }。纯只读：只写 <workdir>。
 */
export async function bakeDemo(effect, { checkout, workdir, bakePage }) {
  const demoRel = effect.sourcePath;
  const jsonRel = demoRel;
  const colorRel = demoRel.replace(/\.json$/, "_color.png");
  const lightRel = demoRel.replace(/\.json$/, "_light.png");
  const runtimeRel = "docs/beanfx.js";
  for (const rel of [jsonRel, colorRel, lightRel, runtimeRel]) {
    if (!existsSync(join(checkout, rel))) throw new BakeError(`${PROJECT_ID}:${effect.id}: 缺少源文件 ${rel}`);
  }
  const sourceFiles = [jsonRel, colorRel, lightRel, runtimeRel].map((rel) => ({
    path: rel,
    sha256: sha256File(join(checkout, rel)),
    bytes: readFileSync(join(checkout, rel)).length,
  }));

  const demoJson = readJson(join(checkout, jsonRel));
  const bfx = demoJson.meta && demoJson.meta.beanfx;
  if (!bfx) throw new BakeError(`${PROJECT_ID}:${effect.id}: demo JSON 缺少 meta.beanfx`);
  const [canvasWidth, canvasHeight] = bfx.frameSize;
  const cap = DEMO_MAX_FRAMES[effect.id] || 48;
  const maxSeconds = Number(effect.durationSec || bfx.frames / bfx.fps || 6) + 2;
  const pageFile = join(workdir, `${effect.id}.html`);
  writeFileSync(
    pageFile,
    buildPage({
      beanfxSource: readFileSync(join(checkout, runtimeRel), "utf8"),
      demoJson,
      colorPng: readFileSync(join(checkout, colorRel)),
      lightPng: readFileSync(join(checkout, lightRel)),
      maxFrames: cap,
      maxSeconds,
    }),
    "utf8"
  );

  const { pageResult } = await bakePage(pageFile, `${PROJECT_ID}:${effect.id}`);
  if (!pageResult || !Array.isArray(pageResult.picked) || pageResult.picked.length < 2) {
    throw new BakeError(`${PROJECT_ID}:${effect.id}: 页面只返回了 ${pageResult && pageResult.picked && pageResult.picked.length} 帧`);
  }
  if (pageResult.width !== canvasWidth || pageResult.height !== canvasHeight) {
    throw new BakeError(`${PROJECT_ID}:${effect.id}: 画布 ${pageResult.width}×${pageResult.height} 与 meta.beanfx.frameSize 不一致`);
  }
  const collectedFrames = pageResult.collected;
  const simulatedSteps = pageResult.steps;
  if (!(simulatedSteps > 0) || !(collectedFrames >= pageResult.picked.length)) {
    throw new BakeError(`${PROJECT_ID}:${effect.id}: 采样结果非法（collected=${collectedFrames}, steps=${simulatedSteps}）`);
  }

  // Chrome canvas.toDataURL -> RGBA PNG -> 最近邻缩放 -> 深色底合成
  const size = planFrameSize(canvasWidth, canvasHeight, MAX_MEDIA_WIDTH);
  const frames = [];
  for (let index = 0; index < pageResult.picked.length; index++) {
    const dataUrl = pageResult.picked[index];
    const marker = dataUrl.indexOf(",");
    if (!dataUrl.startsWith("data:image/png") || marker < 0) {
      throw new BakeError(`${PROJECT_ID}:${effect.id}: 第 ${index} 帧不是 PNG data URL`);
    }
    const decoded = decodePng(Buffer.from(dataUrl.slice(marker + 1), "base64"));
    if (decoded.width !== canvasWidth || decoded.height !== canvasHeight) {
      throw new BakeError(`${PROJECT_ID}:${effect.id}: 第 ${index} 帧尺寸 ${decoded.width}×${decoded.height} 与画布不一致`);
    }
    const scaled = scaleNearestRgba(decoded.rgba, decoded.width, decoded.height, size.width, size.height);
    frames.push(flattenToBackground(scaled));
  }
  const { bytes, colorType } = encodeStripPng(frames, size.width, size.height);
  const sheetFrames = Number(bfx.frames);
  const sheetFps = Number(bfx.fps);
  const sheetDurationMs = Math.round((sheetFrames / sheetFps) * 1000);
  const simulatedDurationMs = Math.round((simulatedSteps * 1000) / FPS);
  const framesCount = frames.length;
  const duration = framesCount / FPS;
  const loop = bfx.loop === true;
  const scalingNote =
    size.width === canvasWidth
      ? `原生 ${canvasWidth}×${canvasHeight} 不缩放（宽 ≤${MAX_MEDIA_WIDTH}）`
      : `最近邻缩到 ${size.width}×${size.height}（原生 ${canvasWidth}×${canvasHeight}，宽上限 ${MAX_MEDIA_WIDTH}）`;
  const samplingNote =
    collectedFrames > framesCount
      ? `dt=1/12 s 逐步 update 到 fx.done 共采集 ${collectedFrames} 帧，整段均匀抽取 ${framesCount} 帧（≤${cap} 上限）；播放为 ${FPS} fps 压缩预览，duration=${duration.toFixed(3)} s`
      : `dt=1/12 s 逐步 update 到 fx.done 共采集 ${collectedFrames} 帧，全取（≤${cap} 上限）；duration=${duration.toFixed(3)} s`;

  const asset = {
    uid: `${PROJECT_ID}:${effect.id}`,
    sourceId: effect.id,
    name: effect.name,
    sourcePath: demoRel,
    sourceSha256: sourceFiles[0].sha256,
    sourceKind: SOURCE_KIND,
    sourceFiles,
    sourceWidth: canvasWidth,
    sourceHeight: canvasHeight,
    sourceFrames: collectedFrames,
    sourceDurationMs: simulatedDurationMs,
    file: `${MEDIA_DIR}/${effect.id}.png`,
    width: size.width,
    height: size.height,
    frames: framesCount,
    fps: FPS,
    duration,
    loop,
    bytes: bytes.length,
    colorType,
    frameHashes: hashFramesRgb(frames),
    render: {
      kind: "beanfx-canvas2d",
      runtime: runtimeRel,
      runtimeApi: "fromJson + createFx；fx.update(dt) 固定 dt=1/12 s，fx.draw(ctx) 画透明 canvas",
      browser: CHROME_FLAG,
      method: "本地临时 file:// 页面（beanfx.js/JSON/sheet 全内联，不联网）在 headless Chrome 里逐帧 toDataURL 采集",
      command: `node ${GENERATOR} --checkout <refs> --out <worktree>`,
      canvas: [canvasWidth, canvasHeight],
      pivot: bfx.pivot,
      lightGain: bfx.light_gain ?? 1,
      sheetFrames,
      sheetFps,
      sheetDurationMs,
      collectedFrames,
      simulatedDurationMs,
      hitFrames: ((bfx.act && bfx.act.hits) || []).map((hit) => hit.frame),
      maxFrames: cap,
      sampling: samplingNote,
      scaling: scalingNote,
      background: "#1a1220（canvas 渲染时透明；帧条按画廊统一深色底合成）",
    },
  };
  return { asset, png: bytes };
}

// ---------------------------------------------------------------------------
// media index 合并（与 bake-pixelbolt-native.mjs 同一契约）
// ---------------------------------------------------------------------------

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateBaseline(baseline, project, licenseText) {
  if (!baseline || baseline.projectId !== PROJECT_ID) {
    throw new BakeError(`已提交的 ${MEDIA_INDEX} 缺失或 projectId != ${PROJECT_ID}；请先恢复该文件（GIF 3 条资产由 bake-gif-previews.py 烘焙）`);
  }
  if (!baseline.project || baseline.project.commit !== project.commit || baseline.project.repo !== project.repo) {
    throw new BakeError(`${MEDIA_INDEX} 的 project.repo/commit 与 catalog 不一致；先恢复已提交版本再重烘焙`);
  }
  if (baseline.project.licenseText !== licenseText) {
    throw new BakeError(`${MEDIA_INDEX} 的 project.licenseText 与固定检出 LICENSE 不一致；先恢复已提交版本再重烘焙`);
  }
  if (baseline.generator !== GIF_GENERATOR) {
    throw new BakeError(`${MEDIA_INDEX} 的 generator 应为 ${GIF_GENERATOR}（GIF 部分由 Python 工具烘焙）`);
  }
  if (baseline.nativeGenerator !== GENERATOR) {
    throw new BakeError(`${MEDIA_INDEX} 的 nativeGenerator 应为 ${GENERATOR}`);
  }
  const native = baseline.generation && baseline.generation.native;
  if (!native || typeof native !== "object" || native.generator !== GENERATOR) {
    throw new BakeError(`${MEDIA_INDEX} 的 generation.native 缺失或 generation.native.generator != ${GENERATOR}`);
  }
  if (!baseline.project.attribution || !baseline.project.attribution.includes(GENERATOR)) {
    throw new BakeError(`${MEDIA_INDEX} 的 project.attribution 应说明 ${GENERATOR}`);
  }
  if (!baseline.coverage || !Array.isArray(baseline.coverage.notes)) {
    throw new BakeError(`${MEDIA_INDEX} 的 coverage.notes 缺失`);
  }
}

export function composeIndex({ baseline, project, licenseText, nativeAssets }) {
  validateBaseline(baseline, project, licenseText);
  const gifAssets = new Map();
  for (const asset of baseline.assets || []) {
    if (asset.sourceKind === "gif") {
      if (gifAssets.has(asset.sourceId)) throw new BakeError(`${MEDIA_INDEX} 里 GIF 资产重复: ${asset.sourceId}`);
      gifAssets.set(asset.sourceId, asset);
    }
  }
  const expectedGifIds = gifEffectIds(project);
  const missingGif = expectedGifIds.filter((id) => !gifAssets.has(id));
  if (missingGif.length) {
    throw new BakeError(`${MEDIA_INDEX} 缺少 ${missingGif.length} 条 GIF 资产（${missingGif.join(", ")}）；先运行 python ${GIF_GENERATOR} --checkout <refs>`);
  }
  const excludedReasons = new Map(
    ((baseline.coverage && baseline.coverage.excluded) || []).map((item) => [item.id, item.reason || EXCLUDED_FALLBACK_REASON])
  );
  const assets = [];
  const nativeRendered = [];
  const covered = new Set();
  const excluded = [];
  for (const effect of project.effects) {
    if (nativeAssets.has(effect.id)) {
      assets.push(nativeAssets.get(effect.id));
      nativeRendered.push(effect.id);
      covered.add(effect.id);
    } else if (gifAssets.has(effect.id)) {
      assets.push(gifAssets.get(effect.id));
      covered.add(effect.id);
    } else {
      excluded.push({ id: effect.id, reason: excludedReasons.get(effect.id) || EXCLUDED_FALLBACK_REASON });
    }
  }
  const coverage = {
    catalogEffects: project.effects.length,
    assets: assets.length,
    unmatched: [],
    excluded,
    renderedFromJson: Array.isArray(baseline.coverage.renderedFromJson) ? baseline.coverage.renderedFromJson.slice() : [],
    nativeRendered,
    notes: baseline.coverage.notes.slice(),
  };
  return {
    projectId: PROJECT_ID,
    project: {
      repo: project.repo,
      commit: project.commit,
      license: (project.license && project.license.spdx) || "MIT",
      licenseText,
      attribution: baseline.project.attribution,
    },
    generator: GIF_GENERATOR,
    nativeGenerator: GENERATOR,
    generation: deepCopy(baseline.generation),
    coverage,
    assets,
  };
}

export function indexJsonBytes(index) {
  return Buffer.from(JSON.stringify(index, null, 1) + "\n", "utf8");
}

// ---------------------------------------------------------------------------
// --check 比对
// ---------------------------------------------------------------------------

function describeIndexDiff(committed, expected) {
  const problems = [];
  for (const key of ["projectId", "project", "generator", "nativeGenerator", "generation", "coverage"]) {
    if (JSON.stringify(committed[key]) !== JSON.stringify(expected[key])) problems.push(`DIFF ${MEDIA_INDEX} 的 ${key} 字段与重烘焙结果不一致`);
  }
  const committedAssets = new Map((committed.assets || []).map((asset) => [asset.uid, asset]));
  if (committedAssets.size !== expected.assets.length) {
    problems.push(`DIFF ${MEDIA_INDEX} assets 数量 ${committedAssets.size} != ${expected.assets.length}`);
  }
  if (JSON.stringify((committed.assets || []).map((asset) => asset.uid)) !== JSON.stringify(expected.assets.map((asset) => asset.uid))) {
    problems.push(`DIFF ${MEDIA_INDEX} assets 顺序/uid 与 catalog 顺序不一致`);
  }
  let shown = 0;
  for (const asset of expected.assets) {
    const committedAsset = committedAssets.get(asset.uid);
    if (!committedAsset) {
      if (shown++ < 8) problems.push(`DIFF ${MEDIA_INDEX} 缺少资产 ${asset.uid}`);
    } else if (JSON.stringify(committedAsset) !== JSON.stringify(asset) && shown++ < 8) {
      problems.push(`DIFF ${MEDIA_INDEX} 资产 ${asset.uid} 条目与重烘焙结果不一致`);
    }
  }
  return problems;
}

function checkProducts({ outRoot, index, nativePngs, gifAssetsFromBaseline }) {
  const problems = [];
  const indexPath = join(outRoot, MEDIA_INDEX);
  if (!existsSync(indexPath)) {
    problems.push(`MISSING ${indexPath}`);
  } else {
    const committedText = normalizeLf(readFileSync(indexPath));
    if (!committedText.equals(indexJsonBytes(index))) {
      const committed = JSON.parse(committedText.toString("utf8"));
      problems.push(...describeIndexDiff(committed, index));
      if (!problems.length) problems.push(`DIFF ${indexPath}（重烘焙 JSON 内容不一致）`);
    }
  }
  const mediaDir = join(outRoot, MEDIA_DIR);
  const expectedNames = new Set();
  for (const asset of index.assets) {
    const file = join(outRoot, asset.file);
    expectedNames.add(asset.sourceId + ".png");
    if (!existsSync(file)) {
      problems.push(`MISSING ${file}`);
      continue;
    }
    const committedBytes = readFileSync(file);
    const baked = nativePngs.get(asset.uid);
    if (baked) {
      if (!committedBytes.equals(baked)) problems.push(`DIFF ${file}（重烘焙 PNG 字节不一致）`);
    } else {
      const baselineAsset = gifAssetsFromBaseline.get(asset.uid);
      if (baselineAsset && committedBytes.length !== baselineAsset.bytes) {
        problems.push(`DIFF ${file}（GIF 帧条字节数 ${committedBytes.length} != media index 的 ${baselineAsset.bytes}）`);
      }
    }
  }
  if (existsSync(mediaDir)) {
    for (const name of readdirSync(mediaDir).sort()) {
      if (name.endsWith(".png") && !expectedNames.has(name)) problems.push(`STALE ${join(mediaDir, name)}（JSON 里没有对应资产）`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

function formatAssetLine(asset) {
  return `  ${asset.uid.padEnd(38)} ${String(asset.frames).padStart(2)}f ${asset.width}x${asset.height} ` +
    `${formatBytes(asset.bytes).padStart(8)} colorType=${asset.colorType} ${asset.sourcePath}`;
}

function findBaseline(outRoot) {
  const file = join(outRoot, MEDIA_INDEX);
  if (!existsSync(file)) return null;
  try {
    return readJson(file);
  } catch (err) {
    throw new BakeError(`${file} 不是合法 JSON: ${err.message}`);
  }
}

async function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    console.log("用法: node gallery/tools/bake-beanfx-native.mjs [--check] [--all] [--checkout <dir>] [--out <worktree>]");
    return 0;
  }
  const outRoot = resolve(options.out || ROOT);
  const project = catalogProject(outRoot);
  const checkout = resolveCheckout(outRoot, options.checkout);
  const commit = verifyCheckoutCommit(checkout, project.commit);
  const licensePath = join(checkout, (project.license && project.license.path) || "LICENSE");
  if (!existsSync(licensePath)) throw new BakeError(`${PROJECT_ID}: 固定检出缺少 LICENSE（${licensePath}）`);
  const licenseText = readTextLf(licensePath);
  const baseline = findBaseline(outRoot);
  if (!baseline) throw new BakeError(`缺少已提交的 ${MEDIA_INDEX}；先恢复 GIF 3 条资产的 media index 再运行本工具`);

  const expectedNativeIds = nativeEffectIds(project);
  if (expectedNativeIds.length !== 2) {
    throw new BakeError(`catalog 中可由 docs/beanfx.js 播放的 demo 应为 2 条，实际 ${expectedNativeIds.length} 条`);
  }
  const nativeEffects = project.effects.filter((effect) => expectedNativeIds.includes(effect.id));
  const chrome = findChrome();
  if (!chrome) {
    throw new BakeError(
      "找不到 Chrome/Chromium：设置 CHROME_PATH，或安装到 C:/Program Files/Google/Chrome/Application/chrome.exe；" +
        "本工具的 BeanFX 帧必须在 headless Chrome 里用官方 docs/beanfx.js 运行时烘焙"
    );
  }

  const baselineNative = new Map(
    (baseline.assets || []).filter((asset) => asset.sourceKind === SOURCE_KIND).map((asset) => [asset.sourceId, asset])
  );
  const isMissing = (effect) => {
    const asset = baselineNative.get(effect.id);
    return !asset || !existsSync(join(outRoot, asset.file));
  };
  const toBake = options.check || options.all ? nativeEffects : nativeEffects.filter(isMissing);
  const reuse = nativeEffects.filter((effect) => !toBake.includes(effect));

  const workdir = mkdtempSync(join(tmpdir(), "beanfx-native-"));
  const nativeAssets = new Map();
  const nativePngs = new Map();
  try {
    // 一次 Chrome 启动内依次导航烘焙（每个 demo 一个本地临时 file:// 页面，全部内联、不联网）。
    if (toBake.length) {
      await withChrome(chrome, workdir, async (bakePage) => {
        for (const effect of toBake) {
          const { asset, png } = await bakeDemo(effect, { checkout, workdir, bakePage });
          nativeAssets.set(effect.id, asset);
          nativePngs.set(asset.uid, png);
          if (!options.check) console.log(formatAssetLine(asset));
        }
      });
    }
    for (const effect of reuse) {
      const asset = baselineNative.get(effect.id);
      if (!asset) throw new BakeError(`${PROJECT_ID}:${effect.id}: 缺少已提交的原生资产条目（用 --all 重烘焙）`);
      nativeAssets.set(effect.id, asset);
      if (!options.check) console.log(`  ${asset.uid.padEnd(38)} 跳过（已烘焙；--all 可全部重烘焙）`);
    }

    const index = composeIndex({ baseline, project, licenseText, nativeAssets });
    const nativeBytes = index.assets.filter((asset) => asset.sourceKind === SOURCE_KIND).reduce((sum, asset) => sum + asset.bytes, 0);

    if (options.check) {
      const problems = checkProducts({
        outRoot,
        index,
        nativePngs,
        gifAssetsFromBaseline: new Map((baseline.assets || []).map((asset) => [asset.uid, asset])),
      });
      if (problems.length) {
        for (const problem of problems.slice(0, 20)) console.error(`[beanfx-native] CHECK FAIL ${problem}`);
        console.error(`[beanfx-native] --check 失败：${problems.length} 处与已提交产物不一致（重跑烘焙后提交）`);
        return 1;
      }
      console.log(
        `[beanfx-native] --check ok：${index.assets.length} 个资产（2 条原生在 headless Chrome 里逐字节重烘焙 + 3 条 GIF 条目校验）与 ${outRoot} 一致` +
          ` · 原生 ${formatBytes(nativeBytes)} · 提交 ${commit}`
      );
      return 0;
    }

    const mediaDir = join(outRoot, MEDIA_DIR);
    mkdirSync(mediaDir, { recursive: true });
    for (const [uid, png] of nativePngs) {
      const asset = index.assets.find((item) => item.uid === uid);
      writeFileSync(join(outRoot, asset.file), png);
    }
    const expectedNames = new Set(index.assets.map((asset) => asset.sourceId + ".png"));
    for (const name of readdirSync(mediaDir).sort()) {
      if (name.endsWith(".png") && !expectedNames.has(name)) {
        rmSync(join(mediaDir, name));
        console.log(`[beanfx-native] 删除多余帧条 ${MEDIA_DIR}/${name}`);
      }
    }
    writeFileSync(join(outRoot, MEDIA_INDEX), indexJsonBytes(index));
    console.log(
      `[beanfx-native] 写入 ${MEDIA_INDEX}（${index.assets.length} assets / ${index.coverage.catalogEffects} catalog）` +
        ` 与 ${nativePngs.size} 张新帧条；原生 ${formatBytes(nativeBytes)}`
    );
    return 0;
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      if (err instanceof BakeError) {
        console.error(`[beanfx-native] ERROR ${err.message}`);
        process.exitCode = 1;
      } else {
        console.error(err);
        process.exitCode = 1;
      }
    });
}