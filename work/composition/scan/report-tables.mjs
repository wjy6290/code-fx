// Emit the Markdown tables used by docs/10-effect-composition.md straight from the validated data set, so the
// report and the machine-readable data can never drift apart.
//
//   node work/composition/scan/build-data.mjs          # first: writes data/{assets,projects,summary}.json
//   node work/composition/scan/report-tables.mjs       # prints all tables
//   node work/composition/scan/report-tables.mjs moves # only one table group
//
// Groups: projects | categories | depth | moves | jeff | unverified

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
const groupOf = (id) => projects.find((p) => p.id === id)?.section ?? "?";
const remaining = (p) => (p.remaining ? "见项目记录" : "—");

function projectsTable() {
  const lines = [
    "| 项目 | 组 | 状态 / 处置 | commit | 枚举 | 清单 | 已分类 | 未逐项 | 说明 |",
    "|---|---|---|---|---:|---:|---:|---:|---|",
  ];
  for (const row of summary.byProject) {
    const cp = row.catalog;
    const note = [];
    if (row.unverified) note.push(`${row.unverified} 条待核实`);
    if (row.studyEnumerated !== undefined && row.studyEnumerated !== row.enumerated) note.push(`交接枚举 ${row.enumerated}，本研究独立枚举 ${row.studyEnumerated}`);
    if (row.unitemized) note.push(`${row.unitemized} 条已枚举未逐项分类`);
    if (row.remaining) note.push("余量见 remaining");
    lines.push(
      `| \`${row.id}\` | ${row.section} | ${row.status} / ${row.disposition} | ${short(row.commit)} | ${row.enumerated} | ${row.inventory} | ${row.classified} | ${row.unitemized} | ${esc(note.join("；") || "—")} |`,
    );
  }
  const t = summary.assets;
  lines.push(`| **合计** | 46 项目 |  |  | **${t.enumerated}** | **${t.total}** | **${t.classified}** | **${t.unitemized}** | 其中重复再分发 ${t.duplicates} 条未计入清单 |`);
  return lines.join("\n");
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
  const blocked = summary.byProject.filter((p) => p.status === "blocked");
  const lines = ["### 待核实资产", ""];
  if (!un.length) lines.push("无：本次交付的资产条目全部给出分类与证据。");
  else for (const a of un) lines.push(`- \`${a.id}\`（${a.depth}）：${a.reason}`);
  lines.push("", "### blocked 项目", "");
  if (!blocked.length) lines.push("无。");
  else for (const p of blocked) lines.push(`- \`${p.id}\`：${p.remaining || p.notes || "未说明"}`);
  return lines.join("\n");
}

const all = {
  projects: projectsTable,
  categories: categoriesTable,
  depth: categoriesTable,
  moves: movesTable,
  jeff: jeffTable,
  unverified: unverifiedTable,
};
if (group === "all") {
  for (const [name, fn] of Object.entries(all)) {
    if (name === "depth") continue;
    console.log(`\n<!-- ===== ${name} ===== -->\n`);
    console.log(fn());
  }
} else if (all[group]) {
  console.log(all[group]());
} else {
  console.error(`unknown group ${group}; use one of ${Object.keys(all).join(", ")}`);
  process.exit(1);
}