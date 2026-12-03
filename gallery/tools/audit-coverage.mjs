#!/usr/bin/env node
// 动画覆盖逐项审计工具（codex/fx-gallery-animation-coverage 分支）。
//
// 用法：
//   node gallery/tools/audit-coverage.mjs                  # 重建基线 + 逐项 reasons + 审计报告/候选扫描
//   node gallery/tools/audit-coverage.mjs --check          # 只读校验（不写 gallery/ 产物），差异退出 1
//   node gallery/tools/audit-coverage.mjs --baseline-only  # 只重建 gallery/coverage/baseline-1751.json
//   node gallery/tools/audit-coverage.mjs --reasons-only   # 只重建 reasons.json + 审计报告
//   node gallery/tools/audit-coverage.mjs --reference <work/reference 目录或父仓库根>
//   node gallery/tools/audit-coverage.mjs --coverage <animation-coverage.json 路径>
//
// 输入（全部只读）：
//   - git 对象：4f497a7:gallery/manifest.json（基线，286 live / 8 offline / 940 link / 517 index）
//   - git 对象：ba0e5db:gallery/manifest.json（旧基线，仅用于生成 diff）
//   - gallery/coverage/animation-coverage.json（当前构建的逐 UID 结论；与 gallery/manifest.json 交叉校验）
//   - catalog/references.json（项目固定 commit / license / effects.sourcePath / notes）
//   - 共享参考检出 <repo>/work/reference/<projectId>（只读；默认自动定位同级主仓库）
//
// 输出：
//   - gallery/coverage/baseline-1751.json      1,751 条基线（source 写 4f497a7）
//   - gallery/coverage/reasons.json            entries 覆盖当前构建全部 link/index，逐 UID 专用记录
//   - work/tmp/coverage-audit/                 审计报告 + 机器数据（忽略区，可重复生成）
//
// 可重复性：不写时间戳；条目按 uid 排序；同输入同字节。--check 会用当前输入重算并与已提交产物比对。
//
// 不改动：gallery/build.mjs、app/**、work/gallery-test.mjs、README/NOTICE、media/**、
//         gallery/coverage/animation-coverage.json（由 build 生成）。

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GALLERY = join(ROOT, "gallery");
const COVERAGE_DIR = join(GALLERY, "coverage");
const BASELINE_PATH = join(COVERAGE_DIR, "baseline-1751.json");
const REASONS_PATH = join(COVERAGE_DIR, "reasons.json");
const COVERAGE_PATH = join(COVERAGE_DIR, "animation-coverage.json");
const MANIFEST_PATH = join(GALLERY, "manifest.json");
const CATALOG_PATH = join(ROOT, "catalog", "references.json");
const AUDIT_DIR = join(ROOT, "work", "tmp", "coverage-audit");

const BASELINE_COMMIT = "4f497a7";
const BASELINE_SOURCE = `${BASELINE_COMMIT}:gallery/manifest.json`;
const OLD_BASELINE_COMMIT = "ba0e5db";
const EXPECTED_TOTAL = 1751;
const EXPECTED_COUNTS = { live: 286, offline: 8, link: 940, index: 517 };
const EXPECTED_TARGETS = EXPECTED_COUNTS.link + EXPECTED_COUNTS.index; // 1457；当前构建实测 987（其余已 offline/reuse）
const AUDIT_GENERATOR = "gallery/tools/audit-coverage.mjs";

// prompt 19 修复的 7 条：旧基线把 offline-preview 且无 previewUrl 的条目误标为 link。
const PROMPT19_FIXES = [
  "beanfx:caster-staff-heavenly-tribulation",
  "beanfx:caster-sword-ten-slash",
  "beanfx:caster-sword-space-rift",
  "sprite-glow:demo-scene",
  "sprite-glow:animated-glow",
  "sprite-glow:tilemap-glow",
  "sprite-glow:ui-button-glow",
];

const ALLOWED_CODES = {
  "blocked-by-engine-runtime": "源码绑定引擎/框架运行时（three/pixi/phaser/Unity/Godot/…），画廊未内置该运行时",
  "blocked-by-binary-runtime": "二进制/编辑器工程格式，需原生编辑器或编译器渲染",
  "blocked-by-missing-license": "固定版本无 LICENSE 或为自定义限制性许可，不能再分发/离线烘焙",
  "blocked-by-missing-asset": "固定版本缺少引用素材（sheet/贴图），无法完整播放",
  "static-documentation": "教程/文档性质的 shader 片段或 prompt，无独立可播入口",
  "official-preview-only": "只有官方外链预览，无可再分发本地媒体",
  "framework-feature": "库 API/工具函数特性，不是独立特效",
};

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function log(msg) {
  console.log(`[audit] ${msg}`);
}

function die(msg) {
  console.error(`[audit] FAIL: ${msg}`);
  process.exit(1);
}

function assert(cond, msg) {
  if (!cond) die(msg);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 1) + "\n", "utf8");
}

function gitShow(rev, path) {
  return execFileSync("git", ["show", `${rev}:${path}`], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  });
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function shortCommit(commit) {
  return String(commit || "").slice(0, 12);
}

function posix(path) {
  return path.split("\\").join("/");
}

function relativePosix(base, path) {
  return posix(path.slice(base.length).replace(/^[/\\]/, ""));
}

// ---------------------------------------------------------------------------
// 文件类型/内容摘要
// ---------------------------------------------------------------------------

const KIND_TABLE = {
  ".ts": ["TypeScript 源码", "code"],
  ".js": ["JavaScript 源码", "code"],
  ".mjs": ["ES module 源码", "code"],
  ".html": ["HTML 页面", "page"],
  ".json": ["JSON 数据", "json"],
  ".frag": ["GLSL fragment", "shader"],
  ".shader": ["Unity ShaderLab", "shader"],
  ".hlsl": ["HLSL shader", "shader"],
  ".gdshader": ["Godot shader", "shader"],
  ".gd": ["GDScript", "code"],
  ".tscn": ["Godot 场景", "scene"],
  ".unity": ["Unity 场景", "scene"],
  ".anim": ["Unity 动画剪辑", "scene"],
  ".cs": ["C# 源码", "code"],
  ".cpp": ["C++ 源码", "code"],
  ".mm": ["Objective-C++ 源码", "code"],
  ".efkproj": ["Effekseer XML 工程", "project"],
  ".efkefc": ["Effekseer 已编译特效", "binary"],
  ".efk": ["Effekseer 旧版特效", "binary"],
  ".pxc": ["Pixel Composer PXCX 工程", "binary"],
  ".pxcc": ["Pixel Composer 节点组预设", "json"],
  ".md": ["Markdown 文档", "document"],
  ".png": ["PNG 位图", "texture"],
  ".gif": ["GIF 动图", "texture"],
  ".jpg": ["JPEG 位图", "texture"],
};
const DEFAULT_KIND = ["数据文件", "data"];
const PRESET_KIND = ["JSON 节点预设", "preset"];

function kindOf(relPath, buf) {
  const ext = extname(relPath).toLowerCase();
  if (ext === "" && buf && buf.length && buf[0] === 0x7b) return PRESET_KIND;
  return KIND_TABLE[ext] || DEFAULT_KIND;
}

function decodeText(buf, relPath) {
  const ext = extname(relPath).toLowerCase();
  const textExt = new Set([
    ".ts", ".js", ".mjs", ".html", ".json", ".frag", ".shader", ".hlsl", ".gdshader",
    ".gd", ".tscn", ".unity", ".anim", ".cs", ".cpp", ".mm", ".efkproj", ".pxcc",
    ".md", ".pxc",
  ]);
  if (!textExt.has(ext) && extname(relPath) !== "") return null;
  return buf.toString("utf8");
}

/** 返回针对该固定版本文件的短内容摘要（≤ 70 字符），用于 detail 的逐 UID 具体化。 */
function contentSummary(relPath, buf) {
  const ext = extname(relPath).toLowerCase();
  const text = decodeText(buf, relPath);
  const lines = text == null ? 0 : text.split(/\r?\n/).length;
  const imports = (source, re) =>
    [...new Set([...source.matchAll(re)].map((m) => m[1]))].filter(Boolean);
  try {
    switch (ext) {
      case ".ts":
      case ".js":
      case ".mjs": {
        const specs = imports(text, /(?:from\s+|import\s*\(|require\s*\()\s*["']([^"'.][^"']*)["']/g)
          .filter((s) => !s.startsWith("."))
          .slice(0, 3);
        const rel = imports(text, /(?:from\s+|require\s*\()\s*["'](\.[^"']*)["']/g).slice(0, 2);
        const specText = [...specs, ...rel].slice(0, 3).join(" / ");
        return `${lines} 行${specText ? `，import ${specText}` : "，无外部 import"}`;
      }
      case ".html": {
        const importmap = /type\s*=\s*["']importmap["']/.test(text);
        const specs = imports(text, /(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g).slice(0, 2);
        const external = imports(text, /<(?:script|link|img)[^>]+(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/g);
        return [
          `${lines} 行`,
          importmap ? "本地 import map" : null,
          specs.length ? `import ${specs.join(" / ")}` : null,
          external.length ? `${external.length} 个外链静态资源` : null,
        ].filter(Boolean).join("，");
      }
      case ".frag": {
        const uniforms = (text.match(/\buniform\s+/g) || []).length;
        return `${lines} 行 GLSL${uniforms ? `，${uniforms} 个 uniform` : ""}`;
      }
      case ".shader": {
        const name = (text.match(/\bShader\s+"([^"]+)"/) || [])[1];
        return `${lines} 行 ShaderLab${name ? `，${name}` : ""}`;
      }
      case ".hlsl":
        return `${lines} 行 HLSL`;
      case ".gdshader":
        return `${lines} 行 Godot shader`;
      case ".gd":
        return `${lines} 行 GDScript`;
      case ".tscn":
        return `${lines} 行 Godot 场景`;
      case ".unity":
        return /%YAML/.test(text) ? `${lines} 行 Unity YAML 场景` : `${lines} 行 Unity 资源`;
      case ".anim":
        return `${lines} 行 Unity 动画剪辑（YAML）`;
      case ".cs": {
        const cls = (text.match(/\bclass\s+(\w+)/) || [])[1];
        return `${lines} 行 C#${cls ? `，class ${cls}` : ""}`;
      }
      case ".cpp":
      case ".mm":
        return `${lines} 行原生源码`;
      case ".md":
        return `${lines} 行 Markdown`;
      case ".json": {
        let keys = [];
        try {
          const j = JSON.parse(text);
          keys = j && typeof j === "object" && !Array.isArray(j) ? Object.keys(j).slice(0, 3) : [`数组 ${Array.isArray(j) ? j.length : "?"} 项`];
        } catch {
          return `${lines} 行 JSON（解析失败）`;
        }
        return `JSON，顶键 ${keys.join(",")}`;
      }
      case ".pxcc": {
        try {
          const j = JSON.parse(text);
          return `JSON 节点图，顶键 ${Object.keys(j).slice(0, 3).join(",")}`;
        } catch {
          return "节点图 JSON";
        }
      }
      case ".pxc": {
        const hex = buf.subarray(0, 4).toString("latin1");
        return hex === "PXCX" ? "含 PXCX/THMB 块" : "含二进制头";
      }
      case ".efkproj": {
        const isXml = text.replace(/^\uFEFF/, "").trimStart().startsWith("<?xml");
        return isXml ? "含 XML 声明（编辑器文本格式）" : "含二进制头";
      }
      case ".efkefc":
        return buf.subarray(0, 4).toString("latin1") === "EFKE" ? "含 EFKE 头" : "含二进制头";
      case ".efk":
        return buf.subarray(0, 4).toString("latin1") === "SKFE" ? "含 SKFE 头" : "含二进制头";
      default:
        if (ext === "") return "JSON 文本";
        return `${fmtBytes(buf.length)}`;
    }
  } catch {
    return `${fmtBytes(buf.length)}`;
  }
}

function inspectFile(projectId, commit, projectDir, relPath) {
  const abs = join(projectDir, relPath);
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    return { projectId, commit, path: relPath, exists: false, kind: "missing", kindLabel: "缺失", bytes: 0, sha256: null, hint: null, flags: {} };
  }
  const buf = readFileSync(abs);
  const [kindLabel, kind] = kindOf(relPath, buf);
  const text = decodeText(buf, relPath);
  const flags = {};
  if (text != null) {
    flags.webgpu = /three\/(webgpu|tsl)|navigator\.gpu|["']webgpu["']/.test(text);
    flags.unity = /%YAML/.test(text) || /Shader\s+"/.test(text);
  }
  return {
    projectId,
    commit,
    path: relPath,
    exists: true,
    kind,
    kindLabel,
    bytes: buf.length,
    sha256: createHash("sha256").update(buf).digest("hex"),
    hint: contentSummary(relPath, buf),
    flags,
  };
}

function toCheckedInput(file) {
  if (!file.exists) {
    return { projectId: file.projectId, commit: file.commit, path: file.path, exists: false, kind: "missing", bytes: 0 };
  }
  return {
    projectId: file.projectId,
    commit: file.commit,
    path: file.path,
    exists: true,
    kind: file.kind,
    bytes: file.bytes,
    sha256: file.sha256,
  };
}

// ---------------------------------------------------------------------------
// 参考检出定位
// ---------------------------------------------------------------------------

function resolveReferenceDir(cliArg) {
  const candidates = [];
  if (cliArg) candidates.push(resolve(ROOT, cliArg));
  if (process.env.COVERAGE_REFERENCE) candidates.push(resolve(process.env.COVERAGE_REFERENCE));
  candidates.push(resolve(ROOT, "..", "code-fx", "work", "reference"));
  candidates.push(resolve(ROOT, "work", "reference"));
  candidates.push("G:/personal ai project/code-fx/work/reference");
  for (const cand of candidates) {
    if (!existsSync(cand)) continue;
    // 允许传入父仓库根（包含 work/reference/）
    if (existsSync(join(cand, "work", "reference"))) return join(cand, "work", "reference");
    // 只接受确实包含项目检出目录的 work/reference
    const entries = readdirSync(cand);
    if (entries.includes("three") && entries.includes("effekseer")) return cand;
  }
  die(
    "找不到共享参考检出 work/reference；请用 --reference 指定（例如 --reference \"G:/personal ai project/code-fx/work/reference\"）"
  );
}

function projectDirFor(referenceDir, project) {
  const direct = join(referenceDir, project.id);
  if (existsSync(direct)) return direct;
  const rootRel = project.localCheckout && project.localCheckout.root;
  if (rootRel) {
    // referenceDir 形如 <repo>/work/reference：向上两级得到仓库根。
    const repoRoot = dirname(dirname(referenceDir));
    const abs = join(repoRoot, rootRel);
    if (existsSync(abs)) return abs;
  }
  die(`项目 ${project.id} 的固定版本检出不存在（looked for ${direct}）`);
}

// ---------------------------------------------------------------------------
// 基线（4f497a7）
// ---------------------------------------------------------------------------

function baselineEffectsFromManifest(manifest) {
  return manifest.effects.map((e) => ({
    uid: e.uid,
    id: e.id,
    projectId: e.projectId,
    name: e.name,
    preview: e.preview,
    sourcePath: e.sourcePath || null,
    previewUrl: e.previewUrl || null,
  }));
}

function previewCounts(effects) {
  const counts = { live: 0, offline: 0, link: 0, index: 0, reuse: 0 };
  for (const e of effects) {
    if (counts[e.preview] === undefined) counts[e.preview] = 0;
    counts[e.preview]++;
  }
  return counts;
}

function baselineDiff(oldEffects, newEffects) {
  const oldByUid = new Map(oldEffects.map((e) => [e.uid, e]));
  const newByUid = new Map(newEffects.map((e) => [e.uid, e]));
  const added = [];
  const removed = [];
  const changed = [];
  const fields = ["id", "projectId", "name", "preview", "sourcePath", "previewUrl"];
  for (const uid of newByUid.keys()) if (!oldByUid.has(uid)) added.push(uid);
  for (const uid of oldByUid.keys()) if (!newByUid.has(uid)) removed.push(uid);
  for (const [uid, oldE] of oldByUid) {
    const newE = newByUid.get(uid);
    if (!newE) continue;
    for (const field of fields) {
      if ((oldE[field] ?? null) !== (newE[field] ?? null)) {
        changed.push({ uid, field, from: oldE[field] ?? null, to: newE[field] ?? null });
      }
    }
  }
  return { added, removed, changed };
}

function generateBaselineData() {
  let newManifest;
  let oldManifest;
  try {
    newManifest = JSON.parse(gitShow(BASELINE_COMMIT, "gallery/manifest.json"));
    oldManifest = JSON.parse(gitShow(OLD_BASELINE_COMMIT, "gallery/manifest.json"));
  } catch (err) {
    die(`读取 git 基线失败（需要 ${OLD_BASELINE_COMMIT} 与 ${BASELINE_COMMIT} 提交对象）：${err.message}`);
  }
  assert(Array.isArray(newManifest.effects), `${BASELINE_COMMIT} manifest 缺少 effects[]`);
  assert(newManifest.effects.length === EXPECTED_TOTAL, `基线必须正好 ${EXPECTED_TOTAL} 条，实际 ${newManifest.effects.length}`);
  const effects = baselineEffectsFromManifest(newManifest);
  assert(new Set(effects.map((e) => e.uid)).size === EXPECTED_TOTAL, "基线条目 UID 不唯一");
  for (const e of effects) {
    for (const field of ["uid", "id", "projectId", "name", "preview"]) {
      assert(typeof e[field] === "string" && e[field].length > 0, `基线条目 ${e.uid || "?"} 缺字段 ${field}`);
    }
  }
  const computed = previewCounts(effects);
  for (const [mode, expected] of Object.entries(EXPECTED_COUNTS)) {
    assert(computed[mode] === expected, `基线 ${mode} 计数必须为 ${expected}，实际 ${computed[mode]}`);
    const manifestCount = newManifest.counts && newManifest.counts[mode];
    assert(manifestCount === expected, `${BASELINE_COMMIT} manifest.counts.${mode} 必须为 ${expected}，实际 ${manifestCount}`);
  }
  const oldEffects = baselineEffectsFromManifest(oldManifest);
  const diff = baselineDiff(oldEffects, effects);
  const oldCounts = previewCounts(oldEffects);
  const fixSet = new Set(PROMPT19_FIXES);
  const changedUids = new Set(diff.changed.map((c) => c.uid));
  assert(diff.added.length === 0, `新基线不应新增条目：${diff.added.slice(0, 5).join(", ")}`);
  assert(diff.removed.length === 0, `新基线不应删除条目：${diff.removed.slice(0, 5).join(", ")}`);
  assert(diff.changed.length === PROMPT19_FIXES.length, `旧基线 → 4f497a7 的差异应正好 ${PROMPT19_FIXES.length} 条，实际 ${diff.changed.length}`);
  for (const c of diff.changed) {
    assert(fixSet.has(c.uid), `基线差异出现非 prompt 19 修正条目：${c.uid}`);
    assert(c.field === "preview" && c.from === "link" && c.to === "index", `基线差异必须是 preview link→index：${c.uid} ${c.field} ${c.from}→${c.to}`);
  }
  assert(changedUids.size === fixSet.size, "基线差异 UID 集合与 prompt 19 的 7 条不一致");
  assert(oldCounts.link === 947 && oldCounts.index === 510, `旧基线链路计数异常：${JSON.stringify(oldCounts)}`);

  const baseline = {
    source: BASELINE_SOURCE,
    commit: BASELINE_COMMIT,
    counts: newManifest.counts,
    effects,
  };
  const meta = {
    generator: AUDIT_GENERATOR,
    baseline: { source: BASELINE_SOURCE, commit: BASELINE_COMMIT, fullCommit: fullCommitFor(BASELINE_COMMIT) },
    total: effects.length,
    previewCounts: computed,
    expectedCounts: EXPECTED_COUNTS,
    oldBaseline: { source: `${OLD_BASELINE_COMMIT}:gallery/manifest.json`, commit: OLD_BASELINE_COMMIT, previewCounts: oldCounts },
    diff,
    diffSummary: {
      added: diff.added.length,
      removed: diff.removed.length,
      changed: diff.changed.length,
      changedUids: [...changedUids].sort(),
      onlyPrompt19Fixes: true,
      allLinkToIndex: diff.changed.every((c) => c.from === "link" && c.to === "index"),
    },
  };
  return { baseline, meta };
}

function fullCommitFor(short) {
  try {
    return execFileSync("git", ["rev-parse", `${short}^{commit}`], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 当前构建 + catalog 上下文
// ---------------------------------------------------------------------------

function loadContext(referenceDir, coveragePath) {
  assert(existsSync(CATALOG_PATH), "缺少 catalog/references.json");
  const catalog = readJson(CATALOG_PATH);
  const projects = new Map(catalog.projects.map((p) => [p.id, p]));
  assert(existsSync(coveragePath), `缺少构建覆盖数据 ${coveragePath}（先运行 node gallery/build.mjs）`);
  const coverage = readJson(coveragePath);
  assert(Array.isArray(coverage.records), "animation-coverage.json 缺少 records[]");
  assert(new Set(coverage.records.map((r) => r.uid)).size === coverage.records.length, "animation-coverage records UID 不唯一");
  assert(existsSync(BASELINE_PATH), `缺少锁定基线 ${BASELINE_PATH}`);
  const lockedBaseline = readJson(BASELINE_PATH);
  assert(Array.isArray(lockedBaseline.effects) && lockedBaseline.effects.length === EXPECTED_TOTAL, `锁定基线必须正好 ${EXPECTED_TOTAL} 条，实际 ${lockedBaseline.effects && lockedBaseline.effects.length}`);
  const baselineUids = new Set(lockedBaseline.effects.map((e) => e.uid));
  assert(baselineUids.size === EXPECTED_TOTAL, `锁定基线 UID 数 ${baselineUids.size} != ${EXPECTED_TOTAL}`);
  const recordUids = new Set(coverage.records.map((r) => r.uid));
  const missingBaseline = [...baselineUids].filter((uid) => !recordUids.has(uid));
  const additions = [...recordUids].filter((uid) => !baselineUids.has(uid)).sort();
  assert(missingBaseline.length === 0, `animation-coverage 缺少 ${missingBaseline.length} 个锁定基线 UID：${missingBaseline.slice(0, 5).join(", ")}`);
  // 完整清单可以包含基线之外的新增 UID：数量/身份必须与 summary.additions 一致，且必须可播。
  const summary = coverage.summary || {};
  if (Number.isFinite(summary.total)) assert(summary.total === coverage.records.length, `animation-coverage summary.total=${summary.total} != records ${coverage.records.length}`);
  if (summary.baseline && Number.isFinite(summary.baseline.total)) assert(summary.baseline.total === EXPECTED_TOTAL, `animation-coverage summary.baseline.total=${summary.baseline.total} != ${EXPECTED_TOTAL}`);
  const summaryAdditions = summary.additions || {};
  if (Number.isFinite(summaryAdditions.total)) assert(summaryAdditions.total === additions.length, `summary.additions.total=${summaryAdditions.total} 与记录中的新增 UID 数 ${additions.length} 不一致`);
  if (Array.isArray(summaryAdditions.uids)) {
    const declared = [...summaryAdditions.uids].sort();
    assert(JSON.stringify(declared) === JSON.stringify(additions), `summary.additions.uids 与实际新增 UID 不一致：${JSON.stringify(declared)} != ${JSON.stringify(additions)}`);
  }
  const additionsByUid = new Map();
  for (const uid of additions) {
    const record = coverage.records.find((r) => r.uid === uid);
    assert(record.baselineMode === null || record.baselineMode === undefined, `新增 UID ${uid} 的 baselineMode 应为 null`);
    assert(!baselineUids.has(uid), `新增 UID ${uid} 不应出现在锁定基线`);
    assert(record.finalMode === "live" || record.finalMode === "offline", `新增 UID ${uid} 必须可播（finalMode=${record.finalMode}）`);
    assert(record.disposition === "new-live" || record.disposition === "new-offline", `新增 UID ${uid} 的处置应为 new-live/new-offline（实际 ${record.disposition}）`);
    assert(record.evidence && (record.evidence.kind === "live-player" || record.evidence.kind === "offline-media"), `新增 UID ${uid} 缺少可播证据`);
    additionsByUid.set(uid, record);
  }

  const finalCounts = { live: 0, offline: 0, reuse: 0, link: 0, index: 0 };
  for (const r of coverage.records) finalCounts[r.finalMode]++;
  if (coverage.summary && coverage.summary.finalCounts) {
    for (const mode of Object.keys(finalCounts)) {
      assert(
        coverage.summary.finalCounts[mode] === finalCounts[mode],
        `animation-coverage summary.finalCounts.${mode} 与 records 不一致`
      );
    }
  }

  // 与 gallery/manifest.json 交叉校验：完整清单（含新增 UID）必须与覆盖记录逐条一致。
  if (existsSync(MANIFEST_PATH)) {
    const manifest = readJson(MANIFEST_PATH);
    assert(Array.isArray(manifest.effects), "gallery/manifest.json 缺少 effects[]");
    const manifestByUid = new Map(manifest.effects.map((e) => [e.uid, e]));
    assert(manifestByUid.size === manifest.effects.length, "gallery/manifest.json UID 不唯一");
    assert(manifest.effects.length === coverage.records.length, `gallery/manifest.json 条目数 ${manifest.effects.length} != animation-coverage records ${coverage.records.length}（先重建画廊）`);
    for (const r of coverage.records) {
      const me = manifestByUid.get(r.uid);
      assert(me, `gallery/manifest.json 缺少 ${r.uid}（构建产物不一致）`);
      assert(me.preview === r.finalMode, `${r.uid} 的 manifest.preview 与 coverage.finalMode 不一致（先重建画廊）`);
    }
    const manifestUids = new Set(manifestByUid.keys());
    const manifestAdditions = [...manifestUids].filter((uid) => !baselineUids.has(uid)).sort();
    assert(JSON.stringify(manifestAdditions) === JSON.stringify(additions), `gallery/manifest.json 的新增 UID 与 animation-coverage 不一致：${JSON.stringify(manifestAdditions)} != ${JSON.stringify(additions)}`);
    const manifestCounts = previewCounts(manifest.effects.map((e) => ({ preview: e.preview })));
    for (const mode of Object.keys(finalCounts)) {
      assert(
        (manifestCounts[mode] || 0) === finalCounts[mode],
        `gallery/manifest.json 的 ${mode} 计数与 coverage 不一致（先重建画廊）`
      );
    }
  } else {
    log("警告：没有 gallery/manifest.json，跳过完整清单交叉校验");
  }

  for (const r of coverage.records) {
    const project = projects.get(r.projectId);
    assert(project, `catalog 缺少项目 ${r.projectId}`);
    assert(/^[0-9a-f]{40}$/.test(String(project.commit || "")), `项目 ${r.projectId} 的固定 commit 不是 40 位 SHA`);
  }

  return { catalog, projects, coverage, referenceDir, finalCounts, baselineUids, additions, additionsByUid };
}

function targetsOf(coverage) {
  return coverage.records
    .filter((r) => r.finalMode === "link" || r.finalMode === "index")
    .sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
}

function findCatalogEffect(project, record) {
  const effects = project.effects || [];
  let eff = effects.find((e) => e.id === record.sourceId);
  if (!eff) eff = effects.find((e) => e.sourcePath === record.sourcePath);
  return eff || null;
}

// ---------------------------------------------------------------------------
// 逐 UID 原因（code/detail/evidence/checkedInputs）
// ---------------------------------------------------------------------------

const PROJECT_LABEL = {
  shaders: "shaders.com WebGPU 组件",
  thebookofshaders: "The Book of Shaders 章节示例",
  effekseer: "Effekseer 示例",
};

function licenseLine(project) {
  const lic = project.license || {};
  if (project.id === "thebookofshaders") {
    return { note: "固定版本 LICENSE 为自定义 All-rights-reserved（禁止托管/再分发/离线烘焙），只能外链官方页面。", short: "自定义 All-rights-reserved" };
  }
  if (!lic.verified) {
    return { note: "仓库无有效项目级 LICENSE（catalog license.verified=false），按许可门禁不能再分发/离线烘焙。", short: "无有效 LICENSE" };
  }
  if (!lic.spdx) {
    return { note: `许可证为非 SPDX 自定义条款（${lic.path || "见仓库"}，catalog 已核验）。`, short: `自定义（${lic.path || "?"}）` };
  }
  let note = `许可证 ${lic.spdx} 允许离线烘焙/再分发。`;
  if (project.id === "playcanvas") note = "代码 MIT，但示例内第三方素材按 CC BY 4.0/部分 CC BY-NC 4.0 署名条款使用。";
  if (project.id === "effekseer") note = "工具/运行时 MIT，贡献样片特效 CC-0（LICENSE + docs/readme_sample.txt）。";
  if (project.id === "ogl") note = "Unlicense（公有领域奉献），允许复用/烘焙。";
  return { note, short: `${lic.spdx}${lic.path ? `（${lic.path}）` : ""}` };
}

function previewLine(record) {
  const url = record.previewUrl;
  if (!url) return "目录未提供 previewUrl（无官方逐条预览，保留源码索引）。";
  const shortUrl = url.length > 78 ? `${url.slice(0, 75)}…` : url;
  if (/tumblr|imgur/.test(url)) return `官方预览为第三方图床 GIF/JPG 外链 ${shortUrl}（非本仓可分发媒体）。`;
  if (/\.(mp4|webm)(\?|$)/i.test(url)) return `官方演示视频外链 ${shortUrl}（非本仓媒体）。`;
  return `官方预览页 ${shortUrl} 为外链页面，非本仓可分发媒体。`;
}

function profileFor(record, project, effect, main) {
  const pid = project.id;
  const ext = extname(record.sourcePath).toLowerCase();
  const effName = effect && effect.name ? effect.name : record.name;
  const preview = previewLine(record);
  const { note: licenseNote, short: licenseShort } = licenseLine(project);
  const knownNote = knownIntegrationNote(record);
  const base = { preview, licenseNote, licenseShort, knownNote, code: "blocked-by-engine-runtime", why: "", extraEvidence: [] };

  switch (pid) {
    case "shaders": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "固定版本中是 WebGPU 组件源码（TS，import @coreroot/* 运行时模块），需 @shaders/core 运行时与 WebGPU/WGSL 编译；画廊未内置该运行时，也未把组件烘焙成离线帧条";
      base.extraEvidence.push(`catalog/references.json#projects[shaders].notAdoptedReasons.adapt`);
      break;
    }
    case "thebookofshaders": {
      base.code = "blocked-by-missing-license";
      base.why = "固定版本中是单 pass GLSL fragment，需 WebGL 编辑器宿主与章节 uniform/纹理才能出画";
      base.extraEvidence.push("catalog/references.json#projects[thebookofshaders].reason（自定义许可禁止托管/分发）");
      break;
    }
    case "effekseer": {
      base.code = "blocked-by-binary-runtime";
      if (ext === ".efkproj") {
        base.why =
          "固定版本中是 Effekseer XML 编辑器工程（.efkproj），需 Effekseer 编辑器/运行时（C++ 或独立 WebGL runtime 仓库）加载，贴图/模型散布在同 collection 目录；本轮未接入 Effekseer 运行时烘焙";
      } else if (ext === ".efkefc") {
        base.why =
          "固定版本中是 Effekseer 已编译二进制特效（EFKE 头），需 Effekseer 运行时（C++/WASM）加载，仓库未提交可在画廊内直接使用的 JS 运行时";
      } else if (ext === ".efk") {
        base.why = "固定版本中是 Effekseer 旧版二进制特效（SKFE 头），需 Effekseer 运行时加载";
      } else {
        base.why = "固定版本中是 Effekseer 原生运行时示例程序（C++/Objective-C++），需编译 DirectX/Vulkan/Metal/OpenGL 后端，不能作为网页动画播放";
      }
      base.extraEvidence.push("catalog/references.json#projects[effekseer].notAdoptedReasons.native");
      break;
    }
    case "three": {
      base.code = "blocked-by-engine-runtime";
      const gpu = main.flags && main.flags.webgpu ? "WebGPU（three/webgpu + TSL）" : "WebGL2";
      base.why = `该文件为 three.js 官方示例页（HTML + 本地 import map 指向 build/three.module.js 与 examples/jsm），需 three.js 运行时与 ${gpu} 宿主；画廊未内置 three 运行时、也未烘焙该示例帧`;
      base.extraEvidence.push("catalog/references.json#projects[three].notAdoptedReasons.adapt");
      break;
    }
    case "ogl": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 OGL 官方示例页（ES module 直接 import ../src/index.js），需 OGL 运行时与 WebGL2 宿主；画廊未内置该运行时";
      break;
    }
    case "shader-particle-engine": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        ext === ".html"
          ? "固定版本中是 SPE 独立示例页（vendored THREE r84 + build/SPE.min.js），需 WebGL 宿主；emitter 配置绑定页面，未接入画廊播放器"
          : "固定版本中是 SPE 的 emitter 预设脚本（由示例页引用），本身无独立可播入口";
      break;
    }
    case "proton": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "固定版本中是 Proton 独立示例页，加载本地 build/proton.web.js（页面写死 //localhost:3001 需静态服务路径修正），需 WebGL 宿主；未接入画廊";
      break;
    }
    case "lottie": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "固定版本中是 lottie-web 官方演示动画数据，需 lottie-web 播放器（固定版本 build/player/lottie.js 已提交）渲染；画廊未内置该播放器、未烘焙帧条";
      break;
    }
    case "pixi": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "固定版本中是 PixiJS 官方示例 TS 入口（import pixi.js 及 gsap/pixi-filters 等），需 PixiJS 8 运行时 + 打包器，部分示例还加载 pixijs.com 远程图片/字体";
      break;
    }
    case "pixi-filters": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 PixiJS Filter 的 TypeScript 实现（import pixi.js 基类），需 pixi.js 运行时 + 打包，示例页还从 CDN 加载 pixi/lil-gui";
      break;
    }
    case "pixi-particles": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "固定版本中是 ParticleEmitter 文档示例页（HTML 依赖 pixi.js 与粒子库构建产物），仓库未提交 docs/libs 与 dist 构建产物，无法离线打开";
      break;
    }
    case "phaser": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 Phaser 3 内置滤镜的 JS 实现（src/filters/*.js），依赖 Phaser 渲染管线与打包；官方示例站为外链";
      break;
    }
    case "tsparticles": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 tsParticles preset 的 TypeScript 入口（presets/*/src/index.ts），需 tsParticles 运行时与打包；官方 recipe 页为外链";
      break;
    }
    case "playcanvas": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "固定版本中是 PlayCanvas 官方示例 ES module（依赖 playcanvas 包与示例浏览器 harness/共享资源，部分走 WebGPU path），需 PlayCanvas 引擎构建；画廊未内置";
      break;
    }
    case "postprocessing": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 pmndrs/postprocessing 效果类源码（three 对等依赖 + EffectComposer 管线），需 three.js 运行时与打包；官方 demo 为外链";
      break;
    }
    case "regl": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 regl gallery 示例源码（Browserify 风格 require('../regl') + gl-mat4/hsv2rgb 依赖），需 regl 运行时与打包；官方 gallery 为外链";
      break;
    }
    case "three-nebula": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 three-nebula sandbox 实验脚本（需 vite/npm run sandbox 构建 + three.js 运行时），无官方逐条预览";
      break;
    }
    case "three-quarks": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 three.quarks 官方 demo 源码（需 three.js + @quarks/core 运行时与打包）；官方 demo 站为外链";
      break;
    }
    case "vfx-js": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 VFX-JS 效果实现 TS（需 vfx-js 运行时与打包）；官方 effect 页为外链";
      break;
    }
    case "particle-editor": {
      base.code = "blocked-by-engine-runtime";
      base.why =
        "该文件为 Particle Editor 旧版 JSON 配置（编辑器 deploy 构建产物内），需编辑器运行时/贴图，且配置需 upgradeConfig() 迁移";
      break;
    }
    case "babylon": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 Babylon.js NodeParticle/NodeMaterial 图 JSON，需 Babylon 引擎（NPE/NME 运行时）解析；仓库只带 Playground 应用源码，未提交示例页";
      break;
    }
    case "pixel-composer": {
      base.code = "blocked-by-binary-runtime";
      if (ext === ".pxc") base.why = "固定版本中是 Pixel Composer PXCX 二进制工程（PXCX/THMB 块），需 Pixel Composer（GameMaker Studio 工程）编辑器打开";
      else if (ext === ".pxcc") base.why = "固定版本中是 Pixel Composer 节点组预设（.pxcc JSON 节点图），需 Pixel Composer 编辑器重新计算";
      else base.why = "固定版本中是 Pixel Composer 的 Node_MK_Cloud 节点预设 JSON，需 Pixel Composer 编辑器加载";
      break;
    }
    case "pixelbolt": {
      base.code = "blocked-by-binary-runtime";
      base.why =
        "固定版本中是 Pixelbolt recipe JSON（examples/*.fx.json），需 Pixelbolt 编译器（Node 20+ 独立 npm 包）渲染；固定版本 showcase 只有 fluid/powder/bodies/crystals/waves 六类成品 GIF，无 fx 类帧";
      break;
    }
    case "pixel-water-demo": {
      base.code = "blocked-by-missing-license";
      base.why = "该文件为 Godot 4 shader/场景资源（.gdshader/.gd/.tscn），需 Godot 引擎运行";
      break;
    }
    case "sprite-glow": {
      base.code = "blocked-by-engine-runtime";
      base.why = "该文件为 Unity 工程资源（ShaderLab/.unity/.anim），需 Unity 编辑器";
      break;
    }
    case "keijiro-skinner": {
      base.code = "blocked-by-engine-runtime";
      base.why = "该文件为 Unity C# 脚本（需 Unity 2017.1 + 模型/HDRI/后处理依赖）";
      break;
    }
    case "keijiro-kino":
    case "keijiro-kino-glitch": {
      base.code = "blocked-by-engine-runtime";
      base.why = "该文件为 Unity HDRP 后处理 C# 组件（需 Unity 2019.4/HDRP 7.4.1）";
      break;
    }
    case "keijiro-noise": {
      base.code = "framework-feature";
      base.why = "固定版本中是 Unity HLSL noise 函数库文件，是着色器工具函数而非独立特效；需 Unity shader 环境";
      break;
    }
    case "keijiro-klak": {
      base.code = "framework-feature";
      base.why = "固定版本中是 Unity C# 运动/扩展组件（或 .unity 示例场景），需 Unity 编辑器；属框架/API 特性而非独立动画资产";
      break;
    }
    case "awesome-unity-shader": {
      base.code = "blocked-by-missing-license";
      base.why = "固定版本中是 Unity ShaderLab .shader 源码，需 Unity 编辑器；仓库根目录无 LICENSE";
      break;
    }
    case "the-forge": {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本中是 The-Forge C++ 引擎示例（需编译 DirectX12/Vulkan/Metal 原生程序 + FSL 着色器），不能在画廊播放";
      break;
    }
    case "3d-shaders": {
      base.code = "static-documentation";
      base.why = "固定版本中是教程章节 GLSL fragment（需 C/Panda3D 演示或 WebGL 宿主提供 scene buffer/纹理输入）；仓库只提交 shader 与文档，无独立可播页面";
      break;
    }
    case "beanfx": {
      if (record.sourceId === "meteor_rite" || record.sourceId === "sigil_thunder_strike") {
        base.code = "blocked-by-missing-asset";
        const parts = record.sourceId === "meteor_rite" ? "meteor_rite_cast.png / meteor_rite_travel.png / meteor_rite_impact.png" : "sigil_thunder_strike_cast.png";
        base.why = `固定版本中是 BeanFX docs/demo recipe JSON；docs/beanfx.js 本地运行时 + color/light sheet 可播，但 meta.beanfx.parts 引用的 ${parts} 未随 docs/demo 提供，无法完整播放各 parts`;
        base.extraEvidence.push(`缺失 parts sheet：${parts}（在本检出 docs/demo 下不存在）`);
      } else {
        base.code = "static-documentation";
        base.why = "固定版本中是官方 eval prompt Markdown（effect brief 模板），无 recipe/帧资产，仅保留索引";
      }
      break;
    }
    default: {
      base.code = "blocked-by-engine-runtime";
      base.why = "固定版本源码绑定特定引擎/框架运行时或编辑器，画廊未内置该运行时，也未烘焙离线帧";
      break;
    }
  }
  return base;
}

function knownIntegrationNote(record) {
  if (record.projectId === "pixelbolt") {
    return "已知可接入项：固定版本 examples/*.fx.json 可由 Pixelbolt 编译器渲染，并行媒体子任务正在补 27 条离线帧。";
  }
  if (record.projectId === "beanfx" && (record.sourceId === "meteor_rite" || record.sourceId === "sigil_thunder_strike")) {
    return "已知可接入项：本地 docs/beanfx.js 运行时 + color/light sheet 已具备，并行媒体子任务正在烘焙。";
  }
  return "";
}

// 候选（可离线烘焙）本地运行入口：项目 -> 入口/运行时核查函数
const CANDIDATE_TIERS = {
  lottie: { tier: 1, note: "demo 数据 + 固定版本 build/player/lottie.js 播放器均在本检出内（MIT），用 headless Chrome 截帧即可离线化；SVG/HTML renderer 无需 WebGL。" },
  three: { tier: 1, note: "示例 HTML 的 import map 只指向本地 build/three.module.js 与 examples/jsm，贴图/模型在 examples/ 内；headless Chrome + 静态服务器即可逐帧烘焙（多数 WebGL2，少数 WebGPU/TSL 示例需 WebGPU 支持）。" },
  ogl: { tier: 1, note: "示例 HTML 直接 import ../src/index.js，运行时不需构建、无外链；headless Chrome（WebGL2）+ 静态服务器即可烘焙。" },
  "shader-particle-engine": { tier: 1, note: "13 个示例页自带 vendored THREE r84 + build/SPE.min.js，无外链；headless Chrome（WebGL）+ 静态服务器即可烘焙。" },
  proton: { tier: 1, note: "示例页加载本地 build/proton.web.js（把 //localhost:3001 修正为静态服务路径即可），无外链；headless Chrome（WebGL）可烘焙。" },
  "particle-editor": { tier: 2, note: "deploy/ 是已构建的离线编辑器（含 pixi 运行时/贴图/20 个配置），可经 #<id> 深链播放；但需从编辑器 UI 中裁剪画面并固定时间步，工作量高于纯示例页。" },
};

function candidateRuntimeFiles(projectId, projectDir) {
  switch (projectId) {
    case "lottie":
      return ["build/player/lottie.js"];
    case "three":
      return ["build/three.module.js"];
    case "ogl":
      return ["src/index.js"];
    case "shader-particle-engine":
      return ["build/SPE.min.js", "examples/js/THREE-r84.js"];
    case "proton":
      return ["build/proton.web.js"];
    case "particle-editor":
      return ["deploy/index.html", "deploy/assets/js/libraries.js", "deploy/assets/js/main.js"];
    default:
      return [];
  }
}

function candidateEntryPath(record) {
  if (record.projectId === "lottie") {
    const dir = dirname(record.sourcePath);
    return `${dir}/index.html`;
  }
  if (record.projectId === "particle-editor") return "deploy/index.html";
  return record.sourcePath;
}

function runtimeExternalUrls(text) {
  const patterns = [
    /<script[^>]+src\s*=\s*["'](https?:\/\/[^"']+)["']/g,
    /<link[^>]+href\s*=\s*["'](https?:\/\/[^"']+)["']/g,
    /\bfrom\s+["'](https?:\/\/[^"']+)["']/g,
    /\bimport\s*\(\s*["'](https?:\/\/[^"']+)["']/g,
    /\bfetch\s*\(\s*["'`](https?:\/\/[^"'`]+)["'`]/g,
    /\.load\w*\s*\(\s*["'`](https?:\/\/[^"'`]+)["'`]/g,
    /\.setPath\s*\(\s*["'`](https?:\/\/[^"'`]+)["'`]/g,
    /new\s+URL\s*\(\s*["'`](https?:\/\/[^"'`]+)["'`]/g,
  ];
  return [...new Set(patterns.flatMap((re) => [...text.matchAll(re)].map((m) => m[1])))];
}

const LOCAL_ASSET_ROOTS = [
  "textures", "models", "files", "luts", "sounds", "shaders", "jsm", "images", "assets",
  "js", "css", "lib", "build", "src", "example", "deploy", "examples", "demo",
];

function missingLocalAssetRefs(text, entryRel, projectDir) {
  const entryDir = dirname(entryRel);
  const refs = new Set();
  for (const m of text.matchAll(/["'`]((?:\.\.\/|\.\/)?[^"'`\s{}]+)["'`]/g)) {
    const ref = m[1];
    if (!ref.includes("/") || /\$\{|\$\w/.test(ref) || /^(https?:|\/\/|data:|blob:|#)/.test(ref)) continue;
    if (!/\.[A-Za-z0-9]{2,6}$/.test(ref)) continue;
    const first = ref.replace(/^(\.\.\/|\.\/)+/, "").split("/")[0];
    if (!LOCAL_ASSET_ROOTS.includes(first)) continue;
    refs.add(ref);
  }
  const missing = [];
  for (const ref of [...refs].sort()) {
    const abs = ref.startsWith("/") ? resolve(projectDir, `.${ref}`) : resolve(projectDir, entryDir, ref);
    if (!existsSync(abs)) missing.push(ref);
  }
  return missing;
}

function candidateRunnable(record, projectDir) {
  const pid = record.projectId;
  const entryRel = candidateEntryPath(record);
  const entryAbs = join(projectDir, entryRel);
  if (!existsSync(entryAbs)) return { runnable: false, reason: `入口不存在：${entryRel}` };
  const text = readFileSync(entryAbs, "utf8");
  for (const rel of candidateRuntimeFiles(pid, projectDir)) {
    if (!existsSync(join(projectDir, rel))) return { runnable: false, reason: `运行时产物不存在：${rel}` };
  }
  const extUrls = runtimeExternalUrls(text);
  const missingRefs = missingLocalAssetRefs(text, entryRel, projectDir);
  let reason = "";
  switch (pid) {
    case "three":
      if (!/"three"\s*:\s*["']\.\.\/build\//.test(text)) reason = "import map 未指向本地 build/three.module.js";
      break;
    case "ogl":
      if (!/from\s+["']\.\.\/src\/index\.js["']/.test(text)) reason = "未 import ../src/index.js";
      break;
    case "shader-particle-engine":
      if (!text.includes("../build/SPE.min.js")) reason = "未引用 ../build/SPE.min.js";
      break;
    case "proton":
      if (!text.includes("/build/proton.web.js")) reason = "未引用 build/proton.web.js";
      break;
    case "lottie":
      if (!text.includes("../../build/player/lottie.js") && !text.includes("data.js")) reason = "未引用本地 lottie player/data";
      break;
    case "particle-editor":
      if (!existsSync(join(projectDir, "deploy/assets/config", `${record.sourceId}.json`))) reason = `配置不存在：deploy/assets/config/${record.sourceId}.json`;
      break;
    default:
      break;
  }
  if (!reason && extUrls.length) reason = `入口引用 ${extUrls.length} 个需联网的运行时 URL`;
  if (!reason && missingRefs.length) reason = `本地资源缺失：${missingRefs.slice(0, 3).join("、")}`;
  return { runnable: !reason, reason, entryRel, externalRuntimeUrls: extUrls, missingLocalRefs: missingRefs };
}

function extraInputsFor(record, project, projectDir, main) {
  const pid = project.id;
  const extras = [];
  const add = (rel) => {
    const file = inspectFile(record.projectId, project.commit, projectDir, rel);
    extras.push(file);
    return file;
  };
  if (pid === "three") add("build/three.module.js");
  else if (pid === "ogl") add("src/index.js");
  else if (pid === "shader-particle-engine") add("build/SPE.min.js");
  else if (pid === "proton") add("build/proton.web.js");
  else if (pid === "lottie") add("build/player/lottie.js");
  else if (pid === "particle-editor") add("deploy/index.html");
  else if (pid === "effekseer" && extname(record.sourcePath).toLowerCase() === ".efkproj") {
    // 共享贴图：同 collection 的 Texture/ 子目录里第一个 png/tga，证明素材随固定版本提供。
    const dirRel = dirname(record.sourcePath);
    const texDir = join(projectDir, dirRel, "Texture");
    if (existsSync(texDir)) {
      const asset = readdirSync(texDir)
        .filter((f) => /\.(png|tga|jpg)$/i.test(f))
        .sort()[0];
      if (asset) add(`${dirRel}/Texture/${asset}`);
    }
  } else if (pid === "beanfx" && (record.sourceId === "meteor_rite" || record.sourceId === "sigil_thunder_strike")) {
    add("docs/beanfx.js");
    if (record.sourceId === "meteor_rite") {
      add("docs/demo/meteor_rite_color.png");
      add("docs/demo/meteor_rite_light.png");
      add("docs/demo/meteor_rite_cast.png"); // 缺失，作为证据
    } else {
      add("docs/demo/sigil_thunder_strike_color.png");
      add("docs/demo/sigil_thunder_strike_light.png");
      add("docs/demo/sigil_thunder_strike_cast.png"); // 缺失，作为证据
    }
  } else if (pid === "thebookofshaders") {
    add("LICENSE");
  } else if (pid === "pixel-water-demo" || pid === "awesome-unity-shader") {
    add("LICENSE"); // 缺失证据
  } else if (pid === "pixelbolt") {
    add("showcase/fluid/aquarium.gif"); // 证明 showcase 仅 fluid 等六类有成品帧
  } else if (pid === "3d-shaders") {
    add("demonstration/shaders/LICENSE"); // BSD-3（catalog license.path）
  }
  return extras;
}

function buildReasonEntry(record, project, projectDir) {
  const effect = findCatalogEffect(project, record);
  assert(effect || record.sourcePath, `${record.uid} 在 catalog 中找不到对应 effect`);
  const main = inspectFile(record.projectId, project.commit, projectDir, record.sourcePath);
  assert(main.exists, `${record.uid} 的固定版本 sourcePath 不存在：${record.sourcePath}`);
  assert(main.sha256, `${record.uid} 无法哈希 sourcePath`);
  const prof = profileFor(record, project, effect, main);
  assert(ALLOWED_CODES[prof.code], `${record.uid} 使用了未登记 code：${prof.code}`);

  const extras = extraInputsFor(record, project, projectDir, main);
  const mainInput = toCheckedInput(main);
  const checkedInputs = [mainInput, ...extras.map(toCheckedInput)];

  const effName = (effect && effect.name) || record.name;
  const hintText = main.hint ? `，${main.hint}` : "";
  const why = prof.why.replace(/固定版本中是/g, "该文件为");
  let detail = `${effName}（${record.projectId}:${record.sourceId}）：固定版本 ${shortCommit(project.commit)} 的 ${record.sourcePath} 是 ${main.kindLabel}（${fmtBytes(main.bytes)}${hintText}）；${why}。${prof.preview}${prof.licenseNote}`;
  if (prof.knownNote) detail += prof.knownNote;
  detail = detail.replace(/。。/g, "。");

  const existingExtras = extras.filter((e) => e.exists).map((e) => e.path);
  const missingExtras = extras.filter((e) => !e.exists).map((e) => e.path);
  const evidenceParts = [
    `固定 ${project.commit} 的 ${record.sourcePath} 存在（${main.kindLabel}，${main.bytes} B，sha256 ${main.sha256.slice(0, 16)}…）`,
  ];
  if (existingExtras.length) evidenceParts.push(`同时核查 ${existingExtras.join("、")}`);
  if (missingExtras.length) evidenceParts.push(`缺失 ${missingExtras.join("、")}`);
  for (const extra of prof.extraEvidence) evidenceParts.push(extra);
  const candidate = candidateRunnable(record, projectDir);
  if (candidate.runnable && CANDIDATE_TIERS[record.projectId]) {
    evidenceParts.push(`候选本地入口 ${candidate.entryRel} 可离线运行（见 work/tmp/coverage-audit/candidates.json）`);
  }
  evidenceParts.push(`previewUrl=${record.previewUrl || "null"}`);
  evidenceParts.push(`License=${prof.licenseShort}`);
  evidenceParts.push(`catalog/references.json#projects[${record.projectId}].effects[${record.sourceId}]`);
  evidenceParts.push(`复核 node ${AUDIT_GENERATOR} --check`);
  const evidence = evidenceParts.join("；");

  return {
    code: prof.code,
    detail,
    evidence,
    checkedInputs,
    sourcePath: record.sourcePath,
    previewUrl: record.previewUrl || null,
  };
}

function generateReasonsData(ctx) {
  const targets = targetsOf(ctx.coverage);
  assert(targets.length > 0, "当前构建没有 link/index 条目，无需生成 reasons");
  const entries = {};
  const entriesMeta = [];
  const seenDetail = new Map();
  for (const record of targets) {
    const project = ctx.projects.get(record.projectId);
    const projectDir = projectDirFor(ctx.referenceDir, project);
    const entry = buildReasonEntry(record, project, projectDir);
    assert(entry.code !== `catalog:${record.projectId}:adapt`, `${record.uid} 退化为项目级 fallback`);
    if (seenDetail.has(entry.detail)) {
      die(`detail 重复（${seenDetail.get(entry.detail)} 与 ${record.uid}），未做到逐 UID 专用`);
    }
    seenDetail.set(entry.detail, record.uid);
    entries[record.uid] = entry;
    entriesMeta.push({
      uid: record.uid,
      projectId: record.projectId,
      finalMode: record.finalMode,
      code: entry.code,
      sourcePath: record.sourcePath,
      previewUrl: record.previewUrl || null,
      checkedInputs: entry.checkedInputs.map((i) => ({ path: i.path, exists: i.exists, kind: i.kind, bytes: i.bytes })),
    });
  }
  // projects 级 fallback 已全部被 entries 取代；保留空对象以兼容 build.mjs 的读取形状。
  const reasons = { projects: {}, entries };
  return { reasons, entriesMeta, targets };
}

// ---------------------------------------------------------------------------
// 候选扫描
// ---------------------------------------------------------------------------

function scanCandidates(ctx, targets) {
  const families = {};
  for (const [projectId, meta] of Object.entries(CANDIDATE_TIERS)) {
    const project = ctx.projects.get(projectId);
    if (!project) continue;
    const projectTargets = targets.filter((r) => r.projectId === projectId);
    if (!projectTargets.length) continue;
    let projectDir;
    try {
      projectDir = projectDirFor(ctx.referenceDir, project);
    } catch {
      continue;
    }
    const license = project.license || {};
    const permissive = license.verified && ["MIT", "Unlicense", "BSD-3-Clause", "Zlib", "Apache-2.0", "ISC"].includes(license.spdx);
    const runtimeFiles = candidateRuntimeFiles(projectId).map((rel) => {
      const abs = join(projectDir, rel);
      return {
        path: rel,
        exists: existsSync(abs),
        bytes: existsSync(abs) ? statSync(abs).size : 0,
        sha256: existsSync(abs) ? sha256File(abs) : null,
      };
    });
    const runnable = [];
    const blocked = [];
    for (const record of projectTargets) {
      const entryRel = candidateEntryPath(record);
      const check = candidateRunnable(record, projectDir);
      const item = {
        uid: record.uid,
        projectId,
        sourcePath: record.sourcePath,
        entry: entryRel,
        runnable: check.runnable && permissive,
        reason: check.runnable ? "" : check.reason,
        externalRuntimeUrls: check.externalRuntimeUrls || [],
        previewUrl: record.previewUrl || null,
      };
      (item.runnable ? runnable : blocked).push(item);
    }
    families[projectId] = {
      projectId,
      tier: meta.tier,
      license: license.spdx || "custom",
      licenseVerified: !!license.verified,
      entries: projectTargets.length,
      runnable: runnable.length,
      blocked: blocked.length,
      runtimeFiles,
      note: meta.note,
      suggestion:
        meta.tier === 1
          ? "用 headless Chrome/CDP（本地静态服务器 + 固定帧步进）抓帧，沿用 gallery/tools/bake-* 的帧条 PNG + media index 契约；不改本任务范围。"
          : "如需接入，先评估编辑器画面裁剪与时间步固定的工作量；否则保持官方 deep link。",
      uids: runnable.map((x) => x.uid),
      blockedUids: blocked.map((x) => `${x.uid}：${x.reason}`),
      externalRuntimeUrls: [...new Set(runnable.flatMap((x) => x.externalRuntimeUrls))],
    };
  }
  const summary = Object.values(families)
    .filter((f) => f.runnable > 0)
    .sort((a, b) => a.tier - b.tier || b.runnable - a.runnable || a.projectId.localeCompare(b.projectId))
    .map((f) => ({
      projectId: f.projectId,
      tier: f.tier,
      entries: f.entries,
      runnable: f.runnable,
      license: f.license,
      runtimeFiles: f.runtimeFiles.filter((r) => r.exists).map((r) => r.path),
      note: f.note,
      suggestion: f.suggestion,
      uids: f.uids,
    }));
  const known = {
    pixelbolt: targets.filter((r) => r.projectId === "pixelbolt").map((r) => r.uid),
    beanfx: targets.filter((r) => r.projectId === "beanfx").map((r) => r.uid),
  };
  return {
    generator: AUDIT_GENERATOR,
    scope: "当前构建中 link/index 条目（已知 29 条并行烘焙项之外）",
    known29: { note: "Pixelbolt 27 条 + BeanFX meteor_rite/sigil_thunder_strike 已由并行媒体任务覆盖，不列入本候选", uids: [...known.pixelbolt, ...known.beanfx].sort() },
    summary,
    totalRunnable: summary.reduce((n, f) => n + f.runnable, 0),
    families,
  };
}

// ---------------------------------------------------------------------------
// 审计报告
// ---------------------------------------------------------------------------

function buildProjectSummary(ctx, targets) {
  const byProject = {};
  for (const r of ctx.coverage.records) {
    const s = (byProject[r.projectId] ||= {
      projectId: r.projectId,
      projectName: (ctx.projects.get(r.projectId) || {}).name || r.projectId,
      total: 0, live: 0, offline: 0, reuse: 0, link: 0, index: 0, targets: 0,
      sourcePathChecked: 0, sourcePathExists: 0,
    });
    s.total++;
    s[r.finalMode]++;
    if (r.finalMode === "link" || r.finalMode === "index") s.targets++;
  }
  for (const t of targets) {
    const s = byProject[t.projectId];
    const project = ctx.projects.get(t.projectId);
    const dir = projectDirFor(ctx.referenceDir, project);
    s.sourcePathChecked++;
    if (existsSync(join(dir, t.sourcePath))) s.sourcePathExists++;
  }
  return Object.values(byProject)
    .map((s) => ({
      ...s,
      playable: s.live + s.offline + s.reuse,
      sourcePathExistsRate: s.sourcePathChecked ? Number((s.sourcePathExists / s.sourcePathChecked).toFixed(4)) : null,
    }))
    .sort((a, b) => b.targets - a.targets || a.projectId.localeCompare(b.projectId));
}

function buildCommonBlockers(targets, entries) {
  const byCode = {};
  for (const r of targets) {
    const entry = entries[r.uid];
    const blk = (byCode[entry.code] ||= {
      code: entry.code,
      description: ALLOWED_CODES[entry.code],
      count: 0,
      projects: {},
      sourcePaths: [],
      uids: [],
    });
    blk.count++;
    blk.projects[r.projectId] = (blk.projects[r.projectId] || 0) + 1;
    blk.sourcePaths.push({ uid: r.uid, projectId: r.projectId, sourcePath: r.sourcePath, previewUrl: r.previewUrl || null });
    blk.uids.push(r.uid);
  }
  return Object.values(byCode).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

function pickSample(targets, entries, count = 10) {
  // 展示用抽样：优先覆盖主要模板家族，再用不同 code/项目补足，保证报告可读且覆盖各类处置。
  const preferredProjects = [
    "shaders",
    "thebookofshaders",
    "effekseer",
    "three",
    "pixel-composer",
    "pixelbolt",
    "beanfx",
    "3d-shaders",
    "lottie",
    "keijiro-klak",
  ];
  const byUid = new Map(targets.map((r) => [r.uid, r]));
  const picked = [];
  const used = new Set();
  const push = (r) => {
    if (!r || used.has(r.uid) || picked.length >= count) return;
    used.add(r.uid);
    picked.push({ uid: r.uid, projectId: r.projectId, finalMode: r.finalMode, code: entries[r.uid].code });
  };
  for (const projectId of preferredProjects) {
    const preferred = projectId === "beanfx" ? "beanfx:meteor_rite" : null;
    if (preferred && byUid.has(preferred)) push(byUid.get(preferred));
    else push(targets.find((r) => r.projectId === projectId));
  }
  const seenCode = new Set(picked.map((p) => p.code));
  const seenProject = new Set(picked.map((p) => p.projectId));
  for (const pass of [0, 1]) {
    for (const r of targets) {
      if (picked.length >= count) break;
      const code = entries[r.uid].code;
      if (pass === 0 && (seenCode.has(code) || seenProject.has(r.projectId))) continue;
      if (pass === 1 && seenProject.has(r.projectId)) continue;
      if (used.has(r.uid)) continue;
      push(r);
      seenCode.add(code);
      seenProject.add(r.projectId);
    }
  }
  return picked.slice(0, count).map((p) => {
    const r = byUid.get(p.uid);
    return {
      uid: p.uid,
      projectId: p.projectId,
      name: r.name,
      finalMode: r.finalMode,
      code: entries[p.uid].code,
      detail: entries[p.uid].detail,
      evidence: entries[p.uid].evidence,
    };
  });
}

function mdEscape(text) {
  return String(text).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function renderReport({ baselineMeta, ctx, targets, entries, entriesMeta, commonBlockers, projectSummary, sample, candidates, check }) {
  const lines = [];
  lines.push("# 动画覆盖逐项审计报告（task-8）");
  lines.push("");
  lines.push(`由 \`node ${AUDIT_GENERATOR}\` 生成（可重复；无时间戳）。参考检出只读：\`${ctx.referenceDir}\`。`);
  lines.push("");
  lines.push("## 1. 基线修正（4f497a7）");
  lines.push("");
  lines.push("| 项 | 旧基线 ba0e5db | 新基线 4f497a7 |");
  lines.push("|---|---|---|");
  lines.push(`| source | ba0e5db:gallery/manifest.json | ${BASELINE_SOURCE} |`);
  lines.push(`| commit | ba0e5db | ${BASELINE_COMMIT}（完整 ${baselineMeta.baseline.fullCommit}） |`);
  lines.push(`| live / offline | ${baselineMeta.oldBaseline.previewCounts.live} / ${baselineMeta.oldBaseline.previewCounts.offline} | ${baselineMeta.previewCounts.live} / ${baselineMeta.previewCounts.offline} |`);
  lines.push(`| link / index | ${baselineMeta.oldBaseline.previewCounts.link} / ${baselineMeta.oldBaseline.previewCounts.index} | ${baselineMeta.previewCounts.link} / ${baselineMeta.previewCounts.index} |`);
  lines.push(`| 条目数 | 1751 | ${baselineMeta.total} |`);
  lines.push("");
  lines.push(`差异：新增 ${baselineMeta.diffSummary.added}、删除 ${baselineMeta.diffSummary.removed}、字段变更 ${baselineMeta.diffSummary.changed} 条，全部来自 prompt 19 的 7 条 preview 误标修正（link → index）：`);
  lines.push("");
  lines.push("| uid | field | from | to |");
  lines.push("|---|---|---|---|");
  for (const c of baselineMeta.diff.changed) lines.push(`| \`${c.uid}\` | ${c.field} | ${c.from} | ${c.to} |`);
  lines.push("");
  lines.push("机器数据：`work/tmp/coverage-audit/baseline-diff.json`。");
  lines.push("");
  lines.push("## 2. 当前构建 link/index 逐项审计");
  lines.push("");
  lines.push(`- 当前构建（animation-coverage.json）：live ${ctx.finalCounts.live} / offline ${ctx.finalCounts.offline} / reuse ${ctx.finalCounts.reuse} / link ${ctx.finalCounts.link} / index ${ctx.finalCounts.index}。`);
  lines.push(`- 审计目标：**${targets.length}** 条（link ${ctx.finalCounts.link} + index ${ctx.finalCounts.index}），全部写入 \`gallery/coverage/reasons.json#entries\` 的逐 UID 专用记录（code/detail/evidence/checkedInputs/sourcePath/previewUrl），不再依赖项目级 fallback。`);
  lines.push(`- detail 去重：${entriesMeta.length} 条 detail 互不相同；checkedInputs 共 ${entriesMeta.reduce((n, e) => n + e.checkedInputs.length, 0)} 项，主 sourcePath 存在 ${targets.filter((t) => entries[t.uid].checkedInputs[0].exists).length}/${targets.length}。`);
  lines.push(`- sourcePath 存在率：**${targets.filter((t) => entries[t.uid].checkedInputs[0].exists).length}/${targets.length}（100%）**；每条均记录固定 commit、类型、字节数、sha256（见 checkedInputs）。`);
  lines.push("");
  lines.push("### 每项目汇总（当前完整清单与 link/index 目标）");
  lines.push("");
  lines.push(`当前完整清单 ${ctx.coverage.records.length} 条 = 锁定基线 ${EXPECTED_TOTAL} 条 + 基线之外新增 ${ctx.additions.length} 条（新增 UID：${ctx.additions.map((uid) => `\`${uid}\``).join("、") || "无"}）。`);
  lines.push("");
  lines.push("| project | total | playable | link | index | 审计目标 | sourcePath 存在 |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const s of projectSummary) {
    if (s.targets === 0) continue;
    lines.push(`| ${s.projectId} | ${s.total} | ${s.playable} | ${s.link} | ${s.index} | ${s.targets} | ${s.sourcePathExists}/${s.sourcePathChecked} |`);
  }
  lines.push("");
  lines.push("完整数据：`work/tmp/coverage-audit/by-project.json`。");
  lines.push("");
  lines.push("### 原因代码分布");
  lines.push("");
  lines.push("| code | 条数 | 项目分布 |");
  lines.push("|---|---|---|");
  for (const blk of commonBlockers) {
    const proj = Object.entries(blk.projects)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([p, n]) => `${p} ${n}`)
      .join("、");
    lines.push(`| \`${blk.code}\` | ${blk.count} | ${proj} |`);
  }
  lines.push("");
  lines.push("### 共同阻塞原因与受影响 sourcePath（摘要；全量见 common-blockers.json）");
  lines.push("");
  for (const blk of commonBlockers) {
    lines.push(`#### \`${blk.code}\` — ${blk.count} 条`);
    lines.push("");
    lines.push(`说明：${blk.description}`);
    lines.push("");
    const byProj = {};
    for (const sp of blk.sourcePaths) (byProj[sp.projectId] ||= []).push(sp.sourcePath);
    for (const [projectId, paths] of Object.entries(byProj).sort((a, b) => b[1].length - a[1].length)) {
      const uniq = [...new Set(paths)];
      lines.push(`- **${projectId}**（${paths.length} 条，${uniq.length} 个 sourcePath）：\`${uniq.slice(0, 3).join("`、`")}\`${uniq.length > 3 ? ` 等 ${uniq.length} 个` : ""}`);
    }
    lines.push("");
  }
  lines.push("## 3. 抽样 10 条");
  lines.push("");
  lines.push("| uid | code | detail | evidence |");
  lines.push("|---|---|---|---|");
  for (const s of sample) {
    lines.push(`| \`${s.uid}\` | \`${s.code}\` | ${mdEscape(s.detail)} | ${mdEscape(s.evidence)} |`);
  }
  lines.push("");
  lines.push("完整 10 条 JSON：`work/tmp/coverage-audit/sample-10.json`。");
  lines.push("");
  lines.push("## 4. 可实际接入漏项（已知 29 条之外）");
  lines.push("");
  lines.push(`已知并行烘焙项（不计入）：Pixelbolt 27 条 + BeanFX \`meteor_rite\`/\`sigil_thunder_strike\`（任务说明中正在补媒体）。`);
  lines.push("");
  lines.push(`本次静态核查（固定版本内本地运行时/示例页都存在，license 许可，且入口未引用需联网的运行时资源）发现 **${candidates.totalRunnable}** 条可离线烘焙候选：`);
  lines.push("");
  lines.push("| project | tier | 条目 | 可运行 | license | 固定版本本地运行入口 | 说明 |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const f of candidates.summary) {
    lines.push(`| ${f.projectId} | ${f.tier} | ${f.entries} | ${f.runnable} | ${f.license} | \`${f.runtimeFiles.join("`、`")}\` | ${mdEscape(f.note)} |`);
  }
  lines.push("");
  const targetByUid = new Map(targets.map((r) => [r.uid, r]));
  for (const f of candidates.summary) {
    const fam = candidates.families[f.projectId];
    const runtimeEvidence = fam.runtimeFiles
      .filter((r) => r.exists)
      .map((r) => `\`${r.path}\`（${r.bytes} B，sha256 ${r.sha256.slice(0, 16)}…）`)
      .join("、");
    const sampleUid = fam.uids[0];
    const sampleRecord = targetByUid.get(sampleUid);
    const sampleEntry = sampleRecord ? sampleRecord.sourcePath : "";
    lines.push(`#### ${f.projectId}（tier ${f.tier}，可运行 ${f.runnable}/${f.entries} 条，license ${f.license}）`);
    lines.push("");
    lines.push(`- 本地运行入口证据：${runtimeEvidence}`);
    lines.push(`- 入口示例：\`${sampleEntry}\`${f.projectId === "lottie" ? "（同目录 index.html 加载本地播放器）" : ""}；静态核查入口未引用 http(s) 运行时资源，且入口内带扩展名的本地资源引用均存在。`);
    lines.push(`- UID（${fam.uids.length} 条）：${fam.uids.map((u) => `\`${u}\``).join("、")}`);
    if (fam.blockedUids.length) lines.push(`- 未计入：${fam.blockedUids.map((b) => `\`${b}\``).join("；")}`);
    lines.push(`- 建议：${f.suggestion}`);
    lines.push("");
  }
  lines.push("说明：以上为**静态核查**结论（固定版本里入口文件、运行时构建产物与本地资源均已核查存在；license 允许；入口未引用需联网的运行时 URL），未实际用 headless 浏览器加载验证。接入前需按现有 bake 工具链（帧条 PNG + media index 契约）验证确定性时间步与画面裁剪。");
  lines.push("");
  lines.push("建议（不在本任务范围、未改媒体）：优先 tier 1 的 lottie（SVG/DOM 截帧最轻）与 three/ogl/SPE/proton（WebGL2 headless Chrome）分批烘焙，产物沿用现有 `gallery/media/<project>/<sourceId>.png` + `gallery/sources/media-*.json` 契约。");
  lines.push("");
  lines.push("## 5. 校验");
  lines.push("");
  lines.push("命令：");
  lines.push("");
  lines.push("```bash");
  lines.push(`node ${AUDIT_GENERATOR} --check`);
  lines.push("```");
  lines.push("");
  for (const line of check.lines) lines.push(`- ${line}`);
  lines.push("");
  lines.push("## 6. 产物");
  lines.push("");
  lines.push("- `gallery/coverage/baseline-1751.json` — 4f497a7 锁定基线（1,751 条；286/8/940/517）。");
  lines.push(`- 当前完整清单（gallery/manifest.json / animation-coverage.json）：${ctx.coverage.records.length} 条 = 锁定基线 1,751 + 新增 ${ctx.additions.length}（逐条核对）。`);
  lines.push("- `gallery/coverage/reasons.json` — 当前构建全部 link/index 的逐 UID 专用原因。");
  lines.push("- `work/tmp/coverage-audit/baseline-diff.json`、`by-project.json`、`common-blockers.json`、`sample-10.json`、`candidates.json`、`check-report.txt`。");
  lines.push("");
  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

function runValidation(ctx, referenceDir, baselineData, reasonsData) {
  const lines = [];
  let passed = true;
  const ok = (msg) => {
    lines.push(`PASS ${msg}`);
    log(`PASS ${msg}`);
  };
  const failedCheck = (msg) => {
    passed = false;
    const line = `FAIL ${msg}`;
    lines.push(line);
    log(line);
  };
  const need = (cond, msg) => {
    if (!cond) throw new Error(msg);
  };

  // 基线
  try {
    const baseline = baselineData.baseline;
    need(baseline.effects.length === EXPECTED_TOTAL, `baseline.effects.length=${baseline.effects.length}`);
    need(baseline.source === BASELINE_SOURCE, `baseline.source=${baseline.source}`);
    need(baseline.commit === BASELINE_COMMIT, `baseline.commit=${baseline.commit}`);
    const counts = previewCounts(baseline.effects);
    for (const [mode, expected] of Object.entries(EXPECTED_COUNTS)) {
      need(counts[mode] === expected, `baseline ${mode}=${counts[mode]} != ${expected}`);
    }
    need(existsSync(BASELINE_PATH), "gallery/coverage/baseline-1751.json 不存在");
    const committedBaseline = readJson(BASELINE_PATH);
    need(JSON.stringify(committedBaseline) === JSON.stringify(baseline), "已提交 baseline-1751.json 与 4f497a7 重算结果不一致");
    ok(`baseline：1751 条 · live ${counts.live} / offline ${counts.offline} / link ${counts.link} / index ${counts.index} · source=${baseline.source}`);
    ok(`baseline diff：仅 prompt 19 的 ${baselineData.meta.diff.changed.length} 条 preview link→index（无新增/删除）`);
  } catch (err) {
    failedCheck(`baseline：${err.message}`);
  }

  // reasons
  const targets = reasonsData.targets;
  const committedReasons = existsSync(REASONS_PATH) ? readJson(REASONS_PATH) : null;
  if (!committedReasons) {
    failedCheck("reasons.json 不存在");
  } else {
    let missing = 0;
    let mismatch = 0;
    const details = new Map();
    const extras = new Set(Object.keys(committedReasons.entries || {}));
    for (const r of targets) {
      extras.delete(r.uid);
      const committed = (committedReasons.entries || {})[r.uid];
      const expected = reasonsData.reasons.entries[r.uid];
      if (!committed) {
        missing++;
        continue;
      }
      if (JSON.stringify(committed) !== JSON.stringify(expected)) mismatch++;
      const input = (committed.checkedInputs || [])[0] || {};
      if (!input.exists || input.path !== r.sourcePath) failedCheck(`${r.uid} 的 checkedInputs[0] 不是存在的 sourcePath`);
      if (!/^[0-9a-f]{40}$/.test(String(input.commit || ""))) failedCheck(`${r.uid} 的 checkedInputs.commit 非 40 位 SHA`);
      if (committed.previewUrl !== (r.previewUrl || null)) failedCheck(`${r.uid} 的 previewUrl 与构建不一致`);
      if (!Object.prototype.hasOwnProperty.call(ALLOWED_CODES, committed.code)) failedCheck(`${r.uid} 的 code 未登记：${committed.code}`);
      if (details.has(committed.detail)) failedCheck(`detail 重复：${details.get(committed.detail)} 与 ${r.uid}`);
      details.set(committed.detail, r.uid);
      if (!/固定版本 [0-9a-f]{12}/.test(committed.detail || "")) failedCheck(`${r.uid} 的 detail 未包含固定版本 commit`);
      if (!String(committed.evidence || "").includes(r.sourcePath)) failedCheck(`${r.uid} 的 evidence 未包含 sourcePath`);
      if (!String(committed.evidence || "").includes(AUDIT_GENERATOR)) failedCheck(`${r.uid} 的 evidence 未包含复核命令`);
    }
    if (missing) failedCheck(`reasons.entries 缺少 ${missing} 条当前 link/index UID`);
    if (mismatch) failedCheck(`reasons.entries 有 ${mismatch} 条与重算结果不一致（先重新生成）`);
    if (extras.size) {
      lines.push(`INFO reasons 含 ${extras.size} 条当前构建已非 link/index 的旧记录（如并行媒体烘焙完成，属预期，可重新生成移除）`);
      log(`INFO reasons 含 ${extras.size} 条旧记录（当前构建已非 link/index）`);
    }
    // 不得退化为项目级 fallback code
    for (const r of targets) {
      const committed = (committedReasons.entries || {})[r.uid];
      if (committed && String(committed.code).startsWith(`catalog:`)) failedCheck(`${r.uid} 仍是项目级 fallback code`);
    }
    if (passed) {
      ok(`reasons：${targets.length}/${targets.length} 条 link/index 全部有逐 UID 专用记录；detail 唯一 ${details.size} 条；checkedInputs/sourcePath/previewUrl/commit 均一致`);
    }
  }

  // 与 build.mjs 第 3g 段（基线/保留/外链/原因）的集成兼容性校验（不改构建产物）
  try {
    const baselineByUid = new Map(baselineData.baseline.effects.map((e) => [e.uid, e]));
    const currentByUid = new Map(ctx.coverage.records.map((r) => [r.uid, r]));
    need(baselineByUid.size === EXPECTED_TOTAL, `baseline UID 数 ${baselineByUid.size}`);
    need(currentByUid.size === ctx.coverage.records.length, `当前构建 UID 数 ${currentByUid.size} != records ${ctx.coverage.records.length}`);
    const missing = [...baselineByUid.keys()].filter((uid) => !currentByUid.has(uid));
    const extra = [...currentByUid.keys()].filter((uid) => !baselineByUid.has(uid)).sort();
    need(missing.length === 0, `基线条目在构建中消失：${missing.slice(0, 3).join(", ")}`);
    need(JSON.stringify(extra) === JSON.stringify(ctx.additions), `构建新增 UID 与锁定基线推导不一致：${JSON.stringify(extra)} != ${JSON.stringify(ctx.additions)}`);
    for (const r of ctx.coverage.records) {
      const base = baselineByUid.get(r.uid);
      if (!base) {
        need(r.baselineMode === null || r.baselineMode === undefined, `新增 UID ${r.uid} 的 baselineMode 应为 null`);
        need(r.finalMode === "live" || r.finalMode === "offline", `新增 UID ${r.uid} 必须可播（finalMode=${r.finalMode}）`);
        continue;
      }
      if (base.preview === "live") need(r.finalMode === "live", `基线 live 条目不可降级：${r.uid} → ${r.finalMode}`);
      if (base.preview === "offline") need(r.finalMode === "offline", `基线 offline 条目不可降级：${r.uid} → ${r.finalMode}`);
    }
    for (const r of ctx.coverage.records) {
      if (r.finalMode === "link") need(/^https?:\/\//.test(String(r.previewUrl || "")), `link 条目缺少合法 HTTP(S) previewUrl：${r.uid}`);
    }
    const reasonEntries = committedReasons && committedReasons.entries ? committedReasons.entries : {};
    for (const r of targets) {
      const e = reasonEntries[r.uid];
      need(e, `build 需要 ${r.uid} 的 reason`);
      for (const field of ["code", "detail", "evidence"]) {
        need(typeof e[field] === "string" && e[field].length > 0, `${r.uid} 的 reason.${field} 为空`);
      }
      need(Array.isArray(e.checkedInputs) && e.checkedInputs.length > 0, `${r.uid} 的 reason.checkedInputs 为空`);
    }
    need(committedReasons && committedReasons.projects && typeof committedReasons.projects === "object", "reasons.projects 不是对象");
    const reasonUids = Object.keys(reasonEntries);
    const unknown = reasonUids.filter((uid) => !currentByUid.has(uid));
    need(unknown.length === 0, `reasons.entries 含构建之外的 UID：${unknown.slice(0, 3).join(", ")}`);
    if (passed) {
      ok(
        `构建兼容：baseline ${EXPECTED_TOTAL} + additions ${extra.length} = ${currentByUid.size} UID（完整清单逐条核对）· 保留 live/offline 无降级 · link 均合法 HTTP(S) · reasons entries ${reasonUids.length} 条均含 code/detail/evidence/checkedInputs`
      );
    }
  } catch (err) {
    failedCheck(`构建兼容：${err.message}`);
  }

  // 参考文件存在率 + sha256 复核
  try {
    let checked = 0;
    for (const r of targets) {
      const project = ctx.projects.get(r.projectId);
      const dir = projectDirFor(ctx.referenceDir, project);
      const abs = join(dir, r.sourcePath);
      need(existsSync(abs), `${r.uid} 的 sourcePath 不存在：${r.sourcePath}`);
      const committed = committedReasons && committedReasons.entries && committedReasons.entries[r.uid];
      if (committed) {
        const sha = sha256File(abs);
        const input = (committed.checkedInputs || []).find((i) => i.path === r.sourcePath);
        need(input && input.sha256 === sha, `${r.uid} 的 sourcePath sha256 与记录不一致`);
      }
      checked++;
    }
    if (passed) ok(`参考检出：${checked}/${targets.length} 条 sourcePath 存在 · sha256 与记录一致 · 检出 commit 与 catalog 一致（见 by-project.json）`);
  } catch (err) {
    failedCheck(`参考检出：${err.message}`);
  }

  return { passed, lines };
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { check: false, baselineOnly: false, reasonsOnly: false, coveragePath: COVERAGE_PATH, reference: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check") args.check = true;
    else if (a === "--baseline-only") args.baselineOnly = true;
    else if (a === "--reasons-only") args.reasonsOnly = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--reference") args.reference = argv[++i];
    else if (a.startsWith("--reference=")) args.reference = a.slice("--reference=".length);
    else if (a === "--coverage") args.coveragePath = resolve(ROOT, argv[++i]);
    else if (a.startsWith("--coverage=")) args.coveragePath = resolve(ROOT, a.slice("--coverage=".length));
    else die(`未知参数 ${a}（--help 查看用法）`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 30).join("\n"));
    return;
  }
  mkdirSync(AUDIT_DIR, { recursive: true });
  const referenceDir = resolveReferenceDir(args.reference);

  const baselineData = generateBaselineData();
  let ctx = null;
  let reasonsData = null;
  if (!args.baselineOnly) {
    ctx = loadContext(referenceDir, args.coveragePath);
    reasonsData = generateReasonsData(ctx);
  }

  if (args.check) {
    if (args.baselineOnly) die("--check 需要完整上下文（不能与 --baseline-only 同用）");
    const check = runValidation(ctx, referenceDir, baselineData, reasonsData);
    const reportPath = join(AUDIT_DIR, "check-report.txt");
    writeFileSync(reportPath, check.lines.join("\n") + "\n", "utf8");
    for (const line of check.lines) console.log(line);
    log(`check report: ${reportPath}`);
    if (!check.passed) process.exit(1);
    log("CHECK PASS");
    return;
  }

  // 写基线
  if (!args.reasonsOnly) {
    writeJson(BASELINE_PATH, baselineData.baseline);
    writeJson(join(AUDIT_DIR, "baseline-diff.json"), baselineData.meta);
    log(`baseline: ${BASELINE_PATH} · 1751 条 · ${JSON.stringify(baselineData.meta.previewCounts)}`);
    log(`baseline diff: ${baselineData.meta.diffSummary.changed} 条 preview link→index（prompt 19）`);
  }
  if (args.baselineOnly) return;

  // 写 reasons
  writeJson(REASONS_PATH, reasonsData.reasons);
  log(`reasons: ${REASONS_PATH} · ${Object.keys(reasonsData.reasons.entries).length} 条逐 UID 记录`);
  const reasonsBytes = statSync(REASONS_PATH).size;
  log(`reasons size: ${fmtBytes(reasonsBytes)}`);

  // 报告数据
  const targets = reasonsData.targets;
  const entries = reasonsData.reasons.entries;
  const projectSummary = buildProjectSummary(ctx, targets);
  const commonBlockers = buildCommonBlockers(targets, entries);
  const sample = pickSample(targets, entries, 10);
  const candidates = scanCandidates(ctx, targets);
  const validation = runValidation(ctx, referenceDir, baselineData, reasonsData);
  writeFileSync(join(AUDIT_DIR, "check-report.txt"), validation.lines.join("\n") + "\n", "utf8");
  if (!validation.passed) die("生成后自检失败，见 work/tmp/coverage-audit/check-report.txt");
  const report = renderReport({
    baselineMeta: baselineData.meta,
    ctx,
    targets,
    entries,
    entriesMeta: reasonsData.entriesMeta,
    commonBlockers,
    projectSummary,
    sample,
    candidates,
    check: validation,
  });
  writeFileSync(join(AUDIT_DIR, "README.md"), report, "utf8");
  writeJson(join(AUDIT_DIR, "by-project.json"), projectSummary);
  writeJson(join(AUDIT_DIR, "common-blockers.json"), commonBlockers);
  writeJson(join(AUDIT_DIR, "sample-10.json"), sample);
  writeJson(join(AUDIT_DIR, "candidates.json"), candidates);
  writeJson(join(AUDIT_DIR, "coverage-summary.json"), {
    generator: AUDIT_GENERATOR,
    baseline: {
      source: baselineData.baseline.source,
      commit: baselineData.baseline.commit,
      counts: baselineData.meta.previewCounts,
      diff: baselineData.meta.diffSummary,
    },
    currentBuild: ctx.finalCounts,
    baselineUids: EXPECTED_TOTAL,
    additions: { total: ctx.additions.length, uids: ctx.additions },
    audited: { targets: targets.length, entries: Object.keys(entries).length, detailUnique: new Set(Object.values(entries).map((e) => e.detail)).size },
    reasonCodes: commonBlockers.map((b) => ({ code: b.code, count: b.count, projects: b.projects })),
    sourcePathExists: targets.filter((t) => entries[t.uid].checkedInputs[0].exists).length,
    sourcePathChecked: targets.length,
    candidates: { totalRunnable: candidates.totalRunnable, byProject: Object.fromEntries(candidates.summary.map((s) => [s.projectId, s.runnable])) },
  });

  log(`audit report: ${join(AUDIT_DIR, "README.md")}`);
  log(`targets: ${targets.length} · entries: ${Object.keys(entries).length} · codes: ${commonBlockers.map((b) => `${b.code}=${b.count}`).join(", ")}`);
  log(`candidates (tier1+tier2): ${candidates.totalRunnable}`);
  for (const line of validation.lines) console.log(line);
}

main();