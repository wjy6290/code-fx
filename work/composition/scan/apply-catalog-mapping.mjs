// Apply the curated catalog-ID mapping to the reference asset fragments (and optionally check it).
//
//   node work/composition/scan/apply-catalog-mapping.mjs              # apply to both fragments (idempotent)
//   node work/composition/scan/apply-catalog-mapping.mjs --check      # verify fragments match the mapping
//   node work/composition/scan/apply-catalog-mapping.mjs --file pixel # only reference-assets-pixel.json
//
// Mapping rows: decision adopt-catalog-id → asset id/effectId adopt the catalog id; keep-local-id → research
// granularity kept, catalogEffectId(s) recorded; research-extra → local id kept, reason recorded. Every mapped asset
// gets `catalogMapping { status, catalogEffectIds, catalogCommit, ... }` and a short note; manual rows also carry
// their source evidence (water shader / main.gd lines).

import fs from "node:fs";

const args = process.argv.slice(2);
const CHECK = args.includes("--check");
const FILE = args.includes("--file") ? args[args.indexOf("--file") + 1] : "all";
const MAPPING = "work/composition/data/catalog-mapping.json";
const FILES = {
  pixel: "work/composition/data/reference-assets-pixel.json",
  other: "work/composition/data/reference-assets-other.json",
};
const mapping = JSON.parse(fs.readFileSync(MAPPING, "utf8"));
const commit = mapping.handoff.commit;
const errors = [];

const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const assetsByFile = {};
for (const [key, file] of Object.entries(FILES)) {
  if (FILE !== "all" && FILE !== key) continue;
  if (!fs.existsSync(file)) continue;
  assetsByFile[key] = { file, list: read(file) };
}

const notesSuffix = (row) => {
  if (row.decision === "adopt-catalog-id") return `catalog 对齐：采用交接 ${commit} 目录 ID “${row.newEffectId}”（原研究 ID “${row.localEffectId}”，同项目同 sourcePath 单条）。`;
  if (row.decision === "keep-local-id") return `catalog 对齐：目录条目 ${row.catalogEffectIds.join(", ")}（${row.relation}）；保留研究粒度 ID，唯一键按目录计。`;
  return `catalog 对齐：交接目录未列出该条目（${row.sourcePath}）；保留研究 ID。${row.basis}`;
};

const mappingRecordFor = (row) => ({
    status: row.decision === "adopt-catalog-id" ? "adopted" : row.decision === "keep-local-id" ? "mapped" : "research-extra",
    catalogEffectIds: row.catalogEffectIds,
    relation: row.relation,
    catalogCommit: commit,
    localAssetId: row.localAssetId,
    localEffectId: row.localEffectId,
    catalogNames: row.catalogNames,
    ...(row.decision === "adopt-catalog-id" ? { adoptedEffectId: row.newEffectId } : {}),
    basis: row.basis,
  });

const mapped = new Map();
for (const row of mapping.rows) {
  const fileKey = Object.keys(assetsByFile).find((k) => assetsByFile[k].list.some((a) => a.id === row.localAssetId));
  if (!fileKey) {
    // already renamed (idempotent run): locate by catalogMapping.localAssetId and refresh the record
    const ownedKey = Object.keys(assetsByFile).find((k) => assetsByFile[k].list.some((a) => a.catalogMapping?.localAssetId === row.localAssetId));
    if (!ownedKey) {
      errors.push(`mapping row not found in fragments: ${row.localAssetId}`);
      continue;
    }
    const asset = assetsByFile[ownedKey].list.find((a) => a.catalogMapping?.localAssetId === row.localAssetId);
    mapped.set(row.localAssetId, asset);
    const record = mappingRecordFor(row);
    if (CHECK) {
      if (!asset.catalogMapping || JSON.stringify(asset.catalogMapping.catalogEffectIds) !== JSON.stringify(row.catalogEffectIds) || asset.catalogMapping.status !== record.status || asset.catalogMapping.catalogCommit !== commit) {
        errors.push(`--check: ${row.localAssetId} catalogMapping missing/stale`);
      }
    } else asset.catalogMapping = record;
    continue;
  }
  const list = assetsByFile[fileKey].list;
  const asset = list.find((a) => a.id === row.localAssetId);
  mapped.set(row.localAssetId, asset);
  const mappingRecord = mappingRecordFor(row);
  if (row.decision === "adopt-catalog-id") {
    const newId = `${row.projectId}:${row.newEffectId}`;
    if (list.some((a) => a.id === newId) && newId !== asset.id) errors.push(`id collision ${newId} for ${row.localAssetId}`);
    if (!CHECK) {
      asset.id = newId;
      asset.effectId = row.newEffectId;
    } else if (asset.id !== newId) errors.push(`--check: ${row.localAssetId} id=${asset.id} expected ${newId}`);
  }
  if (row.evidence?.length) {
    asset.evidence = asset.evidence ?? [];
    for (const ev of row.evidence) {
      const exists = asset.evidence.some((e) => e.path === ev.path && e.lines === ev.lines && e.note === ev.note);
      if (!exists && !CHECK) asset.evidence.push({ kind: "static", path: ev.path, lines: ev.lines, note: ev.note });
    }
  }
  const suffix = notesSuffix(row);
  if (!CHECK) {
    asset.catalogMapping = mappingRecord;
    if (!(asset.notes ?? "").includes("catalog 对齐：")) asset.notes = [asset.notes, suffix].filter(Boolean).join(" ");
  } else {
    if (!asset.catalogMapping || JSON.stringify(asset.catalogMapping.catalogEffectIds) !== JSON.stringify(row.catalogEffectIds) || asset.catalogMapping.status !== mappingRecord.status) {
      errors.push(`--check: ${row.localAssetId} catalogMapping missing/stale`);
    }
  }
}

// Adopt rows must leave no stale ids behind; report coverage totals.
const report = {};
for (const [key, { file, list }] of Object.entries(assetsByFile)) {
  const ids = new Set();
  for (const a of list) {
    if (ids.has(a.id)) errors.push(`${file}: duplicate id ${a.id}`);
    ids.add(a.id);
  }
  report[key] = {
    file,
    total: list.length,
    mapped: list.filter((a) => a.catalogMapping?.status === "adopted" || a.catalogMapping?.status === "mapped").length,
    extras: list.filter((a) => a.catalogMapping?.status === "research-extra").length,
  };
}
if (!CHECK) for (const [key, { file, list }] of Object.entries(assetsByFile)) fs.writeFileSync(file, JSON.stringify(list, null, 2) + "\n");
console.log(JSON.stringify({ check: CHECK, files: report, problems: errors }, null, 2));
if (errors.length) process.exit(1);