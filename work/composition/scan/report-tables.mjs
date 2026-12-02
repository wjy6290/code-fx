// Emit the Markdown tables used by docs/10-effect-composition.md straight from the validated data set, so the
// report and the machine-readable data can never drift apart.
//
//   node work/composition/scan/report-tables.mjs            # all tables
//   node work/composition/scan/report-tables.mjs projects   # one group: projects|categories|depth|moves|jeff|alignment|unverified
//
// The project table is catalog-based: total/valid catalog entries, matched unique catalog keys, research-only
// assets, itemized inventory, catalog-not-itemized remainder and unverified assets. Duplicate redistributions are
// reported once (PixelForge AI) and never counted as a gap for canonical projects.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WT = join(HERE, "..", "..", "..");
const DATA = join(WT, "work", "composition", "data");
const read = (f) => JSON.parse(readFileSync(join(DATA, f), "utf8"));
const assets = read("assets.json").assets;
const projects = read("projects.json").projects;
const summary = read("summary.json");
const group = process.argv[2] ?? "all";

const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const short = (sha) => (sha ? sha.slice(0, 8) : "—");

function projectsTable() {
  const lines = [
    "| 项目 | 组 | 状态 / 处置 | commit | 目录总数 | 有效键 | 已匹配唯一 | 已查清单 | 研究额外 | 目录未逐项 | 待核实 | 说明 |",
    "|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|",
  ];
  for (const p of summary.byProject) {
    const c = p.catalog;
    const note = [];
    if (p.studyEnumerated !== undefined && c && p.studyEnumerated !== c.total) note.push(`本研究独立枚举 ${p.studyEnumerated}`);
    if (p.researchOnly) note.push(`${p.researchOnly} 条目录未覆盖，保留研究 ID`);
    if (p.unverified) note.push(`${p.unverified} 条待核实`);
    if (p.remaining) note.push("余量见 remaining");
    lines.push(
      `| \`${p.id}\` | ${p.section} | ${p.status} / ${p.disposition} | ${short(p.commit)} | ${c?.total ?? 0} | ${c?.valid ?? 0} | ${c?.matchedUnique ?? 0} | ${p.inventory} | ${p.researchOnly} | ${p.unitemized} | ${p.unverified} | ${esc(note.join("；") || "—")} |`,
    );
  }
  const a = summary.alignment;
  lines.push(
    `| **合计** | 46 项目 |  |  | **${summary.catalogHandoff.effects}** | **${a.catalogValidKeys}** | **${a.matchedUniqueKeys}** | **${summary.assets.total}** | **${a.researchExtras}** | **${a.catalogNotItemized}** | **${summary.assets.unverified}** | 重复再分发 ${a.duplicatesDeducted} 条单独扣减 |`,
  );
  return lines.join("\n");
}

function alignmentTable() {
  const a = summary.alignment;
  const c = summary.catalogHandoff;
  return [
    `目录交接：\`${c.branch}@${c.commit}\`，\`${c.snapshot}\`；${c.projects} 个参考项目 / ${c.effects} 条 effect（有效唯一键 ${c.validKeys}，重复再分发 ${c.duplicateKeys}；${c.availableProjects} available / ${c.referenceOnlyProjects} reference-only / ${c.blockedProjects} blocked）。`,
    "",
    "| 项 | 数量 |",
    "|---|---:|",
    `| 对齐前未命中目录 ID 的本地条目 | ${a.initiallyUnmatched} |`,
    `| 采用目录 ID（一对一同文件） | ${a.adoptedCatalogIds} |`,
    `| 保留研究 ID + catalogEffectId（多对一/一对多/跨文件） | ${a.keptLocalIds} |`,
    `| 目录未覆盖、保留研究 ID | ${a.researchExtras} |`,
    `| 映射覆盖的目录唯一键 | ${a.matchedUniqueKeys - (summary.assets.total - a.initiallyUnmatched)} |`,
    `| 全库已匹配唯一目录键 | ${a.matchedUniqueKeys} / ${a.catalogValidKeys} |`,
    `| 目录未逐项（有效键 − 已匹配唯一键） | ${a.catalogNotItemized} |`,
    `| 重复再分发扣减（PixelForge AI） | ${a.duplicatesDeducted} |`,
    "",
    `关系分布：${Object.entries(a.relations)
      .map(([k, v]) => `${k} ${v}`)
      .join("；")}。`,
  ].join("\n");
}

function categoriesTable() {
  const c = summary.assets.byCategory;
  const d = summary.assets.byDepth;
  return [
    "| 分类 | 中文 | 条数 |",
    "|---|---|---:|",
    `| \`overall\` | 整体 | ${c.overall} |`,
    `| \`layered\` | 内部拆层 | ${c.layered} |`,
    `| \`choreographed\` | 独立子件编排 | ${c.choreographed} |`,
    `| \`unverified\` | 待核实 | ${c.unverified} |`,
    `| **合计** |  | **${summary.assets.total}** |`,
    "",
    "| 证据深度 | 条数 |",
    "|---|---:|",
    `| \`source\` 逐条读源码+行号 | ${d.source} |`,
    `| \`batch\` 全量枚举+抽样复核 | ${d.batch} |`,
    `| \`sample\` 只看清单/预览 | ${d.sample} |`,
  ].join("\n");
}

function sectionTable() {
  const rows = Object.entries(summary.assets.bySection);
  const lines = ["| 组 | 项目 | 目录总数 | 有效键 | 已匹配唯一 | 已查清单 | 研究额外 | 目录未逐项 | 待核实 |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|"];
  for (const [section, v] of rows) {
    lines.push(`| ${section} | ${v.projects} | ${v.catalog} | ${v.catalogValid} | ${v.matchedUnique} | ${v.inventory} | ${v.researchOnly} | ${v.unitemized} | ${v.unverified} |`);
  }
  const a = summary.alignment;
  lines.push(`| **合计** | 46 | **${summary.catalogHandoff.effects}** | **${a.catalogValidKeys}** | **${a.matchedUniqueKeys}** | **${summary.assets.total}** | **${a.researchExtras}** | **${a.catalogNotItemized}** | **${summary.assets.unverified}** |`);
  return lines.join("\n");
}

function movesTable() {
  const moves = assets.filter((a) => a.projectId === "pixelfx" && a.category === "choreographed");
  moves.sort((a, b) => a.effectId.localeCompare(b.effectId));
  const lines = ["| move | 形式 | cue | 子件（入口 · t · until · 位置/轨迹 · 覆盖） |", "|---|---|---|---|"];
  for (const m of moves) {
    const cues = m.subEffects
      .map((s) => {
        const pos = s.x === 0 && s.y === 0 ? "0,0" : `${typeof s.x === "string" ? "x(t)" : s.x},${s.y}`;
        const opts = Object.keys(s.options ?? {}).length ? ` opts=${JSON.stringify(s.options)}` : "";
        return `${s.id.replace("pixelfx:", "")} · ${s.t} · ${s.until ?? "—"} · ${pos}${opts}`;
      })
      .join("<br>");
    lines.push(`| \`${m.effectId}\` | ${m.arrangement} | ${m.subEffectCount} | ${cues} |`);
  }
  return lines.join("\n");
}

function jeffTable() {
  const items = assets.filter((a) => a.projectId === "jeff-fx-forge");
  const lines = ["| preset | 名称 | 分类 | pass | 发射器 | 时长 |", "|---|---|---|---:|---:|---:|"];
  for (const a of items) {
    const duration = a.notes?.match(/总时长\s*([\d.]+)\s*s/)?.[1] ?? "—";
    lines.push(`| \`${a.effectId}\` | ${a.name} | ${a.category} | ${a.features?.drawPasses ?? "—"} | ${a.features?.emitters ?? "—"} | ${duration === "—" ? "—" : `${duration}s`} |`);
  }
  return lines.join("\n");
}

function unverifiedTable() {
  const un = assets.filter((a) => a.category === "unverified");
  const lines = ["### 待核实资产", ""];
  if (!un.length) lines.push("无。");
  else for (const a of un) lines.push(`- \`${a.id}\`（${a.depth}）：${a.reason}`);
  lines.push("", "### 目录未覆盖、保留研究 ID 的条目（research-extra）", "");
  const extras = summary.alignment?.researchExtrasList ?? [];
  if (!extras.length) lines.push("无。");
  else for (const e of extras) lines.push(`- \`${e.id}\`（${e.category}）：${e.basis}`);
  lines.push("", "### 目录未逐项（按项目）", "");
  const gaps = (summary.catalogGaps ?? []).filter((g) => g.notItemized);
  gaps.sort((a, b) => b.notItemized - a.notItemized);
  if (!gaps.length) lines.push("无。");
  else lines.push(gaps.map((g) => `${g.id} ${g.notItemized}`).join("；"));
  return lines.join("\n");
}

const all = {
  projects: projectsTable,
  alignment: alignmentTable,
  categories: categoriesTable,
  sections: sectionTable,
  moves: movesTable,
  jeff: jeffTable,
  unverified: unverifiedTable,
};
if (group === "all") {
  for (const [name, fn] of Object.entries(all)) {
    console.log(`\n<!-- ===== ${name} ===== -->\n`);
    console.log(fn());
  }
} else if (all[group]) console.log(all[group]());
else {
  console.error(`unknown group ${group}; use one of ${Object.keys(all).join(", ")}`);
  process.exit(1);
}