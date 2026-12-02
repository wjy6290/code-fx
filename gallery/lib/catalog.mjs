// Load and validate the reference catalogue (catalog/references.json, delivered by the reference-intake
// session) or the checked-in fixture that follows the same contract. The gallery only relies on the
// documented fields; extra fields (licence evidence, adaptation notes, duplicate markers, samples) are
// carried through to the manifest untouched.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { STYLES } from "./model.mjs";

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v.length > 0;

export function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function validateCatalog(raw, where = "catalog/references.json") {
  const errors = [];
  const push = (msg) => errors.push(`${where}: ${msg}`);
  if (!isObj(raw)) {
    push("顶层必须是对象");
    return { errors, projects: [] };
  }
  if (!Array.isArray(raw.projects)) push("顶层缺少 projects 数组");
  const projects = Array.isArray(raw.projects) ? raw.projects : [];
  const ids = new Set();
  const uids = new Set();
  for (const [pi, p] of projects.entries()) {
    const pWhere = `projects[${pi}]` + (isObj(p) && p.id ? ` (${p.id})` : "");
    if (!isObj(p)) {
      push(pWhere + " 不是对象");
      continue;
    }
    for (const k of ["id", "status"]) if (!isStr(p[k])) push(`${pWhere} 缺少字符串字段 ${k}`);
    if (p.repo !== undefined && p.repo !== null && typeof p.repo !== "string") push(`${pWhere} 的 repo 必须是字符串或 null`);
    if (p.name !== undefined && typeof p.name !== "string") push(`${pWhere} 的 name 必须是字符串`);
    if (p.repo === null && p.status === "available") push(`${pWhere} 状态为 available 但没有 repo`);
    if (!("commit" in p)) push(`${pWhere} 缺少 commit（无法取得时用 null 并给出原因）`);
    else if (p.commit !== null && !(isStr(p.commit) && /^[0-9a-f]{7,40}$/i.test(p.commit))) push(`${pWhere} 的 commit 既不是 null 也不是十六进制 SHA`);
    if (isStr(p.id)) {
      if (ids.has(p.id)) push(`${pWhere} 项目 ID 重复`);
      ids.add(p.id);
    }
    if (!Array.isArray(p.effects)) {
      push(`${pWhere} 缺少 effects 数组`);
      continue;
    }
    const own = new Set();
    for (const [ei, e] of p.effects.entries()) {
      const eWhere = `${pWhere}.effects[${ei}]` + (isObj(e) && e.id ? ` (${e.id})` : "");
      if (!isObj(e)) {
        push(eWhere + " 不是对象");
        continue;
      }
      for (const k of ["id", "name", "sourcePath"]) if (!isStr(e[k])) push(`${eWhere} 缺少字符串字段 ${k}`);
      if (!STYLES.includes(e.style)) push(`${eWhere} 的 style=${JSON.stringify(e.style)} 不在 ${STYLES.join("/")} 中`);
      if (e.previewUrl !== undefined && e.previewUrl !== null && !isStr(e.previewUrl)) push(`${eWhere} 的 previewUrl 必须是字符串或省略`);
      if (isStr(p.id) && isStr(e.id)) {
        if (own.has(e.id)) push(`${eWhere} 项目内条目 ID 重复`);
        own.add(e.id);
        const key = p.id + ":" + e.id;
        if (uids.has(key)) push(`${eWhere} 连接键重复: ${key}`);
        uids.add(key);
      }
    }
  }
  return { errors, projects };
}

// Normalise the licence field: the reference catalogue stores objects {spdx, path, evidence, verified},
// while the fixture stores plain strings. Internally everything uses {id, evidence, url, verified}.
export function normalizeLicense(raw, { repo, commit, projectName } = {}) {
  if (!raw) return { id: null, evidence: null, url: null, verified: false, path: null };
  if (typeof raw === "string") return { id: raw, evidence: null, url: null, verified: false, path: null };
  if (typeof raw !== "object") return { id: null, evidence: null, url: null, verified: false, path: null };
  const id = raw.spdx || raw.id || null;
  const path = raw.path || null;
  let url = raw.url || null;
  if (!url && repo && commit && path) {
    url = String(repo).replace(/\.git$/, "").replace(/\/$/, "") + "/blob/" + commit + "/" + String(path).replace(/^\.\//, "");
  }
  return {
    id,
    evidence: raw.evidence || raw.notes || null,
    url,
    verified: !!raw.verified,
    path,
    project: projectName || null,
  };
}

// Read a catalogue file. Returns normalised project records (effects keep their contract fields plus any
// extra fields under `raw`). A missing file is reported by the caller with the exact path in the message.
export function readCatalog(file) {
  const buf = readFileSync(file);
  let raw;
  try {
    raw = JSON.parse(buf.toString("utf8"));
  } catch (e) {
    throw new Error(`[catalog] ${file} 不是合法 JSON: ${e.message}`);
  }
  const { errors, projects } = validateCatalog(raw, file);
  if (errors.length) {
    const detail = errors.slice(0, 20).map((e) => "  - " + e).join("\n");
    throw new Error(`[catalog] ${file} 校验失败（${errors.length} 项）:\n${detail}`);
  }
  return {
    path: file,
    sha256: sha256(buf),
    fixture: !!raw.fixture,
    note: raw.note || "",
    projects: projects.map((p) => {
      const license = normalizeLicense(p.license, { repo: p.repo, commit: p.commit, projectName: p.name || p.id });
      return {
        id: p.id,
        name: p.name || p.id,
        repo: p.repo ?? null,
        commit: p.commit ?? null,
        status: p.status,
        category: p.category ?? null,
        previewUrl: p.previewUrl ?? null,
        reason: p.reason ?? null,
        reviewStatus: p.reviewStatus ?? null,
        stats: p.stats ?? null,
        license: license.id,
        licenseUrl: p.licenseUrl || license.url,
        licenseEvidence: p.licenseEvidence || license.evidence,
        licenseVerified: license.verified,
        notes: p.notes ?? null,
        raw: p,
        effects: (p.effects || []).map((e) => {
          const effectLicense = e.license ? normalizeLicense(e.license, { repo: p.repo, commit: p.commit, projectName: p.name || p.id }) : null;
          return {
            ...e,
            license: effectLicense ? effectLicense.id : null,
            licenseEvidence: effectLicense ? effectLicense.evidence : null,
            licenseUrl: effectLicense ? effectLicense.url : null,
            projectLicense: license.id,
            raw: e,
          };
        }),
      };
    }),
  };
}

// A lookup from connection key <projectId>:<sourceEffectId> to the catalogue entry + project.
export function indexCatalog(catalog) {
  const map = new Map();
  for (const p of catalog.projects) {
    for (const e of p.effects) map.set(p.id + ":" + e.id, { project: p, effect: e });
  }
  return map;
}