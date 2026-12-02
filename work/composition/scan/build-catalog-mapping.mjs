// Build the curated catalog-ID mapping (tracked data/catalog-mapping.json).
//
//   node work/composition/scan/build-catalog-mapping.mjs [--catalog work/tmp/composition/catalog-verified.json]
//
// The script is idempotent: for assets that already carry `catalogMapping` it reconstructs the row from the record
// (adopted / mapped / research-extra); for not-yet-mapped assets it computes candidates by <project, sourcePath> and
// applies the same rules as the first pass (unique same-file candidate → adopt catalog id; several research entries
// sharing one catalog key → many-to-one keep-local; no candidate → research extra; shared/one-to-many cases come from
// the curated manual decisions in work/tmp/composition/manual-mapping.json).

import fs from "node:fs";

const args = process.argv.slice(2);
const argOf = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const CATALOG_PATH = argOf("--catalog", "work/tmp/composition/catalog-verified.json");
const MANUAL_PATH = "work/tmp/composition/manual-mapping.json";
const OUT = "work/composition/data/catalog-mapping.json";

const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
const handoff = JSON.parse(fs.readFileSync("work/composition/data/catalog-handoff.json", "utf8"));
const assets = JSON.parse(fs.readFileSync("work/composition/data/assets.json", "utf8")).assets;
const manual = fs.existsSync(MANUAL_PATH) ? JSON.parse(fs.readFileSync(MANUAL_PATH, "utf8")) : {};
const byProject = new Map(catalog.projects.map((p) => [p.id, p]));
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
const catalogEntry = (pid, id) => (byProject.get(pid)?.effects ?? []).find((e) => e.id === id) ?? null;

// pass 1: rows already represented on the assets
const rows = [];
const covered = new Set();
for (const a of assets) {
  const cm = a.catalogMapping;
  if (!cm) continue;
  const m = manual[cm.localAssetId];
  const decision =
    cm.status === "adopted" ? "adopt-catalog-id" : cm.status === "mapped" ? "keep-local-id" : "research-extra";
  rows.push({
    projectId: a.projectId,
    localAssetId: cm.localAssetId,
    localEffectId: cm.localEffectId,
    localName: m ? a.name : a.name,
    sourcePath: a.sourcePath,
    catalogEffectIds: cm.catalogEffectIds ?? [],
    catalogNames: (cm.catalogEffectIds ?? []).map((id) => catalogEntry(a.projectId, id)?.name ?? null),
    relation: cm.relation ?? (decision === "research-extra" ? "none" : "one-to-one"),
    decision,
    newEffectId: cm.adoptedEffectId ?? (decision === "adopt-catalog-id" ? (cm.catalogEffectIds ?? [])[0] : null),
    basis: cm.basis ?? "",
    evidence: m?.evidence ?? [],
  });
  covered.add(cm.localAssetId);
}

// pass 2: assets not yet mapped and not directly using a catalog id (first run only)
const unmatched = [];
for (const a of assets) {
  if (covered.has(a.id)) continue;
  if (a.catalogMapping?.localAssetId) continue;
  const cp = byProject.get(a.projectId);
  if (!cp?.effects?.length) continue;
  if (cp.effects.some((e) => e.id === a.effectId)) continue;
  const same = cp.effects.filter((e) => norm(e.sourcePath) === norm(a.sourcePath));
  unmatched.push({ a, cp, same });
}
const groups = new Map();
for (const row of unmatched) {
  const key = `${row.a.projectId}|${row.same.map((e) => e.id).sort().join(",")}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(row);
}
for (const { a, cp, same } of unmatched) {
  const m = manual[a.id];
  if (m) {
    rows.push({
      projectId: a.projectId,
      localAssetId: a.id,
      localEffectId: a.effectId,
      localName: a.name,
      sourcePath: a.sourcePath,
      catalogEffectIds: m.catalogEffectIds,
      catalogNames: m.catalogEffectIds.map((id) => cp.effects.find((e) => e.id === id)?.name ?? null),
      relation: m.relation,
      decision: m.decision,
      newEffectId: m.decision === "adopt-catalog-id" ? m.catalogEffectIds[0] : null,
      basis: m.basis,
      evidence: m.evidence ?? [],
    });
    continue;
  }
  if (!same.length) {
    rows.push({
      projectId: a.projectId,
      localAssetId: a.id,
      localEffectId: a.effectId,
      localName: a.name,
      sourcePath: a.sourcePath,
      catalogEffectIds: [],
      catalogNames: [],
      relation: "none",
      decision: "research-extra",
      newEffectId: null,
      basis: "交接目录未列出该 sourcePath 的条目；保留研究 ID，并在 notes 说明目录未覆盖的依据与已查范围",
      evidence: [],
    });
    continue;
  }
  const key = `${a.projectId}|${same.map((e) => e.id).sort().join(",")}`;
  const group = groups.get(key);
  const catalogIds = same.map((e) => e.id);
  const relation = group.length > 1 ? "many-to-one" : "one-to-one";
  const decision = relation === "many-to-one" ? "keep-local-id" : "adopt-catalog-id";
  rows.push({
    projectId: a.projectId,
    localAssetId: a.id,
    localEffectId: a.effectId,
    localName: a.name,
    sourcePath: a.sourcePath,
    catalogEffectIds: catalogIds,
    catalogNames: same.map((e) => e.name),
    relation,
    decision,
    newEffectId: decision === "adopt-catalog-id" ? catalogIds[0] : null,
    basis:
      relation === "many-to-one"
        ? `同一文件的 ${group.length} 条研究条目对应交接的同一条目录条目 ${catalogIds.join(",")}（多对一）；保留研究粒度 ID，用 catalogEffectId 计唯一键`
        : "同项目、同 sourcePath，交接目录只有一条；采用目录 ID",
    evidence: [],
  });
}

// sanity: no duplicated adopt target
const targets = new Map();
for (const r of rows) {
  if (r.decision !== "adopt-catalog-id") continue;
  const key = `${r.projectId}:${r.newEffectId}`;
  if (targets.has(key)) throw new Error(`duplicate adopt target ${key}: ${targets.get(key)} + ${r.localAssetId}`);
  targets.set(key, r.localAssetId);
}
const counts = rows.reduce((m, r) => ((m[r.decision] = (m[r.decision] ?? 0) + 1), m), {});
const relationCounts = rows.reduce((m, r) => ((m[r.relation] = (m[r.relation] ?? 0) + 1), m), {});
const catalogKeys = new Set(rows.flatMap((r) => r.catalogEffectIds.map((id) => `${r.projectId}:${id}`)));
const mapping = {
  schemaVersion: 1,
  handoff: {
    branch: handoff.handoff.branch,
    commit: handoff.handoff.commit,
    catalogFile: "catalog/references.json",
    snapshot: "work/composition/data/catalog-handoff.json",
    projects: handoff.projects.length,
    effects: handoff.projects.reduce((n, p) => n + p.effects.length, 0),
  },
  method:
    "优先按 <project, sourcePath> 在交接目录里找候选：唯一候选且同文件只有一条研究条目 → 采用目录 ID；多条研究条目共享同一目录条目 → 多对一，保留研究 ID 并记 catalogEffectId；一个源文件在目录里拆多条（water.gdshader）或跨文件载体（main.gd/main.tscn）→ 逐条人工确证后记 one-to-many/cross-file；无候选 → research-extra（保留研究 ID 并说明目录未覆盖）。不按路径批量替换。",
  counts: { rows: rows.length, decisions: counts, relations: relationCounts, distinctCatalogKeys: catalogKeys.size },
  rows,
};
fs.writeFileSync(OUT, JSON.stringify(mapping, null, 2) + "\n");
console.log(`wrote ${OUT}: ${rows.length} rows`, counts, relationCounts, `distinct catalog keys ${catalogKeys.size}`);
if (counts["adopt-catalog-id"] + counts["keep-local-id"] + (counts["research-extra"] ?? 0) !== 119) console.warn("warning: expected 119 mapped/unmatched rows");
for (const r of rows.filter((x) => x.decision === "research-extra")) console.log("research-extra:", r.localAssetId);