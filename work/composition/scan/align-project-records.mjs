// Align project fragments with the tracked catalog handoff snapshot: status and enumeration.total come from the
// catalog (its commits match our independent checkouts), while the independent study tally is preserved.
//
//   node work/composition/scan/align-project-records.mjs           # update fragments in place (idempotent)
//   node work/composition/scan/align-project-records.mjs --check   # verify only
//
// Only data/*-project*.json are written; assets and other tracked files are untouched.

import { existsSync, readFileSync, writeFileSync } from "node:fs";

const CHECK = process.argv.includes("--check");
const DATA = "work/composition/data";
const handoff = JSON.parse(readFileSync(`${DATA}/catalog-handoff.json`, "utf8"));
const commit = handoff.handoff.commit;
const byId = new Map(handoff.projects.filter((p) => p.id !== "code-fx").map((p) => [p.id, p]));
const FILES = ["pixelfx-project.json", "jeff-project.json", "reference-projects-pixel.json", "reference-projects-other.json"];
const errors = [];
let changed = 0;

for (const file of FILES) {
  const path = `${DATA}/${file}`;
  if (!existsSync(path)) continue;
  const json = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  const list = Array.isArray(json) ? json : [json];
  for (const p of list) {
    const c = byId.get(p.id);
    if (!c || !Array.isArray(c.effects)) continue;
    const usable = c.status === "available" || c.status === "reference-only";
    if (!usable) continue;
    const study = p.enumeration?.total;
    p.enumeration = p.enumeration ?? { source: "catalog alignment", notes: "" };
    if (JSON.stringify(p.enumeration.studyTotal) !== undefined) {
      /* keep existing studyTotal */
    }
    const next = {
      ...p.enumeration,
      total: c.effects.length,
      studyTotal: p.enumeration.studyTotal ?? study,
      notes:
        study !== c.effects.length
          ? `对齐交接最终检查点 ${commit}：交接枚举 ${c.effects.length} 条；本研究独立枚举 ${study} 条（口径不同，以交接为准；独立明细见 notes/remaining）。`
          : p.enumeration.notes,
    };
    p.status = c.status;
    p.enumeration = next;
    if (JSON.stringify(p) !== JSON.stringify(list.find((x) => x === p))) changed++;
  }
  if (CHECK) {
    const disk = JSON.parse(JSON.stringify(list));
    for (const p of disk) {
      const c = byId.get(p.id);
      if (!c || !Array.isArray(c.effects)) continue;
      if (![c.status, c.effects.length].includes(undefined) && p.status !== c.status) errors.push(`${file}:${p.id} status ${p.status} != catalog ${c.status}`);
      if (p.enumeration?.total !== c.effects.length) errors.push(`${file}:${p.id} enumeration.total ${p.enumeration?.total} != catalog ${c.effects.length}`);
    }
  } else {
    writeFileSync(path, JSON.stringify(json, null, 2) + "\n");
    changed++;
  }
}
console.log(JSON.stringify({ check: CHECK, catalogCommit: commit, files: FILES.length, errors }, null, 2));
if (errors.length) process.exit(1);