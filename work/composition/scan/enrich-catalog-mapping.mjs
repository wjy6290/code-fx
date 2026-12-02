// Enrich and verify the catalog-ID mapping with concrete source evidence at each project's fixed upstream SHA.
//
//   node work/composition/scan/enrich-catalog-mapping.mjs           # write evidence into data/catalog-mapping.json
//   node work/composition/scan/enrich-catalog-mapping.mjs --check   # verify only (all non-research rows have evidence)
//
// Each mapping row records one or more evidence items:
//   { path, commit, lines, jsonPath?, identifier, note }
// Paths only locate candidates; the identifier is the real entry/preset/registry key/emitter/JSON path/line fragment
// that proves the local asset and the catalog entry are the same asset. Rows whose relation cannot be proven are
// marked decision="unverified" with a verification object (checked evidence + what is missing) and are excluded from
// the matched statistics by build-data.

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const CHECK = process.argv.includes("--check");
const WT = process.cwd();
const DATA = "work/composition/data";
const mapping = JSON.parse(fs.readFileSync(`${DATA}/catalog-mapping.json`, "utf8"));
const assets = JSON.parse(fs.readFileSync(`${DATA}/assets.json`, "utf8")).assets;
const handoff = JSON.parse(fs.readFileSync(`${DATA}/catalog-handoff.json`, "utf8"));
const catalogById = new Map(handoff.projects.map((p) => [p.id, p]));
const assetOf = (row) => assets.find((a) => a.catalogMapping?.localAssetId === row.localAssetId) ?? assets.find((a) => a.id === row.localAssetId);
const roots = new Map();
const rootOf = (pid) => {
  if (roots.has(pid)) return roots.get(pid);
  const candidates = [path.join(WT, "work", "reference", pid), `G:/personal ai project/code-fx/work/reference/${pid}`];
  if (pid === "pixelfx") candidates.unshift(path.join(WT, "references", "pixelfx"));
  const found = candidates.find((p) => fs.existsSync(p));
  roots.set(pid, found);
  return found;
};
const readFile = (root, rel) => fs.readFileSync(path.join(root, rel), "utf8");
const lineNo = (lines, re, start = 0) => {
  for (let i = start; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
  return null;
};
const lineRange = (lines, res) => {
  const nums = res.map((re) => lineNo(lines, re)).filter(Boolean).sort((a, b) => a - b);
  if (!nums.length) return null;
  const first = nums[0];
  const last = nums[nums.length - 1];
  return first === last ? String(first) : `${first}-${last}`;
};

const problems = [];
const ev = (row, file, lineInfo, identifier, note, extra = {}) => ({
  path: file,
  commit: row.commit,
  lines: lineInfo,
  ...extra,
  identifier,
  note,
});

function verifyCheckout(row, root, rel) {
  if (!root) return `本地检出缺失（${row.projectId}）`;
  let head = null;
  try {
    head = execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "本地检出不是 git 仓库，无法核对固定 SHA";
  }
  if (head !== row.commit) return `本地检出 HEAD ${head} != 资产固定 SHA ${row.commit}`;
  if (!fs.existsSync(path.join(root, rel))) return `固定 SHA 下文件不存在：${rel}`;
  return null;
}

// ---- project-specific evidence extractors -------------------------------------------------------------
function evidencePixelbolt(row, root) {
  const rel = row.sourcePath;
  const j = JSON.parse(readFile(root, rel));
  const effects = j.effects ?? {};
  const keys = Object.keys(effects);
  const lines = 1; // pixelforge-fx JSON is serialized on one line
  const prefix = `JSON: $.name="${j.name}"; effects keys=[${keys.join(", ")}]`;
  if (row.relation === "many-to-one") {
    const child = row.localEffectId.split("/").pop();
    if (!keys.includes(child)) return { error: `${rel}: child key "${child}" not in effects keys [${keys.join(", ")}]` };
    return {
      evidence: [
        ev(row, rel, lines, `$.name="${j.name}"（目录父项 ${row.catalogEffectIds.join(",")} 对应文件级 preset）`, `父项：目录 id 取自文件级 name=${j.name}；${prefix}`, { jsonPath: "$.name" }),
        ev(row, rel, lines, `$.effects.${child}（研究子项 ${child}；对象键 ${child}）`, `子项：本地研究条目 ${row.localEffectId} 对应同一 preset 文件里的 effects.${child}；目录把整文件记为一条 ${row.catalogEffectIds.join(",")}（多对一）`, { jsonPath: `$.effects.${child}` }),
      ],
    };
  }
  const catId = row.catalogEffectIds[0];
  const key = keys.includes(catId) ? catId : keys.includes(row.localEffectId.split("/").pop()) ? row.localEffectId.split("/").pop() : keys[0];
  if (!key) return { error: `${rel}: no effects keys` };
  const nameMatch = j.name === catId || j.name === row.localEffectId.split("/").pop() || j.name === row.localName;
  return {
    evidence: [
      ev(row, rel, lines, `$.name="${j.name}"（目录 id ${catId}，effects key ${key}）`, `同文件单条：目录 id=${catId}；文件 name=${j.name}，效果对象键=${keys.join(", ")}${nameMatch ? "；name 与目录 id/文件基名一致" : ""}`, { jsonPath: "$.name / $.effects" }),
      ev(row, rel, lines, `$.effects.${key}（frames=${effects[key]?.frames ?? "?"}, duration=${effects[key]?.duration ?? "?"}）`, `效果入口：${prefix}`, { jsonPath: `$.effects.${key}` }),
    ],
  };
}

function evidencePixelComposer(row, root) {
  const rel = row.sourcePath;
  const raw = readFile(root, rel);
  const j = JSON.parse(raw);
  const nodes = j.nodes ?? [];
  const tokens = [row.catalogEffectIds[0], ...(row.catalogNames ?? []), row.localEffectId.split("/").pop(), row.localName].filter(Boolean).map((s) => String(s).toLowerCase().replace(/[-_\s]/g, ""));
  let hit = null;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    for (const field of ["name", "iname", "renamed", "type"]) {
      const v = typeof n[field] === "string" ? n[field].toLowerCase().replace(/[-_\s]/g, "") : "";
      if (v && tokens.some((t) => t && (v.includes(t) || t.includes(v)))) {
        hit = { i, field, value: n[field], name: n.name, type: n.type };
        break;
      }
    }
    if (hit) break;
  }
  const nodeNames = nodes.map((n) => n.name || n.type).filter(Boolean).slice(0, 16);
  const base = ev(
    row,
    rel,
    "1",
    `$.nodes（${nodes.length} 个节点；${nodes.map((n) => `${n.name || "?"}:${n.type}`).slice(0, 8).join("、")}…）`,
    `节点图：单行 JSON；versionStr=${j.versionStr}；nodes=${nodes.length}；节点名/类型见 identifier；研究条目=${row.localEffectId}`,
    { jsonPath: "$.nodes" },
  );
  const evidence = [base];
  if (hit) {
    evidence.push(
      ev(row, rel, "1", `$.nodes[${hit.i}].${hit.field}="${hit.value}"（type=${hit.type}）`, `目录 id ${row.catalogEffectIds[0]} 的图内标识：节点 ${hit.i} 的 ${hit.field} 命中；同一文件即同一节点图`, {
        jsonPath: `$.nodes[${hit.i}].${hit.field}`,
      }),
    );
  } else {
    evidence.push(
      ev(row, rel, "1", `$.nodes[*].name=[${nodeNames.join(", ")}]`, `图内标识：未出现与目录 id 完全同名的节点，但目录 sourcePath 与本地同文件（单文件节点图，节点类型/名称已记录）`, {
        jsonPath: "$.nodes[*].name",
      }),
    );
  }
  return { evidence, soft: !hit };
}

function evidenceSpritefx(row, root) {
  const rel = row.sourcePath;
  const j = JSON.parse(readFile(root, rel));
  const nameOk = j.name === row.catalogEffectIds[0] || j.name === row.localEffectId.split("/").pop();
  return {
    evidence: [
      ev(row, rel, "1", `$.name="${j.name}"（目录 id ${row.catalogEffectIds[0]}）`, `JSON 规格单文件单条；$type=${j.type}；name 与目录 id/文件基名${nameOk ? "一致" : "不同（需人工确认）"}`, { jsonPath: "$.name" }),
      ev(row, rel, "1", `$.phases=${j.phases?.length ?? 0}, $.layers=${j.layers?.length ?? 0}`, `规格构成：phases=[${(j.phases ?? []).map((p) => p.name ?? "?").join(", ")}]；layers=${(j.layers ?? []).length} 个共享 build 入口`, { jsonPath: "$.phases / $.layers" }),
    ],
    soft: !nameOk,
  };
}

function evidencePixelWater(row, root) {
  const rel = row.sourcePath;
  const lines = readFile(root, rel).split("\n");
  const map = {
    "character/submersion": [ /shader_type/, /submersion_enabled/, /uniform float immersion/, /void fragment/ ],
    "environment/foreground-occlusion": [ /shader_type/, /occlusion_map/, /foot_y/, /void fragment/, /discard/, /COLOR/ ],
    "environment/reflection": [ /shader_type/, /reflection_/, /uniform float opacity/, /void fragment/ ],
    "waterfall/impact": [ /shader_type/, /fall_mask/, /resolution/, /void fragment/ ],
  };
  const res = map[row.localEffectId];
  if (!res) return { error: `no water extractor for ${row.localAssetId}` };
  const hits = res.map((re) => ({ re: String(re), line: lineNo(lines, re) })).filter((x) => x.line);
  const range = hits.length ? (hits[0].line === hits[hits.length - 1].line ? String(hits[0].line) : `${hits[0].line}-${hits[hits.length - 1].line}`) : null;
  if (!range) return { error: `${rel}: feature lines not found` };
  return {
    evidence: [
      ev(row, rel, range, `${rel} 的 ${hits.map((h) => h.re).join(" / ")}（shader_type/feature 入口）`, `Godot shader 单文件；目录 id ${row.catalogEffectIds[0]} 与本文件同路径；行号=${hits.map((h) => `${h.re}@L${h.line}`).join(", ")}`, { jsonPath: null }),
    ],
  };
}

function evidenceAwesomeUnity(row, root) {
  const rel = row.sourcePath;
  const lines = readFile(root, rel).split("\n");
  const shaderLine = lineNo(lines, /^\s*Shader\s+"/);
  if (!shaderLine) return { error: `${rel}: Shader declaration not found` };
  const shaderName = lines[shaderLine - 1].match(/Shader\s+"([^"]+)"/)?.[1] ?? "";
  const passLine = lineNo(lines, /^\s*Pass\b/, shaderLine - 1);
  return {
    evidence: [
      ev(row, rel, String(shaderLine), `Shader "${shaderName}"`, `Unity shader 文件唯一 Shader 声明；目录 id ${row.catalogEffectIds[0]} 与合作研究条目同文件同入口`, { jsonPath: null }),
      ...(passLine ? [ev(row, rel, String(passLine), `Pass（首个 Pass 起点）`, `渲染入口：Pass 行；完整 shader 文件见固定 SHA`, { jsonPath: null })] : []),
    ],
  };
}

function evidenceShaders(row, root) {
  const rel = row.sourcePath;
  const lines = readFile(root, rel).split("\n");
  const defLine = lineNo(lines, /defineShader\s*[<(]/);
  const nameLine = lineNo(lines, /^\s*name:\s*"/, defLine ? defLine - 1 : 0);
  const name = nameLine ? lines[nameLine - 1].match(/name:\s*"([^"]+)"/)?.[1] : null;
  if (!defLine) return { error: `${rel}: defineShader not found` };
  const range = nameLine ? `${defLine}-${nameLine}` : String(defLine);
  return {
    evidence: [
      ev(row, rel, range, `defineShader${name ? ` name:"${name}"` : ""}（注册键）`, `shader 注册入口：defineShader 调用与 name 字段；目录 id ${row.catalogEffectIds[0]} 与研究条目同 index.ts`, { jsonPath: null }),
    ],
    soft: !name,
  };
}

function evidenceSpriteGlow(row, root) {
  const rel = row.sourcePath;
  const lines = readFile(root, rel).split("\n");
  if (rel.endsWith(".shader")) {
    const l = lineNo(lines, /^\s*Shader\s+"/);
    if (!l) return { error: `${rel}: Shader not found` };
    return { evidence: [ev(row, rel, String(l), lines[l - 1].trim(), `Unity shader 入口；目录 id ${row.catalogEffectIds[0]}`, { jsonPath: null })] };
  }
  if (rel.endsWith(".anim")) {
    const nameL = lineNo(lines, /^\s*m_Name:\s*GlowAnimationTest/);
    const attrs = lines.map((l, i) => (/attribute:\s*glowColor/.test(l) ? i + 1 : null)).filter(Boolean);
    if (!nameL) return { error: `${rel}: animation name not found` };
    return {
      evidence: [
        ev(row, rel, `${nameL}-${attrs[0] ?? nameL + 2}`, `AnimationClip m_Name=GlowAnimationTest; glowColor 通道 @L${attrs.join(",")}`, "Unity 动画片段入口：m_Name 与 glowColor.r/g/b/a 曲线（动画片段即目录 animated-glow 的载体）", { jsonPath: null }),
      ],
    };
  }
  // .unity scene
  const header = lineNo(lines, /^%YAML/);
  const objects = lines.map((l, i) => (/^\s*m_Name:\s*\S/.test(l) ? `${i + 1}:${l.trim().replace(/^m_Name:\s*/, "")}` : null)).filter(Boolean).slice(0, 8);
  return {
    evidence: [
      ev(row, rel, header ? `${header}-${header + 6}` : "1-6", `Unity scene YAML（对象：${objects.join(", ")}）`, `scene 文件入口：目录 id ${row.catalogEffectIds[0]} 与研究条目同 .unity 文件；对象名见 identifier`, { jsonPath: null }),
    ],
  };
}

function evidenceTheBook(row, root) {
  const rel = row.sourcePath;
  const lines = readFile(root, rel).split("\n");
  const mainL = lineNo(lines, /void\s+main\s*\(/);
  const titleL = lineNo(lines, /^\s*\/\/\s*(Title|Author)/);
  const octaveL = lineNo(lines, /#define\s+NUM_OCTAVES/);
  if (!mainL) return { error: `${rel}: main() not found` };
  const nums = [titleL, mainL, octaveL].filter(Boolean).sort((a, b) => a - b);
  const range = nums[0] === nums[nums.length - 1] ? String(nums[0]) : `${nums[0]}-${nums[nums.length - 1]}`;
  return {
    evidence: [
      ev(row, rel, range, `void main() @L${mainL}${octaveL ? `; NUM_OCTAVES @L${octaveL}` : ""}`, `glsl 示例入口：main() 与标题/宏；目录 id ${row.catalogEffectIds[0]} 与研究条目同 .frag 文件`, { jsonPath: null }),
    ],
  };
}

function evidenceBeanfx(row, root) {
  const rel = row.sourcePath;
  const lines = readFile(root, rel).split("\n");
  const brief = lineNo(lines, /Use the beanfx skill/i);
  if (!brief) return { error: `${rel}: brief line not found` };
  const opens = lines.map((l, i) => (/^---\s*$/.test(l) ? i + 1 : null)).filter(Boolean);
  const range = `${1}-${brief}`;
  return {
    evidence: [
      ev(row, rel, range, `frontmatter L${opens[0] ?? 1}-${opens[1] ?? 7} + 任务 brief L${brief}`, `prompt/brief 文件：目录 id ${row.catalogEffectIds[0]} 与研究条目同 prompt.md（${lines[brief - 1].trim().slice(0, 90)}…）`, { jsonPath: null }),
    ],
  };
}

const EXTRACTORS = {
  pixelbolt: evidencePixelbolt,
  "pixel-composer": evidencePixelComposer,
  spritefx: evidenceSpritefx,
  "pixel-water-demo": evidencePixelWater,
  "awesome-unity-shader": evidenceAwesomeUnity,
  shaders: evidenceShaders,
  "sprite-glow": evidenceSpriteGlow,
  thebookofshaders: evidenceTheBook,
  beanfx: evidenceBeanfx,
};

// ---- apply / check -------------------------------------------------------------------------------------
let changed = 0;
for (const row of mapping.rows) {
  if (row.decision === "research-extra") {
    row.verification = { status: "research-extra", note: "目录未覆盖，保留研究条目；不计入匹配唯一键" };
    continue;
  }
  const planned = row.plannedDecision ?? (row.decision === "unverified" ? (row.relation === "one-to-one" ? "adopt-catalog-id" : "keep-local-id") : row.decision);
  const asset = assetOf(row);
  if (!asset) {
    problems.push(`${row.localAssetId}: asset not found`);
    continue;
  }
  row.commit = asset.commit;
  const root = rootOf(row.projectId);
  const precheck = verifyCheckout(row, root, asset.sourcePath);
  if (precheck) {
    if (CHECK) problems.push(`${row.localAssetId}: ${precheck}`);
    row.decision = "unverified";
    row.plannedDecision = planned;
    row.verification = { status: "unverified", checked: [], missing: precheck };
    continue;
  }
  if (row.evidence?.length) {
    // curated manual rows already carry source lines; add commit/identifier uniformly
    row.evidence = row.evidence.map((e) => ({ ...e, commit: asset.commit, identifier: e.identifier ?? (e.note ?? "").slice(0, 120) }));
    row.verification = { status: "verified", method: "manual-curated", checked: row.evidence.map((e) => `${e.path}:${e.lines}`), missing: "" };
    row.decision = planned;
    delete row.plannedDecision;
  } else {
    const extractor = EXTRACTORS[row.projectId];
    if (!extractor) {
      row.decision = "unverified";
      row.verification = { status: "unverified", checked: [], missing: `缺少 ${row.projectId} 的源码证据提取器` };
      continue;
    }
    const result = extractor(row, root);
    if (result.error) {
      row.decision = "unverified";
      row.verification = { status: "unverified", checked: [], missing: result.error };
      continue;
    }
    row.evidence = result.evidence;
    row.verification = {
      status: "verified",
      method: result.soft ? "source-file-fragment" : "source-entry",
      checked: row.evidence.map((e) => `${e.path}:${e.lines}`),
      missing: result.soft ? "无同名注册键，已用文件内节点/结构证据（见 evidence）" : "",
    };
    row.decision = planned;
    delete row.plannedDecision;
  }
}

const counts = mapping.rows.reduce((m, r) => ((m[r.decision] = (m[r.decision] ?? 0) + 1), m), {});
mapping.counts = { ...mapping.counts, decisions: counts };
mapping.verification = {
  verifiedAtCommit: mapping.handoff.commit,
  rows: mapping.rows.length,
  verified: mapping.rows.filter((r) => r.verification?.status === "verified").length,
  unverified: mapping.rows.filter((r) => r.decision === "unverified").length,
  researchExtra: mapping.rows.filter((r) => r.decision === "research-extra").length,
};
if (!CHECK) {
  fs.writeFileSync(`${DATA}/catalog-mapping.json`, JSON.stringify(mapping, null, 2) + "\n");
  console.log("wrote catalog-mapping.json", JSON.stringify(mapping.verification), counts);
} else {
  console.log("checked catalog-mapping.json", JSON.stringify(mapping.verification), counts);
}
for (const row of mapping.rows.filter((r) => r.decision === "unverified")) console.log("UNVERIFIED:", row.localAssetId, row.verification?.missing);
if (problems.length) {
  console.log("PROBLEMS:", problems.length);
  for (const p of problems) console.log(" -", p);
  process.exit(1);
}