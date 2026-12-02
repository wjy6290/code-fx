// Pixel VFX Codex —— 画廊构建期来源适配器（Node，无实时播放器，提供目录元数据 + 代表性的离线预览帧）。
//
// 上游：https://github.com/888wing/pixel-vfx-codex  固定版本 7636ee640563ecdb018e3afb6e8a92f260e4f4bc
// 许可：MIT（LICENSE 全文含 00GameDevs 与 pixel-plays 的第三方声明；README 顶部另有署名）。
// 本文件只写元数据：不复制上游源码、不在导入期访问 DOM、不依赖画廊构建的其他模块。
// 离线预览帧由 gallery/tools/bake-codex-previews.mjs 用上游 PXFX 软件渲染器烘焙（2D 相机），
// 条目里的 offline.* 由 gallery/previews/pixel-vfx-codex/index.json 校验后写入（保证两边一致）。
//
// 目录事实（固定版本实测）：
//   data/meta.json 138 条 = 64 条 00GameDevs 重制 + ultimate 28 + mass 10 + scale 12 + twist 12 + armory 12；
//   fx/ 下 138 个 PXFX.define 文件，engine/pxfx.js 是纯 JS 软件渲染器（Node vm 里可直接渲染）。
//
// 相机口径：画廊侧统一用 2D 镜头（160×100，12 fps 步进，夜景底色）——离线资产最小、与 pixelfx 像素卡片同尺寸；
// 25D 相机实测 8 条要 ~1.7 MB，超出 1.5 MB 预算，故不采用。所有条目（含仅索引条目）都标 cameraMode:"2d"。
//
// 舞台：`prepare({ root, checkoutDir, expectCommit })` 的 checkoutDir 缺省为
// `<root>/work/reference/pixel-vfx-codex`；缺失或 HEAD 不符时 throw，message 带修复命令。

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

export const PROJECT_ID = "pixel-vfx-codex";
export const REPO = "https://github.com/888wing/pixel-vfx-codex";
export const PINNED_COMMIT = "7636ee640563ecdb018e3afb6e8a92f260e4f4bc";
export const LICENSE = Object.freeze({
  id: "MIT",
  holder: "Pixel VFX Codex contributors",
  thirdParty: Object.freeze([
    { id: "MIT", holder: "00GameDevs (@00vchannel)" },
    { id: "MIT", holder: "Amir Mushich (pixel-plays)" },
  ]),
});

/** 官方演示站（固定版本 app.js 支持 `#<id>` 深链：读取 location.hash 并 openDetail，已核对）。 */
export const SITE_URL = "https://888wing.github.io/pixel-vfx-codex/";

/** 画廊分类口径（13 类里有 5 类是本来源新增：beams/areas/vortexes/domains/summons）。 */
export const CATEGORY_MAP = Object.freeze({
  // 源 meta.category -> 画廊分类键（显式映射表；不按名称猜测）
  projectile: "projectiles", // 弹道
  beam: "beams", // 光束（新增；契约 §4 明确不并入 lightning，也不默认进 scifi）
  area: "areas", // 范围（新增：AoE 法阵/场地/大范围法术）
  burst: "explosions", // 爆炸
  vortex: "vortexes", // 漩涡（新增）
  smoke: "weather", // 天气（烟雾/贴地雾/汽柱）
  shield: "status", // 状态（护盾/护壁）
  portal: "spawn", // 生成/死亡（传送门）
  environment: "nature", // 自然（草地/环境改写）
  screen: "ui", // 界面（全屏像素操作：冲击帧/降分辨率/橡皮擦）
  slash: "melee", // 近战（斩击）
  strike: "melee", // 近战（打击）
  domain: "domains", // 领域（新增：整个画面换成另一个世界）
  summon: "summons", // 召唤（新增：召唤物/召唤武器）
  aura: "status", // 状态（光环护体）
  enchant: "moves", // 招式（武裝/附魔武技）
});

/** 新增分类的中文标签，供画廊 UI 补 label（其余沿用 pixelfx 21 类）。 */
export const NEW_CATEGORY_LABELS = Object.freeze({
  beams: "光束",
  areas: "范围",
  vortexes: "漩涡",
  domains: "领域",
  summons: "召唤",
});

/** 源 meta.category 全集（映射表必须覆盖；测试会核对）。 */
export const SOURCE_CATEGORIES = Object.freeze(Object.keys(CATEGORY_MAP));

/** pack 全集：meta.pack 缺省 = library（64 条 00GameDevs 重制版）。 */
export const PACKS = Object.freeze(["library", "ultimate", "mass", "scale", "twist", "armory"]);
export const PACK_LABELS = Object.freeze({
  library: "特效库",
  ultimate: "必杀技",
  mass: "群体魔法",
  scale: "十百千萬",
  twist: "反轉",
  armory: "武裝",
});

// ---- 离线预览参数（烘焙脚本与测试共用，改这里即改口径） -------------------
export const PREVIEW_DIR = "gallery/previews/pixel-vfx-codex"; // repo 相对路径
export const PREVIEW_CAMERA_MODE = "2d";
export const PREVIEW_SIZE = Object.freeze([160, 100]);
export const PREVIEW_ORIGIN = Object.freeze([80, 85]);
export const PREVIEW_FPS = 12; // 2D 镜头的步进帧率（PXFX.MODES['2d'].fps === 12）
export const PREVIEW_NIGHT = true; // 画廊是深色主题，用官方支持的夜景底色，帧与卡片底色融合
export const PREVIEW_MAX_FRAMES = 60;
export const PREVIEW_BUDGET_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MiB

/**
 * 8 条代表性离线预览（覆盖 6 个 pack 与 8 个不同分类）。
 * twist/armory 的条目时序长（5.6–6.2 s）：12 fps 会超 60 帧上限，故按 9 fps 采样到 ≤60 帧；
 * 其余 6 条按 2D 原生 12 fps。
 */
export const OFFLINE_PREVIEWS = Object.freeze([
  { sourceId: "fireball", fps: 12, reason: "招牌条目：00GameDevs 火球重制，projectile 的代表" },
  { sourceId: "fire-explosion", fps: 12, reason: "library 爆炸：00GameDevs 白热炎爆，burst 的代表" },
  { sourceId: "continuous-beam", fps: 12, reason: "library 光束：持续光束 + 端点火花，beam 的代表" },
  { sourceId: "white-silence", fps: 12, reason: "ultimate 领域：白寂霜葬，六段式大招与全屏领域" },
  { sourceId: "skyfall", fps: 12, reason: "mass 群体魔法：天墜星陨石清洗 30–60 敌兵" },
  { sourceId: "blade-nova", fps: 12, reason: "scale 十百千萬：迴旋刃環，扇面命中与击杀计数" },
  { sourceId: "map-fold", fps: 9, reason: "twist 反转：摺地，整个战场像纸一样折起（时长 5.6 s，9 fps 采样）" },
  { sourceId: "endless-blade", fps: 9, reason: "armory 武裝：無盡劍，传送门出剑横扫（时长 6.2 s，9 fps 采样）" },
]);

const HERE = dirname(fileURLToPath(import.meta.url));
/** 本模块所在 repo 根（gallery/sources/ 的上两级）。 */
export const MODULE_ROOT = resolve(HERE, "..", "..");

const BAKER_CMD = "node gallery/tools/bake-codex-previews.mjs";
const FETCH_CMD = `node tools/fetch-references.mjs --only ${PROJECT_ID} --pinned --out work/reference`;

// ---- checkout 解析与固定 SHA 核对 -----------------------------------------

export function resolveCheckoutDir({ root = MODULE_ROOT, checkoutDir } = {}) {
  return resolve(checkoutDir || join(root, "work", "reference", PROJECT_ID));
}

export function repairCheckoutCommand(dir) {
  return [
    `# 缺 checkout 时：${FETCH_CMD}`,
    `# 或手动：git clone ${REPO}.git "${dir}" && git -C "${dir}" checkout ${PINNED_COMMIT}`,
  ].join("\n");
}

/**
 * 核对 checkout 存在且 HEAD == expectCommit（默认 PINNED_COMMIT）。不通过时 throw，message 带修复命令。
 * 返回 { dir, commit }。烘焙脚本与测试也用它，保证三条路径口径一致。
 */
export function verifyCheckout({ root = MODULE_ROOT, checkoutDir, expectCommit = PINNED_COMMIT } = {}) {
  const dir = resolveCheckoutDir({ root, checkoutDir });
  const expect = expectCommit || PINNED_COMMIT;
  if (!existsSync(join(dir, "engine", "pxfx.js"))) {
    throw new Error(`[${PROJECT_ID}] checkout 不存在或缺少 engine/pxfx.js：${dir}\n${repairCheckoutCommand(dir)}`);
  }
  let head;
  try {
    head = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch (err) {
    throw new Error(
      `[${PROJECT_ID}] 无法读取 checkout 的 git HEAD：${dir}（${String((err && err.message) || err).split("\n")[0]}）\n` +
        repairCheckoutCommand(dir)
    );
  }
  if (head !== expect) {
    throw new Error(
      `[${PROJECT_ID}] checkout 版本不符：${dir}\n  实际 HEAD: ${head}\n  期望 HEAD: ${expect}\n` +
        `  修复：git -C "${dir}" fetch origin && git -C "${dir}" checkout ${expect}`
    );
  }
  return { dir, commit: head };
}

// ---- 上游脚本加载（独立 vm context，可重复） ------------------------------

/**
 * 在全新的 vm context 里按 pxpfx.js -> kit.js -> fx/*.js 的顺序加载固定版本，返回
 * { PXFX, fxFiles, loadErrors }。每次调用都是新 context，不污染宿主全局、可重复调用。
 */
export function loadCodex(checkoutDir) {
  const dir = resolve(checkoutDir);
  if (!existsSync(join(dir, "engine", "pxfx.js"))) throw new Error(`[${PROJECT_ID}] 缺少引擎：${join(dir, "engine", "pxfx.js")}`);
  const sandbox = { console };
  const context = vm.createContext(sandbox);
  for (const rel of ["engine/pxfx.js", "engine/kit.js"]) {
    vm.runInContext(readFileSync(join(dir, rel), "utf8"), context, { filename: rel });
  }
  const fxDir = join(dir, "fx");
  const fxFiles = readdirSync(fxDir)
    .filter((f) => f.endsWith(".js"))
    .sort();
  const loadErrors = [];
  for (const file of fxFiles) {
    try {
      vm.runInContext(readFileSync(join(fxDir, file), "utf8"), context, { filename: "fx/" + file });
    } catch (err) {
      loadErrors.push({ file: "fx/" + file, error: String((err && err.message) || err) });
    }
  }
  const PXFX = sandbox.PXFX;
  if (!PXFX || typeof PXFX.get !== "function" || typeof PXFX.timing !== "function") {
    throw new Error(`[${PROJECT_ID}] 上游引擎没有导出预期的 PXFX API（get/timing）：${dir}`);
  }
  return { PXFX, fxFiles, loadErrors };
}

export function readMeta(checkoutDir) {
  const file = join(resolve(checkoutDir), "data", "meta.json");
  let list;
  try {
    list = JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`[${PROJECT_ID}] 无法解析 ${file}：${String((err && err.message) || err)}`);
  }
  if (!Array.isArray(list)) throw new Error(`[${PROJECT_ID}] data/meta.json 不是数组：${file}`);
  return list;
}

function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

// ---- 条目字段 -------------------------------------------------------------

const truncateChars = (text, max) => {
  const chars = Array.from(String(text == null ? "" : text).replace(/\s+/g, " ").trim());
  return chars.length > max ? chars.slice(0, max).join("") + "…" : chars.join("");
};

export function buildEntry({ meta, duration, pack }) {
  const category = CATEGORY_MAP[meta.category];
  if (!category) throw new Error(`[${PROJECT_ID}] 源分类没有映射：meta.category=${JSON.stringify(meta.category)}（条目 ${meta.id}）`);
  const tags = new Set();
  for (const school of meta.schools || []) if (school) tags.add(String(school));
  tags.add(`pack:${pack}`);
  for (const tag of String(meta.tags || "").split(/\s+/)) if (tag) tags.add(tag);
  tags.add("codex");
  tags.add(`codex:${pack}`);
  // 额外保留源分类标记，画廊可按来源自己的 16 类检索（不影响 gallery category 映射）
  tags.add(`codex-cat:${meta.category}`);
  return {
    sourceId: meta.id,
    id: `${PROJECT_ID}:${meta.id}`,
    name: meta.zh || meta.en || meta.id,
    nameEn: meta.en || meta.id,
    desc: truncateChars(meta.descZh || meta.descEn || "", 80),
    descEn: truncateChars(meta.descEn || "", 140),
    style: "pixel",
    category,
    sourceCategory: meta.category,
    tags: [...tags],
    duration,
    loop: false,
    size: [...PREVIEW_SIZE],
    origin: [...PREVIEW_ORIGIN],
    fps: PREVIEW_FPS,
    cameraMode: PREVIEW_CAMERA_MODE,
    sourcePath: `fx/${meta.id}.js`,
    previewUrl: `${SITE_URL}#${encodeURIComponent(meta.id)}`,
    license: LICENSE.id,
    thirdParty: LICENSE.thirdParty.map((p) => `${p.holder} (${p.id})`),
  };
}

// ---- 离线预览资产（index.json -> entries.offline） ------------------------

function pngHeader(file) {
  const buf = readFileSync(file);
  if (buf.length < 33) return null;
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i++) if (buf[i] !== sig[i]) return null;
  // IHDR 从偏移 8 开始：8 长度 + 4 类型 + 13 数据
  const chunkType = buf.toString("ascii", 12, 16);
  if (chunkType !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bitDepth: buf[24], colorType: buf[25], bytes: buf.length };
}

function relRepoPath(root, absPath) {
  return relative(root, absPath).split(sep).join("/");
}

/**
 * 读取并校验烘焙产物 index.json，返回 { index, offlineById, totalBytes, totalFrames, files }。
 * 校验失败 throw（message 带重新烘焙命令）：这样画廊构建不可能把过期/损坏的资产内嵌进 HTML。
 */
export function readPreviewIndex({ root = MODULE_ROOT, checkoutDir, commit, entries }) {
  const dir = join(root, PREVIEW_DIR);
  const indexPath = join(dir, "index.json");
  if (!existsSync(indexPath)) {
    throw new Error(`[${PROJECT_ID}] 缺少离线预览索引：${indexPath}\n  先烘焙：${BAKER_CMD}`);
  }
  let index;
  try {
    index = JSON.parse(readFileSync(indexPath, "utf8"));
  } catch (err) {
    throw new Error(`[${PROJECT_ID}] 无法解析 ${indexPath}（${String((err && err.message) || err)}）；重新烘焙：${BAKER_CMD}`);
  }
  if (index.project !== PROJECT_ID) throw new Error(`[${PROJECT_ID}] index.json project=${JSON.stringify(index.project)}，应为 ${PROJECT_ID}；重新烘焙：${BAKER_CMD}`);
  if (index.commit !== commit) {
    throw new Error(
      `[${PROJECT_ID}] 离线预览由 ${index.commit} 烘焙，当前 checkout 是 ${commit}。重新烘焙：${BAKER_CMD}`
    );
  }
  if (index.cameraMode !== PREVIEW_CAMERA_MODE) {
    throw new Error(`[${PROJECT_ID}] 离线预览相机模式 ${JSON.stringify(index.cameraMode)}，应为 ${PREVIEW_CAMERA_MODE}；重新烘焙：${BAKER_CMD}`);
  }
  const entryBySourceId = new Map(entries.map((e) => [e.sourceId, e]));
  const expectedIds = new Set(OFFLINE_PREVIEWS.map((p) => p.sourceId));
  const assets = Array.isArray(index.assets) ? index.assets : [];
  const totalBytes = assets.reduce((sum, a) => sum + (Number(a.bytes) || 0), 0);
  if (totalBytes > PREVIEW_BUDGET_BYTES) {
    throw new Error(
      `[${PROJECT_ID}] 离线资产 ${totalBytes} 字节超过预算 ${PREVIEW_BUDGET_BYTES}（1.5 MiB）。减少条目或降低帧率后重新烘焙：${BAKER_CMD}`
    );
  }
  const byId = new Map();
  for (const asset of assets) byId.set(asset.id, asset);
  for (const id of expectedIds) if (!byId.has(id)) throw new Error(`[${PROJECT_ID}] index.json 缺少离线资产 ${id}；重新烘焙：${BAKER_CMD}`);
  for (const id of byId.keys()) if (!expectedIds.has(id)) throw new Error(`[${PROJECT_ID}] index.json 有未声明的离线资产 ${id}；重新烘焙：${BAKER_CMD}`);

  const offlineById = new Map();
  let totalFrames = 0;
  for (const sel of OFFLINE_PREVIEWS) {
    const asset = byId.get(sel.sourceId);
    const entry = entryBySourceId.get(sel.sourceId);
    if (!entry) throw new Error(`[${PROJECT_ID}] 离线资产 ${sel.sourceId} 不在 138 条目录里；重新烘焙：${BAKER_CMD}`);
    if (asset.fps !== sel.fps) throw new Error(`[${PROJECT_ID}] ${sel.sourceId} 的 index fps=${asset.fps}，选择表要求 ${sel.fps}；重新烘焙：${BAKER_CMD}`);
    if (Math.abs(Number(asset.duration) - entry.duration) > 1e-9) {
      throw new Error(
        `[${PROJECT_ID}] ${sel.sourceId} 的 index duration=${asset.duration} 与 timing.length=${entry.duration} 不一致（资产过期）。重新烘焙：${BAKER_CMD}`
      );
    }
    const expectedFrames = Math.ceil(entry.duration * asset.fps);
    if (asset.frames !== expectedFrames) {
      throw new Error(`[${PROJECT_ID}] ${sel.sourceId} 的 index frames=${asset.frames}，应为 ceil(duration*fps)=${expectedFrames}；重新烘焙：${BAKER_CMD}`);
    }
    if (asset.frames < 1 || asset.frames > PREVIEW_MAX_FRAMES) {
      throw new Error(`[${PROJECT_ID}] ${sel.sourceId} 帧数 ${asset.frames} 超出 1..${PREVIEW_MAX_FRAMES}；调整 OFFLINE_PREVIEWS 的 fps；重新烘焙：${BAKER_CMD}`);
    }
    if (!Array.isArray(asset.frameHashes) || asset.frameHashes.length !== asset.frames) {
      throw new Error(`[${PROJECT_ID}] ${sel.sourceId} 的 frameHashes 数量与帧数不符；重新烘焙：${BAKER_CMD}`);
    }
    if (asset.width !== PREVIEW_SIZE[0] || asset.height !== PREVIEW_SIZE[1]) {
      throw new Error(`[${PROJECT_ID}] ${sel.sourceId} 的尺寸 ${asset.width}×${asset.height}，应为 ${PREVIEW_SIZE.join("×")}；重新烘焙：${BAKER_CMD}`);
    }
    const absFile = resolve(join(root, asset.file || ""));
    if (!existsSync(absFile)) throw new Error(`[${PROJECT_ID}] 缺少离线预览 PNG：${absFile}；重新烘焙：${BAKER_CMD}`);
    const info = pngHeader(absFile);
    if (!info) throw new Error(`[${PROJECT_ID}] ${relRepoPath(root, absFile)} 不是有效 PNG；重新烘焙：${BAKER_CMD}`);
    if (info.width !== asset.frames * asset.width || info.height !== asset.height) {
      throw new Error(
        `[${PROJECT_ID}] ${relRepoPath(root, absFile)} 尺寸 ${info.width}×${info.height}，应为 ${asset.frames * asset.width}×${asset.height}；重新烘焙：${BAKER_CMD}`
      );
    }
    if (info.colorType !== 3 && info.colorType !== 2) throw new Error(`[${PROJECT_ID}] ${asset.file} PNG color type=${info.colorType}（应为 3 索引 或 2 RGB）；重新烘焙：${BAKER_CMD}`);
    if (statSync(absFile).size !== asset.bytes) {
      throw new Error(`[${PROJECT_ID}] ${asset.file} 实际 ${statSync(absFile).size} 字节，index 记录 ${asset.bytes}；重新烘焙：${BAKER_CMD}`);
    }
    const fxFile = join(checkoutDir, "fx", `${sel.sourceId}.js`);
    if (!existsSync(fxFile) || sha256File(fxFile) !== asset.sourceSha) {
      throw new Error(`[${PROJECT_ID}] ${sel.sourceId} 的 sourceSha 与固定版本源码不符；重新烘焙：${BAKER_CMD}`);
    }
    totalFrames += asset.frames;
    offlineById.set(sel.sourceId, {
      atlasPath: relRepoPath(root, absFile),
      width: asset.width,
      height: asset.height,
      frames: asset.frames,
      fps: asset.fps,
      duration: asset.duration,
      loop: false,
      cameraMode: index.cameraMode,
      night: index.night !== false,
      sourceSha: asset.sourceSha,
    });
  }
  return { index, offlineById, totalBytes, totalFrames };
}

// ---- 许可正文（LICENSE / README / engine 头注释，原文逐字取自固定版本） -----

function readmeSection(readme, marker, endMarker) {
  const start = readme.indexOf(marker);
  if (start < 0) return null;
  const end = endMarker ? readme.indexOf(endMarker, start) : -1;
  return readme.slice(start, end < 0 ? undefined : end).trim();
}

function buildNotices({ checkoutDir, commit, offline }) {
  // 统一换行便于内嵌进 HTML <pre>；文字内容与固定版本逐字一致（只替换 CRLF）。
  const readText = (rel) => readFileSync(join(checkoutDir, rel), "utf8").replace(/\r\n/g, "\n");
  const license = readText("LICENSE").trim();
  const readme = readText("README.md");
  const engine = readText("engine/pxfx.js");
  const topAttribution = readmeSection(readme, "The effects are pixel-art reinterpretations", "\n\n") || "";
  const credits = readmeSection(readme, "## Credits and license", "\n---") || "";
  const engineHeaderMatch = engine.match(/^\/\*[\s\S]*?\*\//m);
  const engineHeader = engineHeaderMatch ? engineHeaderMatch[0].trim() : "";
  const previewList = offline.map((p) => `  - ${p.id}（${p.frames} 帧 @ ${p.fps} fps，${p.duration.toFixed(2)} s）`).join("\n");
  return [
    {
      title: "Pixel VFX Codex · MIT 许可全文（含 00GameDevs / pixel-plays 第三方声明）",
      text: license,
    },
    {
      title: "Pixel VFX Codex · README 署名（作品与技术来源）",
      text:
        `来源：${REPO} @ ${commit}\nREADME.md 摘录（原文）：\n\n` +
        [topAttribution, credits].filter(Boolean).join("\n\n"),
    },
    {
      title: "Pixel VFX Codex · PXFX 引擎头注释（MIT / pixel-plays）",
      text: `来源：${REPO} @ ${commit} · engine/pxfx.js 文件头原文：\n\n${engineHeader}`,
    },
    {
      title: "Pixel VFX Codex · 离线预览帧出处与署名",
      text:
        `本画廊内嵌的 ${offline.length} 条 Pixel VFX Codex「离线预览」帧（gallery/previews/pixel-vfx-codex/*.png）\n` +
        `由上游固定版本 ${commit} 的 PXFX 软件渲染器在构建期离线烘焙（${BAKER_CMD}，相机 ${PREVIEW_CAMERA_MODE}，\n` +
        `${PREVIEW_SIZE.join("×")}${PREVIEW_NIGHT ? "，夜景底色" : ""}），只是预渲染产物，不随本仓库分发上游源码。\n` +
        `原始特效、引擎与素材：Pixel VFX Codex，MIT，© Pixel VFX Codex contributors（${REPO}）。\n` +
        `其中 64 条特效的设计源自 00GameDevs VFX 库（MIT，© 00GameDevs @00vchannel），渲染规则源自 pixel-plays（MIT，© Amir Mushich）。\n` +
        `00GameDevs 的网站 UI、品牌、头像与宣传图不在许可范围，未在此使用；pixel-plays 的音乐不在 MIT 范围，未使用。\n` +
        `完整许可与第三方声明见上方的 LICENSE 全文。条目清单：\n${previewList}`,
    },
  ];
}

// ---- prepare --------------------------------------------------------------

/**
 * 画廊构建入口。返回 { commit, entries, runtimeModule, notices, warnings, stats }。
 * entries：138 条构建期元数据（含 8 条 offline）；runtimeModule 恒为 null（无实时播放器）。
 */
export async function prepare({ root = MODULE_ROOT, checkoutDir, expectCommit = PINNED_COMMIT } = {}) {
  const { dir, commit } = verifyCheckout({ root, checkoutDir, expectCommit });
  const checkout = dir;
  const meta = readMeta(checkout);
  const { PXFX, fxFiles, loadErrors } = loadCodex(checkout);

  if (loadErrors.length) {
    throw new Error(
      `[${PROJECT_ID}] ${loadErrors.length} 个 fx 文件无法加载（固定版本应全部可加载）：\n` +
        loadErrors.slice(0, 5).map((e) => `  ${e.file}: ${e.error}`).join("\n") +
        `\n检查 checkout：${checkout}（期望 ${PINNED_COMMIT}）`
    );
  }
  if (fxFiles.length !== meta.length) {
    throw new Error(`[${PROJECT_ID}] fx/ 文件数 ${fxFiles.length} ≠ data/meta.json 条目数 ${meta.length}（checkout ${checkout}）`);
  }
  const defs = PXFX.all();
  const defIds = new Set(defs.map((d) => d.id));
  const metaIds = new Set(meta.map((m) => m.id));
  const missingDefs = [...metaIds].filter((id) => !defIds.has(id));
  const missingMeta = [...defIds].filter((id) => !metaIds.has(id));
  if (missingDefs.length || missingMeta.length || metaIds.size !== meta.length) {
    throw new Error(
      `[${PROJECT_ID}] meta.json 与 PXFX 定义不是一一对应：` +
        `meta 有定义缺失 [${missingDefs.slice(0, 5)}]，定义有 meta 缺失 [${missingMeta.slice(0, 5)}]`
    );
  }

  const timingById = new Map();
  const entries = meta.map((m) => {
    const def = PXFX.get(m.id);
    const timing = PXFX.timing(def, {});
    timingById.set(m.id, timing);
    const pack = m.pack || "library";
    if (!PACKS.includes(pack)) throw new Error(`[${PROJECT_ID}] 未知 pack=${JSON.stringify(pack)}（条目 ${m.id}）`);
    return buildEntry({ meta: m, duration: timing.length, pack });
  });

  const preview = readPreviewIndex({ root, checkoutDir: checkout, commit, entries });
  for (const entry of entries) {
    const offline = preview.offlineById.get(entry.sourceId);
    if (offline) entry.offline = offline;
  }

  const offlineCount = preview.offlineById.size;
  const packCounts = {};
  for (const m of meta) {
    const pack = m.pack || "library";
    packCounts[pack] = (packCounts[pack] || 0) + 1;
  }
  const categoryCounts = {};
  for (const entry of entries) categoryCounts[entry.category] = (categoryCounts[entry.category] || 0) + 1;

  const stats = {
    total: entries.length,
    live: 0,
    offline: offlineCount,
    indexed: entries.length - offlineCount,
    previewAssets: offlineCount,
    previewBytes: preview.totalBytes,
    previewBudgetBytes: PREVIEW_BUDGET_BYTES,
    previewFrames: preview.totalFrames,
    cameraMode: PREVIEW_CAMERA_MODE,
    previewSize: [...PREVIEW_SIZE],
    previewOrigin: [...PREVIEW_ORIGIN],
    fps: PREVIEW_FPS,
    packs: packCounts,
    categories: categoryCounts,
  };

  const warnings = [
    "Pixel VFX Codex 没有浏览器实时播放器：8 条代表条目提供「离线预览」预渲染帧，其余 130 条提供目录索引与官方演示深链。",
  ];
  const longEntries = OFFLINE_PREVIEWS.filter((p) => p.fps !== PREVIEW_FPS);
  if (longEntries.length) {
    warnings.push(
      `${longEntries.map((p) => p.sourceId).join(" / ")} 的时序长于 5 s，按 ${longEntries[0].fps} fps 采样以满足单条 ≤${PREVIEW_MAX_FRAMES} 帧上限（其余按 2D 原生 ${PREVIEW_FPS} fps）。`
    );
  }

  return {
    commit,
    entries,
    runtimeModule: null,
    notices: buildNotices({ checkoutDir: checkout, commit, offline: offlineEntriesOf(entries) }),
    warnings,
    stats,
  };
}

function offlineEntriesOf(entries) {
  return entries
    .filter((e) => e.offline)
    .map((e) => ({ id: e.sourceId, frames: e.offline.frames, fps: e.offline.fps, duration: e.offline.duration }));
}