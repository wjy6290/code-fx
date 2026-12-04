#!/usr/bin/env node
// verify-matrix.mjs — machine checks for work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md
//
// Tracked, self-contained successor of the gitignored work/tmp verifier (zero dependencies; runs in a fresh checkout).
//
// Usage (from the repo root; the root is derived from this file, so any cwd works):
//   node tools/setup.mjs                                          # prerequisite: creates references/pixelfx
//   node work/oblique/samples/tools/verify-matrix.mjs             # one line per check, exit 0 pass / 1 fail / 2 prerequisite missing
//   node work/oblique/samples/tools/verify-matrix.mjs --json      # single JSON summary (CI)
//
// Prerequisite: the 244 authoritative upstream ids come from the gitignored upstream checkout
// `references/pixelfx/src/fx/index.js` (`logs: node tools/setup.mjs`). If it is missing this script prints
// "run node tools/setup.mjs first" and exits 2.
//
// Matrix contract for every future batch (the checks below enforce it):
//   * status cell: first word before `；` must be exactly one of
//       delivered-round1 | batch-1 | pending | delivered-g2 … delivered-g9 | delivered-g10 | delivered-gp2 | verified-gp1
//     (the tail after `；` is free-form detail);
//   * a growth-delivered row (status above other than the three existing ones) must keep its old `dispatch Gx]`
//     token removed, must say `delivered Gx` / `verified GPx` in notes matching its status word, must carry an
//     `evidence <repo-relative-path>` token whose path exists, and:
//       - new-card batches G2..G9 / GP2: exactly one backticked `code-fx:oblique/<sampleId>` sample reference;
//       - keep-UID batches G10 / GP1: NO `code-fx:oblique/` UID at all (original horizontal card is retained);
//   * every registered oblique sample is claimed by exactly one delivered matrix row whose upstream UID equals the
//     sample's `referenceEffectId` (self-made round-1 baseline samples whose referenceEffectId is a `code-fx:` UID
//     have no pixelfx matrix row and are reported as baseline exemptions);
//   * §4.4 `交付进度对账（逐批）` table keeps 初始 pending = 已交付 + 剩余 for each batch (G2..G10/GP1/GP2).
//
// Checks (the first eight adapt the original gitignored verifier; 4/5/6/8/12 are the delivery reconciliation):
//   1 coverage / uniqueness / 10-col shape   2 whole-doc Markdown column lint
//   3 status vocabulary + delivery accounting + handling x status
//   4 growth-delivered row evidence          5 sample & gallery registry reconciliation
//   6 keep-UID rows (no oblique UID, horizontal card kept in gallery/manifest.json)
//   7 pending dispatch partition (exactly one dispatch token each, per-batch tallies)
//   8 §4.4 progress table reconciliation     9 §5 next-round exception coverage (S1/S2/SKY/UW)
//  10 §2.1 capability table "全部" column   11 summary constants (244 / loop 108 / multi 2 / evidence R42 C42 P160)
//  12 guardrails (growth status batch vs §4.4 已交付, §0.1 合计对账 arithmetic)

import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../../../..");
const DEFAULT_ROOT = process.env.VERIFY_MATRIX_ROOT ? resolve(process.env.VERIFY_MATRIX_ROOT) : REPO_ROOT;

export const DOC_REL = "work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md";
export const UPSTREAM_REL = "references/pixelfx/src/fx/index.js";
const SAMPLES_REL = "work/oblique/samples/index.mjs";
const OBLIQUE_REGISTRY_REL = "gallery/sources/oblique.mjs";
const MANIFEST_REL = "gallery/manifest.json";

const EXPECTED_UPSTREAM = 244;
const INITIAL_PENDING = 221;
const ROUND1_UIDS = ["pixelfx:holy/heal-aoe", "pixelfx:moves/fireball-throw"];
const HANDLING = Object.freeze(["spatial-adapt", "screen-compat", "needs-new-capability", "not-spatial index-only"]);
const HANDLING_SET = new Set(HANDLING);
const BATCHES = Object.freeze(["G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "GP1", "GP2"]);
const STATUS_BY_BATCH = Object.freeze({
  G2: "delivered-g2",
  G3: "delivered-g3",
  G4: "delivered-g4",
  G5: "delivered-g5",
  G6: "delivered-g6",
  G7: "delivered-g7",
  G8: "delivered-g8",
  G9: "delivered-g9",
  G10: "delivered-g10",
  GP1: "verified-gp1",
  GP2: "delivered-gp2",
});
const STATUS_BATCH = Object.freeze(Object.fromEntries(Object.entries(STATUS_BY_BATCH).map(([batch, status]) => [status, batch])));
const SPATIAL_GROWTH_BATCHES = new Set(["G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "GP2"]);
const SPATIAL_GROWTH_STATUSES = new Set([...SPATIAL_GROWTH_BATCHES].map((batch) => STATUS_BY_BATCH[batch]));
const KEEP_UID_STATUSES = new Set(["delivered-g10", "verified-gp1"]);
const GROWTH_STATUSES = new Set(Object.keys(STATUS_BATCH));
const KNOWN_STATUSES = new Set(["delivered-round1", "batch-1", "pending", ...GROWTH_STATUSES]);
const HANDLING_BY_GROWTH_BATCH = Object.freeze({
  G2: "spatial-adapt",
  G3: "spatial-adapt",
  G4: "spatial-adapt",
  G5: "spatial-adapt",
  G6: "spatial-adapt",
  G7: "spatial-adapt",
  G8: "spatial-adapt",
  G9: "spatial-adapt",
  G10: "screen-compat",
  GP1: "not-spatial index-only",
  GP2: "needs-new-capability",
});

// ---------------------------------------------------------------------------------------------------------------
// parsing helpers (same conventions as the gitignored work/tmp verifier)
// ---------------------------------------------------------------------------------------------------------------

/** Split a Markdown table row into trimmed cells, honouring escaped pipes (`\|`) and stripping outer pipes. */
function escCells(line) {
  const out = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
      continue;
    }
    if (ch === "|") {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.slice(1, -1).map((s) => s.trim().replace(/^`|`$/g, "").trim());
}

const uniq = (arr) => [...new Set(arr)];
const sameSet = (a, b) => {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
};

function findSection(lines, startRe, endRe) {
  let from = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRe.test(lines[i])) {
      from = i;
      break;
    }
  }
  if (from < 0) return null;
  let to = lines.length;
  for (let i = from + 1; i < lines.length; i++) {
    if (endRe.test(lines[i])) {
      to = i;
      break;
    }
  }
  return { from, to, body: lines.slice(from + 1, to) };
}

/** Find a `| label | value |` row (bold markers tolerated) inside a section body. */
function rowByLabel(section, label) {
  if (!section) return null;
  for (const line of section.body) {
    if (!line.trim().startsWith("|")) continue;
    const cells = escCells(line);
    if (cells.length >= 2 && cells[0].replace(/\*/g, "").trim() === label) return cells;
  }
  return null;
}

function numOf(cell) {
  const m = String(cell ?? "").replace(/\*/g, "").match(/-?\d+/);
  return m ? Number(m[0]) : NaN;
}

function numsOf(cell) {
  return [...String(cell ?? "").matchAll(/\d+/g)].map((m) => Number(m[0]));
}

/** status cell => { word, detail } (detail is everything after the first `；`/`;`). */
function splitStatus(raw) {
  const idx = raw.search(/[；;]/);
  return idx < 0 ? { word: raw.trim(), detail: "" } : { word: raw.slice(0, idx).trim(), detail: raw.slice(idx + 1).trim() };
}

function findHeadingIndex(lines, re) {
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i;
  return -1;
}

/** Markdown column lint: every table row must have the header's column count. */
function lintColumns(lines, from, to) {
  let inFence = false;
  let inTable = false;
  let headerCols = null;
  let tables = 0;
  let checked = 0;
  const broken = [];
  for (let i = from; i < to; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      inTable = false;
      continue;
    }
    if (inFence) continue;
    const isRow = /^\s*\|/.test(line);
    const isSep = /^\s*\|[-:|\s]+\|\s*$/.test(line);
    if (!isRow) {
      inTable = false;
      continue;
    }
    const n = escCells(line).length;
    if (!inTable) {
      inTable = true;
      headerCols = n;
      tables++;
      continue;
    }
    if (isSep) continue;
    checked++;
    if (n !== headerCols) broken.push({ line: i + 1, cols: n, need: headerCols });
  }
  return { tables, checked, broken };
}

/** A delivered (not pending) row that produces a new oblique card. */
function isSampleRow(row) {
  if (row.status === "delivered-round1") return true;
  if (row.status === "batch-1" && row.handling === "spatial-adapt") return true;
  return SPATIAL_GROWTH_STATUSES.has(row.status);
}

function resolveEvidencePath(root, raw) {
  let p = String(raw).replace(/\\/g, "/");
  if (/^[A-Za-z]:\//.test(p) || p.startsWith("/")) return { ok: false, reason: "必须是仓库相对路径" };
  if (p.startsWith("./")) p = p.slice(2);
  if (p.split("/").includes("..")) return { ok: false, reason: "路径不能越出仓库" };
  const abs = resolve(root, p);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return { ok: false, reason: "路径越出仓库根目录" };
  if (!existsSync(abs)) return { ok: false, reason: `文件不存在：${rel.split(sep).join("/")}` };
  return { ok: true, abs, rel: rel.split(sep).join("/") };
}

// ---------------------------------------------------------------------------------------------------------------
// registry loading (dynamic import; the repo's fx/ sources use the sandbox layout `../../core/index.js`, mirrored
// from work/oblique/samples/test.mjs: map that specifier to runtime/core so plain Node can load the samples)
// ---------------------------------------------------------------------------------------------------------------

let coreHookInstalled = false;

async function installCoreResolveHook(root) {
  const { registerHooks } = await import("node:module");
  if (typeof registerHooks !== "function") {
    throw new Error("node:module registerHooks 不可用（需要 Node >= 22.15，同 work/oblique/samples/test.mjs 的 hook）");
  }
  if (coreHookInstalled) return;
  const coreUrl = pathToFileURL(join(root, "runtime", "core", "index.js")).href;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const parent = context.parentURL ?? "";
      if (specifier.endsWith("core/index.js") && parent.includes("/fx/") && !parent.includes("/vendor/")) {
        return { url: coreUrl, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  coreHookInstalled = true;
}

async function loadRegistries(root) {
  await installCoreResolveHook(root);
  const samplesModule = await import(pathToFileURL(join(root, SAMPLES_REL)).href);
  const registryModule = await import(pathToFileURL(join(root, OBLIQUE_REGISTRY_REL)).href);
  return { samples: samplesModule.samples ?? [], entries: registryModule.entries ?? [] };
}

// ---------------------------------------------------------------------------------------------------------------
// prerequisites
// ---------------------------------------------------------------------------------------------------------------

export function checkPrerequisites(root = DEFAULT_ROOT) {
  const missing = [];
  if (!existsSync(join(root, UPSTREAM_REL))) {
    missing.push({ code: "upstream", message: "run node tools/setup.mjs first（缺少 references/pixelfx/src/fx/index.js）" });
  }
  if (!existsSync(join(root, DOC_REL))) {
    missing.push({ code: "matrix", message: `缺少矩阵文件 ${DOC_REL}` });
  }
  return missing;
}

// ---------------------------------------------------------------------------------------------------------------
// main verifier
// ---------------------------------------------------------------------------------------------------------------

/**
 * Run all matrix checks.
 * @param {{ root?: string, text?: string, manifest?: object }} [options] root defaults to the repo containing this
 *   file; `text` overrides the matrix source and `manifest` overrides gallery/manifest.json (both are probe hooks for
 *   the verifier's own failure-path tests; the CLI does not expose them).
 * @returns {Promise<{ ok: boolean, prereqMissing: Array, checks: Array, summary: object }>}
 */
export async function verifyMatrix({ root = DEFAULT_ROOT, text: textOverride, manifest: manifestOverride } = {}) {
  const prereqMissing = checkPrerequisites(root);
  if (prereqMissing.length && !textOverride) {
    return { ok: false, prereqMissing, checks: [], summary: { ok: false, prereqMissing } };
  }

  const text = textOverride ?? readFileSync(join(root, DOC_REL), "utf8");
  const upstreamSrc = readFileSync(join(root, UPSTREAM_REL), "utf8");
  const lines = text.split(/\r?\n/);
  const checks = [];
  const addCheck = (id, title, detail, problems, data = {}) => {
    checks.push({ id, title, ok: problems.length === 0, detail, problems, data });
  };

  // ---- shared parses -----------------------------------------------------------------------------------------
  const upstreamIds = uniq([...upstreamSrc.matchAll(/"([a-z0-9-]+\/[a-z0-9-]+)":/g)].map((m) => "pixelfx:" + m[1]));

  const sec3 = findSection(lines, /^## 3\./, /^## 4\./);
  const rowProblems = [];
  const rows = [];
  if (!sec3) {
    rowProblems.push("找不到 §3（`## 3.`）；矩阵结构被破坏");
  } else {
    for (let i = 0; i < sec3.body.length; i++) {
      const line = sec3.body[i];
      if (!line.startsWith("| `pixelfx:")) continue;
      const lineNo = sec3.from + i + 2;
      const cells = escCells(line);
      if (cells.length !== 10) {
        rowProblems.push(`§3 第 ${lineNo} 行：${cells.length} 列（需要 10 列）`);
        continue;
      }
      if (!HANDLING_SET.has(cells[7])) rowProblems.push(`§3 第 ${lineNo} 行：未知 handling "${cells[7]}"`);
      const status = splitStatus(cells[8]);
      rows.push({
        uid: cells[0],
        name: cells[1],
        loopCell: cells[2],
        layers: cells[3],
        anchor: cells[5],
        capText: cells[6],
        handling: cells[7],
        statusRaw: cells[8],
        status: status.word,
        statusDetail: status.detail,
        notes: cells[9],
        lineNo,
      });
    }
  }
  const uids = rows.map((r) => r.uid);
  const uidSet = new Set(uids);

  // §0.1 delivery summary table
  const sec01 = findSection(lines, /^### 0\.1 /, /^### 0\.2 /);
  const sec41 = findSection(lines, /^### 4\.1 /, /^### 4\.2 /);
  const sec5 = findSection(lines, /^## 5\./, /^## 6\./);

  const round1Rows = rows.filter((r) => r.status === "delivered-round1");
  const batch1Rows = rows.filter((r) => r.status === "batch-1");
  const batch1SpatialRows = batch1Rows.filter((r) => r.handling === "spatial-adapt");
  const batch1KeepRows = batch1Rows.filter((r) => r.handling === "screen-compat");
  const growthRows = rows.filter((r) => GROWTH_STATUSES.has(r.status));
  const growthSpatialRows = growthRows.filter((r) => SPATIAL_GROWTH_STATUSES.has(r.status));
  const growthKeepRows = growthRows.filter((r) => KEEP_UID_STATUSES.has(r.status));
  const pendingRows = rows.filter((r) => r.status === "pending");
  const D = growthRows.length;
  const expectedPending = INITIAL_PENDING - D;

  const deliveredByBatch = Object.fromEntries(BATCHES.map((b) => [b, 0]));
  for (const row of growthRows) {
    const batch = STATUS_BATCH[row.status];
    if (batch) deliveredByBatch[batch] += 1;
  }

  // pending dispatch tokens (parsed once, reused by checks 7/8/9)
  const dispatchTokenRe = /dispatch\s+(G\d+|GP\d+)\]/gi;
  const pendingDispatches = pendingRows.map((row) => ({
    uid: row.uid,
    batches: [...row.notes.matchAll(dispatchTokenRe)].map((m) => m[1].toUpperCase()),
  }));
  const tally = Object.fromEntries(BATCHES.map((b) => [b, 0]));
  for (const entry of pendingDispatches) for (const batch of entry.batches) if (batch in tally) tally[batch] += 1;
  const pendingByUid = new Map(pendingDispatches.map((e) => [e.uid, e.batches]));

  // §4.1 initial pending counts
  let initialByBatch = {};
  let initialTotal = NaN;
  let batch41Problems = [];
  if (!sec41) {
    batch41Problems.push("找不到 §4.1（`### 4.1`）分批总览表");
  } else {
    const batchRows = sec41.body
      .filter((line) => /^\| (G|GP)/.test(line))
      .map((line) => {
        const cells = escCells(line);
        return { batch: cells[0], initial: numOf(cells[3]) };
      });
    for (const row of batchRows) if (!(row.batch in initialByBatch)) initialByBatch[row.batch] = row.initial;
    const totalRow = sec41.body.find((line) => line.includes("合计"));
    initialTotal = totalRow ? numOf(escCells(totalRow)[3]) : NaN;
    const missingBatches = BATCHES.filter((b) => !(b in initialByBatch));
    const extraBatches = Object.keys(initialByBatch).filter((b) => !BATCHES.includes(b));
    if (batchRows.length !== BATCHES.length) batch41Problems.push(`§4.1 批次行 ${batchRows.length} 行（需要 ${BATCHES.length} 行）`);
    if (missingBatches.length) batch41Problems.push(`§4.1 缺少批次 ${missingBatches.join(",")}`);
    if (extraBatches.length) batch41Problems.push(`§4.1 多出批次 ${extraBatches.join(",")}`);
    if (initialTotal !== INITIAL_PENDING) batch41Problems.push(`§4.1 合计 ${initialTotal}（应为 ${INITIAL_PENDING}）`);
    const sumInitial = Object.values(initialByBatch).reduce((a, b) => a + b, 0);
    if (sumInitial !== INITIAL_PENDING) batch41Problems.push(`§4.1 各批初始合计 ${sumInitial} ≠ ${INITIAL_PENDING}`);
    const fixed = { G2: 45, G3: 37, G4: 32, G5: 22, G6: 24, G7: 19, G8: 9, G9: 8, G10: 18, GP1: 5, GP2: 2 };
    for (const [batch, n] of Object.entries(fixed)) {
      if (initialByBatch[batch] !== n) batch41Problems.push(`§4.1 ${batch} 初始 ${initialByBatch[batch]}（应为 ${n}）`);
    }
  }
  initialByBatch = { ...initialByBatch };

  // §4.4 progress table
  let progressTables = null;
  let progressProblems = [];
  const sec44 = findSection(lines, /^### 4\.4 /, /^## 5\./);
  if (!sec44) {
    progressProblems.push("缺少 `### 4.4 交付进度对账（逐批）` 表");
  } else {
    const sec43 = findSection(lines, /^### 4\.3 /, /^### 4\.4 /);
    const heading44 = findHeadingIndex(lines, /^### 4\.4 /);
    const heading5 = findHeadingIndex(lines, /^## 5\./);
    if (sec43 && heading44 < sec43.from) progressProblems.push("§4.4 不在 §4.3 之后");
    if (heading5 >= 0 && heading44 > heading5) progressProblems.push("§4.4 应在 §5 之前");
    let header = null;
    const tableRows = [];
    for (const line of sec44.body) {
      if (!line.trim().startsWith("|")) continue;
      if (/^\s*\|[-:|\s]+\|\s*$/.test(line)) continue;
      const cells = escCells(line);
      if (!header) {
        header = cells.map((c) => c.replace(/\*/g, "").trim());
        continue;
      }
      if (/^(G\d+|GP\d+)$/.test(cells[0])) tableRows.push({ batch: cells[0], cells });
    }
    const expectedHeader = ["批次", "初始 pending", "已交付", "剩余", "证据/说明"];
    if (!header) progressProblems.push("§4.4 缺少表头");
    else if (JSON.stringify(header) !== JSON.stringify(expectedHeader)) {
      progressProblems.push(`§4.4 表头为 [${header.join(" | ")}]（应为 [${expectedHeader.join(" | ")}]）`);
    }
    const map = new Map();
    for (const row of tableRows) {
      if (row.cells.length !== 5) {
        progressProblems.push(`§4.4 ${row.batch} 行 ${row.cells.length} 列（需要 5 列）`);
        continue;
      }
      if (map.has(row.batch)) progressProblems.push(`§4.4 批次 ${row.batch} 重复`);
      map.set(row.batch, {
        batch: row.batch,
        initial: numOf(row.cells[1]),
        delivered: numOf(row.cells[2]),
        remaining: numOf(row.cells[3]),
        note: row.cells[4],
      });
    }
    const missing = BATCHES.filter((b) => !map.has(b));
    const extra = [...map.keys()].filter((b) => !BATCHES.includes(b));
    if (missing.length) progressProblems.push(`§4.4 缺少批次 ${missing.join(",")}`);
    if (extra.length) progressProblems.push(`§4.4 多出批次 ${extra.join(",")}`);
    if (tableRows.length !== BATCHES.length) progressProblems.push(`§4.4 数据行 ${tableRows.length} 行（需要 ${BATCHES.length} 行）`);
    progressTables = map;
  }

  // =============================================================================================================
  // [1] coverage / uniqueness / 10-column shape (original check 1 + 5-shape)
  // =============================================================================================================
  {
    const problems = [...rowProblems];
    const missing = upstreamIds.filter((uid) => !uidSet.has(uid));
    const extra = uniq(uids.filter((uid) => upstreamIds.length && !upstreamIds.includes(uid)));
    const dupes = uniq(uids.filter((uid, i) => uids.indexOf(uid) !== i));
    if (upstreamIds.length !== EXPECTED_UPSTREAM) {
      problems.push(`上游 index 提取 ${upstreamIds.length} 个 id（应为 ${EXPECTED_UPSTREAM}；上游可能已更新，需先确认矩阵口径）`);
    }
    if (rows.length !== EXPECTED_UPSTREAM) problems.push(`§3 行数 ${rows.length}（应为 ${EXPECTED_UPSTREAM}）`);
    if (dupes.length) problems.push(`重复 UID：${dupes.join(",")}`);
    if (missing.length) problems.push(`缺少上游 UID（${missing.length}）：${missing.slice(0, 5).join(",")}${missing.length > 5 ? "…" : ""}`);
    if (extra.length) problems.push(`多出非上游 UID（${extra.length}）：${extra.slice(0, 5).join(",")}${extra.length > 5 ? "…" : ""}`);
    if (uids.length && uniq(uids).length !== uids.length) problems.push("§3 UID 不唯一");
    addCheck(
      "1",
      "§3 行覆盖/唯一性",
      `rows ${rows.length} | unique ${uniq(uids).length} | upstream ${upstreamIds.length} | 10 列 ${rows.length} | missing ${missing.length} | extra ${extra.length} | dupes ${dupes.length}`,
      problems,
    );
  }

  // =============================================================================================================
  // [2] whole-document Markdown column lint (original check 5)
  // =============================================================================================================
  {
    const whole = lintColumns(lines, 0, lines.length);
    const sec3Lint = sec3 ? lintColumns(lines, sec3.from, sec3.to) : { broken: [] };
    const problems = [];
    for (const item of whole.broken.slice(0, 8)) problems.push(`全文第 ${item.line} 行 ${item.cols} 列（表头 ${item.need} 列）`);
    for (const item of sec3Lint.broken.slice(0, 8)) problems.push(`§3 第 ${item.line} 行 ${item.cols} 列（表头 ${item.need} 列）`);
    addCheck(
      "2",
      "全文列对齐 lint",
      `全文 ${whole.tables} 表 / ${whole.checked} 行 / broken ${whole.broken.length} | §3 broken ${sec3Lint.broken.length}`,
      problems,
    );
  }

  // =============================================================================================================
  // [3] status vocabulary + delivery accounting + handling x status (original 2 + 3, extended for growth rows)
  // =============================================================================================================
  {
    const problems = [];
    const unknown = rows.filter((r) => !KNOWN_STATUSES.has(r.status));
    for (const row of unknown.slice(0, 8)) problems.push(`未知 status "${row.status}" @ ${row.uid}`);
    if (unknown.length > 8) problems.push(`… 另有 ${unknown.length - 8} 行未知 status`);

    const round1Uids = round1Rows.map((r) => r.uid).sort();
    if (round1Rows.length !== 2) problems.push(`delivered-round1 行数 ${round1Rows.length}（应为 2）`);
    if (JSON.stringify(round1Uids) !== JSON.stringify([...ROUND1_UIDS].sort())) {
      problems.push(`delivered-round1 UID 不符：${round1Uids.join(",")}`);
    }
    if (batch1Rows.length !== 21) problems.push(`batch-1 行数 ${batch1Rows.length}（应为 21）`);
    if (batch1SpatialRows.length !== 20) problems.push(`batch-1 spatial 行数 ${batch1SpatialRows.length}（应为 20）`);
    if (batch1KeepRows.length !== 1) problems.push(`batch-1 keep-UID 行数 ${batch1KeepRows.length}（应为 1）`);
    else if (batch1KeepRows[0].uid !== "pixelfx:transitions/iris") problems.push(`batch-1 keep-UID 行 UID 为 ${batch1KeepRows[0].uid}（应为 pixelfx:transitions/iris）`);
    if (pendingRows.length !== expectedPending) problems.push(`pending 行数 ${pendingRows.length}（应为 221 - D = ${expectedPending}）`);
    if (rows.length !== 2 + 21 + D + pendingRows.length) {
      problems.push(`2 + 21 + D + P = ${2 + 21 + D + pendingRows.length} ≠ 244`);
    }
    // status word must agree with handling semantics
    for (const row of growthRows) {
      const batch = STATUS_BATCH[row.status];
      const expected = HANDLING_BY_GROWTH_BATCH[batch];
      if (expected && row.handling !== expected) {
        problems.push(`${row.status} 行 ${row.uid} handling ${row.handling}（应为 ${expected}）`);
      }
    }
    // handling x status reconciliation
    const handlingStats = HANDLING.map((handling) => {
      const set = rows.filter((r) => r.handling === handling);
      return {
        handling,
        all: set.length,
        d: set.filter((r) => r.status === "delivered-round1").length,
        b: set.filter((r) => r.status === "batch-1").length,
        g: set.filter((r) => GROWTH_STATUSES.has(r.status)).length,
        p: set.filter((r) => r.status === "pending").length,
      };
    });
    for (const stat of handlingStats) {
      if (stat.d + stat.b + stat.g + stat.p !== stat.all) problems.push(`handling ${stat.handling}: ${stat.d}+${stat.b}+${stat.g}+${stat.p} ≠ ${stat.all}`);
    }
    if (handlingStats.reduce((a, s) => a + s.all, 0) !== rows.length) problems.push("handling × status 合计不守恒");
    if (handlingStats.reduce((a, s) => a + s.p, 0) !== pendingRows.length) problems.push("handling × status pending 合计不守恒");
    if (handlingStats.reduce((a, s) => a + s.g, 0) !== D) problems.push("handling × status growth 合计不守恒");

    // §0.1 delivery summary table
    const totalCell = rowByLabel(sec01, "上游特效总数");
    const prevCell = rowByLabel(sec01, "首轮已交付（previously delivered）");
    const b1SpatialCell = rowByLabel(sec01, "Batch-1 空间改编（本轮新交付）");
    const b1KeepCell = rowByLabel(sec01, "Batch-1 screen-compat");
    const pendingCell = rowByLabel(sec01, "待分发（pending）");
    const summary01 = {
      total: totalCell ? numOf(totalCell[1]) : NaN,
      prev: prevCell ? numOf(prevCell[1]) : NaN,
      batch1Spatial: b1SpatialCell ? numOf(b1SpatialCell[1]) : NaN,
      batch1Keep: b1KeepCell ? numOf(b1KeepCell[1]) : NaN,
      pending: pendingCell ? numOf(pendingCell[1]) : NaN,
    };
    if (summary01.total !== 244) problems.push(`§0.1 上游特效总数 ${summary01.total}（应为 244）`);
    if (summary01.prev !== 2) problems.push(`§0.1 首轮已交付 ${summary01.prev}（应为 2）`);
    if (summary01.batch1Spatial !== 20) problems.push(`§0.1 Batch-1 空间改编 ${summary01.batch1Spatial}（应为 20）`);
    if (summary01.batch1Keep !== 1) problems.push(`§0.1 Batch-1 screen-compat ${summary01.batch1Keep}（应为 1）`);
    if (summary01.pending !== pendingRows.length) problems.push(`§0.1 待分发 ${summary01.pending} ≠ 矩阵 pending ${pendingRows.length}`);
    if (pendingRows.length !== INITIAL_PENDING - D) problems.push(`P = ${pendingRows.length} ≠ 221 - D（D=${D}）`);
    if (summary01.prev + summary01.batch1Spatial + summary01.batch1Keep + D + summary01.pending !== 244) {
      problems.push(`§0.1 口径：2 + 20 + 1 + D + P = ${summary01.prev + summary01.batch1Spatial + summary01.batch1Keep + D + summary01.pending} ≠ 244`);
    }
    addCheck(
      "3",
      "状态词/交付对账",
      `2 + 21 + ${D} + ${pendingRows.length} = ${rows.length} | D ${D}（spatial ${growthSpatialRows.length} / keep-UID ${growthKeepRows.length}） | P ${pendingRows.length} = 221 - D | handling×status 守恒`,
      problems,
      { handlingStats },
    );
  }

  // =============================================================================================================
  // [4] growth-delivered rows: status token, removed dispatch, sample UID, existing evidence path
  // =============================================================================================================
  {
    const problems = [];
    let evidenceChecked = 0;
    let evidenceBad = 0;
    for (const row of growthRows) {
      const batch = STATUS_BATCH[row.status];
      if (!batch) {
        problems.push(`${row.uid}：status ${row.status} 无对应批次`);
        continue;
      }
      // 4a. delivered/verified token matching the status word (case-insensitive)
      const kind = row.status.startsWith("verified") ? "verified" : "delivered";
      const tokenRe = /\b(delivered|verified)\s+(G\d+|GP\d+)\b/gi;
      const tokenOk = [...row.notes.matchAll(tokenRe)].some(
        (m) => m[1].toLowerCase() === kind && m[2].toUpperCase() === batch,
      );
      if (!tokenOk) problems.push(`${row.uid}（${row.status}）：notes 缺少与状态匹配的 "${kind} ${batch}" token`);
      // 4b. no leftover pending dispatch token
      if (/dispatch\s+(G\d+|GP\d+)\]/i.test(row.notes)) {
        problems.push(`${row.uid}（${row.status}）：notes 仍含 pending 的 dispatch 标记`);
      }
      // 4c. sample UID rules
      const allUids = uniq([...row.notes.matchAll(/code-fx:oblique\/([a-z0-9-]+)/g)].map((m) => m[1]));
      const backticked = uniq([...row.notes.matchAll(/`code-fx:oblique\/([a-z0-9-]+)`/g)].map((m) => m[1]));
      if (KEEP_UID_STATUSES.has(row.status)) {
        if (row.notes.includes("code-fx:oblique/")) problems.push(`${row.uid}（${row.status}）：keep-UID 行不得出现 code-fx:oblique/ UID`);
      } else {
        if (allUids.length !== 1) problems.push(`${row.uid}（${row.status}）：notes 含 ${allUids.length} 个 code-fx:oblique/<sampleId>（应恰好 1 个）`);
        if (backticked.length !== 1) problems.push(`${row.uid}（${row.status}）：notes 缺少反引号包裹的 \`code-fx:oblique/<sampleId>\``);
        if (allUids.length === 1 && backticked.length === 1 && allUids[0] !== backticked[0]) {
          problems.push(`${row.uid}（${row.status}）：反引号 UID 与其它 UID 不一致`);
        }
      }
      // 4d. evidence <repo-relative-path> tokens; every path must exist
      const evidence = [...row.notes.matchAll(/evidence\s+`?([^\s`，。；、;,（）()\[\]【】]+)`?/g)].map((m) => m[1]);
      if (evidence.length === 0) {
        problems.push(`${row.uid}（${row.status}）：notes 缺少 "evidence <repo-relative-path>" token`);
      }
      for (const raw of evidence) {
        evidenceChecked++;
        const checked = resolveEvidencePath(root, raw);
        if (!checked.ok) {
          evidenceBad++;
          problems.push(`${row.uid}：evidence 路径无效（${raw}）：${checked.reason}`);
        }
      }
    }
    addCheck(
      "4",
      "增量交付行证据",
      `growth rows ${growthRows.length} | evidence tokens ${evidenceChecked}（bad ${evidenceBad}）| token/sample 规则 ${growthRows.length} 行`,
      problems,
    );
  }

  // =============================================================================================================
  // [5] sample & gallery registry reconciliation (dynamic import)
  // =============================================================================================================
  const registry = { samples: [], entries: [], error: null };
  try {
    const loaded = await loadRegistries(root);
    registry.samples = loaded.samples;
    registry.entries = loaded.entries;
  } catch (error) {
    registry.error = error && error.stack ? error.stack.split("\n")[0] : String(error);
  }
  {
    const problems = [];
    if (registry.error) problems.push(`注册表动态 import 失败：${registry.error}`);
    const samples = registry.samples;
    const entries = registry.entries;
    const sampleById = new Map();
    const sampleIds = [];
    for (const sample of samples) {
      if (typeof sample?.id !== "string" || !/^[a-z0-9-]+$/.test(sample.id)) {
        problems.push(`样板 id 非法：${String(sample?.id)}`);
        continue;
      }
      if (sampleById.has(sample.id)) problems.push(`样板 id 重复：${sample.id}`);
      if (typeof sample.referenceEffectId !== "string") problems.push(`样板 ${sample.id} 缺少 referenceEffectId`);
      sampleById.set(sample.id, sample);
      sampleIds.push(sample.id);
    }
    const entryIds = entries.map((entry) => entry.sampleId);
    const entrySet = new Set(entryIds);
    const missingInGallery = sampleIds.filter((id) => !entrySet.has(id));
    const missingInSamples = entryIds.filter((id) => !sampleById.has(id));
    if (missingInGallery.length) problems.push(`work/oblique/samples/index.mjs 有、gallery/sources/oblique.mjs 缺：${missingInGallery.join(",")}`);
    if (missingInSamples.length) problems.push(`gallery/sources/oblique.mjs 有、work/oblique/samples/index.mjs 缺：${missingInSamples.join(",")}`);
    if (new Set(entryIds).size !== entryIds.length) problems.push("gallery 注册表 sampleId 重复");

    const deliveredRows = rows.filter((r) => r.status !== "pending" && KNOWN_STATUSES.has(r.status));
    for (const row of deliveredRows) {
      row.cardIds = uniq([...row.notes.matchAll(/code-fx:oblique\/([a-z0-9-]+)/g)].map((m) => m[1]));
    }
    let cardRows = 0;
    for (const row of deliveredRows) {
      if (isSampleRow(row)) {
        if (row.cardIds.length !== 1) {
          problems.push(`${row.uid}（${row.status}）：出卡行应恰好含 1 个 code-fx:oblique/<sampleId>（当前 ${row.cardIds.length}）`);
          continue;
        }
        const sampleId = row.cardIds[0];
        const sample = sampleById.get(sampleId);
        if (!sample) {
          problems.push(`${row.uid}：sampleId "${sampleId}" 不在 work/oblique/samples/index.mjs`);
          continue;
        }
        if (!entrySet.has(sampleId)) problems.push(`${row.uid}：sampleId "${sampleId}" 不在 gallery/sources/oblique.mjs`);
        if (sample.referenceEffectId !== row.uid) {
          problems.push(`${row.uid}：样板 ${sampleId} 的 referenceEffectId ${sample.referenceEffectId} ≠ 行 UID`);
        }
        cardRows++;
      } else if (row.cardIds.length > 0) {
        problems.push(`${row.uid}（${row.status}）：非出卡行（keep-UID/自研）出现 code-fx:oblique/<sampleId>`);
      }
    }
    // every registered sample must be claimed by exactly one delivered row (self-made pixelfx-less baseline exempt)
    let claimed = 0;
    let baselineExempt = 0;
    for (const sample of samples) {
      if (typeof sample?.id !== "string") continue;
      const claims = deliveredRows.filter((row) => (row.cardIds ?? []).includes(sample.id));
      if (typeof sample.referenceEffectId !== "string") continue;
      if (sample.referenceEffectId.startsWith("pixelfx:")) {
        if (claims.length !== 1) {
          problems.push(`样板 ${sample.id}（${sample.referenceEffectId}）被 ${claims.length} 行认领（应恰好 1 行）`);
          continue;
        }
        if (claims[0].uid !== sample.referenceEffectId) {
          problems.push(`样板 ${sample.id} 被 ${claims[0].uid} 行认领，referenceEffectId 却是 ${sample.referenceEffectId}`);
        }
        claimed++;
      } else {
        baselineExempt++;
        if (claims.length > 0) problems.push(`自研基线样板 ${sample.id} 不应被 pixelfx 矩阵行 ${claims.map((r) => r.uid).join(",")} 认领`);
      }
    }
    const pixelfxSamples = samples.filter((s) => typeof s?.referenceEffectId === "string" && s.referenceEffectId.startsWith("pixelfx:"));
    const expectedCardRows = round1Rows.length + batch1SpatialRows.length + growthSpatialRows.length;
    if (cardRows !== expectedCardRows) problems.push(`出卡行 ${cardRows} ≠ round1 ${round1Rows.length} + batch-1 spatial ${batch1SpatialRows.length} + growth spatial ${growthSpatialRows.length}`);
    if (claimed !== pixelfxSamples.length) problems.push(`已认领样板 ${claimed} ≠ pixelfx 样板数 ${pixelfxSamples.length}`);
    registry.cardRows = cardRows;
    registry.claimed = claimed;
    registry.baselineExempt = baselineExempt;
    addCheck(
      "5",
      "样板/画廊注册表对账",
      `samples ${samples.length}（pixelfx ${pixelfxSamples.length} + 自研基线 ${baselineExempt}） | gallery ${entries.length} | delivered rows ${deliveredRows.length}（round1 ${round1Rows.length} / batch-1 ${batch1Rows.length} / growth ${D}） | 卡片行 ${cardRows} | 已认领 ${claimed} | 基线豁免 ${baselineExempt}`,
      problems,
    );
  }

  // =============================================================================================================
  // [6] keep-UID rows: not in oblique registries, original horizontal card kept in gallery/manifest.json
  // =============================================================================================================
  {
    const problems = [];
    let manifest = manifestOverride ?? null;
    if (!manifest) {
      try {
        manifest = JSON.parse(readFileSync(join(root, MANIFEST_REL), "utf8"));
      } catch (error) {
        problems.push(`无法读取/解析 ${MANIFEST_REL}：${error.message}`);
      }
    }
    const effects = Array.isArray(manifest?.effects) ? manifest.effects : [];
    const sampleById = new Map(registry.samples.map((s) => [s.id, s]));
    const obliqueRefIds = new Set(registry.samples.map((s) => s?.referenceEffectId).filter(Boolean));
    const galleryRefIds = new Set(
      registry.entries.map((entry) => sampleById.get(entry.sampleId)?.referenceEffectId).filter(Boolean),
    );
    let manifestCards = 0;
    let registryHits = 0;
    for (const row of growthKeepRows) {
      if (obliqueRefIds.has(row.uid)) {
        registryHits++;
        problems.push(`${row.uid}（${row.status}）：keep-UID 上游 UID 仍被某个样板 referenceEffectId 引用`);
      }
      if (galleryRefIds.has(row.uid)) {
        registryHits++;
        problems.push(`${row.uid}（${row.status}）：keep-UID 上游 UID 仍注册在 gallery/sources/oblique.mjs 中`);
      }
      const hits = effects.filter((effect) => effect.uid === row.uid || effect.id === row.uid);
      if (hits.length === 0) {
        problems.push(`${row.uid}（${row.status}）：gallery/manifest.json 缺少该上游 UID 的横版卡片（keep-UID 行要求保留原横版条目）`);
        continue;
      }
      if (!hits.some((effect) => effect.perspective !== "oblique")) {
        problems.push(`${row.uid}（${row.status}）：gallery/manifest.json 中只有 oblique 条目，缺少保留的横版卡片`);
        continue;
      }
      manifestCards++;
    }
    addCheck(
      "6",
      "keep-UID 行约束",
      `keep-UID rows ${growthKeepRows.length} | 注册表冲突 ${registryHits} | manifest 横版卡片 ${manifestCards}/${growthKeepRows.length} | manifest ${effects.length} 条`,
      problems,
    );
  }

  // =============================================================================================================
  // [7] pending dispatch partition (original check 6)
  // =============================================================================================================
  {
    const problems = [...batch41Problems];
    const noToken = pendingDispatches.filter((entry) => entry.batches.length === 0).map((entry) => entry.uid);
    const multiToken = pendingDispatches.filter((entry) => entry.batches.length > 1).map((entry) => entry.uid);
    const badBatch = pendingDispatches
      .filter((entry) => entry.batches.some((batch) => !BATCHES.includes(batch)))
      .map((entry) => entry.uid);
    if (noToken.length) problems.push(`pending 行缺少 dispatch 批次：${noToken.slice(0, 5).join(",")}${noToken.length > 5 ? "…" : ""}（${noToken.length}）`);
    if (multiToken.length) problems.push(`pending 行有多个 dispatch 批次：${multiToken.slice(0, 5).join(",")}（${multiToken.length}）`);
    if (badBatch.length) problems.push(`pending 行含未知批次：${badBatch.join(",")}`);
    for (const row of rows) {
      if (row.status === "pending" || !KNOWN_STATUSES.has(row.status)) continue;
      if (/dispatch\s+(G\d+|GP\d+)\]/i.test(row.notes)) problems.push(`非 pending 行 ${row.uid}（${row.status}）仍带 dispatch 标记`);
    }
    const tallySum = Object.values(tally).reduce((a, b) => a + b, 0);
    if (tallySum !== pendingRows.length) problems.push(`dispatch tally 合计 ${tallySum} ≠ pending ${pendingRows.length}`);
    if (Object.keys(tally).sort().join(",") !== [...BATCHES].sort().join(",")) problems.push("dispatch tally 批次集合不完整");
    addCheck(
      "7",
      "pending dispatch 归属",
      `pending ${pendingRows.length} | 唯一归属 ${pendingDispatches.filter((e) => e.batches.length === 1).length} | sum ${tallySum} | §4.1 ${BATCHES.length} 行合计 ${initialTotal} | tally ${JSON.stringify(tally)}`,
      problems,
    );
  }

  // =============================================================================================================
  // [8] §4.4 progress table reconciliation
  // =============================================================================================================
  {
    const problems = [...progressProblems];
    if (progressTables) {
      for (const batch of BATCHES) {
        const row = progressTables.get(batch);
        const expectedInitial = initialByBatch[batch];
        const expectedDelivered = deliveredByBatch[batch];
        const expectedRemaining = tally[batch];
        if (!row) continue;
        if (row.initial !== expectedInitial) problems.push(`§4.4 ${batch} 初始 ${row.initial} ≠ §4.1 ${expectedInitial}`);
        if (row.delivered !== expectedDelivered) problems.push(`§4.4 ${batch} 已交付 ${row.delivered} ≠ 矩阵 growth 行 ${expectedDelivered}`);
        if (row.remaining !== expectedRemaining) problems.push(`§4.4 ${batch} 剩余 ${row.remaining} ≠ pending dispatch tally ${expectedRemaining}`);
        if (row.initial !== row.delivered + row.remaining) {
          problems.push(`§4.4 ${batch}：初始 ${row.initial} ≠ 已交付 ${row.delivered} + 剩余 ${row.remaining}`);
        }
        if (row.delivered < 0 || row.remaining < 0 || row.delivered > row.initial) problems.push(`§4.4 ${batch}：已交付/剩余取值越界`);
      }
      const values = [...progressTables.values()];
      const sumInitial = values.reduce((a, r) => a + r.initial, 0);
      const sumDelivered = values.reduce((a, r) => a + r.delivered, 0);
      const sumRemaining = values.reduce((a, r) => a + r.remaining, 0);
      if (sumInitial !== INITIAL_PENDING) problems.push(`§4.4 Σ初始 ${sumInitial} ≠ ${INITIAL_PENDING}`);
      if (sumDelivered !== D) problems.push(`§4.4 Σ已交付 ${sumDelivered} ≠ D ${D}`);
      if (sumRemaining !== pendingRows.length) problems.push(`§4.4 Σ剩余 ${sumRemaining} ≠ pending ${pendingRows.length}`);
    }
    addCheck(
      "8",
      "§4.4 交付进度对账",
      progressTables
        ? `§4.4 ${progressTables.size}/${BATCHES.length} 行 | Σ初始 ${[...progressTables.values()].reduce((a, r) => a + r.initial, 0)} | Σ已交付 ${[...progressTables.values()].reduce((a, r) => a + r.delivered, 0)} | Σ剩余 ${[...progressTables.values()].reduce((a, r) => a + r.remaining, 0)}`
        : "§4.4 不存在",
      problems,
    );
  }

  // =============================================================================================================
  // [9] §5 next-round exception coverage (original check 7, union with delivered keep-UID rows so it survives G10/GP1)
  // =============================================================================================================
  {
    const problems = [];
    const section = sec5;
    const groupOf = (prefix) =>
      (section ? section.body : [])
        .filter((line) => line.startsWith(`| ${prefix}-`))
        .map((line) => {
          const match = (escCells(line)[1] || "").match(/pixelfx:[a-z0-9-]+\/[a-z0-9-]+/);
          return match ? match[0] : "";
        })
        .filter(Boolean);
    const s1 = groupOf("S1");
    const s2 = groupOf("S2");
    const sky = groupOf("SKY");
    const uw = groupOf("UW");
    const membership = (batch) =>
      rows
        .filter((row) => {
          if (STATUS_BATCH[row.status] === batch) return true;
          if (row.status === "pending") return (pendingByUid.get(row.uid) ?? []).includes(batch);
          return false;
        })
        .map((row) => row.uid)
        .sort();
    const g10 = membership("G10");
    const gp1 = membership("GP1");
    const gp2 = membership("GP2");
    const allNext = [...s1, ...s2, ...sky, ...uw];
    if (s1.length !== 9) problems.push(`§5 S1 ${s1.length} 条（应为 9）`);
    if (s2.length !== 9) problems.push(`§5 S2 ${s2.length} 条（应为 9）`);
    if (!sameSet(uniq([...s1, ...s2]).sort(), g10)) {
      problems.push(`§5 S1+S2 集合与 G10 行不一致（S1+S2 ${uniq([...s1, ...s2]).length} / G10 ${g10.length}）`);
    }
    if (!sameSet(uniq(sky).sort(), gp1)) {
      problems.push(`§5 SKY 集合与 GP1 行不一致（SKY ${uniq(sky).length} / GP1 ${gp1.length}）`);
    }
    if (sky.length !== 5) problems.push(`§5 SKY ${sky.length} 条（应为 5）`);
    if (!sameSet(uniq(uw).sort(), gp2)) problems.push(`§5 UW 集合与 GP2 行不一致（UW ${uniq(uw).length} / GP2 ${gp2.length}）`);
    if (uw.length !== 2) problems.push(`§5 UW ${uw.length} 条（应为 2）`);
    if (uniq(allNext).length !== allNext.length) problems.push(`§5 异常项跨组重复 ${allNext.length - uniq(allNext).length} 条`);
    // every batch-assigned row must have the semantic handling for that batch
    const batchMembers = rows.filter((row) => {
      const assigned = STATUS_BATCH[row.status] ?? (row.status === "pending" ? (pendingByUid.get(row.uid) ?? [])[0] : null);
      return assigned && HANDLING_BY_GROWTH_BATCH[assigned] !== undefined;
    });
    for (const row of batchMembers) {
      const assigned = STATUS_BATCH[row.status] ?? (pendingByUid.get(row.uid) ?? [])[0];
      if (row.handling !== HANDLING_BY_GROWTH_BATCH[assigned]) {
        problems.push(`${row.uid}（${assigned}）：handling ${row.handling} ≠ ${HANDLING_BY_GROWTH_BATCH[assigned]}`);
      }
    }
    addCheck(
      "9",
      "§5 异常项覆盖",
      `S1 ${uniq(s1).length} + S2 ${uniq(s2).length} = ${uniq([...s1, ...s2]).length} vs G10 ${g10.length} | SKY ${uniq(sky).length} vs GP1 ${gp1.length} | UW ${uniq(uw).length} vs GP2 ${gp2.length} | cross-dup ${allNext.length - uniq(allNext).length}`,
      problems,
    );
  }

  // =============================================================================================================
  // [10] §2.1 capability table: dynamic "全部" column (the d/b/p split is a frozen batch-1 snapshot)
  // =============================================================================================================
  {
    const problems = [];
    const capCount = (cap) => {
      const hit = (row) => {
        const main = (row.capText.match(/^(C\d+|NEW-1)/) || [])[1] || "";
        if (main === cap) return true;
        const sec = (row.capText.match(/sec:\s*([^；]+)/) || [])[1] || "";
        return cap === "C8" && sec.split(",").map((s) => s.trim()).includes("C8");
      };
      return rows.filter(hit).length;
    };
    const sec21 = findSection(lines, /^### 2\.1 /, /^### 2\.2 /);
    const capLines = (sec21 ? sec21.body : [])
      .filter((line) => /^\| C\d+ /.test(line))
      .map((line) => {
        const cells = escCells(line);
        const match = String(cells[4] ?? "").match(/(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)/);
        return { cap: cells[0].split(" ")[0], counts: match ? match.slice(1).map(Number) : [], line };
      });
    if (capLines.length !== 10) problems.push(`§2.1 能力行 ${capLines.length} 行（应为 10）`);
    for (const row of capLines) {
      if (row.counts.length !== 4) {
        problems.push(`§2.1 ${row.cap}：计数列格式异常`);
        continue;
      }
      const [all, d, b, p] = row.counts;
      if (all !== capCount(row.cap)) problems.push(`§2.1 ${row.cap} 全部 ${all} ≠ §3 主能力分布 ${capCount(row.cap)}`);
      if (d + b + p !== all) problems.push(`§2.1 ${row.cap}：${d}+${b}+${p} ≠ ${all}（batch-1 冻结快照）`);
    }
    const sumAll = capLines.reduce((a, row) => a + (row.counts[0] || 0), 0);
    addCheck(
      "10",
      "§2.1 能力表「全部」列",
      `能力行 ${capLines.length}/10 | 「全部」合计 ${sumAll}（主能力分布，不含 5 条 index-only）| d/b/p 为冻结快照`,
      problems,
    );
  }

  // =============================================================================================================
  // [11] summary constants (original check 8)
  // =============================================================================================================
  {
    const problems = [];
    const totalCell = rowByLabel(sec01, "上游特效总数");
    const loopCell = rowByLabel(sec01, "上游 loop:true");
    const multiCell = rowByLabel(sec01, "anchor 含 multi-target");
    const evidenceCell = rowByLabel(sec01, "证据深度 [R] / [C] / [P]");
    const summaryNums = {
      total: totalCell ? numOf(totalCell[1]) : NaN,
      loop: loopCell ? numOf(loopCell[1]) : NaN,
      multi: multiCell ? numOf(multiCell[1]) : NaN,
      evidence: evidenceCell ? numsOf(evidenceCell[1]) : [],
    };
    const loopRows = rows.filter((row) => /^loop /.test(row.loopCell)).length;
    const multiRows = rows.filter((row) => row.anchor.includes("multi-target")).length;
    const ev = { R: 0, C: 0, P: 0 };
    for (const row of rows) {
      const match = row.notes.match(/\[(R|C|P);/);
      if (match) ev[match[1]] += 1;
    }
    if (summaryNums.total !== 244) problems.push(`§0.1 总数 ${summaryNums.total}（应为 244）`);
    if (summaryNums.loop !== 108) problems.push(`§0.1 上游 loop ${summaryNums.loop}（应为 108）`);
    if (loopRows !== 108) problems.push(`§3 loop 行 ${loopRows}（应为 108）`);
    if (summaryNums.multi !== 2) problems.push(`§0.1 multi-target ${summaryNums.multi}（应为 2）`);
    if (multiRows !== 2) problems.push(`§3 anchor multi-target 行 ${multiRows}（应为 2）`);
    if (JSON.stringify(summaryNums.evidence) !== JSON.stringify([ev.R, ev.C, ev.P])) {
      problems.push(`§0.1 证据深度 ${summaryNums.evidence.join("/")} ≠ 矩阵 [R;]=${ev.R} [C;]=${ev.C} [P;]=${ev.P}`);
    }
    if (JSON.stringify([ev.R, ev.C, ev.P]) !== JSON.stringify([42, 42, 160])) {
      problems.push(`矩阵证据等级 ${ev.R}/${ev.C}/${ev.P}（应为 42/42/160）`);
    }
    addCheck(
      "11",
      "摘要常量",
      `total ${summaryNums.total} | loop ${summaryNums.loop}/${loopRows} | multi-target ${summaryNums.multi}/${multiRows} | evidence R${ev.R} C${ev.C} P${ev.P}`,
      problems,
    );
  }

  // =============================================================================================================
  // [12] guardrails: growth status batch vs §4.4 已交付; §0.1 合计对账 arithmetic
  // =============================================================================================================
  {
    const problems = [];
    // status word -> §4.4 已交付 tally must agree (recomputed from status cells)
    const statusTally = Object.fromEntries(BATCHES.map((b) => [b, 0]));
    for (const row of growthRows) {
      const batch = STATUS_BATCH[row.status];
      if (!batch) problems.push(`${row.uid}：growth status ${row.status} 无法映射到 §4.4 批次`);
      else statusTally[batch] += 1;
    }
    if (progressTables) {
      for (const batch of BATCHES) {
        const row = progressTables.get(batch);
        if (!row) continue;
        if (row.delivered !== statusTally[batch]) {
          problems.push(`护栏：${batch} 的 growth 状态行 ${statusTally[batch]} ≠ §4.4 已交付 ${row.delivered}`);
        }
      }
    } else {
      problems.push("护栏：§4.4 表不存在，无法核对 growth 状态批次");
    }
    // §0.1 「合计对账」 row arithmetic; accepts literal numbers or the symbolic terms D/P (e.g. "2 + 20 + 1 + D + P = 244")
    const reconcileRow = rowByLabel(sec01, "合计对账");
    if (!reconcileRow) {
      problems.push("§0.1 缺少「合计对账」行");
    } else {
      const total = numOf(reconcileRow[1]);
      if (total !== 244) problems.push(`§0.1 合计对账数量 ${total}（应为 244）`);
      const expression = String(reconcileRow[2] ?? "").replace(/\*/g, "").trim();
      const eqIndex = expression.indexOf("=");
      if (eqIndex < 0) {
        problems.push(`§0.1 合计对账说明无法解析算式（缺少 =）：${expression}`);
      } else {
        const lhs = expression.slice(0, eqIndex);
        const rhs = Number((expression.slice(eqIndex + 1).match(/\d+/) || [])[0]);
        let sum = 0;
        const unknown = [];
        for (const token of lhs.split("+").map((s) => s.trim()).filter(Boolean)) {
          if (/^\d+$/.test(token)) {
            sum += Number(token);
            continue;
          }
          const symbolic = token.match(/^(D|P)(?:\s*[（(]\s*(\d+)\s*[)）])?$/);
          if (symbolic) {
            const value = symbolic[1] === "D" ? D : pendingRows.length;
            if (symbolic[2] !== undefined && Number(symbolic[2]) !== value) {
              problems.push(`§0.1 合计对账 ${symbolic[1]} 的括号值 ${symbolic[2]} ≠ 矩阵实际 ${value}`);
            }
            sum += value;
            continue;
          }
          unknown.push(token);
        }
        if (unknown.length) {
          problems.push(`§0.1 合计对账算式含无法识别的项：${unknown.join(" + ")}（支持数字 / D / P，例：2 + 20 + 1 + D + P = 244）`);
        }
        if (!Number.isNaN(rhs)) {
          if (sum !== rhs) problems.push(`§0.1 合计对账算式左右不等：${sum} ≠ ${rhs}`);
          if (rhs !== 244) problems.push(`§0.1 合计对账算式右侧 ${rhs}（应为 244）`);
        } else {
          problems.push(`§0.1 合计对账算式右侧不是数字：${expression}`);
        }
      }
    }
    // global delivery identity: 2 + 21 + D + P = 244 and P = 221 - D
    if (2 + 21 + D + pendingRows.length !== 244) problems.push(`2 + 21 + D + P = ${2 + 21 + D + pendingRows.length} ≠ 244`);
    if (pendingRows.length !== INITIAL_PENDING - D) problems.push(`P ${pendingRows.length} ≠ 221 - D（D=${D}）`);
    addCheck(
      "12",
      "交付护栏/§0.1 算术",
      `growth 状态批次 tally = §4.4 已交付 | §0.1 合计对账 244 | 2 + 21 + ${D} + ${pendingRows.length} = ${2 + 21 + D + pendingRows.length} | P = 221 - D`,
      problems,
    );
  }

  // ---- final result ------------------------------------------------------------------------------------------
  const failed = checks.filter((check) => !check.ok);
  const summary = {
    ok: failed.length === 0,
    doc: DOC_REL,
    upstreamIds: upstreamIds.length,
    rows: rows.length,
    round1: round1Rows.length,
    batch1: { total: batch1Rows.length, spatial: batch1SpatialRows.length, keepUid: batch1KeepRows.length },
    growthDelivered: D,
    growthSpatial: growthSpatialRows.length,
    growthKeepUid: growthKeepRows.length,
    pending: pendingRows.length,
    pendingByBatch: tally,
    deliveredByBatch,
    samples: registry.samples.length,
    galleryEntries: registry.entries.length,
    claimedSamples: registry.claimed ?? 0,
    baselineExemptSamples: registry.baselineExempt ?? 0,
    evidence: (() => {
      const ev = { R: 0, C: 0, P: 0 };
      for (const row of rows) {
        const match = row.notes.match(/\[(R|C|P);/);
        if (match) ev[match[1]] += 1;
      }
      return ev;
    })(),
    failedChecks: failed.map((check) => check.id),
  };
  return { ok: summary.ok, prereqMissing: [], checks, summary };
}

// ---------------------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------------------

function displayWidth(text) {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0);
    const wide =
      (code >= 0x1100 && code <= 0x115f) ||
      code === 0x2329 ||
      code === 0x232a ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x20000 && code <= 0x3fffd);
    width += wide ? 2 : 1;
  }
  return width;
}

function padDisplay(text, width) {
  return text + " ".repeat(Math.max(0, width - displayWidth(text)));
}

function summarizeLine(summary) {
  return (
    `rows=${summary.rows}; upstreamIds=${summary.upstreamIds}; pending=${summary.pending}; ` +
    `growthDelivered=${summary.growthDelivered}; samples=${summary.samples}; galleryEntries=${summary.galleryEntries}`
  );
}

function printHuman(result) {
  const { checks, summary } = result;
  const total = checks.length;
  process.stdout.write(`verify-matrix — ${DOC_REL}\n`);
  checks.forEach((check, index) => {
    process.stdout.write(`[${index + 1}/${total}] ${padDisplay(check.title, 26)} ${check.detail}${check.ok ? "" : "   <-- FAIL"}\n`);
    if (!check.ok) {
      check.problems.slice(0, 8).forEach((problem) => process.stdout.write(`        · ${problem}\n`));
      if (check.problems.length > 8) process.stdout.write(`        · … 另有 ${check.problems.length - 8} 条\n`);
    }
  });
  const failed = checks.filter((check) => !check.ok);
  if (failed.length === 0) {
    process.stdout.write(`OK — ${total}/${total} checks passed; ${summarizeLine(summary)}\n`);
  } else {
    process.stdout.write(
      `FAIL — ${failed.length}/${total} checks failed: ${failed.map((check) => `[${check.id}] ${check.title}`).join("；")}; ${summarizeLine(summary)}\n`,
    );
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
})();

if (isMain) {
  const json = process.argv.includes("--json");
  const result = await verifyMatrix({ root: DEFAULT_ROOT });
  if (result.prereqMissing && result.prereqMissing.length) {
    for (const missing of result.prereqMissing) process.stderr.write(`[verify-matrix] 前置条件缺失：${missing.message}\n`);
    process.exit(2);
  }
  if (json) {
    process.stdout.write(JSON.stringify({ ok: result.ok, checks: result.checks, summary: result.summary }, null, 2) + "\n");
  } else {
    printHuman(result);
  }
  process.exit(result.ok ? 0 : 1);
}