#!/usr/bin/env node
/**
 * scan-refs-pixel.mjs —— refs-pixel 调查会话的可重跑枚举 / 校验 / 统计脚本。
 *
 * 覆盖 8 个像素类参考项目：
 *   pixel-composer, pixel-vfx-codex, spritefx, beanfx, pixelbolt, sprite-glow,
 *   pixelforge-ai, pixel-water-demo
 *
 * 输出（可重跑生成）：
 *   work/composition/data/reference-assets-pixel.json    资产数组（CONTRACT §3）
 *   work/composition/data/reference-projects-pixel.json  项目数组（CONTRACT §4）
 *
 * 用法（在 WT 根目录运行）：
 *   node work/composition/scan/scan-refs-pixel.mjs            重新枚举并写 data/*.json
 *   node work/composition/scan/scan-refs-pixel.mjs --check    只校验已存在的 data/*.json
 *   node work/composition/scan/scan-refs-pixel.mjs --stats    只打印统计（要求 data 已存在）
 *   node work/composition/scan/scan-refs-pixel.mjs --project pixel-vfx-codex --stats
 *
 * 参考源码目录解析顺序：主工作区共享目录（只读）→ WT/work/reference/<key>（本会话浅克隆）。
 * 仓库缺失时脚本给出清晰提示，并把对应项目标为 blocked，不伪造枚举结果。
 *
 * 零第三方依赖，Node >= 18；Windows 下亦可用。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(HERE, '..', '..', '..');
const DATA_DIR = path.join(WT, 'work', 'composition', 'data');
const ASSETS_FILE = path.join(DATA_DIR, 'reference-assets-pixel.json');
const PROJECTS_FILE = path.join(DATA_DIR, 'reference-projects-pixel.json');
const SHARED_REF = process.env.CODEFX_SHARED_REFERENCE || path.resolve(WT, '..', '..', 'code-fx', 'work', 'reference');
const LOCAL_REF = path.join(WT, 'work', 'reference');
const TMP = path.join(WT, 'work', 'tmp', 'refs-pixel');
const CATALOG_FILE = path.join(WT, 'work', 'composition', 'data', 'catalog-handoff.json');
let CATALOG_CHECKPOINT = 'unknown';

/* ------------------------------------------------------------------ */
/* 固定的核查结果（2026-12-02，本会话实际 checkout 的完整 SHA）            */
/* ------------------------------------------------------------------ */
const COMMITS = {
  'pixel-composer': '22dd72652220b8c335bbb56bf11351f2e503c5af',
  'pixel-vfx-codex': '7636ee640563ecdb018e3afb6e8a92f260e4f4bc', // = catalog 2e40349
  spritefx: 'e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a',
  beanfx: 'b5b98c6255dcc04c361815e1b6b5070bd44500e5',
  pixelbolt: 'd0c6c810c60f096e781593a2367b703e79162a01',
  'sprite-glow': '20b61d978180372726963760cc8be9aa5d9aa16a',
  'pixelforge-ai': '4db32ed4946c00b408ebb8d088d185f6f353be54', // = catalog 2e40349
  'pixel-water-demo': 'd7f625017342c70516c807d7d2530e4ff7aa4b13',
};

const PROJECT_IDS = [
  'pixel-composer', 'pixel-vfx-codex', 'spritefx', 'beanfx',
  'pixelbolt', 'sprite-glow', 'pixelforge-ai', 'pixel-water-demo',
];

const ENUMS = {
  style: ['pixel', 'cartoon', 'realistic', 'other', 'unknown'],
  category: ['overall', 'layered', 'choreographed', 'unverified'],
  depth: ['source', 'batch', 'sample'],
  arrangement: ['multi', 'single', 'none'],
  form: ['pure', 'sim', 'other', null],
  status: ['available', 'reference-only', 'blocked'],
  section: ['pixel', '2d', '3d', 'anim', 'tools', 'learn'],
  disposition: ['asset-library', 'engine', 'editor', 'tutorial', 'collection', 'duplicate', 'shader-lib', 'demo'],
};

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */
const warnings = [];
const errors = [];

function warn(msg) { warnings.push(msg); }
function fail(msg) { errors.push(msg); }

function readText(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }

function readJson(p) {
  let s = readText(p);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return JSON.parse(s);
}

function exists(p) { try { return fs.existsSync(p); } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

/** 项目仓库根目录：主工作区共享目录优先，其次 WT/work/reference（都是可再生的只读参考）。 */
function refRoot(key) {
  for (const base of [SHARED_REF, LOCAL_REF]) {
    const p = path.join(base, key);
    if (isDir(p)) return p;
  }
  return null;
}

function relPosix(root, abs) { return path.relative(root, abs).split(path.sep).join('/'); }

function walkFiles(dir, pred, out = []) {
  if (!isDir(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, pred, out);
    else if (pred(p)) out.push(p);
  }
  return out;
}

/** 1 基行号；找不到返回 null。 */
function lineOf(text, re) {
  const m = re.exec(text);
  if (!m) return null;
  return text.slice(0, m.index).split('\n').length;
}

function lineCount(text) { return text.split('\n').length; }

function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function ev(kind, p, lines, note, command) {
  const e = { kind, path: p, lines: lines == null ? '1' : String(lines), note };
  if (command) e.command = command;
  return e;
}

function defaultFeatures(over = {}) {
  return {
    form: null, act: false, drawBack: false, drawPasses: null, emitters: null,
    additiveLight: null, actor: false, loop: null, options: [], ...over,
  };
}

function makeAsset(projectId, effectId, name, sourcePath, opts = {}) {
  const commit = opts.commit || COMMITS[projectId];
  return {
    id: projectId + ':' + effectId,
    projectId,
    effectId,
    name,
    style: opts.style || 'pixel',
    sourcePath,
    commit,
    category: opts.category || 'overall',
    depth: opts.depth || 'batch',
    reason: opts.reason || '',
    evidence: opts.evidence || [],
    standalonePlayable: opts.standalonePlayable ?? false,
    subEffectCount: opts.subEffectCount ?? 0,
    arrangement: opts.arrangement || 'none',
    subEffects: opts.subEffects || [],
    features: opts.features || defaultFeatures(),
    notes: opts.notes || '',
    previewUrl: opts.previewUrl ?? null,
    canonicalEffectId: opts.canonicalEffectId ?? null,
  };
}

function makeProject(id, over) {
  return {
    id,
    repo: over.repo,
    commit: over.commit,
    status: over.status,
    section: over.section || 'pixel',
    license: over.license,
    licenseEvidence: over.licenseEvidence,
    disposition: over.disposition,
    enumeration: over.enumeration,
    checked: over.checked,
    notes: over.notes,
    remaining: over.remaining,
  };
}

/* ------------------------------------------------------------------ */
/* catalog 交接快照（最终交接 2e40349；缺失时回退到本地核查）                    */
/* ------------------------------------------------------------------ */
function loadCatalogCheckpoint() {
  if (!exists(CATALOG_FILE)) return null;
  try {
    const j = readJson(CATALOG_FILE);
    const arr = Array.isArray(j) ? j : (j.projects || []);
    if (j && j.handoff && j.handoff.commit) CATALOG_CHECKPOINT = j.handoff.commit;
    const byId = new Map(arr.map(x => [x.id, x]));
    const codex = byId.get('pixel-vfx-codex');
    const forge = byId.get('pixelforge-ai');
    return {
      checkpoint: CATALOG_CHECKPOINT,
      byId,
      codexEffects: codex && Array.isArray(codex.effects) ? codex.effects : null,
      forgeEffects: forge && Array.isArray(forge.effects) ? forge.effects : null,
    };
  } catch (e) {
    warn(`catalog 检查点读取失败（${CATALOG_FILE}）：${e.message}，回退到本地核查`);
    return null;
  }
}

/** 把 catalog 的 138 条与 data/meta.json 对齐检查。 */
function alignCodexWithCatalog(meta, cat) {
  if (!cat || !cat.codexEffects) {
    warn('catalog 检查点不可用：pixel-vfx-codex 只用 data/meta.json 作为枚举基线');
    return { ok: null, packs: null };
  }
  const catalogIds = cat.codexEffects.map(e => e.id);
  const metaIds = meta.map(m => m.id);
  const cs = new Set(catalogIds), ms = new Set(metaIds);
  const onlyMeta = metaIds.filter(x => !cs.has(x));
  const onlyCatalog = catalogIds.filter(x => !ms.has(x));
  if (onlyMeta.length || onlyCatalog.length) {
    warn(`pixel-vfx-codex 与 catalog (${CATALOG_CHECKPOINT}) 基线不一致：meta-only=${onlyMeta.length} catalog-only=${onlyCatalog.length}`);
  }
  const packs = {};
  for (const e of cat.codexEffects) packs[e.pack || 'game'] = (packs[e.pack || 'game'] || 0) + 1;
  return { ok: onlyMeta.length === 0 && onlyCatalog.length === 0, packs, catalogById: new Map(cat.codexEffects.map(e => [e.id, e])) };
}

/* ------------------------------------------------------------------ */
/* 1) pixel-vfx-codex：138 个 PXFX 定义                                 */
/* ------------------------------------------------------------------ */
function enumPixelVfxCodex(root, cat) {
  if (!root) return { assets: [], total: 0, missing: true };
  const fxDir = path.join(root, 'fx');
  const meta = readJson(path.join(root, 'data', 'meta.json'));
  const fxFiles = fs.readdirSync(fxDir).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3));
  if (meta.length !== 138) warn(`pixel-vfx-codex data/meta.json 条目数=${meta.length}（基线 138）`);
  if (fxFiles.length !== 138) warn(`pixel-vfx-codex fx/*.js 文件数=${fxFiles.length}（基线 138）`);
  const metaIds = new Set(meta.map(m => m.id));
  const extraFiles = fxFiles.filter(f => !metaIds.has(f));
  if (extraFiles.length) warn(`pixel-vfx-codex 有 ${extraFiles.length} 个 fx 文件不在 meta.json：${extraFiles.slice(0, 5).join(',')}`);

  const alignment = alignCodexWithCatalog(meta, cat);

  // 在 vm 上下文中加载引擎，读取每个 def 的真实字段（loop/beats/params/layers/modules）
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(readText(path.join(root, 'engine', 'pxfx.js')), ctx, { filename: 'engine/pxfx.js' });
  vm.runInContext(readText(path.join(root, 'engine', 'kit.js')), ctx, { filename: 'engine/kit.js' });

  // 全量运行时批量结果（work/tmp/refs-pixel/run-codex-batch.mjs 产出，可重跑）
  let runtime = null;
  const runtimeFile = path.join(TMP, 'codex-batch-runtime.json');
  if (exists(runtimeFile)) {
    try { runtime = readJson(runtimeFile); } catch (e) { warn(`codex 批量运行结果解析失败：${e.message}`); }
  }
  const runtimeById = new Map((runtime && runtime.rows || []).map(r => [r.id, r]));

  const manual = new Set(['fireball', 'abyss-flame-dragon', 'skyfall', 'downscale', 'twin-coil']);
  const assets = [];
  for (const m of meta) {
    const id = m.id;
    const file = `fx/${id}.js`;
    const abs = path.join(root, file);
    if (!exists(abs)) { warn(`pixel-vfx-codex 缺少源码文件 ${file}`); continue; }
    const src = readText(abs);
    const drawLine = lineOf(src, /^\s*draw\s*\(/m) || 1;
    const layersLine = lineOf(src, /^\s*layers\s*:/m) || null;
    const modulesLine = lineOf(src, /^\s*modules\s*:/m) || null;
    const beatsLine = lineOf(src, /^\s*beats\s*:/m) || null;

    let def = null;
    try {
      vm.runInContext(src, ctx, { filename: file });
      def = ctx.PXFX.get(id);
      if (!def) warn(`pixel-vfx-codex ${id}：PXFX.get 未返回定义`);
    } catch (e) {
      warn(`pixel-vfx-codex ${id}：vm 加载失败 ${e.message}`);
    }

    const pack = m.pack || 'game';
    const catalogEffect = alignment.catalogById ? alignment.catalogById.get(id) : null;
    const originKind = catalogEffect?.originKind || (pack === 'game' ? 'reinterpretation' : 'original');
    const isManual = manual.has(id);

    const evidence = [ev('static', file, `${drawLine}-${Math.min(drawLine + 2, lineCount(src))}`,
      `批量枚举：PXFX.define 定义单一 draw(p,t) 整体绘制入口（draw 在第 ${drawLine} 行）；layers 数组 ${(def?.layers || []).length} 条位于第 ${layersLine || '?'} 行为 prompt/UI 说明元数据（engine/prompt.js:262 读取，engine/pxfx.js 不消费）；无独立子件入口。`)];
    if (isManual) {
      evidence.push(ev('static', file, `${beatsLine || 1}-${Math.min((layersLine || beatsLine || 2) + 1, lineCount(src))}`,
        `人工复核（${pack} pack 代表样本，完整读取定义头）：beats 第 ${beatsLine || '?'} 行、modules 第 ${modulesLine || '无'} 行、layers 第 ${layersLine || '?'} 行；仍是单一 draw 入口，模块为 engine/kit.js 通用能力，不可独立调度。`));
    }
    const rt = runtimeById.get(id);
    if (rt && rt.status === 'ok') {
      evidence.push(ev('runtime', file, String(drawLine),
        `批量运行：vm 加载 engine/pxfx.js+engine/kit.js+fx/${id}.js，渲染 8 帧（3D+2.5D）非空 ${rt.litFrames}/${rt.frames}；全量 ${runtime.ok}/${runtime.effects} 通过、0 错误。`,
        `node work/tmp/refs-pixel/run-codex-batch.mjs "${root}" 4 "${runtimeFile}"`));
    } else if (!runtime) {
      evidence.push(ev('runtime', file, String(drawLine),
        '运行时入口可重跑：tools/snap.mjs（Node vm 软件光栅化，无第三方依赖）；本机实跑样本见 notes-refs-pixel-scan.md。',
        `node tools/snap.mjs ${id} --frames 3 --scale 1 --modes 2d`));
    }
    if (id === 'fireball') {
      evidence.push(ev('runtime', file, String(drawLine),
        '人工运行实跑：node tools/snap.mjs fireball --frames 3 --scale 1 --modes 2d 输出 fireball.png（5667 bytes），exit 0；display 2.86s（loop 3.2s，beats cast@0.25 hit@1.48）。',
        'node tools/snap.mjs fireball --frames 3 --scale 1 --modes 2d --out work/tmp/refs-pixel/codex-snap'));
    }

    assets.push(makeAsset('pixel-vfx-codex', id, m.en || m.zh || id, file, {
      category: 'overall',
      depth: isManual ? 'source' : 'batch',
      reason: '单一 PXFX.define 特效：draw(p,t) 为整体纯函数绘制入口；declared layers/modules 只是 prompt 与 UI 的说明数据，引擎不按层拆分，无独立子件模块入口，不能单独实例化子件并按时间/位置调度。',
      evidence,
      standalonePlayable: true,
      features: defaultFeatures({
        form: 'pure',
        drawPasses: 1,
        emitters: null,
        additiveLight: /\bp\.light\s*\(/.test(src),
        actor: false,
        loop: null,
        options: def ? Object.keys(def.params || {}) : [],
      }),
      notes: `pack=${pack}; originKind=${originKind}; durationSec=${m.duration ?? (def ? def.loop : null)}; catalog=${alignment.ok === true ? `${CATALOG_CHECKPOINT} 138/138 对齐` : '本地 data/meta.json 基线'}；layers=${(def?.layers || []).length} 条为 prompt 元数据；modules=${(def?.modules || []).length} 个通用 kit 能力。`,
      previewUrl: catalogEffect?.previewUrl || `https://888wing.github.io/pixel-vfx-codex/#${id}`,
    }));
  }

  return { assets, total: meta.length, alignment, runtime };
}

/* ------------------------------------------------------------------ */
/* 2) spritefx：JSON 规格 → 精灵表（examples 下全部 .json）               */
/* ------------------------------------------------------------------ */
function enumSpritefx(root) {
  if (!root) return { assets: [], total: 0, missing: true };
  const exRoot = path.join(root, 'examples');
  const files = walkFiles(exRoot, p => p.endsWith('.json')).sort();
  const specs = files.map(abs => {
    const j = readJson(abs);
    return { abs, rel: relPosix(root, abs), j, text: readText(abs) };
  });
  const runtimeNote = '实际运行：python -m fx build examples/explosion.json --out <tmp> → "build: 0 faults"，输出 sheets/explosion.png、_emissive、_indexed、explosion.json（exit 0）。';
  const assets = [];
  for (const s of specs) {
    const j = s.j;
    const layers = Array.isArray(j.layers) ? j.layers : [];
    const phases = Array.isArray(j.phases) ? j.phases : [];
    const kinds = layers.map(l => l.kind).filter(Boolean);
    const kindCount = {};
    for (const k of kinds) kindCount[k] = (kindCount[k] || 0) + 1;
    const layered = layers.length >= 2;
    const name = j.name || path.basename(s.rel, '.json');
    const effectId = s.rel.replace(/^examples\//, '').replace(/\.json$/, '');
    const nameLine = lineOf(s.text, /"name"\s*:/) || 1;
    const layersLine = lineOf(s.text, /"layers"\s*:/) || null;
    const phasesLine = lineOf(s.text, /"phases"\s*:/) || null;
    const additive = JSON.stringify(j).includes('"additive": true');
    const evidence = [ev('static', s.rel, `${nameLine}-${Math.min((layersLine || nameLine) + 1, lineCount(s.text))}`,
      `批量枚举：JSON 规格解析；layers=${layers.length}（${JSON.stringify(kindCount)}）位于第 ${layersLine || '?'} 行，phases=${phases.length} 位于第 ${phasesLine || '?'} 行。`)];
    if (effectId === 'explosion') {
      evidence.push(ev('runtime', s.rel, `${layersLine || 1}-${Math.min((layersLine || 1) + 1, lineCount(s.text))}`,
        runtimeNote, 'python -m fx build examples/explosion.json --out work/tmp/refs-pixel/spritefx-out'));
    }
    assets.push(makeAsset('spritefx', effectId, name, s.rel, {
      category: layered ? 'layered' : 'overall',
      depth: effectId === 'explosion' ? 'source' : 'batch',
      reason: layered
        ? `JSON 规格声明 ${layers.length} 个可辨识 layer（${Object.entries(kindCount).map(([k, v]) => k + '×' + v).join('、')}）+ ${phases.length} 个 phase，由 fx/compose.py 统一按 tick 合成；子 layer 无独立可执行入口、不能单独实例化调度。`
        : `JSON 规格只有 ${layers.length} 个 layer（${kinds[0] || '?'}）+ ${phases.length} 个 phase，单一合成入口；无独立子件入口。`,
      evidence,
      standalonePlayable: true,
      features: defaultFeatures({
        form: 'sim',
        drawPasses: layers.length,
        emitters: kinds.filter(k => ['particles', 'bolt', 'stream', 'trail', 'smoke', 'water'].includes(k)).length,
        additiveLight: additive,
        loop: typeof j.loop === 'boolean' ? j.loop : null,
        options: [],
      }),
      notes: `type=${j.type ?? '?'}; fps=${j.fps ?? 30}; phases=${phases.length}; layers=${layers.length}（${Object.entries(kindCount).map(([k, v]) => k + '×' + v).join('、')}）; seed=${j.seed ?? 'null'}；输出 base/add/emissive/indexed 分层精灵表（palette-locked）。`,
      previewUrl: null,
    }));
  }
  return { assets, total: specs.length, runtimeNote };
}

/* ------------------------------------------------------------------ */
/* 3) beanfx：AI 生成像素 VFX 的 Claude Code 插件（样例/提示词）           */
/* ------------------------------------------------------------------ */
function enumBeanfx(root) {
  if (!root) return { assets: [], total: 0, missing: true };
  const readme = readText(path.join(root, 'README.md'));
  const readmeLines = lineCount(readme);
  const promptLines = (rel) => {
    const abs = path.join(root, rel);
    if (!exists(abs)) return '1-1';
    return `1-${lineCount(readText(abs))}`;
  };
  const assets = [];

  const readmeExamples = [
    { slug: 'five-element-sword-array', name: 'Five element sword array', start: 46, end: 59, gif: 'example_sword_array.gif', zh: '五元素剑阵（终极技：五主剑依次生成 + 影剑 + 汇聚终结）' },
    { slug: 'moon-cleaving-blade', name: 'Moon cleaving blade', start: 61, end: 73, gif: 'example_moon_cleaver.gif', zh: '月斩刃（青龙偃月刀劈开悬挂的月亮）' },
    { slug: 'rain-calling', name: 'Rain calling', start: 75, end: 87, gif: 'example_rain_calling.gif', zh: '唤雨（风起云、落雷、玉色雨）' },
  ];
  for (const ex of readmeExamples) {
    assets.push(makeAsset('beanfx', `examples/${ex.slug}`, ex.name, 'README.md', {
      category: 'unverified',
      depth: 'sample',
      reason: '仓库内只有 README 提示词与 media 分支上的演示 GIF（远程 raw 链接），没有该特效的 Rust 源码 / 导出 sheet / 运行产物；本机无 cargo，无法复现。',
      evidence: [ev('static', 'README.md', `${ex.start}-${Math.min(ex.end, readmeLines)}`,
        `人工复核：README「Examples」第 ${ex.start} 行起的提示词（${ex.zh}）；同段只给远程 GIF 链接（raw.githubusercontent.com/baenv/beanfx/media/${ex.gif}），仓库无本地源码。`)],
      standalonePlayable: false,
      features: defaultFeatures(),
      notes: `只有 brief/prompt + 远程演示（${ex.gif}），无 drafts/<name>/ 源码；生成需 Rust cargo + /beanfx skill（插件管线），本机不可运行。`,
      previewUrl: `https://raw.githubusercontent.com/baenv/beanfx/media/${ex.gif}`,
    }));
  }

  const evalCases = [
    { slug: 'hit-spark', name: 'Hit spark (eval)', zh: '32×32、10 帧 @20fps 的命中火花，一次性' },
    { slug: 'ice-sword-slash', name: 'Ice sword slash (eval)', zh: '64×48、约 0.7s 的冰霜剑弧 + 冰碎，一次性' },
    { slug: 'torch-loop', name: 'Wall torch loop (eval)', zh: '32×48、12 帧 @12fps 的循环壁炉火焰' },
  ];
  for (const ec of evalCases) {
    const rel = `plugins/beanfx/evals/${ec.slug}/prompt.md`;
    assets.push(makeAsset('beanfx', `evals/${ec.slug}`, ec.name, rel, {
      category: 'unverified',
      depth: 'sample',
      reason: '该条目是 eval 用例的提示词（brief），仓库不随附 draft 源码或导出产物；评测产物只存在于运行 /beanfx 时的项目目录（gitignored），本机无 cargo 无法生成。',
      evidence: [ev('static', rel, promptLines(rel), `人工复核：eval 提示词 ${ec.zh}；文件只有 frontmatter 与一句 brief，没有实现/产物路径。`)],
      standalonePlayable: false,
      features: defaultFeatures(),
      notes: 'eval 用例（prompt only）；运行需 Rust cargo + /beanfx skill；仓库内 drafts/ 与本地训练素材均 gitignored/未提交。',
      previewUrl: null,
    }));
  }
  return { assets, total: assets.length, readmeExamples: readmeExamples.length, evalCases: evalCases.length };
}

/* ------------------------------------------------------------------ */
/* 4) pixelbolt：pixelforge-fx JSON 源（examples + showcase）             */
/* ------------------------------------------------------------------ */
function enumPixelbolt(root) {
  if (!root) return { assets: [], total: 0, missing: true };
  const files = [
    ...walkFiles(path.join(root, 'examples'), p => p.endsWith('.fx.json')),
    ...walkFiles(path.join(root, 'showcase'), p => p.endsWith('.fx.json')),
  ].sort();
  const assets = [];
  let total = 0;
  const sources = [];
  for (const abs of files) {
    const rel = relPosix(root, abs);
    const text = readText(abs);
    let j;
    try { j = readJson(abs); } catch (e) { warn(`pixelbolt ${rel} 解析失败：${e.message}`); continue; }
    const effects = j.effects && typeof j.effects === 'object' ? j.effects : {};
    const keys = Object.keys(effects);
    const baseId = rel.replace(/\.fx\.json$/, '');
    const multi = keys.length > 1;
    sources.push({ rel, effects: keys.length, width: j.width, height: j.height });
    total += keys.length;
    for (const key of keys) {
      const ef = effects[key] || {};
      const layers = Array.isArray(ef.layers) ? ef.layers : [];
      const emitters = Array.isArray(ef.emitters) ? ef.emitters : [];
      const kindCount = {};
      for (const l of layers) { const k = l.kind || '?'; kindCount[k] = (kindCount[k] || 0) + 1; }
      const components = layers.length + emitters.length;
      const layered = components >= 2;
      const effectId = multi ? `${baseId}/${key}` : baseId;
      const fmtVal = v => (v && typeof v === 'object') ? JSON.stringify(v) : (v ?? '?');
      const keyLine = lineOf(text, new RegExp(`"${escRe(key)}"\\s*:`)) || 1;
      const evidence = [ev('static', rel, `${keyLine}-${Math.min(keyLine + 2, lineCount(text))}`,
        `批量枚举：pixelforge-fx 源内 effects["${key}"]（第 ${keyLine} 行）；layers=${layers.length}（${JSON.stringify(kindCount)}）、emitters=${emitters.length}；${j.width}×${j.height}、frames=${fmtVal(ef.frames)}、duration=${fmtVal(ef.duration)}。`)];
      if (effectId === 'examples/fireball') {
        evidence.push(ev('runtime', rel, String(keyLine),
          '人工运行实跑：node bin/pixelbolt.js compile examples/fireball.fx.json --out <tmp>/fireball.recipe.json（ok=true，64 帧，动画 fireball-{n} 8 帧循环 480ms）→ node bin/pixelbolt.js render <recipe> --out <tmp>/render --gif（写出 fireball.png/atlas/tres/css + 8 张方向 GIF），exit 0。',
          'node bin/pixelbolt.js compile examples/fireball.fx.json --out work/tmp/refs-pixel/pixelbolt-out/fireball/fireball.recipe.json && node bin/pixelbolt.js render work/tmp/refs-pixel/pixelbolt-out/fireball/fireball.recipe.json --out work/tmp/refs-pixel/pixelbolt-out/fireball/render --gif'));
      }
      assets.push(makeAsset('pixelbolt', effectId, key, rel, {
        category: layered ? 'layered' : 'overall',
        depth: effectId === 'examples/fireball' ? 'source' : 'batch',
        reason: layered
          ? `pixelforge-fx 源：${layers.length} 个 shape layer（${Object.entries(kindCount).map(([k, v]) => k + '×' + v).join('、') || '无'}）+ ${emitters.length} 个 emitter，由 src/fx.js 统一编译为单条动画序列；子 layer/emitter 无独立配方入口。`
          : `pixelforge-fx 源：只有 ${layers.length} 个 layer + ${emitters.length} 个 emitter，单一编译入口；无独立子件入口。`,
        evidence,
        standalonePlayable: true,
        features: defaultFeatures({
          form: 'other',
          drawPasses: layers.length,
          emitters: emitters.length,
          loop: typeof ef.loop === 'boolean' ? ef.loop : null,
          options: [],
        }),
        notes: `source 格式 pixelforge-fx v${j.version ?? 1}；需先 compile 再 render（zero-dependency Node CLI）；layers=${layers.length} emitters=${emitters.length}；frames=${fmtVal(ef.frames)} duration=${fmtVal(ef.duration)} loop=${ef.loop ?? '?'}。`,
        previewUrl: null,
      }));
    }
  }
  return { assets, total, sources };
}

/* ------------------------------------------------------------------ */
/* 5) pixel-composer：节点式像素 VFX 编辑器（.pxcc 节点图集合）              */
/* ------------------------------------------------------------------ */
const COMPOSER_EFFECT_COLLECTIONS = [
  '3D/Coin toss', '3D/Extrude',
  'Disappear/Color Remove', 'Disappear/Dissolve', 'Disappear/Explode', 'Disappear/Mosaic',
  'Disappear/TV off', 'Disappear/Vanish',
  'Filter/Glitch', 'Filter/LED Glow', 'Filter/Rim light',
  'Generator/Effects/Explosion', 'Generator/Effects/Lightning', 'Generator/Starfield',
  'Transform/Hit subtle',
  'Warp/Hmmmm', 'Warp/Kaleidoscope', 'Warp/Ripple', 'Warp/Water',
  'Filter/Wave',
];

function enumPixelComposer(root) {
  if (!root) return { assets: [], total: 0, missing: true };
  const collRoot = path.join(root, 'datasrc', 'Collections');
  const files = walkFiles(collRoot, p => p.endsWith('.pxcc')).sort();
  const collections = [];
  for (const abs of files) {
    const rel = relPosix(collRoot, abs).replace(/\.pxcc$/, '');
    let j = null;
    try { j = readJson(abs); } catch (e) { warn(`pixel-composer ${rel} 解析失败：${e.message}`); continue; }
    const nodes = Array.isArray(j.nodes) ? j.nodes : [];
    const types = {};
    for (const n of nodes) { const t = n.type || '?'; types[t] = (types[t] || 0) + 1; }
    collections.push({ rel, abs, nodes, types, version: j.versionStr || '?' });
  }
  const byRel = new Map(collections.map(c => [c.rel, c]));
  const assets = [];
  for (const rel of COMPOSER_EFFECT_COLLECTIONS) {
    const c = byRel.get(rel);
    if (!c) { warn(`pixel-composer 未找到集合 ${rel}`); continue; }
    const n = c.nodes.length;
    const types = Object.entries(c.types).map(([k, v]) => `${k}×${v}`);
    const sourcePath = `datasrc/Collections/${rel}.pxcc`;
    assets.push(makeAsset('pixel-composer', `Collections/${rel}`, rel.split('/').pop(), sourcePath, {
      category: n >= 2 ? 'layered' : 'overall',
      depth: 'sample',
      reason: n >= 2
        ? `节点图集合：${n} 个节点（${types.slice(0, 8).join('、')}）经 Group Input/Output 组成单一集合入口；节点在编辑器内可复用，但没有可脱离 GameMaker 运行时独立实例化/调度的子件入口。`
        : `节点图集合：只有 ${n} 个节点（${types.join('、')}），单一节点入口。`,
      evidence: [ev('static', sourcePath, '1',
        `批量枚举：解析 .pxcc 节点图 JSON（单行，第 1 行）；nodes=${n}，types=${types.join('、')}；Group Input/Output 为集合入口；未运行（本机无 GameMaker Studio 2024.11）。`)],
      standalonePlayable: false,
      features: defaultFeatures({ form: 'other' }),
      notes: `.pxcc 节点图模板（versionStr=${c.version}），可在 Pixel Composer 内编辑/复用；运行与导出需 GameMaker Studio 2024.11（README 要求 2024.11.0.179）；节点可独立摆放在编辑器内，但无 CLI/脚本入口。`,
      previewUrl: null,
    }));
  }
  // 附加统计（写进项目 notes/remaining）
  const pxc = walkFiles(path.join(root, 'datasrc', 'Welcome files'), p => p.endsWith('.pxc')).length;
  const nodeExamples = isDir(path.join(root, 'docs', 'examples'))
    ? fs.readdirSync(path.join(root, 'docs', 'examples'), { withFileTypes: true })
      .filter(e => e.isDirectory())
      .reduce((a, d) => a + fs.readdirSync(path.join(root, 'docs', 'examples', d.name), { withFileTypes: true }).filter(e => e.isDirectory()).length, 0)
    : 0;
  const presets = walkFiles(path.join(root, 'datasrc', 'Presets'), () => true).length;
  return { assets, total: collections.length, collections, pxc, nodeExamples, presets };
}

/* ------------------------------------------------------------------ */
/* 6) sprite-glow：Unity HDR 描边发光 shader + 示例场景                    */
/* ------------------------------------------------------------------ */
function enumSpriteGlow(root) {
  if (!root) return { assets: [], total: 0, missing: true };
  const shaderRel = 'Assets/SpriteGlow/Resources/SpriteGlow/Shaders/SpriteOutline.shader';
  const effectRel = 'Assets/SpriteGlow/Runtime/SpriteGlowEffect.cs';
  const matRel = 'Assets/Materials/SpriteOutline.mat';
  const demoRel = 'Assets/Scenes/Demo.unity';
  const animSceneRel = 'Assets/Scenes/TestAnimation.unity';
  const animRel = 'Assets/Animations/GlowAnimationTest.anim';
  for (const r of [shaderRel, effectRel, matRel, demoRel, animSceneRel, animRel]) {
    if (!exists(path.join(root, r))) warn(`sprite-glow 缺少 ${r}`);
  }

  const assets = [];
  assets.push(makeAsset('sprite-glow', 'shaders/SpriteOutline', 'HDR sprite outline glow shader', shaderRel, {
    category: 'overall',
    depth: 'sample',
    reason: '单一 Shader "Sprites/Outline"（1 个 Pass，SPRITE_OUTLINE_OUTSIDE 变体）在片元里按 _OutlineSize 采样 alpha 边缘并输出 HDR _OutlineColor；一个整体着色器入口，无独立子件入口。',
    evidence: [
      ev('static', shaderRel, '1-20', '人工复核：shader 声明 HDR 描边参数（[HDR] _OutlineColor 第 17 行、_OutlineSize 第 18 行、_AlphaThreshold 第 19 行；Enable Outline 第 16 行）。'),
      ev('static', shaderRel, '38-50', '单一 Pass（第 38 行）+ multi_compile SPRITE_OUTLINE_OUTSIDE（第 50 行）；发光由 HDR 描边 + Bloom 后处理合成（README:7）。'),
      ev('static', effectRel, '7-27', '运行时组件 SpriteGlowEffect（第 12 行）暴露 GlowColor/GlowBrightness/OutlineWidth（第 15-17 行、23-27 行）。'),
    ],
    standalonePlayable: false,
    features: defaultFeatures({ form: 'other', drawPasses: 1, additiveLight: true, options: [] }),
    notes: '需要 Unity + Bloom 后处理（HDR）才可见；纯 shader 无法在 Node 复现。参数：_OutlineColor(HDR)、_OutlineSize(1-10)、_AlphaThreshold、_IsOutlineEnabled；组件 GlowBrightness(1-10)。',
    previewUrl: 'https://github.com/elringus/sprite-glow',
  }));
  assets.push(makeAsset('sprite-glow', 'materials/SpriteOutline', 'SpriteOutline material preset (HDR glow)', matRel, {
    category: 'overall',
    depth: 'sample',
    reason: 'Material 预设：_IsOutlineEnabled=1、_OutlineSize=3、_OutlineColor=(4.26,16.95,14.46)（HDR >1），是 shader 的一组固定发光参数，无子件。',
    evidence: [ev('static', matRel, '72-87', '人工复核：_IsOutlineEnabled=1（第 72 行）、_OutlineSize=3（第 76 行）、_OutlineColor HDR 值（第 87 行）、m_Shader 指向 SpriteOutline（第 10 行）。')],
    standalonePlayable: false,
    features: defaultFeatures({ form: 'other', drawPasses: 1, additiveLight: true }),
    notes: 'shader 参数预设（HDR outline）；不是独立特效。',
    previewUrl: null,
  }));
  assets.push(makeAsset('sprite-glow', 'scenes/Demo', 'Demo scene: sprite glow', demoRel, {
    category: 'overall',
    depth: 'sample',
    reason: 'Demo.unity 内两个 SpriteRenderer 实例使用 SpriteGlowEffect 序列化参数（glowColor/glowBrightness/outlineWidth），场景展示同一 shader 的发光效果；场景是整体样例，无子特效入口。',
    evidence: [ev('static', demoRel, '324-326', '人工复核：第 324-326 行 glowColor=(0,1,0.957)、glowBrightness=2.53、outlineWidth=1；第 485-487 行为第二实例（白色 glowBrightness=2）。')],
    standalonePlayable: false,
    features: defaultFeatures({ form: 'other', drawPasses: 1, additiveLight: true }),
    notes: 'Unity 场景样例；本机无 Unity，无法运行验证。',
    previewUrl: null,
  }));
  assets.push(makeAsset('sprite-glow', 'scenes/TestAnimation', 'Glow animation test scene', animSceneRel, {
    category: 'overall',
    depth: 'sample',
    reason: 'TestAnimation.unity 用动画曲线驱动 glow 参数（第 285-287 行），展示发光强度随时间变化；同一 shader，单入口。',
    evidence: [
      ev('static', animSceneRel, '285-287', '人工复核：TestAnimation.unity 第 285-287 行 glowColor/glowBrightness=2.3/outlineWidth=1。'),
      ev('static', animRel, '52-53', '人工复核：GlowAnimationTest.anim 对 glowColor.r 有 Legacy 动画曲线（第 52-53 行起，0→1→0）。'),
    ],
    standalonePlayable: false,
    features: defaultFeatures({ form: 'other', drawPasses: 1, additiveLight: true, loop: true }),
    notes: 'glow 参数动画样例（Legacy Animation）；不能脱离 Unity。',
    previewUrl: null,
  }));
  assets.push(makeAsset('sprite-glow', 'animations/GlowAnimationTest', 'Glow animation clip', animRel, {
    category: 'overall',
    depth: 'sample',
    reason: 'Legacy AnimationClip：对 glowColor.r/g/b 做 0→1→0 关键帧（每通道一条 float curve），是 shader 参数的动画样例，无独立子件。',
    evidence: [ev('static', animRel, '1-53', '人工复核：AnimationClip m_Name=GlowAnimationTest（第 7 行）；第 52 行起 attribute: glowColor.r 的 3 段曲线。')],
    standalonePlayable: false,
    features: defaultFeatures({ form: 'other', drawPasses: 1, additiveLight: true, loop: true }),
    notes: 'Legacy 动画片段；驱动 SpriteGlowEffect 参数，不产生独立 VFX。',
    previewUrl: null,
  }));
  return { assets, total: 5 };
}

/* ------------------------------------------------------------------ */
/* 7) pixelforge-ai：收录/再分发 pixelfx 244 条（不建重复资产）             */
/* ------------------------------------------------------------------ */
function enumPixelforgeAi(root, cat) {
  if (!root) return { assets: [], total: 244, missing: true };
  const pkg = readJson(path.join(root, 'package.json'));
  const pkgText = readText(path.join(root, 'package.json'));
  const depLine = lineOf(pkgText, /"pixelfx"\s*:/);
  const bunlock = readText(path.join(root, 'bun.lock'));
  const bunLine = lineOf(bunlock, /"pixelfx":\s*\["pixelfx@github:patch-gg\/pixelfx#/);
  const catalogEffect = cat?.byId?.get('pixelforge-ai');
  const catalogCount = cat?.forgeEffects ? cat.forgeEffects.length : null;
  const catalogCommit = catalogEffect?.commit || null;
  const expectedDep = 'github:patch-gg/pixelfx';
  if (pkg.dependencies?.pixelfx !== expectedDep) warn(`pixelforge-ai package.json pixelfx 依赖=${JSON.stringify(pkg.dependencies?.pixelfx)}（期望 ${expectedDep}）`);
  return {
    assets: [],
    total: catalogCount || 244,
    catalogCount,
    catalogCommit,
    depLine,
    bunLine,
    depSpec: pkg.dependencies?.pixelfx,
    catalogAligned: catalogCount === 244 && catalogCommit === COMMITS['pixelforge-ai'],
  };
}

/* ------------------------------------------------------------------ */
/* 8) pixel-water-demo：Godot 4 像素水 VFX demo                         */
/* ------------------------------------------------------------------ */
function enumPixelWaterDemo(root) {
  if (!root) return { assets: [], total: 0, missing: true };
  const water = 'demo/shaders/water.gdshader';
  const character = 'demo/shaders/character.gdshader';
  const waterfall = 'demo/shaders/waterfall.gdshader';
  const reflection = 'demo/shaders/reflection.gdshader';
  const occlusion = 'demo/shaders/occlusion.gdshader';
  const mainGd = 'demo/scripts/main.gd';
  const params = 'demo/assets/water-parameters.json';
  for (const r of [water, character, waterfall, reflection, occlusion, mainGd, params]) {
    if (!exists(path.join(root, r))) warn(`pixel-water-demo 缺少 ${r}`);
  }
  const shaders = [water, character, waterfall, reflection, occlusion].map(r => `${r}: ${lineCount(readText(path.join(root, r)))} 行`);
  const specs = [
    {
      slug: 'water/surface', name: 'Pixel water surface (transparent basin)',
      path: water, lines: ['4-30'],
      reason: '水面合成着色器（canvas_item 单一 fragment 入口）：采样 seabed/bathymetry 做深浅渐变、取整折射与水下焦散；不同效果是同一 pass 的 uniform 开关，不可独立调度。',
      note: '人工复核：uniform seabed/bathymetry/resolution/clock/water_level/clarity/strength/night/basin_scene + 五个 feature 开关（water.gdshader:4-30；refraction_enabled:16、caustics_enabled:17、foam_enabled:18、ripples_enabled:19）。',
      loop: true, feature: 'refraction+caustics+foam+ripples 合成在同一 pass',
    },
    {
      slug: 'water/caustics', name: 'Underwater caustics & refraction',
      path: water, lines: ['16-17', '45-60', '113-114'],
      reason: '水下焦散 + 折射：单一 water shader pass 内由 caustic_* / refraction_base uniform 控制的程序化光斑与取整折射；无独立入口。',
      note: '人工复核：caustic_strength/density/x/y/width/deform/break（45-60）、caustic_grade（113）、refraction_enabled（16）、refraction_base（45）。',
      loop: true, feature: '程序化焦散 + 像素取整折射',
    },
    {
      slug: 'water/shoreline-foam', name: 'Distance-field shoreline foam',
      path: water, lines: ['18', '61-74', '114'],
      reason: '岸线泡沫：由距离场（bathymetry G 通道）驱动的 foam_* uniform 在同一 water pass 内绘制；无独立入口。',
      note: '人工复核：foam_enabled（18）、foam_strength/distance/amplitude/speed/jagged/width/break_speed（61-74）、foam_grade（114）。',
      loop: true, feature: '距离场泡沫带',
    },
    {
      slug: 'water/ripples', name: 'Interactive ripples',
      path: water, lines: ['19-22', '78-84'],
      reason: '交互涟漪：uniform vec4 ripples[16]（x,y,birth,amplitude）+ ripple_offsets[16] 由脚本写入，water pass 内按 ripple_lifetime/speed/radius/width/refraction 绘制；与水面共用入口。',
      note: '人工复核：ripples_enabled（19）、ripple_offsets[16]（21）、ripples[16]（22）、ripple_lifetime/speed/radius/aspect/width/refraction/highlight（78-84）；main.gd 中 ripples/ripple_offsets 状态（14,45-47）。',
      loop: true, feature: '点击/移动/空格触发',
    },
    {
      slug: 'character/submersion', name: 'Character progressive submersion',
      path: character, lines: ['4-22'],
      reason: '角色浸没：character.gdshader 单 fragment 入口按 immersion/waterline_height 做曲面水线、水下染色与扰动；单入口无子件。',
      note: '人工复核：uniform immersion/clock/night/submersion_enabled/show_height/sprite_rect/world_texel/waterline_height/under_*/waterline_amplitude（4-22）；main.gd 创建 character_material（145-146）。',
      loop: true, feature: '角色入水染深、水线、回流水下扰动',
    },
    {
      slug: 'waterfall/impact', name: 'Waterfall sheet & impact disturbance',
      path: waterfall, lines: ['3-22'],
      reason: '瀑布与落点扰动：waterfall.gdshader 单 pass 用 fall_mask 绘制下落水帘 + impact_* 扰动；单入口。',
      note: '人工复核：scene_plate/fall_mask/clock/night/fall_speed/fall_scroll/fall_stream/impact_aspect/impact_density/impact_speed/impact_amplitude（3-22）；main.gd 加载 waterfall.gdshader（121-128）。',
      loop: true, feature: '宽瀑布 + 落点扰动',
    },
    {
      slug: 'environment/reflection', name: 'Environment reflection on water',
      path: reflection, lines: ['3-16', '29'],
      reason: '环境倒影：reflection.gdshader 单 pass 用 bathymetry 距离场 + clock 做倒影扭曲/混色；单入口。',
      note: '人工复核：uniform clock/bathymetry/foot/dimensions/opacity/sprite_rect/reflection_distortion/reflection_speed/reflection_mix/reflection_grade（3-16）、void fragment（29）；main.gd 创建 reflection（130-135）。',
      loop: true, feature: '岸桥/环境倒影 + 水面扭曲',
    },
    {
      slug: 'environment/foreground-occlusion', name: 'Foreground occlusion mask',
      path: occlusion, lines: ['3-6'],
      reason: '前景遮挡：occlusion.gdshader 单 fragment 用 occlusion_map R 通道做路径/序遮挡，本身是 10 行小 shader，单入口。',
      note: '人工复核：scene_plate/occlusion_map/foot_y（3-5）、void fragment（6）；main.gd 创建 foreground occlusion 材质（152-156）。',
      loop: false, feature: '按脚点重绘前景物件遮挡角色',
    },
    {
      slug: 'lighting/day-night', name: 'Day/night scene lighting',
      path: mainGd, lines: ['16', '104-156'],
      reason: '昼夜光照：main.gd 的 night 状态 + 各 shader 的 night uniform（月光/暖灯反光）组成；跨多个 shader 的全局状态，不是独立可调度子件。',
      note: '人工复核：main.gd night 变量（16）、_build_world 中载入昼/夜底图（104）与各 ShaderMaterial 参数（113-156）；water.gdshader night uniform（11）；README 效果列表（第 9-17 行）。',
      loop: false, feature: '昼夜切换 + 夜间冷月光/暖灯',
    },
  ];
  const assetsOut = specs.map(a => makeAsset('pixel-water-demo', a.slug, a.name, a.path, {
    category: 'overall',
    depth: 'sample',
    reason: a.reason,
    evidence: (Array.isArray(a.lines) ? a.lines : [a.lines]).map(l => ev('static', a.path, l, a.note)),
    standalonePlayable: false,
    features: defaultFeatures({ form: 'other', drawPasses: 1, loop: a.loop }),
    notes: `${a.feature}；Godot 4 canvas_item shader。本机无 Godot 4.7.2，未能运行复现（作者实机验证记录见 evidence/）。`,
    previewUrl: null,
  }));
  return { assets: assetsOut, total: assetsOut.length, shaders, mainGd };
}

/* ------------------------------------------------------------------ */
/* 项目记录                                                             */
/* ------------------------------------------------------------------ */
function buildProjects(results) {
  const r = results;
  const projects = [];

  // pixel-composer
  {
    const c = r['pixel-composer'];
    projects.push(makeProject('pixel-composer', {
      repo: 'https://github.com/Ttanasart-pt/Pixel-Composer',
      commit: COMMITS['pixel-composer'],
      status: c.missing ? 'blocked' : 'available',
      license: 'MIT',
      licenseEvidence: 'LICENSE:1-21',
      disposition: 'editor',
      enumeration: {
        total: c.total,
        source: 'datasrc/Collections/**/*.pxcc 节点图集合枚举（脚本解析 nodes 数组）',
        notes: `枚举 ${c.total} 个节点图模板（8 个分类）；另发现 ${c.pxc} 个 Welcome 教程工程 .pxc、${c.nodeExamples} 个 docs/examples 单节点示例目录、${c.presets} 个 datasrc/Presets 节点预设——单节点示例是基础能力而非完整特效，未计为资产。`,
      },
      checked: {
        scope: '定位 GameMaker 工程入口 PixelComposer.yyp 与 README 安装要求（GameMaker Studio 2024.11.0.179）；枚举 datasrc/Collections 全部 .pxcc 节点图并统计节点类型；核对 LICENSE；检出完整源码（60822 文件）；未运行——本机无 GameMaker。',
        samplePaths: ['README.md', 'datasrc/Collections/Generator/Effects/Explosion.pxcc', 'datasrc/Collections/Warp/Water.pxcc', 'datasrc/Collections/Filter/Glitch.pxcc', 'datasrc/Welcome files'],
        commands: ['node work/composition/scan/scan-refs-pixel.mjs --project pixel-composer --stats', 'git -C work/reference/pixel-composer rev-parse HEAD'],
      },
      notes: '节点式像素 VFX 编辑器（GameMaker 工程，MIT）。可定位的特效样例是 82 个 .pxcc 节点图集合（Generator/Effects/Explosion、Lightning、Warp/Water、Ripple、Filter/Glitch 等）；节点是编辑器内可复用的组件，节点图以 Group Input/Output 作为单一入口，不能脱离编辑器按时间/位置调度子件，所以不存在 choreographed 资产。目录本身不能导出独立特效；运行/导出需 GameMaker Studio。独立核查时目录检查点（3bdc81c）为 blocked（commit null、effects 0）；最终交接检查点 2e40349 已收录，commit/ID 与本核查一致；checkout commit=22dd72652220b8c335bbb56bf11351f2e503c5af。',
      remaining: '未运行/未导出（缺 GameMaker Studio 2024.11）；4388 个 docs/examples 单节点示例未逐项读；82 个集合全部解析了节点数/类型，但其中 62 个非特效语义（图案/精灵/过渡）未登记为资产；无官方预览 GIF 的逐效果对应关系。',
    }));
  }

  // pixel-vfx-codex
  {
    const c = r['pixel-vfx-codex'];
    const packs = c.alignment?.packs || null;
    projects.push(makeProject('pixel-vfx-codex', {
      repo: 'https://github.com/888wing/pixel-vfx-codex',
      commit: COMMITS['pixel-vfx-codex'],
      status: c.missing ? 'blocked' : 'available',
      license: 'MIT',
      licenseEvidence: 'LICENSE:1-48（正文 MIT；第 24-48 行为第三方声明：00GameDevs VFX 库 MIT、pixel-plays MIT）',
      disposition: 'asset-library',
      enumeration: {
        total: c.total,
        source: 'data/meta.json 138 条 + fx/*.js 138 个文件（一一对应）；pack 归属按 meta.pack（无 pack 字段的 64 条为 game 库）',
        notes: `138 = game 64（00GameDevs 像素再创作）+ ultimate 28 + mass 10 + scale 12 + twist 12 + armory 12（原创 74）。catalog ${CATALOG_CHECKPOINT} 检查点 138 条裸 id 与本枚举 ${c.alignment?.ok === true ? '138/138 对齐' : '未完全对齐，见 warnings'}${packs ? `；packs=${JSON.stringify(packs)}` : ''}。`,
      },
      checked: {
        scope: '全量枚举 138（meta.json × fx 文件 × vm 加载 PXFX.define 三向核对）+ 全量运行时出帧（work/tmp/refs-pixel/run-codex-batch.mjs：138/138 非空、0 错误、8 帧/个×3D+2.5D）+ 5 个 pack 代表样本人工读源码（fireball/abyss-flame-dragon/skyfall/downscale/twin-coil）+ fireball 单独出 PNG。engine/pxfx.js 与 engine/kit.js 已读关键入口（define:1262、View.render、PXFX.timing）；确认 def.layers/def.modules 只被 engine/prompt.js 消费。',
        samplePaths: ['data/meta.json', 'engine/pxfx.js', 'engine/kit.js', 'engine/prompt.js', 'fx/fireball.js', 'fx/abyss-flame-dragon.js', 'fx/skyfall.js', 'fx/downscale.js', 'fx/twin-coil.js', 'tools/snap.mjs'],
        commands: [
          'node work/composition/scan/scan-refs-pixel.mjs --project pixel-vfx-codex --stats',
          'node tools/snap.mjs fireball --frames 3 --scale 1 --modes 2d --out work/tmp/refs-pixel/codex-snap',
          'node work/tmp/refs-pixel/run-codex-batch.mjs <pixel-vfx-codex> 4 work/tmp/refs-pixel/codex-batch-runtime.json',
        ],
      },
      notes: '138 个纯函数式 PXFX.define 特效，单一 draw(p,t) 整体绘制入口：layers/modules 是 prompt 与 UI 的说明数据（engine/prompt.js 读取），引擎不按层拆分，因此 138 条均为 overall（无 choreographed/layered）。64 条是 00GameDevs 库的像素再创作（名称/描述/配色/时长来自其目录，原代码 MIT），74 条原创（README:17-100）。headless 渲染只需 Node（vm+软件光栅化），无第三方依赖。最终交接检查点 2e40349 status=available、commit=7636ee640563ecdb018e3afb6e8a92f260e4f4bc、effects=138，与本核查一致（历史核对点 3bdc81c）；资产 id 用裸 id（pixel-vfx-codex:<id>）。',
      remaining: '133 条为批量深度（仅静态行号 + 批量运行），未逐行人工审查；每条的 emitters 数未统计（draw 内联发射器难以自动化，features.emitters=null）；三机位（3D/2.5D/2D）中只批量验证了 3D+2.5D 各 4 帧，2D 未批量跑。',
    }));
  }

  // spritefx
  {
    const s = r.spritefx;
    const layered = s.assets.filter(a => a.category === 'layered').length;
    const overall = s.assets.filter(a => a.category === 'overall').length;
    projects.push(makeProject('spritefx', {
      repo: 'https://github.com/HoangLong256/spritefx',
      commit: COMMITS.spritefx,
      status: s.missing ? 'blocked' : 'available',
      license: 'MIT',
      licenseEvidence: 'LICENSE:1-21',
      disposition: 'asset-library',
      enumeration: {
        total: s.total,
        source: 'examples/**/*.json（29 个 examples/*.json + 5 个 examples/witch_summon/*.json）',
        notes: `34 = 29 个独立特效规格 + witch_summon demo 场景的 5 个规格；与 README:239「29 effect specs plus the demo scene's 5」一致。分类：layered ${layered}、overall ${overall}（按 JSON layers 数判定）。`,
      },
      checked: {
        scope: '全量枚举 34 个 JSON 规格并解析 layers/phases/type/fps/seed 结构；人工读 README、references/spec.md、fx/compose.py 合成管线；实际跑通 python -m fx build examples/explosion.json（0 faults，输出精灵表 + review GIF + JSON）。',
        samplePaths: ['README.md', 'references/spec.md', 'examples/explosion.json', 'examples/witch_summon/demon_circle.json', 'fx/compose.py', 'fx/audit.py'],
        commands: ['node work/composition/scan/scan-refs-pixel.mjs --project spritefx --stats', 'python -m fx build examples/explosion.json --out work/tmp/refs-pixel/spritefx-out'],
      },
      notes: 'JSON 规格 → 合成/审查 → 精灵表的像素 VFX 资产库（MIT；Python numpy/Pillow/jsonschema）。规格含 phases + layers（shape/particles/field/trail/bolt/cycle/doom/smoke/stream/water 共 10 种 layer 引擎，见 fx/layers/），输出 base/add/emissive/indexed 分层 sheet。layers 是真实合成层、共享单一时序入口，故多 layer 规格记 layered；无独立子件模块。独立核查时目录检查点（3bdc81c）为 blocked（commit null、effects 0）；最终交接检查点 2e40349 已收录，commit/ID 与本核查一致；checkout commit=e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a。',
      remaining: '仅 explosion 实际 build；其余 33 条未逐条运行（batch 深度）。本机 Python 3.11.4 + numpy 2.3.1/Pillow 12.2.0/jsonschema 4.26.0（pyproject 锁 2.4.6/12.3.0/4.26.0，未建 venv，版本略偏）。',
    }));
  }

  // beanfx
  {
    const b = r.beanfx;
    projects.push(makeProject('beanfx', {
      repo: 'https://github.com/baenv/beanfx',
      commit: COMMITS.beanfx,
      status: b.missing ? 'blocked' : 'available',
      license: 'MIT',
      licenseEvidence: 'LICENSE:1-21',
      disposition: 'editor',
      enumeration: {
        total: b.total,
        source: 'README.md「Examples」3 条 + plugins/beanfx/evals/{hit-spark,ice-sword-slash,torch-loop}/prompt.md 3 条',
        notes: `可枚举特效样例 ${b.total} 个（README 演示 3 + eval 绘制用例 3）。另有 brief-only eval（phoenix rising from ashes）只写 brief 不绘制，未计；4 个 casters 是角色素材不是特效；仓库 HEAD 无 drafts/ 目录（CLAUDE.md 提到的 worked example hoa_cong_v2 未在本 commit 提交）。`,
      },
      checked: {
        scope: '定位插件入口 plugins/beanfx/skills/beanfx/SKILL.md 与 kit（Rust crate，18 个 knobs 文件、4 个 casters、runtime/beanfx.js）；读 README/CLAUDE.md/CONTRIBUTING；枚举 6 个样例（3 README + 3 eval）；核对 docs/media 演示 GIF；未运行（本机无 cargo）。',
        samplePaths: ['README.md', 'plugins/beanfx/skills/beanfx/SKILL.md', 'plugins/beanfx/skills/beanfx/kit/API.md', 'plugins/beanfx/evals/hit-spark/prompt.md', 'plugins/beanfx/evals/torch-loop/prompt.md'],
        commands: ['node work/composition/scan/scan-refs-pixel.mjs --project beanfx --stats', 'command -v cargo || echo "cargo not installed"'],
      },
      notes: 'AI 生成像素 VFX 的 Claude Code 插件（MIT）：/beanfx skill 用 Rust kit 写效果 → 导出 sprite sheet + Aseprite JSON + preview.html。所有样例只有提示词/远程 GIF，没有随仓库提交的 draft 源码或成品；生成需 Rust cargo（本机未安装），因此 6 条均为 unverified/sample。独立核查时目录检查点（3bdc81c）为 blocked（commit null、effects 0）；最终交接检查点 2e40349 已收录，commit/ID 与本核查一致；checkout commit=b5b98c6255dcc04c361815e1b6b5070bd44500e5。',
      remaining: '无法生成/验证任何样例（缺 cargo 与 drafts）；README 3 个 GIF 在 media 分支（远程 raw），未下载核对；eval 结果需运行 /beanfx 才能产生，不在仓库内。',
    }));
  }

  // pixelbolt
  {
    const p = r.pixelbolt;
    const layered = p.assets.filter(a => a.category === 'layered').length;
    const overall = p.assets.filter(a => a.category === 'overall').length;
    const srcCount = p.sources.length;
    projects.push(makeProject('pixelbolt', {
      repo: 'https://github.com/skulitom/Pixelbolt',
      commit: COMMITS.pixelbolt,
      status: p.missing ? 'blocked' : 'available',
      license: 'MIT',
      licenseEvidence: 'LICENSE:1-21',
      disposition: 'editor',
      enumeration: {
        total: p.total,
        source: 'examples/*.fx.json 与 showcase/**/*.fx.json 的 effects 映射逐项枚举（脚本解析）',
        notes: `${p.total} = ${srcCount} 个 pixelforge-fx 源文件内的 effects 总数（examples 26 个源/57 条 + showcase 2 个源/8 条）。分类：layered ${layered}、overall ${overall}（按 layers+emitters 组件数判定）。`,
      },
      checked: {
        scope: '全量枚举 pixelforge-fx 源（layers/emitters/frames/duration 解析）；读 README/package.json（zero-dependency Node CLI、MIT）；定位 fx.schema.json 与 src/fx.js 编译管线；实际跑通火球：compile → render --gif 产出 sheet/atlas/Godot .tres/CSS/8 张方向 GIF。',
        samplePaths: ['examples/fireball.fx.json', 'examples/effects.fx.json', 'examples/frost-nova.fx.json', 'showcase/tidewatch/art/effects/fx.fx.json', 'src/fx.js', 'fx.schema.json'],
        commands: [
          'node work/composition/scan/scan-refs-pixel.mjs --project pixelbolt --stats',
          'node bin/pixelbolt.js compile examples/fireball.fx.json --out work/tmp/refs-pixel/pixelbolt-out/fireball/fireball.recipe.json',
          'node bin/pixelbolt.js render work/tmp/refs-pixel/pixelbolt-out/fireball/fireball.recipe.json --out work/tmp/refs-pixel/pixelbolt-out/fireball/render --gif',
        ],
      },
      notes: 'MIT、zero-dependency Node ≥20 工具链：JSON recipe（pixelforge-fx 源）→ PNG/APNG/图集/GIF/Godot .tres。发布的 26 个 fx 预设源在 examples/（effects 内共 57 条）；showcase 另有 8 条场景内特效。源文件需先 compile 成 recipe 再 render（直接 render 会报 "compile it first"）。独立核查时目录检查点（3bdc81c）为 blocked（commit null、effects 0）；最终交接检查点 2e40349 已收录，commit/ID 与本核查一致；checkout commit=d0c6c810c60f096e781593a2367b703e79162a01。',
      remaining: '只实际编译/渲染了 fireball；其余 64 条为 batch 深度（静态结构核对，未逐条 compile）。showcase 的 8 条是场景美术 recipe（tidewatch/diorama），不是预设文档列表的一部分。',
    }));
  }

  // sprite-glow
  {
    const g = r['sprite-glow'];
    projects.push(makeProject('sprite-glow', {
      repo: 'https://github.com/elringus/sprite-glow',
      commit: COMMITS['sprite-glow'],
      status: g.missing ? 'blocked' : 'available',
      license: 'MIT',
      licenseEvidence: 'LICENSE:1-21',
      disposition: 'shader-lib',
      enumeration: {
        total: g.total,
        source: 'Assets/SpriteGlow/Resources/SpriteGlow/Shaders/SpriteOutline.shader（唯一 shader）+ 3 个可定位用法样例（Material 预设、Demo 场景、TestAnimation 场景/动画）',
        notes: '枚举 5 条：1 个 HDR outline glow shader、1 个 HDR 参数 Material 预设、Demo/TestAnimation 2 个场景样例 + 1 个 glow 参数动画片段。UIExample/TilemapExample 两个场景仅在 README 提及、未找到 SpriteGlow 序列化参数（可能在 prefab），未登记为资产。',
      },
      checked: {
        scope: '读 README/LICENSE/Packages/manifest.json；SpriteOutline.shader 240 行结构（Properties/单一 Pass/SPRITE_OUTLINE_OUTSIDE 变体/HDR 边缘采样）；SpriteGlowEffect.cs 72 行；扫描 6 个 scene 的 SpriteGlow 序列化字段；SpriteOutline.mat；GlowAnimationTest.anim。未运行（本机无 Unity；工程依赖 URP 7.7.1 + PostProcessing 3.1.1）。',
        samplePaths: ['README.md', 'Assets/SpriteGlow/Resources/SpriteGlow/Shaders/SpriteOutline.shader', 'Assets/SpriteGlow/Runtime/SpriteGlowEffect.cs', 'Assets/Materials/SpriteOutline.mat', 'Assets/Scenes/Demo.unity', 'Assets/Scenes/TestAnimation.unity', 'Assets/Animations/GlowAnimationTest.anim'],
        commands: ['node work/composition/scan/scan-refs-pixel.mjs --project sprite-glow --stats', 'git -C work/reference/sprite-glow rev-parse HEAD'],
      },
      notes: 'Unity HDR 描边发光（MIT，2420★）：shader 只做 HDR outline，真实发光依赖 Bloom 后处理 + HDR 管线（README:7,14）。是 shader-lib 参考，不是代码特效库；5 条均 overall（单一 pass 入口）。独立核查时目录检查点（3bdc81c）为 blocked（commit null、effects 0）；最终交接检查点 2e40349 已收录，commit/ID 与本核查一致；checkout commit=20b61d978180372726963760cc8be9aa5d9aa16a。',
      remaining: '未能运行 Unity 渲染（无 Unity/URP/HDR）；UIExample/TilemapExample 的 SpriteGlow 用法未逐行核对（场景内未找到序列化 glow 参数）；Bloom 配置（Profiles/PostProcessing.asset、URP_PostProcessing.asset）只定位未读。',
    }));
  }

  // pixelforge-ai
  {
    const f = r['pixelforge-ai'];
    projects.push(makeProject('pixelforge-ai', {
      repo: 'https://github.com/Suturobery/pixelforge-ai',
      commit: COMMITS['pixelforge-ai'],
      status: f.missing ? 'blocked' : 'reference-only',
      license: 'AGPL-3.0',
      licenseEvidence: 'LICENSE:1-661（GNU AGPL v3）；LICENSE-ASSETS 声明 AGPL 只覆盖源码、用户创作素材归用户',
      disposition: 'duplicate',
      enumeration: {
        total: f.total,
        source: 'package.json:80 依赖 pixelfx (github:patch-gg/pixelfx) + bun.lock:1565 解析 commit a841596 + pixelfx src/fx/index.js effects 映射 244 条',
        notes: `244 条全部是上游 pixelfx 的收录/运行时再分发（import * as index from 'pixelfx/fx/index'，src/lib/pixelforge/vfx-catalog.ts）；仓库内没有 vendored 的 fx 源码。catalog ${CATALOG_CHECKPOINT} 检查点 status=reference-only、commit=4db32ed4946c00b408ebb8d088d185f6f353be54、244 条 recommendedUse=duplicate，与本核查一致。`,
      },
      checked: {
        scope: '定位 VFX Studio 集成入口 src/lib/pixelforge/vfx.ts / vfx-catalog.ts（第 7 行 import pixelfx/fx/index）与 README 244 声明；核对 package.json:80 依赖 spec 与 bun.lock:1565 解析 commit a841596；独立验证上游 a841596 与 pixelfx 基线 5294518 的 src/fx/index.js 特效 id 集（各 244，overlap 244/244，0 差异）；确认本仓库无 fx 源码目录。未运行（AGPL，只参考不取代码）。',
        samplePaths: ['package.json', 'bun.lock', 'src/lib/pixelforge/vfx-catalog.ts', 'src/lib/pixelforge/vfx.ts', 'src/components/pixelforge/vfx-panel.tsx', 'LICENSE-ASSETS'],
        commands: [
          'node work/composition/scan/scan-refs-pixel.mjs --project pixelforge-ai --stats',
          'node work/tmp/refs-pixel/probe-catalog.mjs work/tmp/composition/catalog-checkpoint.json references/pixelfx',
        ],
      },
      notes: 'AGPL-3.0 本地优先像素工作室（Next.js + desktop + MCP）：VFX Studio 内置 244 个 pixelfx 特效，但它们是运行时依赖上游 pixelfx 的收录/再分发，不是本仓库改造的本土资产，故 disposition=duplicate、不建重复资产。规范映射规则：pixelforge-ai:<pixelfx id> ⇒ canonicalEffectId="pixelfx:<官方 pixelfx id>"（例如 pixelforge-ai:campfire → pixelfx:campfire；分类前缀如 moves/arrow-shot 原样保留）。依赖 pin 为 pixelfx a841596（0.3.0，完整 SHA a84159688af3ca37a4be05a0d422b94451b2e24e），与本研究 pixelfx 基线 5294518 的 id 集完全一致（244/244 overlap，独立 git show 核对）。AGPL：只参考思路/架构，不拷代码入库。最终交接检查点 2e40349 status=reference-only、commit=4db32ed4946c00b408ebb8d088d185f6f353be54、244 条 recommendedUse=duplicate，与本核查一致（历史核对点 3bdc81c）。',
      remaining: '按任务要求没有为 244 条建立重复资产，也没有逐条比对 a841596 与 5294518 的文件内容 diff（只核对 id 集与 catalog 声明）；未运行 AGPL 应用；pixelforge 自有的 244 目录/预览 UI 未展开盘点。',
    }));
  }

  // pixel-water-demo
  {
    const w = r['pixel-water-demo'];
    projects.push(makeProject('pixel-water-demo', {
      repo: 'https://github.com/winkidney/pixel-art-water-vfx-demo',
      commit: COMMITS['pixel-water-demo'],
      status: w.missing ? 'blocked' : 'reference-only',
      license: 'unknown',
      licenseEvidence: 'docs/assets/README.md:36-38（「项目级许可」章节：仓库目前没有统一的项目级 LICENSE；第三方组件/素材各自保留原许可）',
      disposition: 'demo',
      enumeration: {
        total: w.total,
        source: 'demo/shaders/*.gdshader（5 个）+ demo/scripts/main.gd 入口 + docs/water-vfx-design.md 效果章节',
        notes: `枚举 ${w.total} 个可辨认效果样例：水面合成、水下焦散/折射、岸线泡沫、交互涟漪、角色浸没、瀑布/落点扰动、环境倒影、前景遮挡、昼夜光照；都是同一批 canvas_item shader + 全局参数的子效果，无独立可调度入口。`,
      },
      checked: {
        scope: '读 README/docs/water-vfx-design.md/docs/assets/README（许可）；定位 demo/main.tscn、demo/scripts/main.gd 的 _build_world 与 5 个 shader；核对每个效果的 uniform/入口行号；核对 evidence/ 下作者实机验证记录（158 参数、日夜回归、像素检查）；未运行——本机无 Godot 4.7.2。',
        samplePaths: ['demo/project.godot', 'demo/main.tscn', 'demo/scripts/main.gd', 'demo/shaders/water.gdshader', 'demo/shaders/character.gdshader', 'demo/shaders/waterfall.gdshader', 'demo/shaders/reflection.gdshader', 'demo/shaders/occlusion.gdshader', 'demo/assets/water-parameters.json', 'docs/water-vfx-design.md'],
        commands: ['node work/composition/scan/scan-refs-pixel.mjs --project pixel-water-demo --stats', 'git -C work/reference/pixel-water-demo rev-parse HEAD'],
      },
      notes: 'Godot 4 像素水 VFX demo（README 未声明项目级 LICENSE；素材由 ImageGen 生成、第三方组件各自许可）：480×320 最近邻放大，水面/瀑布/角色浸没/倒影/遮挡均为 canvas_item shader，158 项运行中参数。作者声称已在 Godot 4.7.2 Compatibility 渲染器实机验证（evidence/）。本会话无法本机运行 Godot，只做静态入口核实。独立核查时目录检查点（3bdc81c）为 blocked（commit null、effects 0）；最终交接检查点 2e40349 已收录，commit/ID 与本核查一致；checkout commit=d7f625017342c70516c807d7d2530e4ff7aa4b13。',
      remaining: '未运行（本机无 Godot 4.7.2），无本会话运行截图；158 项参数未逐项验证；occlusion/reflection 只读入口与设计文档，未逐行读 shader 全部实现；昼夜光照为跨 shader 全局状态，未单独验证。',
    }));
  }

  return projects;
}

/* ------------------------------------------------------------------ */
/* 校验                                                                */
/* ------------------------------------------------------------------ */
function validate(assets, projects, roots) {
  const projIds = new Set(projects.map(p => p.id));
  const missingProj = PROJECT_IDS.filter(id => !projIds.has(id));
  if (missingProj.length) fail(`缺少项目记录：${missingProj.join(', ')}`);
  const extraProj = [...projIds].filter(id => !PROJECT_IDS.includes(id));
  if (extraProj.length) fail(`多余项目记录：${extraProj.join(', ')}`);

  for (const p of projects) {
    for (const k of ['id', 'repo', 'commit', 'status', 'section', 'license', 'licenseEvidence', 'disposition', 'enumeration', 'checked', 'notes', 'remaining']) {
      if (!(k in p)) fail(`project ${p.id} 缺字段 ${k}`);
    }
    if (!/^[0-9a-f]{40}$/.test(p.commit || '')) fail(`project ${p.id} commit 不是 40 位 SHA：${p.commit}`);
    if (!ENUMS.status.includes(p.status)) fail(`project ${p.id} status 非法：${p.status}`);
    if (!ENUMS.section.includes(p.section)) fail(`project ${p.id} section 非法：${p.section}`);
    if (!ENUMS.disposition.includes(p.disposition)) fail(`project ${p.id} disposition 非法：${p.disposition}`);
    if (!p.enumeration || typeof p.enumeration.total !== 'number') fail(`project ${p.id} enumeration.total 缺失`);
    if (!p.checked || !p.checked.scope || !Array.isArray(p.checked.samplePaths) || !Array.isArray(p.checked.commands)) fail(`project ${p.id} checked 不完整`);
    if (typeof p.remaining !== 'string') fail(`project ${p.id} remaining 必须为字符串`);
    if (!p.licenseEvidence) fail(`project ${p.id} licenseEvidence 为空`);
  }

  const ids = new Set();
  const byId = new Map();
  const countByProject = {};
  for (const a of assets) {
    if (ids.has(a.id)) fail(`重复资产 id：${a.id}`);
    ids.add(a.id); byId.set(a.id, a);
    countByProject[a.projectId] = (countByProject[a.projectId] || 0) + 1;
    for (const k of ['id', 'projectId', 'effectId', 'name', 'style', 'sourcePath', 'commit', 'category', 'depth', 'reason', 'evidence', 'standalonePlayable', 'subEffectCount', 'arrangement', 'subEffects', 'features', 'notes', 'previewUrl', 'canonicalEffectId']) {
      if (!(k in a)) fail(`asset ${a.id} 缺字段 ${k}`);
    }
    if (!ENUMS.style.includes(a.style)) fail(`asset ${a.id} style 非法：${a.style}`);
    if (!ENUMS.category.includes(a.category)) fail(`asset ${a.id} category 非法：${a.category}`);
    if (!ENUMS.depth.includes(a.depth)) fail(`asset ${a.id} depth 非法：${a.depth}`);
    if (!ENUMS.arrangement.includes(a.arrangement)) fail(`asset ${a.id} arrangement 非法：${a.arrangement}`);
    if (!/^[0-9a-f]{40}$/.test(a.commit)) fail(`asset ${a.id} commit 不是 40 位 SHA`);
    if (!a.projectId || !a.id.startsWith(a.projectId + ':')) fail(`asset ${a.id} id 前缀与 projectId 不符`);
    if (!projIds.has(a.projectId)) fail(`asset ${a.id} 的 projectId 不在 projects：${a.projectId}`);
    if (!Array.isArray(a.evidence) || a.evidence.length < 1) fail(`asset ${a.id} evidence 为空`);
    for (const e of a.evidence || []) {
      if (!e.kind || !e.path) fail(`asset ${a.id} evidence 缺 kind/path`);
      if (!/^\d+(?:-\d+)?$/.test(String(e.lines))) fail(`asset ${a.id} evidence.lines 非法：${e.lines}`);
      if (e.kind === 'runtime' && !e.command) fail(`asset ${a.id} runtime 证据缺 command`);
      const root = roots[a.projectId];
      if (root) {
        const abs = path.join(root, e.path.split('/').join(path.sep));
        if (!exists(abs)) fail(`asset ${a.id} evidence.path 在 checkout 中不存在：${e.path}`);
        else {
          const lc = lineCount(readText(abs));
          const range = String(e.lines).split('-').map(Number);
          if (range[0] < 1 || range[0] > lc) fail(`asset ${a.id} evidence 起始行越界：${e.path}:${e.lines}（共 ${lc} 行）`);
          if (range[1] && (range[1] < range[0] || range[1] > lc)) fail(`asset ${a.id} evidence 结束行越界：${e.path}:${e.lines}（共 ${lc} 行）`);
        }
      }
    }
    if (a.category === 'choreographed') {
      if (!a.subEffectCount) fail(`asset ${a.id} choreographed 但 subEffectCount=0`);
    }
    if (!a.features || typeof a.features !== 'object') fail(`asset ${a.id} features 非对象`);
  }
  for (const a of assets) {
    if (a.category !== 'choreographed') continue;
    for (const s of a.subEffects || []) if (!ids.has(s.id)) fail(`asset ${a.id} 子件 ${s.id} 不在资产数据中`);
  }
  if (countByProject['pixelforge-ai']) fail('pixelforge-ai 不应建立重复资产（disposition=duplicate）');
  for (const a of assets) if (a.canonicalEffectId && !a.canonicalEffectId.startsWith('pixelfx:')) fail(`asset ${a.id} canonicalEffectId 应指向 pixelfx:<id>`);
  return { byId, countByProject };
}

/* ------------------------------------------------------------------ */
/* 统计                                                                */
/* ------------------------------------------------------------------ */
function statsText(assets, projects) {
  const lines = [];
  const byProj = {};
  for (const a of assets) {
    const p = byProj[a.projectId] || (byProj[a.projectId] = { total: 0, category: {}, depth: {} });
    p.total++;
    p.category[a.category] = (p.category[a.category] || 0) + 1;
    p.depth[a.depth] = (p.depth[a.depth] || 0) + 1;
  }
  for (const proj of projects) {
    const s = byProj[proj.id] || { total: 0, category: {}, depth: {} };
    lines.push(`${proj.id.padEnd(18)} status=${(proj.status || '?').padEnd(13)} enum.total=${String(proj.enumeration?.total ?? '?').padStart(4)}  assets=${String(s.total).padStart(4)}  category=${JSON.stringify(s.category)}  depth=${JSON.stringify(s.depth)}`);
  }
  const cat = {}, dep = {};
  for (const a of assets) { cat[a.category] = (cat[a.category] || 0) + 1; dep[a.depth] = (dep[a.depth] || 0) + 1; }
  lines.push(`TOTAL assets=${assets.length}  category=${JSON.stringify(cat)}  depth=${JSON.stringify(dep)}`);
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */
function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const statsOnly = args.includes('--stats');
  const projFilter = (() => { const i = args.indexOf('--project'); return i >= 0 ? args[i + 1] : null; })();

  if ((checkOnly || statsOnly) && projFilter) {
    // --project 与 --stats/--check 组合：只做全量校验并打印该项目统计行
    warnings.length = 0; errors.length = 0;
  }

  if ((checkOnly || statsOnly) && exists(ASSETS_FILE) && exists(PROJECTS_FILE)) {
    const assets = readJson(ASSETS_FILE);
    const projects = readJson(PROJECTS_FILE);
    const roots = {};
    for (const id of PROJECT_IDS) roots[id] = refRoot(id);
    const { countByProject } = validate(assets, projects, roots);
    if (statsOnly) {
      const text = statsText(assets, projects);
      const rows = projFilter ? text.split('\n').filter(l => l.startsWith(projFilter + ' ') || l.startsWith('TOTAL')) : text.split('\n');
      console.log(rows.join('\n'));
      if (projFilter) console.log(`\n${projFilter} 实际登记资产=${countByProject[projFilter] || 0}`);
    }
    if (errors.length) {
      console.error(`[scan-refs-pixel] 校验失败 ${errors.length} 项：`);
      for (const e of errors.slice(0, 80)) console.error('  x ' + e);
      process.exit(1);
    }
    if (warnings.length) for (const w of warnings) console.error('  ! ' + w);
    console.log(`[scan-refs-pixel] 校验通过：projects=${projects.length} assets=${assets.length}`);
    return;
  }
  if (checkOnly || statsOnly) {
    console.error(`[scan-refs-pixel] 缺少数据文件，请先不带 --check/--stats 运行一次：\n  ${ASSETS_FILE}\n  ${PROJECTS_FILE}`);
    process.exit(2);
  }

  // 枚举
  const cat = loadCatalogCheckpoint();
  const roots = {};
  for (const id of PROJECT_IDS) {
    roots[id] = refRoot(id);
    if (!roots[id]) warn(`参考仓库缺失：${id}（已查 ${SHARED_REF}\\${id} 与 ${LOCAL_REF}\\${id}）——该项目将标记 blocked，不伪造枚举`);
  }
  if (!cat) warn(`catalog 检查点缺失（${CATALOG_FILE}）；pixel-vfx-codex 用本地 data/meta.json 基线，其余项目不受影响`);

  const results = {
    'pixel-composer': enumPixelComposer(roots['pixel-composer']),
    'pixel-vfx-codex': enumPixelVfxCodex(roots['pixel-vfx-codex'], cat),
    spritefx: enumSpritefx(roots.spritefx),
    beanfx: enumBeanfx(roots.beanfx),
    pixelbolt: enumPixelbolt(roots.pixelbolt),
    'sprite-glow': enumSpriteGlow(roots['sprite-glow']),
    'pixelforge-ai': enumPixelforgeAi(roots['pixelforge-ai'], cat),
    'pixel-water-demo': enumPixelWaterDemo(roots['pixel-water-demo']),
  };

  const projects = buildProjects(results);

  const assets = [];
  for (const id of PROJECT_IDS) {
    const r = results[id];
    if (r.missing) {
      const p = projects.find(x => x.id === id);
      if (p) {
        p.status = 'blocked';
        p.enumeration.total = 0;
        p.enumeration.notes = `参考仓库未检出（${SHARED_REF}\\${id} / ${LOCAL_REF}\\${id} 均不存在），本会话未能枚举。`;
        p.remaining = `阻塞：参考仓库缺失，无法核查；请先运行 tools/fetch-references.mjs --only ${id} 或手动浅克隆到 work/reference/${id}，再重跑本脚本。`;
      }
      continue;
    }
    assets.push(...r.assets);
  }
  for (const id of PROJECT_IDS) {
    const p = projects.find(x => x.id === id);
    const r = results[id];
    if (!p || !r || r.missing) continue;
    if (id === 'pixelforge-ai') continue; // 244 条重复条目，按要求不建资产
    if (p.enumeration.total !== r.total) fail(`project ${id} enumeration.total=${p.enumeration.total} 与脚本枚举数=${r.total} 不一致`);
  }

  assets.sort((a, b) => (a.projectId + ':' + a.effectId).localeCompare(b.projectId + ':' + b.effectId));
  projects.sort((a, b) => PROJECT_IDS.indexOf(a.id) - PROJECT_IDS.indexOf(b.id));

  const { countByProject } = validate(assets, projects, roots);

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ASSETS_FILE, JSON.stringify(assets, null, 2) + '\n', 'utf8');
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(projects, null, 2) + '\n', 'utf8');

  console.log(statsText(assets, projects));
  console.log('');
  console.log(`enumeration.total 与实际资产数（本项目内）：${JSON.stringify(countByProject)}`);
  console.log(`wrote ${path.relative(WT, ASSETS_FILE)} (${assets.length} assets)`);
  console.log(`wrote ${path.relative(WT, PROJECTS_FILE)} (${projects.length} projects)`);
  if (cat) console.log(`catalog 检查点对齐：${CATALOG_CHECKPOINT}（pixel-vfx-codex / pixelforge-ai）`);
  if (warnings.length) {
    console.error(`\n[scan-refs-pixel] ${warnings.length} 条警告：`);
    for (const w of warnings) console.error('  ! ' + w);
  }
  if (errors.length) {
    console.error(`\n[scan-refs-pixel] ${errors.length} 条校验错误：`);
    for (const e of errors.slice(0, 80)) console.error('  x ' + e);
    process.exit(1);
  }
  console.log('\n[scan-refs-pixel] OK');
}

main();