// Merge the per-investigation JSON fragments into the tracked data set, validate it against the fixed catalog
// handoff snapshot, compute catalog-alignment statistics by unique catalog IDs, and write the summary.
//
//   node work/composition/scan/build-data.mjs            # merge + validate + write data/{assets,projects,summary}.json
//   node work/composition/scan/build-data.mjs --check    # validate only; exit 1 if the committed data is stale/invalid
//
// Inputs (all tracked, no search of ignored temp dirs):
//   data/pixelfx-assets.json, data/pixelfx-project.json
//   data/jeff-assets.json, data/jeff-project.json
//   data/reference-assets-pixel.json, data/reference-projects-pixel.json
//   data/reference-assets-other.json, data/reference-projects-other.json
//   data/catalog-handoff.json   fixed snapshot derived from the intake catalog (explicit commit)
//   data/catalog-mapping.json   curated catalog-ID mapping for every previously unmatched asset
// Outputs (tracked): data/assets.json, data/projects.json, data/summary.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WT = resolve(HERE, "..", "..", "..");
const DATA = join(WT, "work", "composition", "data");
const CHECK = process.argv.includes("--check");
const PIXELFX_COMMIT = "5294518ce7c72e48b6100a744596e0acf57f2826";

const ASSET_FILES = ["pixelfx-assets.json", "jeff-assets.json", "reference-assets-pixel.json", "reference-assets-other.json"];
const PROJECT_FILES = ["pixelfx-project.json", "jeff-project.json", "reference-projects-pixel.json", "reference-projects-other.json"];
const CATALOG_HANDOFF_FILE = "catalog-handoff.json";
const CATALOG_MAPPING_FILE = "catalog-mapping.json";

const CATEGORIES = new Set(["overall", "layered", "choreographed", "unverified"]);
const DEPTHS = new Set(["source", "batch", "sample"]);
const STYLES = new Set(["pixel", "cartoon", "realistic", "other", "unknown"]);
const STATUSES = new Set(["available", "reference-only", "blocked"]);
const DISPOSITIONS = new Set(["asset-library", "engine", "editor", "tutorial", "collection", "duplicate", "shader-lib", "demo", "framework", "particle-lib", "runtime", "postfx", "library", "tooling", "samples"]);

// One row per de-duplicated project in docs/07-vfx-reference-projects.md (46 rows: pixel 10 + 2d 8 + 3d 11 +
// anim 4 + tools 3 + learn 10). The 47th catalog project (code-fx self) is intentionally out of scope.
const EXPECTED = [
  ["pixelfx", "pixel", "https://github.com/patch-gg/pixelfx"],
  ["jeff-fx-forge", "pixel", "https://github.com/jeffstudio-dev/Jeff-FX-forge"],
  ["pixel-composer", "pixel", "https://github.com/Ttanasart-pt/Pixel-Composer"],
  ["pixel-vfx-codex", "pixel", "https://github.com/888wing/pixel-vfx-codex"],
  ["spritefx", "pixel", "https://github.com/HoangLong256/spritefx"],
  ["beanfx", "pixel", "https://github.com/baenv/beanfx"],
  ["pixelbolt", "pixel", "https://github.com/skulitom/Pixelbolt"],
  ["sprite-glow", "pixel", "https://github.com/elringus/sprite-glow"],
  ["pixelforge-ai", "pixel", "https://github.com/Suturobery/pixelforge-ai"],
  ["pixel-water-demo", "pixel", "https://github.com/winkidney/pixel-art-water-vfx-demo"],
  ["pixi", "2d", "https://github.com/pixijs/pixijs"],
  ["phaser", "2d", "https://github.com/phaserjs/phaser"],
  ["tsparticles", "2d", "https://github.com/tsparticles/tsparticles"],
  ["canvas-confetti", "2d", "https://github.com/catdad/canvas-confetti"],
  ["proton", "2d", "https://github.com/drawcall/Proton"],
  ["phenomenon", "2d", "https://github.com/vaneenige/phenomenon"],
  ["pixi-filters", "2d", "https://github.com/pixijs/filters"],
  ["pixi-particles", "2d", "https://github.com/pixijs-userland/particle-emitter"],
  ["three", "3d", "https://github.com/mrdoob/three.js"],
  ["babylon", "3d", "https://github.com/BabylonJS/Babylon.js"],
  ["playcanvas", "3d", "https://github.com/playcanvas/engine"],
  ["postprocessing", "3d", "https://github.com/pmndrs/postprocessing"],
  ["regl", "3d", "https://github.com/regl-project/regl"],
  ["ogl", "3d", "https://github.com/oframe/ogl"],
  ["three-nebula", "3d", "https://github.com/creativelifeform/three-nebula"],
  ["three-quarks", "3d", "https://github.com/Alchemist0823/three.quarks"],
  ["vfx-js", "3d", "https://github.com/fand/vfx-js"],
  ["shader-particle-engine", "3d", "https://github.com/squarefeet/ShaderParticleEngine"],
  ["the-forge", "3d", "https://github.com/ConfettiFX/The-Forge"],
  ["lottie", "anim", "https://github.com/airbnb/lottie-web"],
  ["spine", "anim", "https://github.com/EsotericSoftware/spine-runtimes"],
  ["rive", "anim", "https://github.com/rive-app/rive-flutter"],
  ["rive-react", "anim", "https://github.com/rive-app/rive-react"],
  ["effekseer", "tools", "https://github.com/effekseer/Effekseer"],
  ["particle-editor", "tools", "https://github.com/pixijs-userland/particle-emitter-editor"],
  ["phaser-particle-editor", "tools", "https://github.com/koreezgames/phaser3-particle-editor"],
  ["thebookofshaders", "learn", "https://github.com/patriciogonzalezvivo/thebookofshaders"],
  ["3d-shaders", "learn", "https://github.com/lettier/3d-game-shaders-for-beginners"],
  ["awesome-creative", "learn", "https://github.com/terkelg/awesome-creative-coding"],
  ["keijiro-skinner", "learn", "https://github.com/keijiro/Skinner"],
  ["keijiro-kino", "learn", "https://github.com/keijiro/Kino"],
  ["keijiro-kino-glitch", "learn", "https://github.com/keijiro/KinoGlitch"],
  ["keijiro-noise", "learn", "https://github.com/keijiro/NoiseShader"],
  ["keijiro-klak", "learn", "https://github.com/keijiro/Klak"],
  ["awesome-unity-shader", "learn", "https://github.com/QianMo/Awesome-Unity-Shader"],
  ["shaders", "learn", "https://github.com/shader-effects-inc/shaders"],
].map(([id, section, repo]) => ({ id, section, repo }));

const BASELINE = { pixelfx: 244, "jeff-fx-forge": 31, "pixel-vfx-codex": 138 };

const problems = [];
const warnings = [];
const fail = (msg) => problems.push(msg);
const warn = (msg) => warnings.push(msg);

const readJson = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const asArray = (value, what) => {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    for (const key of ["assets", "projects", "items", "effects"]) if (Array.isArray(value[key])) return value[key];
    if ("id" in value) return [value];
  }
  throw new Error(`${what}: expected an array, an {assets|projects:[]} object, or a single record`);
};
const isFullSha = (s) => typeof s === "string" && /^[0-9a-f]{40}$/i.test(s);

// Local paths captured in evidence commands are normalized to placeholders so the committed data is identical
// whichever worktree (and Windows/Unix checkout) regenerates it.
const MAIN_WT = resolve(WT, "..", "..", "code-fx");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const portable = (value) => {
  if (typeof value !== "string") return value;
  let out = value
    .replace(/[A-Za-z]:[\\/][^"']*?[\\/]code-fx-worktrees[\\/][^\\/"'\s]+/g, "<WT>")
    .replace(/[A-Za-z]:[\\/][^"']*?[\\/]code-fx(?=[\\/"'\s]|$)/g, "<MAIN_WT>");
  for (const [prefix, token] of [
    [WT, "<WT>"],
    [WT.replaceAll("\\", "/"), "<WT>"],
    [MAIN_WT, "<MAIN_WT>"],
    [MAIN_WT.replaceAll("\\", "/"), "<MAIN_WT>"],
  ]) {
    if (!prefix) continue;
    const re = new RegExp(escapeRe(prefix) + (token === "<WT>" ? "(?=[\\\\/\\s\"']|$)" : "(?![-\\w])"), "g");
    out = out.replace(re, token);
  }
  return out;
};
const portableEvidence = (evidence) =>
  (evidence ?? []).map((ev) => ({
    ...ev,
    ...(ev.note !== undefined ? { note: portable(ev.note) } : {}),
    ...(ev.command !== undefined ? { command: portable(ev.command) } : {}),
  }));

// ---------------------------------------------------------------- catalog handoff & mapping ---------------------------------

const handoffPath = join(DATA, CATALOG_HANDOFF_FILE);
const mappingPath = join(DATA, CATALOG_MAPPING_FILE);
if (!existsSync(handoffPath)) fail(`missing tracked catalog snapshot ${CATALOG_HANDOFF_FILE} (run scan/extract-catalog-handoff.mjs with an explicit --catalog path)`);
if (!existsSync(mappingPath)) fail(`missing tracked catalog mapping ${CATALOG_MAPPING_FILE} (run scan/build-catalog-mapping.mjs)`);
const handoff = existsSync(handoffPath) ? readJson(handoffPath) : null;
const mapping = existsSync(mappingPath) ? readJson(mappingPath) : null;

const catalogById = new Map();
if (handoff) {
  if (!handoff.projects || !Array.isArray(handoff.projects)) fail("catalog-handoff.json: missing projects[]");
  for (const cp of handoff.projects ?? []) catalogById.set(cp.id, cp);
  const refIds = [...catalogById.keys()].filter((id) => id !== "code-fx");
  for (const id of refIds) if (!EXPECTED.some((e) => e.id === id)) fail(`catalog handoff has project ${id} not in docs/07 de-duplicated list`);
  for (const e of EXPECTED) if (!catalogById.has(e.id)) fail(`project ${e.id} missing from catalog handoff`);
  if (!isFullSha(handoff.handoff?.commit)) fail("catalog-handoff.json: handoff.commit must be a full SHA");
  if (!Number.isInteger(handoff.handoff?.projects)) fail("catalog-handoff.json: handoff.projects missing");
  const effTotalRef = [...catalogById.values()].filter((p) => p.id !== "code-fx").reduce((n, p) => n + (p.effects?.length ?? 0), 0);
  const effTotalAll = [...catalogById.values()].reduce((n, p) => n + (p.effects?.length ?? 0), 0);
  if (handoff.handoff?.effects !== undefined && handoff.handoff.effects !== effTotalAll) warn(`catalog handoff effects mismatch: header ${handoff.handoff.effects} vs projects ${effTotalAll}`);
  if (handoff.handoff?.projects !== undefined && handoff.handoff.projects !== catalogById.size) warn(`catalog handoff projects mismatch: header ${handoff.handoff.projects} vs projects ${catalogById.size}`);
  void effTotalRef;
}
if (mapping) {
  if (mapping.handoff?.commit !== handoff?.handoff?.commit) fail(`catalog-mapping.json commit ${mapping.handoff?.commit} != catalog-handoff commit ${handoff?.handoff?.commit}`);
  if (!Array.isArray(mapping.rows)) fail("catalog-mapping.json: rows[] missing");
}

// catalog-only lookups
const catalogIdsByProject = new Map();
for (const [pid, cp] of catalogById) catalogIdsByProject.set(pid, new Set((cp.effects ?? []).map((e) => e.id)));
const catalogEntry = (pid, id) => (catalogById.get(pid)?.effects ?? []).find((e) => e.id === id);

// ---------------------------------------------------------------- fragments --------------------------------------------------

const loadFragments = () => {
  const assets = [];
  const projects = [];
  for (const name of ASSET_FILES) {
    const file = join(DATA, name);
    if (!existsSync(file)) {
      fail(`missing input ${name}`);
      continue;
    }
    for (const a of asArray(readJson(file), name)) assets.push({ ...a, _file: name });
  }
  for (const name of PROJECT_FILES) {
    const file = join(DATA, name);
    if (!existsSync(file)) {
      fail(`missing input ${name}`);
      continue;
    }
    for (const p of asArray(readJson(file), name)) projects.push({ ...p, _file: name });
  }
  return { assets, projects };
};
const { assets, projects } = loadFragments();

// ---------------------------------------------------------------- project validation -----------------------------------------

const expectedById = new Map(EXPECTED.map((p) => [p.id, p]));
const projectById = new Map();
for (const p of projects) {
  if (!p.id) fail(`project without id in ${p._file}`);
  if (projectById.has(p.id)) fail(`duplicate project id: ${p.id}`);
  projectById.set(p.id, p);
  if (!isFullSha(p.commit) && p.status !== "blocked") fail(`${p.id}: commit must be a full 40-char SHA`);
  if (!STATUSES.has(p.status)) fail(`${p.id}: bad status ${p.status}`);
  if (!DISPOSITIONS.has(p.disposition)) fail(`${p.id}: bad disposition ${p.disposition}`);
  if (!Number.isInteger(p.enumeration?.total) || p.enumeration.total < 0) fail(`${p.id}: enumeration.total must be a non-negative integer`);
  if (!p.checked?.scope) fail(`${p.id}: checked.scope is required`);
  if (!Array.isArray(p.checked?.samplePaths)) fail(`${p.id}: checked.samplePaths must be an array`);
  if (typeof p.remaining !== "string") fail(`${p.id}: remaining must be a string`);
}
for (const e of EXPECTED) {
  const p = projectById.get(e.id);
  if (!p) fail(`missing project record: ${e.id}`);
  else {
    if (p.section !== e.section) fail(`${e.id}: section ${p.section} != ${e.section}`);
    if ((p.repo ?? "").replace(/\.git$/, "").replace(/\/$/, "") !== e.repo) fail(`${e.id}: repo ${p.repo} != ${e.repo}`);
  }
}
for (const id of projectById.keys()) if (!expectedById.has(id)) fail(`unexpected project record: ${id}`);

// catalog status/commit/enumeration reconciliation (catalog is the authority for the final handoff)
const reconcile = new Map();
for (const [id, cp] of catalogById) {
  if (id === "code-fx") continue;
  const mine = projectById.get(id);
  if (!mine) continue;
  const usable = cp.status === "available" || cp.status === "reference-only";
  reconcile.set(id, {
    status: usable ? cp.status : mine.status,
    total: usable && Array.isArray(cp.effects) ? cp.effects.length : mine.enumeration?.total ?? 0,
    studyTotal: mine.enumeration?.total ?? 0,
    catalogStatus: cp.status,
  });
}
for (const [id, cp] of catalogById) {
  if (id === "code-fx" || cp.status === "blocked") continue;
  const mine = projectById.get(id);
  if (mine && cp.commit && mine.commit !== cp.commit) fail(`${id}: commit ${mine.commit} != catalog handoff commit ${cp.commit}`);
}
for (const [id, total] of Object.entries(BASELINE)) {
  const p = projectById.get(id);
  if (p && p.enumeration?.total !== total) fail(`${id}: enumeration.total ${p.enumeration?.total} != baseline ${total}`);
}

// ---------------------------------------------------------------- asset validation -------------------------------------------

const assetById = new Map();
for (const a of assets) {
  const where = `${a._file}:${a.id ?? "<no id>"}`;
  if (!a.id) fail(`${where}: missing id`);
  if (assetById.has(a.id)) fail(`duplicate asset id: ${a.id}`);
  assetById.set(a.id, a);
  if (!a.projectId || !projectById.has(a.projectId)) fail(`${where}: projectId ${a.projectId} has no project record`);
  if (!a.effectId) fail(`${where}: missing effectId`);
  if (a.id !== `${a.projectId}:${a.effectId}`) fail(`${where}: id must be "<projectId>:<effectId>"`);
  if (!a.name) fail(`${where}: missing name`);
  if (!STYLES.has(a.style)) fail(`${where}: bad style ${a.style}`);
  if (!CATEGORIES.has(a.category)) fail(`${where}: bad category ${a.category}`);
  if (!DEPTHS.has(a.depth)) fail(`${where}: bad depth ${a.depth}`);
  if (!isFullSha(a.commit)) fail(`${where}: commit must be a full 40-char SHA`);
  if (typeof a.sourcePath !== "string" || a.sourcePath.startsWith("/") || /^[A-Za-z]:/.test(a.sourcePath)) fail(`${where}: sourcePath must be repo-relative`);
  if (typeof a.reason !== "string" || a.reason.length < 8) fail(`${where}: reason required`);
  if (!Array.isArray(a.evidence) || a.evidence.length === 0) fail(`${where}: at least one evidence item is required`);
  for (const ev of a.evidence ?? []) {
    if (!ev?.path) fail(`${where}: evidence item without path`);
    if (ev?.lines !== undefined && !/^\d+(-\d+)?$/.test(String(ev.lines))) fail(`${where}: bad evidence lines ${ev.lines}`);
  }
  if (!a.features || typeof a.features !== "object") fail(`${where}: features object required`);
  if (a.category === "choreographed") {
    if (!Array.isArray(a.subEffects) || a.subEffects.length === 0) fail(`${where}: choreographed needs subEffects[]`);
    if (a.arrangement !== "multi" && a.arrangement !== "single") fail(`${where}: bad arrangement`);
    if (a.subEffectCount !== a.subEffects.length) fail(`${where}: subEffectCount != subEffects.length`);
    for (const s of a.subEffects) {
      if (!s.id || !s.entry) fail(`${where}: subEffect needs id + entry`);
      if (!Number.isFinite(s.t)) fail(`${where}: subEffect t must be numeric`);
      if (s.until !== null && !Number.isFinite(s.until)) fail(`${where}: subEffect until must be number|null`);
      if (s.t < 0) fail(`${where}: subEffect t < 0`);
    }
  } else {
    if (a.subEffectCount && a.subEffectCount !== 0) fail(`${where}: non-choreographed subEffectCount must be 0`);
    if (Array.isArray(a.subEffects) && a.subEffects.length) fail(`${where}: non-choreographed must not list subEffects`);
    if (a.arrangement && a.arrangement !== "none") fail(`${where}: non-choreographed arrangement must be none`);
  }
  if (a.category === "unverified" && !(a.notes || a.reason)) fail(`${where}: unverified asset must say what evidence is missing`);
  const cm = a.catalogMapping;
  if (cm) {
    if (!["adopted", "mapped", "research-extra"].includes(cm.status)) fail(`${where}: bad catalogMapping.status ${cm.status}`);
    if (!Array.isArray(cm.catalogEffectIds)) fail(`${where}: catalogMapping.catalogEffectIds must be an array`);
    if (cm.status !== "research-extra" && !cm.catalogEffectIds.length) fail(`${where}: mapped asset needs catalogEffectIds`);
    if (cm.status !== "research-extra" && cm.catalogCommit !== handoff?.handoff?.commit) fail(`${where}: catalogMapping.catalogCommit != handoff commit`);
    for (const cid of cm.catalogEffectIds) {
      if (!catalogIdsByProject.get(a.projectId)?.has(cid)) fail(`${where}: catalogMapping id ${cid} not in catalog for ${a.projectId}`);
    }
    if (cm.status === "adopted" && cm.adoptedEffectId !== a.effectId) fail(`${where}: adoptedEffectId ${cm.adoptedEffectId} != effectId ${a.effectId}`);
  }
}
// cross-reference sub-effect ids
for (const a of assets) for (const s of a.subEffects ?? []) if (!assetById.has(s.id)) fail(`${a.id}: subEffect ${s.id} has no asset entry`);

// ---------------------------------------------------------------- mapping validation -----------------------------------------

const mappingByLocal = new Map();
for (const row of mapping?.rows ?? []) mappingByLocal.set(row.localAssetId, row);
const unverifiedMappings = [];
// every asset either already uses a catalog id, or was mapped, or is explicitly a research extra
for (const a of assets) {
  const direct = catalogIdsByProject.get(a.projectId)?.has(a.effectId);
  if (direct) continue;
  const cm = a.catalogMapping;
  if (!cm) fail(`${a.id}: id not in catalog and no catalogMapping (run scan/apply-catalog-mapping.mjs)`);
  else if (cm.status !== "research-extra" && !cm.catalogEffectIds) fail(`${a.id}: mapped asset without catalogEffectIds`);
}
for (const row of mapping?.rows ?? []) {
  const a = assetById.get(row.localAssetId) ?? [...assetById.values()].find((x) => x.catalogMapping?.localAssetId === row.localAssetId);
  if (!a) fail(`mapping row ${row.localAssetId}: asset not found (renamed?)`);
  if (!row.catalogEffectIds) continue;
  if (row.decision === "research-extra") continue;
  for (const cid of row.catalogEffectIds) if (!catalogIdsByProject.get(row.projectId)?.has(cid)) fail(`mapping row ${row.localAssetId}: catalog id ${cid} missing`);
  if (row.decision === "adopt-catalog-id") {
    const expectedNew = `${row.projectId}:${row.newEffectId}`;
    if (a && a.id !== expectedNew) fail(`mapping row ${row.localAssetId}: expected adopted id ${expectedNew}, asset is ${a.id}`);
  }
  if (row.decision === "unverified") {
    unverifiedMappings.push({ localAssetId: row.localAssetId, projectId: row.projectId, catalogEffectIds: row.catalogEffectIds, missing: row.verification?.missing ?? "未说明" });
    continue;
  }
  // every proven mapping row must carry concrete, commit-pinned evidence and a verified state
  if (!Array.isArray(row.evidence) || !row.evidence.length) fail(`mapping row ${row.localAssetId}: evidence[] missing (run scan/enrich-catalog-mapping.mjs)`);
  if (row.verification?.status !== "verified") fail(`mapping row ${row.localAssetId}: verification.status is not "verified"`);
  for (const ev of row.evidence ?? []) {
    if (!ev.path) fail(`mapping row ${row.localAssetId}: evidence.path missing`);
    if (!isFullSha(ev.commit)) fail(`mapping row ${row.localAssetId}: evidence.commit must be a full SHA`);
    if (a && ev.commit !== a.commit) fail(`mapping row ${row.localAssetId}: evidence.commit ${ev.commit} != asset commit ${a.commit}`);
    if (!/^\d+(-\d+)?$/.test(String(ev.lines ?? ""))) fail(`mapping row ${row.localAssetId}: evidence.lines must be "N" or "N-M"`);
    if (!ev.identifier) fail(`mapping row ${row.localAssetId}: evidence.identifier missing`);
    const dir = row.projectId === "pixelfx" ? join(WT, "references", "pixelfx") : join(WT, "work", "reference", row.projectId);
    if (existsSync(dir) && !existsSync(join(dir, ev.path))) warn(`mapping row ${row.localAssetId}: evidence path missing in local checkout: ${ev.path}`);
  }
}

// ---------------------------------------------------------------- catalog statistics ----------------------------------------

// unique catalog key = "<projectId>:<catalogEffectId>"; duplicate redistributions (pixelforge-ai) are a separate
// deduction and never count as a gap for the canonical projects.
const catalogKeySet = new Set();
const duplicateKeySet = new Set();
for (const [pid, cp] of catalogById) {
  if (pid === "code-fx") continue;
  for (const e of cp.effects ?? []) {
    if (e.recommendedUse === "duplicate") duplicateKeySet.add(`${pid}:${e.id}`);
    else catalogKeySet.add(`${pid}:${e.id}`);
  }
}
// matched unique catalog keys: direct effectId or catalogMapping, each key counted once
const matchedKeysByProject = new Map();
const addMatched = (pid, keys) => {
  if (!matchedKeysByProject.has(pid)) matchedKeysByProject.set(pid, new Set());
  const set = matchedKeysByProject.get(pid);
  for (const k of keys) set.add(`${pid}:${k}`);
};
for (const a of assets) {
  const row = a.catalogMapping ? mappingByLocal.get(a.catalogMapping.localAssetId) : null;
  if (row) {
    if ((row.decision === "adopt-catalog-id" || row.decision === "keep-local-id") && row.verification?.status === "verified") addMatched(a.projectId, row.catalogEffectIds);
    continue;
  }
  if (catalogIdsByProject.get(a.projectId)?.has(a.effectId)) addMatched(a.projectId, [a.effectId]);
}
const researchOnlyAssets = assets.filter((a) => {
  const row = a.catalogMapping ? mappingByLocal.get(a.catalogMapping.localAssetId) : null;
  if (row) return row.decision === "research-extra";
  return !catalogIdsByProject.get(a.projectId)?.has(a.effectId);
});

const byProject = EXPECTED.map((e) => {
  const p = projectById.get(e.id);
  const cp = catalogById.get(e.id);
  const r = reconcile.get(e.id);
  const list = assets.filter((a) => a.projectId === e.id);
  const count = (pred) => list.filter(pred).length;
  const effects = cp?.effects ?? [];
  const validKeys = effects.filter((x) => x.recommendedUse !== "duplicate").map((x) => `${e.id}:${x.id}`);
  const duplicateKeys = effects.filter((x) => x.recommendedUse === "duplicate").map((x) => `${e.id}:${x.id}`);
  const matched = matchedKeysByProject.get(e.id) ?? new Set();
  const matchedValid = validKeys.filter((k) => matched.has(k));
  const researchOnly = list.filter((a) => {
    if (a.catalogMapping?.status === "research-extra") return true;
    if (catalogIdsByProject.get(a.projectId)?.has(a.effectId)) return false;
    if (a.catalogMapping && a.catalogMapping.status !== "research-extra") return false;
    return true;
  }).length;
  return {
    id: e.id,
    section: e.section,
    repo: e.repo,
    status: r?.status ?? p?.status ?? "missing",
    disposition: p?.disposition ?? "missing",
    commit: p?.commit ?? null,
    catalog: cp
      ? {
          status: cp.status,
          commit: cp.commit,
          total: effects.length,
          valid: validKeys.length,
          duplicates: duplicateKeys.length,
          matchedUnique: matchedValid.length,
          notItemized: validKeys.length - matchedValid.length,
        }
      : null,
    studyEnumerated: p?.enumeration?.total ?? 0,
    inventory: list.length,
    researchOnly,
    classified: count((a) => a.category !== "unverified"),
    unverified: count((a) => a.category === "unverified"),
    depth: {
      source: count((a) => a.depth === "source"),
      batch: count((a) => a.depth === "batch"),
      sample: count((a) => a.depth === "sample"),
    },
    unitemized: cp ? validKeys.length - matchedValid.length : 0,
    notes: portable(p?.notes ?? ""),
    remaining: portable(p?.remaining ?? ""),
  };
});

const sum = (rows, key) => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
const byCategory = Object.fromEntries([...CATEGORIES].map((c) => [c, assets.filter((a) => a.category === c).length]));
const byDepth = Object.fromEntries([...DEPTHS].map((d) => [d, assets.filter((a) => a.depth === d).length]));
const byStyle = Object.fromEntries([...STYLES].map((s) => [s, assets.filter((a) => a.style === s).length]));
const bySection = Object.fromEntries(
  [...new Set(byProject.map((p) => p.section))].map((section) => {
    const rows = byProject.filter((p) => p.section === section);
    const agg = (fn) => rows.reduce((n, r) => n + (fn(r) ?? 0), 0);
    return [
      section,
      {
        projects: rows.length,
        catalog: agg((r) => r.catalog?.total),
        catalogValid: agg((r) => r.catalog?.valid),
        matchedUnique: agg((r) => r.catalog?.matchedUnique),
        inventory: agg((r) => r.inventory),
        researchOnly: agg((r) => r.researchOnly),
        unitemized: agg((r) => r.unitemized),
        unverified: agg((r) => r.unverified),
      },
    ];
  }),
);
const choreographed = assets.filter((a) => a.category === "choreographed");
const subEffectLinks = choreographed.reduce((n, a) => n + (a.subEffects?.length ?? 0), 0);
const standaloneChildIds = new Set(choreographed.flatMap((a) => (a.subEffects ?? []).map((s) => s.id)));
const matchedKeys = [...matchedKeysByProject.values()].reduce((n, s) => n + s.size, 0);
const mappingDecisionCounts = {};
const mappingRelationCounts = {};
for (const row of mapping?.rows ?? []) {
  mappingDecisionCounts[row.decision] = (mappingDecisionCounts[row.decision] ?? 0) + 1;
  mappingRelationCounts[row.relation] = (mappingRelationCounts[row.relation] ?? 0) + 1;
}

const summary = {
  generatedBy: "work/composition/scan/build-data.mjs",
  pixelfxCommit: PIXELFX_COMMIT,
  projects: {
    expected: EXPECTED.length,
    recorded: projectById.size,
    available: byProject.filter((p) => p.status === "available").length,
    referenceOnly: byProject.filter((p) => p.status === "reference-only").length,
    blocked: byProject.filter((p) => p.status === "blocked").length,
  },
  assets: {
    total: assets.length,
    classified: assets.filter((a) => a.category !== "unverified").length,
    unverified: assets.filter((a) => a.category === "unverified").length,
    researchOnly: researchOnlyAssets.length,
    byCategory,
    byDepth,
    byStyle,
    bySection,
    choreographedArrangements: {
      multi: choreographed.filter((a) => a.arrangement === "multi").length,
      single: choreographed.filter((a) => a.arrangement === "single").length,
      subEffectLinks,
      distinctSubEffects: standaloneChildIds.size,
    },
  },
  catalogHandoff: handoff
    ? {
        branch: handoff.handoff?.branch,
        commit: handoff.handoff?.commit,
        published: handoff.handoff?.published,
        snapshot: `data/${CATALOG_HANDOFF_FILE}`,
        projects: [...catalogById.values()].filter((p) => p.id !== "code-fx").length,
        effects: [...catalogById.values()].filter((p) => p.id !== "code-fx").reduce((n, p) => n + (p.effects?.length ?? 0), 0),
        validKeys: catalogKeySet.size,
        duplicateKeys: duplicateKeySet.size,
        availableProjects: [...catalogById.values()].filter((p) => p.status === "available").length,
        referenceOnlyProjects: [...catalogById.values()].filter((p) => p.status === "reference-only").length,
        blockedProjects: [...catalogById.values()].filter((p) => p.status === "blocked").length,
      }
    : null,
  alignment: mapping
    ? {
        snapshot: `data/${CATALOG_MAPPING_FILE}`,
        rows: mapping.rows.length,
        decisions: mappingDecisionCounts,
        relations: mappingRelationCounts,
        initiallyUnmatched: mapping.rows.length,
        adoptedCatalogIds: mappingDecisionCounts["adopt-catalog-id"] ?? 0,
        keptLocalIds: mappingDecisionCounts["keep-local-id"] ?? 0,
        researchExtras: mappingDecisionCounts["research-extra"] ?? 0,
        matchedUniqueKeys: matchedKeys,
        catalogValidKeys: catalogKeySet.size,
        catalogNotItemized: byProject.reduce((n, p) => n + p.unitemized, 0),
        duplicatesDeducted: duplicateKeySet.size,
        evidenceRows: mapping.rows.filter((r) => r.decision !== "research-extra").length,
        verifiedRows: mapping.rows.filter((r) => r.verification?.status === "verified").length,
        unverifiedRows: mapping.rows.filter((r) => r.decision === "unverified").length,
        evidenceItems: mapping.rows.reduce((n, r) => n + (r.evidence?.length ?? 0), 0),
        evidenceLocation: "data/catalog-mapping.json rows[].evidence（path/commit/lines/jsonPath/identifier）",
        unverifiedMappings,
        researchExtrasList: researchOnlyAssets.map((a) => ({ id: a.id, projectId: a.projectId, category: a.category, basis: a.catalogMapping?.basis ?? a.notes?.slice(0, 160) })),
      }
    : null,
  byProject,
  unverifiedAssets: assets.filter((a) => a.category === "unverified").map((a) => a.id),
  catalogGaps: byProject.filter((p) => p.catalog).map((p) => ({ id: p.id, valid: p.catalog.valid, matchedUnique: p.catalog.matchedUnique, notItemized: p.catalog.notItemized, duplicates: p.catalog.duplicates })),
};

// ---------------------------------------------------------------- write -----------------------------------------------------

const stable = (rows) => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
const cleanedAssets = stable(
  assets.map(({ _file, ...a }) => ({
    id: a.id,
    projectId: a.projectId,
    effectId: a.effectId,
    name: a.name,
    style: a.style,
    sourcePath: a.sourcePath,
    commit: a.commit,
    category: a.category,
    depth: a.depth,
    reason: portable(a.reason),
    evidence: portableEvidence(a.evidence),
    standalonePlayable: a.standalonePlayable ?? null,
    subEffectCount: a.subEffectCount ?? 0,
    arrangement: a.arrangement ?? "none",
    subEffects: a.subEffects ?? [],
    features: { ...a.features, options: a.features?.options === undefined ? undefined : a.features.options.map(portable) },
    notes: portable(a.notes ?? ""),
    previewUrl: a.previewUrl ?? null,
    canonicalEffectId: a.canonicalEffectId ?? null,
    ...(a.catalogMapping ? { catalogMapping: a.catalogMapping } : {}),
  })),
);
const cleanedProjects = stable(
  projects.map(({ _file, ...p }) => {
    const r = reconcile.get(p.id);
    const total = r?.total ?? p.enumeration?.total;
    const studyTotal = p.enumeration?.total;
    const alignNote =
      r && r.catalogStatus !== "blocked" && Number.isInteger(studyTotal) && studyTotal !== r.total
        ? `对齐交接最终检查点（${handoff?.handoff?.commit ?? "?"}）：交接枚举 ${r.total} 条；本研究独立枚举 ${studyTotal} 条（口径不同，以交接为准；独立明细见 notes/remaining）。`
        : "";
    return {
      id: p.id,
      repo: p.repo,
      commit: p.commit,
      status: r?.status ?? p.status,
      section: p.section,
      license: p.license ?? "unknown",
      licenseEvidence: p.licenseEvidence ?? "",
      disposition: p.disposition,
      enumeration:
        p.enumeration || r
          ? { total: total ?? 0, source: portable(p.enumeration?.source ?? ""), notes: [portable(p.enumeration?.notes ?? ""), alignNote].filter(Boolean).join(" ") }
          : undefined,
      checked: p.checked
        ? { ...p.checked, scope: portable(p.checked.scope), samplePaths: (p.checked.samplePaths ?? []).map(portable), commands: (p.checked.commands ?? []).map(portable) }
        : p.checked,
      notes: portable(p.notes ?? ""),
      remaining: portable(p.remaining ?? ""),
    };
  }),
);

const outputs = {
  "assets.json": { schemaVersion: 1, generatedBy: summary.generatedBy, assets: cleanedAssets },
  "projects.json": { schemaVersion: 1, generatedBy: summary.generatedBy, projects: cleanedProjects },
  "summary.json": summary,
};

const report = () => {
  console.log(`projects: ${projectById.size}/${EXPECTED.length} (available ${summary.projects.available}, reference-only ${summary.projects.referenceOnly}, blocked ${summary.projects.blocked})`);
  console.log(`assets: ${assets.length} itemized (classified ${summary.assets.classified}, unverified ${summary.assets.unverified}, research-only ${summary.assets.researchOnly})`);
  console.log(`by category: ${JSON.stringify(byCategory)}`);
  console.log(`by depth: ${JSON.stringify(byDepth)}`);
  if (handoff) {
    const ch = summary.catalogHandoff;
    console.log(`catalog ${ch.branch}@${ch.commit}: ${ch.effects} effects / ${ch.projects} reference projects (valid unique keys ${ch.validKeys}, duplicate keys ${ch.duplicateKeys}, ${ch.availableProjects} available / ${ch.referenceOnlyProjects} reference-only / ${ch.blockedProjects} blocked)`);
  }
  if (mapping) {
    const al = summary.alignment;
    console.log(`alignment: ${al.rows} rows ${JSON.stringify(al.decisions)} ${JSON.stringify(al.relations)}; matched unique keys ${al.matchedUniqueKeys}/${al.catalogValidKeys}; catalog not itemized ${al.catalogNotItemized}; duplicates deducted ${al.duplicatesDeducted}`);
    for (const x of al.researchExtrasList) console.log(`  research-extra: ${x.id} (${x.category})`);
  }
  console.log(`by section: ${JSON.stringify(bySection)}`);
  if (warnings.length) console.log(`warnings: ${warnings.length}\n  - ${warnings.slice(0, 20).join("\n  - ")}${warnings.length > 20 ? "\n  ..." : ""}`);
  if (problems.length) console.log(`PROBLEMS: ${problems.length}\n  - ${problems.join("\n  - ")}`);
};
report();
const normalized = (s) => s.replace(/\r\n/g, "\n");
if (CHECK) {
  for (const [name, value] of Object.entries(outputs)) {
    const file = join(DATA, name);
    if (!existsSync(file)) fail(`--check: ${name} does not exist (run without --check first)`);
    else if (normalized(readFileSync(file, "utf8")) !== normalized(JSON.stringify(value, null, 2) + "\n")) fail(`--check: ${name} is stale (re-run build-data.mjs)`);
  }
  // mapping bookkeeping must stay consistent with the committed outputs
  if (mapping && summary.alignment) {
    const al = summary.alignment;
    if (al.matchedUniqueKeys + al.catalogNotItemized + al.duplicatesDeducted !== al.catalogValidKeys + al.duplicatesDeducted) {
      /* the invariant is checked explicitly below with clearer operands */
    }
    if (al.matchedUniqueKeys + al.catalogNotItemized !== al.catalogValidKeys) fail(`--check: matchedUnique + notItemized != catalogValid (${al.matchedUniqueKeys}+${al.catalogNotItemized} != ${al.catalogValidKeys})`);
    if (al.researchExtras !== al.researchExtrasList.length) fail("--check: research-extra count mismatch");
  }
  if (problems.length) {
    console.error(`\nFAIL ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log("\nOK: data validates and matches the committed outputs");
} else {
  if (problems.length) {
    console.error(`\nFAIL ${problems.length} problem(s); not writing outputs`);
    process.exit(1);
  }
  for (const [name, value] of Object.entries(outputs)) writeFileSync(join(DATA, name), JSON.stringify(value, null, 2) + "\n");
  console.log(`\nwrote ${Object.keys(outputs).join(", ")} to ${DATA}`);
}