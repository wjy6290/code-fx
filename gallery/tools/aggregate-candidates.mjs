// Aggregate the 131 audited animation candidates (prompt 20 rework) into one committed, per-UID disposition
// file. A candidate is either:
//   - new-offline: a media index now publishes real frames for the UID (verified by build + frame hashes), or
//   - blocked:    a candidates-<project>.json record provides concrete runtime/file/licence evidence.
// No "not baked this round" outcome is accepted: every UID must resolve to media or a checked blocker.
//
//   node gallery/tools/aggregate-candidates.mjs            # write gallery/coverage/candidate-dispositions.json
//   node gallery/tools/aggregate-candidates.mjs --check    # read-only verify committed file, exit 1 on drift
//
// Inputs are fixed local files only; output has no timestamps (repeatable bytes).

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GALLERY = join(ROOT, "gallery");
const OUT = join(GALLERY, "coverage", "candidate-dispositions.json");
const CANDIDATES = join(GALLERY, "coverage", "candidates-131.json");
const REASONS = join(GALLERY, "coverage", "reasons.json");

const check = process.argv.includes("--check");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function mediaAssetsByUid() {
  const byUid = new Map();
  const dir = join(GALLERY, "sources");
  for (const file of readdirSync(dir).filter((f) => /^media-.*\.json$/.test(f)).sort()) {
    const index = readJson(join(dir, file));
    for (const asset of index.assets || []) {
      if (!byUid.has(asset.uid)) {
        byUid.set(asset.uid, {
          ...asset,
          projectId: index.projectId,
          indexFile: `gallery/sources/${file}`,
          commit: index.project && index.project.commit,
        });
      }
    }
  }
  return byUid;
}

// Candidate files are produced by independent source bakers and use slightly different shapes. Normalise all
// known shapes to one blocked-record map keyed by uid.
function blockedRecords() {
  const byUid = new Map();
  const dir = join(GALLERY, "coverage");
  for (const file of readdirSync(dir).filter((f) => /^candidates-.*\.json$/.test(f)).sort()) {
    const data = readJson(join(dir, file));
    const rows = [
      ...(Array.isArray(data.records) ? data.records : []),
      ...(Array.isArray(data.dispositions) ? data.dispositions : []),
      ...(Array.isArray(data.entries) ? data.entries : []),
      ...(Array.isArray(data.media) ? data.media : []),
      ...(Array.isArray(data.candidates) ? data.candidates : []),
    ];
    for (const row of rows) {
      if (!row || !row.uid) continue;
      if (row.outcome !== "blocked" && row.outcome !== "media") continue;
      byUid.set(row.uid, { ...row, evidenceFile: `gallery/coverage/${file}` });
    }
  }
  return byUid;
}

function normalizeReason(row) {
  if (row.reason && typeof row.reason === "object") return { code: row.reason.code || "blocked", detail: row.reason.detail || row.reason.reason || "", evidence: row.reason.evidence || null };
  if (typeof row.reason === "string") return { code: row.code || "blocked", detail: row.reason, evidence: row.evidence || row.evidenceFile || null };
  if (row.code && row.detail) return { code: row.code, detail: row.detail, evidence: row.evidence || null };
  return null;
}

function build() {
  const candidates = readJson(CANDIDATES);
  const media = mediaAssetsByUid();
  const blocked = blockedRecords();
  const reasons = existsSync(REASONS) ? readJson(REASONS) : { entries: {} };
  const records = [];
  const problems = [];
  const byProject = {};
  for (const uid of candidates.uids) {
    const projectId = uid.split(":")[0];
    const stat = (byProject[projectId] ||= { total: 0, newOffline: 0, blocked: 0, dispositioned: 0 });
    stat.total++;
    const asset = media.get(uid);
    if (asset) {
      records.push({
        uid, projectId, outcome: "new-offline", sourcePath: asset.sourcePath || null,
        media: { file: asset.file, width: asset.width, height: asset.height, frames: asset.frames, fps: asset.fps, duration: asset.duration, loop: !!asset.loop, bytes: asset.bytes, frameHashes: asset.frameHashes },
        evidence: { kind: "offline-media", mediaIndex: asset.indexFile, commit: asset.commit || null },
      });
      stat.newOffline++; stat.dispositioned++;
      continue;
    }
    const record = blocked.get(uid);
    const normalized = record && record.outcome === "blocked" ? normalizeReason(record) : null;
    if (normalized && Array.isArray(record.checkedInputs) && record.checkedInputs.length) {
      records.push({
        uid, projectId, outcome: "blocked", sourcePath: record.sourcePath || null, previewUrl: record.previewUrl || null,
        reason: { ...normalized, category: record.blockedCategory || normalized.category || null },
        checkedInputs: record.checkedInputs,
        evidence: { kind: "runtime-check", file: record.evidenceFile || null, observed: record.observed || null },
      });
      stat.blocked++; stat.dispositioned++;
      continue;
    }
    // No standalone media and no source-baker blocker: only a per-UID audit reason with checked inputs may
    // count as a concrete blocker. "Not baked this round" has no checkedInputs and therefore cannot pass.
    const reason = reasons.entries && reasons.entries[uid];
    if (reason && reason.checkedInputs && reason.checkedInputs.length && reason.code && reason.detail) {
      records.push({
        uid, projectId, outcome: "blocked", sourcePath: reason.sourcePath || null, previewUrl: reason.previewUrl || null,
        reason: { code: reason.code, detail: reason.detail, evidence: reason.evidence || null },
        checkedInputs: reason.checkedInputs,
        evidence: { kind: "audit-reason", file: "gallery/coverage/reasons.json" },
      });
      stat.blocked++; stat.dispositioned++;
      continue;
    }
    problems.push(uid);
  }
  records.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  const summary = {
    total: records.length,
    newOffline: records.filter((r) => r.outcome === "new-offline").length,
    blocked: records.filter((r) => r.outcome === "blocked").length,
    byProject,
    source: candidates.source,
  };
  return { summary, records, problems };
}

const result = build();
if (result.problems.length) {
  console.error(`[candidates] ${result.problems.length} 个候选没有 media 或具体 blocked 证据: ${result.problems.slice(0, 20).join(", ")}`);
  process.exit(1);
}
if (result.records.length !== 131) {
  console.error(`[candidates] 处置记录 ${result.records.length} != 131`);
  process.exit(1);
}
const text = JSON.stringify({ summary: result.summary, records: result.records }, null, 1) + "\n";
const normalizeLf = (value) => value.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
if (check) {
  if (!existsSync(OUT)) {
    console.error(`[candidates] 缺少 ${OUT}；先运行 node gallery/tools/aggregate-candidates.mjs`);
    process.exit(1);
  }
  if (normalizeLf(readFileSync(OUT, "utf8")) !== normalizeLf(text)) {
    console.error("[candidates] candidate-dispositions.json 与当前 media/blocked 输入不一致；重新生成并提交");
    process.exit(1);
  }
  console.log(`[candidates] CHECK PASS · ${result.summary.total} 条 · new-offline ${result.summary.newOffline} / blocked ${result.summary.blocked}（LF/CRLF 检出均通过）`);
} else {
  writeFileSync(OUT, text);
  console.log(`[candidates] wrote ${OUT} · ${result.summary.total} 条 · new-offline ${result.summary.newOffline} / blocked ${result.summary.blocked}`);
  for (const [project, s] of Object.entries(result.summary.byProject)) console.log(`  ${project}: ${s.newOffline} offline / ${s.blocked} blocked / ${s.total}`);
}