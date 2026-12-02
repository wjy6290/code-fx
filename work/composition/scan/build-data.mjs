// Merge the per-investigation JSON fragments into the tracked data set, validate it, and write the summary.
//
//   node work/composition/scan/build-data.mjs            # merge + validate + write data/{assets,projects,summary}.json
//   node work/composition/scan/build-data.mjs --check    # validate only; exit 1 if the committed data is stale/invalid
//
// Inputs (each owned by one investigation session; see schema/CONTRACT.md):
//   data/pixelfx-assets.json, data/pixelfx-project.json                (pixelfx-scan)
//   data/jeff-assets.json, data/jeff-project.json                     (jeff-scan)
//   data/reference-assets-pixel.json, data/reference-projects-pixel.json (refs-pixel)
//   data/reference-assets-other.json, data/reference-projects-other.json (refs-engines)
// Outputs (tracked): data/assets.json, data/projects.json, data/summary.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WT = resolve(HERE, "..", "..", "..");
const DATA = join(WT, "work", "composition", "data");
const CHECK = process.argv.includes("--check");
const PIXELFX_COMMIT = "5294518ce7c72e48b6100a744596e0acf57f2826";

const ASSET_FILES = [
  "pixelfx-assets.json",
  "jeff-assets.json",
  "reference-assets-pixel.json",
  "reference-assets-other.json",
];
const PROJECT_FILES = [
  "pixelfx-project.json",
  "jeff-project.json",
  "reference-projects-pixel.json",
  "reference-projects-other.json",
];

const CATEGORIES = new Set(["overall", "layered", "choreographed", "unverified"]);
const DEPTHS = new Set(["source", "batch", "sample"]);
const STYLES = new Set(["pixel", "cartoon", "realistic", "other", "unknown"]);
const STATUSES = new Set(["available", "reference-only", "blocked"]);
const DISPOSITIONS = new Set(["asset-library", "engine", "editor", "tutorial", "collection", "duplicate", "shader-lib", "demo", "framework", "particle-lib", "runtime", "postfx", "library", "tooling", "samples"]);

// Handoff from the reference-intake session: catalog/references.json on codex/fx-reference-intake. The checkpoint this
// study was reconciled against is recorded here (update together with the catalog snapshot when it moves).
const CATALOG_HANDOFF = {
  branch: "codex/fx-reference-intake",
  commit: "69f551c",
  published: "2026-12-02",
  note: "最终交接检查点：catalog/references.json（47 项目 = 46 参考 + code-fx 自研；38 available / 9 reference-only / 0 blocked；1743 条，其中 1740 条属 46 个参考项目）。本研究独立拉取的 20 个原 blocked 项目 commit 与交接完全一致。",
};

// One row per de-duplicated project in docs/07-vfx-reference-projects.md (46 rows: pixel 10 + 2d 8 + 3d 11 + anim 4 +
// tools 3 + learn 10). `repo` is checked against the project record; ids must match CONTRACT.md §6 so the two
// sessions can't silently drop or duplicate a project.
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

// Baselines this study is asked to reconcile. A mismatch is allowed only when the project record explains it.
const BASELINE = {
  pixelfx: 244,
  "jeff-fx-forge": 31,
  "pixel-vfx-codex": 138,
};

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

// Evidence commands/notes were captured on this machine; normalize the two local worktree prefixes to placeholders
// so the committed data stays portable (the raw per-session fragments keep the original commands).
const MAIN_WT = resolve(WT, "..", "..", "code-fx");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const portable = (value) => {
  if (typeof value !== "string") return value;
  // Evidence commands were captured on a specific machine; normalize any absolute …/code-fx-worktrees/<session> and
  // …/code-fx prefix first (generic, so a different checkout path normalizes identically), then the exact local
  // prefixes with a boundary so a shorter prefix can never eat a longer sibling path (…/code-fx vs …/code-fx-worktrees).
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

const loadFragments = () => {
  const assets = [];
  const projects = [];
  for (const name of ASSET_FILES) {
    const file = join(DATA, name);
    if (!existsSync(file)) {
      fail(`missing input ${name} (investigation session has not delivered it yet)`);
      continue;
    }
    for (const a of asArray(readJson(file), name)) assets.push({ ...a, _file: name });
  }
  for (const name of PROJECT_FILES) {
    const file = join(DATA, name);
    if (!existsSync(file)) {
      fail(`missing input ${name} (investigation session has not delivered it yet)`);
      continue;
    }
    for (const p of asArray(readJson(file), name)) projects.push({ ...p, _file: name });
  }
  return { assets, projects };
};

const { assets, projects } = loadFragments();

// ---------------------------------------------------------------- projects --------------------------------------------------

const expectedById = new Map(EXPECTED.map((p) => [p.id, p]));
const projectById = new Map();
for (const p of projects) {
  if (!p.id) fail(`project without id in ${p._file}`);
  if (projectById.has(p.id)) fail(`duplicate project id: ${p.id}`);
  projectById.set(p.id, p);
  if (!isFullSha(p.commit) && p.status !== "blocked") fail(`${p.id}: commit must be a full 40-char SHA (got ${p.commit})`);
  if (!STATUSES.has(p.status)) fail(`${p.id}: status ${p.status} not in ${[...STATUSES].join("|")}`);
  if (!DISPOSITIONS.has(p.disposition)) fail(`${p.id}: disposition ${p.disposition} not in ${[...DISPOSITIONS].join("|")}`);
  if (!Number.isInteger(p.enumeration?.total) || p.enumeration.total < 0) fail(`${p.id}: enumeration.total must be a non-negative integer`);
  if (!p.checked?.scope) fail(`${p.id}: checked.scope is required (say what was actually inspected)`);
  if (!Array.isArray(p.checked?.samplePaths)) fail(`${p.id}: checked.samplePaths must be an array`);
  if (typeof p.remaining !== "string") fail(`${p.id}: remaining must be a string (empty when nothing is left)`);
}
for (const e of EXPECTED) {
  const p = projectById.get(e.id);
  if (!p) fail(`missing project record: ${e.id} (${e.section})`);
  else {
    if (p.section !== e.section) fail(`${e.id}: section ${p.section} != ${e.section}`);
    if ((p.repo ?? "").replace(/\.git$/, "").replace(/\/$/, "") !== e.repo) fail(`${e.id}: repo ${p.repo} != ${e.repo}`);
  }
}
for (const id of projectById.keys()) if (!expectedById.has(id)) fail(`unexpected project record (not in docs/07 de-duplicated list): ${id}`);
for (const [id, total] of Object.entries(BASELINE)) {
  const p = projectById.get(id);
  if (p && p.enumeration?.total !== total && !(`${p.notes ?? ""}${p.remaining ?? ""}`.includes("差异") || `${p.notes ?? ""}${p.remaining ?? ""}`.length > 40)) {
    fail(`${id}: enumeration.total ${p.enumeration?.total} != baseline ${total} without an explanation in notes/remaining`);
  }
}

// ---------------------------------------------------------------- catalog handoff cross-check ------------------------------

const catalogCandidates = [
  join(DATA, "catalog-handoff.json"), // tracked derived snapshot: keeps `--check` reproducible without the intake worktree
  join(WT, "work", "tmp", "composition", "catalog-checkpoint.json"), // full snapshot extracted from the published checkpoint (dev only)
  resolve(WT, "..", "fx-reference-intake", "catalog", "references.json"), // live catalog in the intake worktree
  resolve(WT, "..", "..", "code-fx", "catalog", "references.json"), // catalog after integration into main
];
let catalog = null;
let catalogPath = null;
for (const candidate of catalogCandidates) {
  if (!existsSync(candidate)) continue;
  try {
    catalog = readJson(candidate);
    catalogPath = candidate;
    break;
  } catch {
    /* try the next candidate */
  }
}
const catalogById = new Map();
const reconcile = new Map(); // projectId -> { status, total, studyTotal, catalogStatus } aligned to the handoff checkpoint
if (catalog) {
  for (const cp of catalog.projects ?? []) catalogById.set(cp.id, cp);
  const catalogRefIds = [...catalogById.keys()].filter((id) => id !== "code-fx");
  for (const id of catalogRefIds) if (!expectedById.has(id)) fail(`catalog handoff has project ${id} that is not in the docs/07 de-duplicated list`);
  for (const id of expectedById.keys()) if (!catalogById.has(id)) fail(`our project ${id} is missing from the catalog handoff`);
  // available catalog projects must agree with our recorded commit; enumeration counts are reconciled below
  for (const [id, cp] of catalogById) {
    if (id === "code-fx" || cp.status === "blocked") continue;
    const mine = projectById.get(id);
    if (!mine) continue;
    if (cp.commit && mine.commit !== cp.commit) fail(`${id}: commit ${mine.commit} != catalog handoff commit ${cp.commit}`);
  }
  // The intake session's final checkpoint is the authority for project status and enumeration counts (it finishes
  // the projects this study fetched independently). Its commits match our independent checkouts, so only the
  // per-project enumeration tally is taken over; the independent itemization stays in notes/byProject.unitemized.
  for (const [id, cp] of catalogById) {
    if (id === "code-fx") continue;
    const mine = projectById.get(id);
    if (!mine) continue;
    const usable = cp.status === "available" || cp.status === "reference-only";
    const catTotal = Array.isArray(cp.effects) ? cp.effects.length : null;
    reconcile.set(id, {
      status: usable ? cp.status : mine.status,
      total: usable && catTotal !== null ? catTotal : mine.enumeration?.total ?? 0,
      studyTotal: mine.enumeration?.total ?? 0,
      catalogStatus: cp.status,
    });
  }
  // content libraries whose effect ids must be adopted verbatim (connection keys / per-effect inventory)
  const STRICT_EFFECT_IDS = new Set(["pixelfx", "jeff-fx-forge", "pixel-vfx-codex"]);
  for (const a of assets) {
    const cp = catalogById.get(a.projectId);
    if (!cp || cp.status !== "available" || !cp.effects?.length) continue;
    const ids = new Set(cp.effects.map((e) => e.id));
    const matches = ids.has(a.effectId);
    if (!matches && STRICT_EFFECT_IDS.has(a.projectId)) fail(`${a.id}: effectId not in catalog handoff effects for ${a.projectId}`);
    else if (!matches) warn(`${a.id}: effectId not found in catalog handoff for ${a.projectId} (independent sample)`);
  }
  for (const pid of STRICT_EFFECT_IDS) {
    const cp = catalogById.get(pid);
    const mine = assets.filter((a) => a.projectId === pid);
    if (cp && cp.effects?.length && mine.length !== cp.effects.length) fail(`${pid}: ${mine.length} inventory assets != catalog handoff ${cp.effects.length} effects`);
  }
}

// ---------------------------------------------------------------- assets ----------------------------------------------------

const assetById = new Map();
const seen = new Set();
for (const a of assets) {
  const where = `${a._file}:${a.id ?? "<no id>"}`;
  if (!a.id) fail(`${where}: missing id`);
  if (assetById.has(a.id)) fail(`duplicate asset id: ${a.id}`);
  assetById.set(a.id, a);
  if (!a.projectId || !projectById.has(a.projectId)) fail(`${where}: projectId ${a.projectId} has no project record`);
  if (!a.effectId) fail(`${where}: missing effectId`);
  if (a.id !== `${a.projectId}:${a.effectId}`) fail(`${where}: id must be "<projectId>:<effectId>"`);
  if (!a.name) fail(`${where}: missing name`);
  if (!STYLES.has(a.style)) fail(`${where}: style ${a.style} not in ${[...STYLES].join("|")}`);
  if (!CATEGORIES.has(a.category)) fail(`${where}: category ${a.category} not in ${[...CATEGORIES].join("|")}`);
  if (!DEPTHS.has(a.depth)) fail(`${where}: depth ${a.depth} not in ${[...DEPTHS].join("|")}`);
  if (!isFullSha(a.commit)) fail(`${where}: commit must be a full 40-char SHA`);
  if (typeof a.sourcePath !== "string" || a.sourcePath.startsWith("/") || /^[A-Za-z]:/.test(a.sourcePath)) fail(`${where}: sourcePath must be repo-relative`);
  if (typeof a.reason !== "string" || a.reason.length < 8) fail(`${where}: reason is required (one sentence, cite the structure)`);
  if (!Array.isArray(a.evidence) || a.evidence.length === 0) fail(`${where}: at least one evidence item is required`);
  for (const ev of a.evidence ?? []) {
    if (!ev?.path) fail(`${where}: evidence item without path`);
    if (ev?.lines !== undefined && !/^\d+(-\d+)?$/.test(String(ev.lines))) fail(`${where}: evidence lines "${ev.lines}" must be "N" or "N-M"`);
  }
  if (!a.features || typeof a.features !== "object") fail(`${where}: features object is required`);
  if (a.category === "choreographed") {
    if (!Array.isArray(a.subEffects) || a.subEffects.length === 0) fail(`${where}: choreographed asset needs subEffects[]`);
    if (a.arrangement !== "multi" && a.arrangement !== "single") fail(`${where}: choreographed arrangement must be multi|single`);
    if (a.subEffectCount !== a.subEffects.length) fail(`${where}: subEffectCount ${a.subEffectCount} != subEffects.length ${a.subEffects.length}`);
    for (const s of a.subEffects) {
      if (!s.id || !s.entry) fail(`${where}: subEffect needs id + entry`);
      if (!Number.isFinite(s.t)) fail(`${where}: subEffect ${s.id} needs numeric t`);
      if (s.until !== null && !Number.isFinite(s.until)) fail(`${where}: subEffect ${s.id} until must be a number or null`);
      if (s.t < 0) fail(`${where}: subEffect ${s.id} t < 0`);
    }
  } else {
    if (a.subEffectCount && a.subEffectCount !== 0) fail(`${where}: non-choreographed asset must have subEffectCount 0`);
    if (Array.isArray(a.subEffects) && a.subEffects.length) fail(`${where}: non-choreographed asset must not list subEffects`);
    if (a.arrangement && a.arrangement !== "none") fail(`${where}: non-choreographed arrangement must be "none"`);
  }
  if (a.category === "unverified" && !(a.notes || a.reason)) fail(`${where}: unverified asset must say what evidence is missing`);
  seen.add(a.id);
}

// cross-reference sub-effect ids: either a tracked asset, or a declared external/legacy id that the parent documents
const knownIds = new Set([...assetById.keys()]);
for (const a of assets) {
  for (const s of a.subEffects ?? []) {
    if (!knownIds.has(s.id)) {
      if (/^pixelfx:/.test(s.id) && assetById.has(`pixelfx:${s.id.slice("pixelfx:".length)}`)) continue; // legacy spacing
      fail(`${a.id}: subEffect ${s.id} has no asset entry (add it or document the exception in notes)`);
    }
  }
}

// local existence check for checkouts that are present in this worktree (or in the shared main worktree)
const checkoutDir = (projectId) => {
  const candidates =
    projectId === "pixelfx"
      ? [join(WT, "references", "pixelfx")]
      : [join(WT, "work", "reference", projectId), resolve(WT, "..", "..", "code-fx", "work", "reference", projectId)];
  return candidates.find((p) => existsSync(p)) ?? null;
};
let localChecked = 0;
let catalogVerified = 0;
let unresolvedPaths = 0;
for (const a of assets) {
  const dir = checkoutDir(a.projectId);
  if (!dir) continue;
  localChecked++;
  const full = join(dir, a.sourcePath);
  if (!existsSync(full)) {
    // engine/library checkouts are often sparse (only the inspected subdirectory), so a missing local file is not
    // evidence against the path when the published handoff lists the same project, commit and sourcePath.
    const cp = catalogById.get(a.projectId);
    const catEffect = cp?.effects?.find((effect) => effect.id === a.effectId);
    if (cp?.commit === a.commit && catEffect?.sourcePath === a.sourcePath) {
      catalogVerified++;
      continue;
    }
    unresolvedPaths++;
    warn(`${a.id}: sourcePath not found in local checkout: ${a.sourcePath}`);
  }
  // verify the line range actually exists
  if (a.evidence?.length) {
    for (const ev of a.evidence) {
      if (ev.lines === undefined || ev.path !== a.sourcePath) continue;
      try {
        const n = readFileSync(full, "utf8").split(/\r?\n/).length;
        const last = Number(String(ev.lines).split("-").at(-1));
        if (last > n) warn(`${a.id}: evidence lines ${ev.lines} exceed file length ${n}`);
      } catch {
        /* unreadable checkout: warn above already */
      }
    }
  }
}

// ---------------------------------------------------------------- summary ----------------------------------------------------

const byProject = EXPECTED.map((e) => {
  const p = projectById.get(e.id);
  const list = assets.filter((a) => a.projectId === e.id);
  const count = (pred) => list.filter(pred).length;
  const cp = catalogById.get(e.id);
  const r = reconcile.get(e.id);
  const duplicates = cp?.effects?.filter((effect) => effect.recommendedUse === "duplicate").length ?? 0;
  const enumerated = r?.total ?? p?.enumeration?.total ?? 0;
  return {
    id: e.id,
    section: e.section,
    repo: e.repo,
    status: r?.status ?? p?.status ?? "missing",
    disposition: p?.disposition ?? "missing",
    commit: p?.commit ?? null,
    enumerated,
    studyEnumerated: p?.enumeration?.total ?? 0,
    inventory: list.length,
    classified: count((a) => a.category !== "unverified"),
    unverified: count((a) => a.category === "unverified"),
    depth: {
      source: count((a) => a.depth === "source"),
      batch: count((a) => a.depth === "batch"),
      sample: count((a) => a.depth === "sample"),
    },
    catalog: cp ? { status: cp.status, commit: cp.commit, effects: cp.effects?.length ?? 0, duplicates } : null,
    // "unitemized" = enumerated by this project's own counting but not itemized as an asset here. Duplicate
    // re-distributions (pixelforge-ai) are excluded by design.
    unitemized: Math.max(0, enumerated - list.length - (p?.disposition === "duplicate" ? enumerated : 0)),
    notes: portable(p?.notes ?? ""),
    remaining: portable(p?.remaining ?? ""),
  };
});

const byCategory = Object.fromEntries([...CATEGORIES].map((c) => [c, assets.filter((a) => a.category === c).length]));
const byDepth = Object.fromEntries([...DEPTHS].map((d) => [d, assets.filter((a) => a.depth === d).length]));
const byStyle = Object.fromEntries([...STYLES].map((s) => [s, assets.filter((a) => a.style === s).length]));
const choreographed = assets.filter((a) => a.category === "choreographed");
const subEffectLinks = choreographed.reduce((n, a) => n + (a.subEffects?.length ?? 0), 0);
const standaloneChildIds = new Set(choreographed.flatMap((a) => (a.subEffects ?? []).map((s) => s.id)));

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
    enumerated: byProject.reduce((n, p) => n + p.enumerated, 0),
    unitemized: byProject.reduce((n, p) => n + p.unitemized, 0),
    duplicates: byProject.reduce((n, p) => n + (p.disposition === "duplicate" ? p.enumerated : 0), 0),
    byCategory,
    byDepth,
    byStyle,
    bySection: Object.fromEntries(
      [...new Set(byProject.map((p) => p.section))].map((section) => {
        const rows = byProject.filter((p) => p.section === section);
        return [section, { projects: rows.length, enumerated: rows.reduce((n, p) => n + p.enumerated, 0), inventory: rows.reduce((n, p) => n + p.inventory, 0), classified: rows.reduce((n, p) => n + p.classified, 0), unitemized: rows.reduce((n, p) => n + p.unitemized, 0) }];
      }),
    ),
    choreographedArrangements: {
      multi: choreographed.filter((a) => a.arrangement === "multi").length,
      single: choreographed.filter((a) => a.arrangement === "single").length,
      subEffectLinks,
      distinctSubEffects: standaloneChildIds.size,
    },
  },
  byProject,
  catalogHandoff: {
    checkedIn: !!catalog,
    snapshot: catalogPath ? relative(WT, catalogPath).split(sep).join("/") : null,
    ...(catalog?.handoff ?? CATALOG_HANDOFF),
    projects: catalogById.size,
    referenceProjects: catalogById.size - (catalogById.has("code-fx") ? 1 : 0),
    availableProjects: [...catalogById.values()].filter((p) => p.status === "available").length,
    blockedProjects: [...catalogById.values()].filter((p) => p.status === "blocked").length,
    effectsEnumerated: [...catalogById.values()].filter((p) => p.id !== "code-fx").reduce((n, p) => n + (p.effects?.length ?? 0), 0),
    duplicateEntries: [...catalogById.values()].reduce((n, p) => n + (p.effects?.filter((e) => e.recommendedUse === "duplicate").length ?? 0), 0),
    inventoryMatched: assets.filter((a) => catalogById.get(a.projectId)?.effects?.some((e) => e.id === a.effectId)).length,
    effectIdUnmatched: assets
      .filter((a) => catalogById.get(a.projectId)?.status === "available" && !catalogById.get(a.projectId)?.effects?.some((e) => e.id === a.effectId))
      .map((a) => a.id),
    unitemizedAcrossProjects: byProject.reduce((n, p) => n + p.unitemized, 0),
  },
  unverifiedAssets: assets.filter((a) => a.category === "unverified").map((a) => a.id),
  unverifiedProjects: byProject.filter((p) => p.status === "blocked").map((p) => p.id),
};

// ---------------------------------------------------------------- write ------------------------------------------------------

const stable = (rows) => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
const portableEvidence = (evidence) =>
  (evidence ?? []).map((ev) => ({
    ...ev,
    ...(ev.note !== undefined ? { note: portable(ev.note) } : {}),
    ...(ev.command !== undefined ? { command: portable(ev.command) } : {}),
  }));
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
    features: {
      ...a.features,
      options: a.features?.options === undefined ? undefined : a.features.options.map(portable),
    },
    notes: portable(a.notes ?? ""),
    previewUrl: a.previewUrl ?? null,
    canonicalEffectId: a.canonicalEffectId ?? null,
  })),
);
const cleanedProjects = stable(
  projects.map(({ _file, ...p }) => {
    const r = reconcile.get(p.id);
    const total = r?.total ?? p.enumeration?.total;
    const studyTotal = p.enumeration?.total;
    const alignNote =
      r && r.catalogStatus !== "blocked" && Number.isInteger(studyTotal) && studyTotal !== r.total
        ? `对齐交接最终检查点（${catalog?.handoff?.commit ?? CATALOG_HANDOFF.commit}）：交接枚举 ${r.total} 条；本研究独立枚举 ${studyTotal} 条（口径不同，以交接为准；独立明细见 notes/remaining）。`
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
          ? {
              total: total ?? 0,
              source: portable(p.enumeration?.source ?? ""),
              notes: [portable(p.enumeration?.notes ?? ""), alignNote].filter(Boolean).join(" "),
            }
          : undefined,
      checked: p.checked
        ? {
            ...p.checked,
            scope: portable(p.checked.scope),
            samplePaths: (p.checked.samplePaths ?? []).map(portable),
            commands: (p.checked.commands ?? []).map(portable),
          }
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
  console.log(`assets: ${assets.length} itemized (classified ${summary.assets.classified}, unverified ${summary.assets.unverified}); enumerated ${summary.assets.enumerated}, unitemized ${summary.assets.unitemized}, duplicates ${summary.assets.duplicates}`);
  console.log(`by section: ${JSON.stringify(summary.assets.bySection)}`);
  console.log(`by category: ${JSON.stringify(byCategory)}`);
  console.log(`by depth: ${JSON.stringify(byDepth)}`);
  console.log(`by style: ${JSON.stringify(byStyle)}`);
  console.log(`choreographed: ${JSON.stringify(summary.assets.choreographedArrangements)}`);
  console.log(`local sourcePaths checked: ${localChecked} (local file ${localChecked - catalogVerified - unresolvedPaths}, catalog handoff ${catalogVerified}, unresolved ${unresolvedPaths})`);
  if (catalog) {
    const ch = summary.catalogHandoff;
    console.log(
      `catalog handoff ${CATALOG_HANDOFF.branch}@${CATALOG_HANDOFF.commit}: ${ch.effectsEnumerated} effects / ${ch.referenceProjects} reference projects (available ${ch.availableProjects}, blocked ${ch.blockedProjects}); inventory matched ${ch.inventoryMatched}, unmatched ${ch.effectIdUnmatched.length}, unitemized ${ch.unitemizedAcrossProjects}`,
    );
  } else {
    console.log("catalog handoff: not found (cross-check skipped; set it via work/tmp/composition/catalog-checkpoint.json)");
  }
  if (warnings.length) console.log(`warnings: ${warnings.length}\n  - ${warnings.slice(0, 20).join("\n  - ")}${warnings.length > 20 ? "\n  ..." : ""}`);
  if (problems.length) console.log(`PROBLEMS: ${problems.length}\n  - ${problems.join("\n  - ")}`);
};

report();
if (CHECK) {
  for (const [name, value] of Object.entries(outputs)) {
    const file = join(DATA, name);
    const normalized = (s) => s.replace(/\r\n/g, "\n"); // a Windows checkout may materialise CRLF; content is what matters
    if (!existsSync(file)) fail(`--check: ${name} does not exist (run without --check first)`);
    else if (normalized(readFileSync(file, "utf8")) !== normalized(JSON.stringify(value, null, 2) + "\n")) fail(`--check: ${name} is stale (re-run build-data.mjs)`);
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