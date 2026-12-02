// Derive a small, tracked handoff snapshot from the reference-intake catalog. The full catalog
// (catalog/references.json, ~1.3 MB) is owned by the intake session and keeps changing; this study only needs the
// fields it cross-checks against: project id/status/commit and effect id/sourcePath/recommendedUse.
//
//   node work/composition/scan/extract-catalog-handoff.mjs [--catalog <path>] [--commit <03 最终完整 SHA>] [--out <path>]
//
// Default input search order: work/tmp/composition/catalog-checkpoint.json -> intake worktree live catalog ->
// main worktree catalog/references.json. Default output: work/composition/data/catalog-handoff.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WT = resolve(HERE, "..", "..", "..");
const DATA = join(WT, "work", "composition", "data");
const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const OUT = resolve(argOf("--out", join(DATA, "catalog-handoff.json")));
const COMMIT = argOf("--commit", "");
const LABEL = argOf("--label", "");
if (!/^[0-9a-f]{40}$/i.test(COMMIT)) {
  console.error(`extract-catalog-handoff: --commit must be the full 40-char SHA of the published intake catalog (got "${COMMIT}")`);
  process.exit(2);
}
const CANDIDATES = [
  join(WT, "work", "tmp", "composition", "catalog-checkpoint.json"),
  resolve(WT, "..", "fx-reference-intake", "catalog", "references.json"),
  resolve(WT, "..", "..", "code-fx", "catalog", "references.json"),
];
const catalogArg = argOf("--catalog", "");
const catalogPath = catalogArg ? resolve(catalogArg) : CANDIDATES.find((p) => existsSync(p));
if (!catalogPath || !existsSync(catalogPath)) {
  console.error(`extract-catalog-handoff: no catalog found (tried ${CANDIDATES.join(", ")})`);
  process.exit(2);
}
const catalog = JSON.parse(readFileSync(catalogPath, "utf8").replace(/^\uFEFF/, ""));
const projects = (catalog.projects ?? []).map((p) => ({
  id: p.id,
  repo: p.repo ?? null,
  status: p.status ?? null,
  commit: p.commit ?? null,
  effects: (p.effects ?? []).map((e) => ({
    id: e.id,
    sourcePath: e.sourcePath ?? null,
    recommendedUse: e.recommendedUse ?? null,
  })),
}));
const handoff = {
  schemaVersion: 1,
  handoff: {
    branch: "codex/fx-reference-intake",
    commit: COMMIT,
    published: "2026-12-02",
    extractedFrom: LABEL || catalogPath.replace(WT, ".").replace(/\\/g, "/"),
    projects: projects.length,
    effects: projects.reduce((n, p) => n + p.effects.length, 0),
    note: "参考清单交接检查点的派生子集：只保留本研究交叉核对用到的项目/提交/特效 id/sourcePath/推荐用途。完整文件由盘点会话维护。",
  },
  summary: catalog.summary ?? null,
  projects,
};
writeFileSync(OUT, JSON.stringify(handoff, null, 2) + "\n");
console.log(`wrote ${OUT} (${projects.length} projects, ${projects.reduce((n, p) => n + p.effects.length, 0)} effects)`);