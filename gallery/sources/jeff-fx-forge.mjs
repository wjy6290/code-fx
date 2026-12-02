// Build-time source adapter: Jeff FX (jeff-fx-forge) → gallery live entries.
//
// The gallery build imports this module, calls prepare({ root }), and gets the unified metadata for the
// pinned upstream checkout plus the path of a generated browser ESM entry (gallery/.gen/jeff-entry.js)
// that is handed to esbuild. See gallery/sources/CONTRACT.md §2.
//
// Upstream: https://github.com/jeffstudio-dev/Jeff-FX-forge (MIT, Copyright (c) 2026 Jeff Studio).
// We import the renderer/modules/presets directly instead of src/index.js, because index.js pulls in
// src/stage/demo.js (hero atlas + straw target are demo-stage art that must not ship in the bundle).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PROJECT_ID = "jeff-fx-forge";
export const REPO = "https://github.com/jeffstudio-dev/Jeff-FX-forge";
export const PINNED_COMMIT = "692db658bed853ffb4258f47852253ffcd51c8a9";
export const LICENSE = { id: "MIT", holder: "Jeff Studio" };

const FIX_COMMAND =
  "git clone https://github.com/jeffstudio-dev/Jeff-FX-forge.git work/reference/jeff-fx-forge && " +
  "git -C work/reference/jeff-fx-forge checkout 692db658bed853ffb4258f47852253ffcd51c8a9";

// Browser entry generated into gallery/.gen (git-ignored). It must not clash with the gallery build's own
// generated gallery/.gen/entry.js. Both Node (prepare imports it) and esbuild (the gallery build bundles it)
// resolve its relative imports, including the path back into the pinned checkout.
const ENTRY_FILENAME = "jeff-entry.js";

// Renderer modules registered by upstream src/index.js (src/index.js imports src/stage/demo.js, so it is
// not usable as an entry point). Keep this list in sync with the pinned commit; entry generation verifies
// every imported file exists.
const MODULE_IDS = [
  "particles",
  "burst",
  "light",
  "ring",
  "glyph",
  "anqi",
  "lightning_thrust",
  "wind_orb",
  "taiji",
  "dragon",
  "dragon_claw",
  "gatling",
  "grenade",
];

// Preset data files shipped by the pinned commit, in upstream order (wuxia → heavy → fireworks).
const PRESET_GROUPS = [
  { category: "wuxia", sourcePath: "src/presets/wuxia.js" },
  { category: "heavy", sourcePath: "src/presets/heavy.js" },
  { category: "fireworks", sourcePath: "src/presets/fireworks.js" },
];

const REQUIRED_ENTRY_FIELDS = ["id", "sourceId", "name", "category", "tags", "size", "origin", "duration", "loop", "fps", "sourcePath"];
const KNOWN_CATEGORIES = new Set(["moves", "explosions", "fireworks"]);

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = join(HERE, "..", "..");

const die = (message) => {
  const err = new Error(`[jeff-fx-forge] ${message}`);
  err.fixCommand = FIX_COMMAND;
  return err;
};

function checkoutError(dir, reason, expected = PINNED_COMMIT) {
  return die(
    `${reason}\n` +
      `  checkout: ${dir}\n` +
      `  expected commit: ${expected}\n` +
      `  Fix (run from the repo root):\n` +
      `    ${FIX_COMMAND}`,
  );
}

// Relative ESM specifier that both Node (prepare imports the entry) and esbuild (gallery build bundles it)
// can resolve. Absolute Windows paths are parsed as an unsupported URL scheme by Node, and esbuild does not
// resolve file:// URLs, so a relative specifier is the only form that works for both. Cross-volume
// checkouts cannot be addressed relatively; report that with an actionable message.
function importSpecifier(fromDir, targetFile) {
  const rel = relative(fromDir, targetFile);
  if (!rel || isAbsolute(rel) || /^[A-Za-z]:[\\/]/.test(rel) || rel.startsWith("\\\\")) {
    throw die(
      `cannot import the upstream checkout from the generated entry because it is on another volume.\n` +
        `  entry dir: ${fromDir}\n` +
        `  upstream file: ${targetFile}\n` +
        `  Keep the checkout on the same drive as the repo, or pass checkoutDir inside it.`,
    );
  }
  const posixRel = rel.split(sep).join("/");
  return posixRel.startsWith(".") ? posixRel : "./" + posixRel;
}

function readHead(dir) {
  const res = spawnSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8", windowsHide: true });
  if (res.error) throw checkoutError(dir, `git could not be executed (${res.error.message}).`);
  if (res.status !== 0) {
    const detail = String(res.stderr || res.stdout || "").trim();
    throw checkoutError(dir, `git rev-parse HEAD failed (exit ${res.status})${detail ? `: ${detail}` : "."}`);
  }
  return String(res.stdout || "").trim();
}

function generateEntry(genDir, checkoutDir) {
  const required = [
    "src/core/renderer.js",
    ...MODULE_IDS.map((id) => `src/modules/${id}.js`),
    ...PRESET_GROUPS.map((g) => g.sourcePath),
    "LICENSE",
  ];
  for (const rel of required) {
    if (!existsSync(join(checkoutDir, rel))) throw checkoutError(checkoutDir, `missing upstream file: ${rel}`);
  }

  const spec = (rel) => importSpecifier(genDir, join(checkoutDir, rel));
  const playerSpec = importSpecifier(genDir, join(HERE, "jeff-player.mjs"));
  const lines = [
    "// Generated by gallery/sources/jeff-fx-forge.mjs — do not edit; re-run the gallery build instead.",
    `// Jeff FX @ ${PINNED_COMMIT} — MIT License, Copyright (c) 2026 Jeff Studio.`,
    `import { makeJob as makeJobFromPreset } from ${JSON.stringify(spec("src/core/renderer.js"))};`,
    ...MODULE_IDS.map((id, i) => `import module_${i} from ${JSON.stringify(spec(`src/modules/${id}.js`))};`),
    ...PRESET_GROUPS.map((g, i) => `import presets_${i} from ${JSON.stringify(spec(g.sourcePath))};`),
    `import { makeEntries } from ${JSON.stringify(playerSpec)};`,
    "",
    "export const MODULES = {",
    ...MODULE_IDS.map((id, i) => `  ${JSON.stringify(id)}: module_${i},`),
    "};",
    "",
    `export const PRESET_GROUPS = [`,
    ...PRESET_GROUPS.map(
      (g, i) => `  { category: ${JSON.stringify(g.category)}, sourcePath: ${JSON.stringify(g.sourcePath)}, presets: presets_${i} },`,
    ),
    "];",
    "export const PRESETS = PRESET_GROUPS.flatMap((g) => g.presets);",
    "const BY_ID = new Map(PRESETS.map((p) => [p.id, p]));",
    "",
    "// get()/withOverrides() are copied from Jeff FX src/index.js (MIT, Copyright (c) 2026 Jeff Studio).",
    "// Copied instead of imported because src/index.js also imports the demo stage (hero atlas, straw target).",
    "export function get(id) {",
    "  const preset = BY_ID.get(id);",
    "  if (!preset) throw new Error(`Unknown Jeff FX effect: ${id}`);",
    "  return structuredClone(preset);",
    "}",
    "export function withOverrides(preset, overrides = {}) {",
    "  const p = structuredClone(preset);",
    "  Object.assign((p.globals ??= {}), overrides.globals || {});",
    "  for (const [idx, ov] of Object.entries(overrides.layers || {})) {",
    "    const layer = p.layers[Number(idx)];",
    "    if (!layer) continue;",
    "    const { params, ...settings } = ov;",
    "    Object.assign(layer, settings);",
    "    Object.assign((layer.params ??= {}), params || {});",
    "  }",
    "  return p;",
    "}",
    "",
    "export function makeJob(effect, overrides, opts) {",
    "  const preset = typeof effect === \"string\" ? get(effect) : effect;",
    "  return makeJobFromPreset(overrides ? withOverrides(preset, overrides) : preset, MODULES, opts);",
    "}",
    "",
    "export const entries = makeEntries({",
    "  makeJob,",
    "  presets: PRESETS,",
    "  modules: MODULES,",
    "  presetGroups: PRESET_GROUPS,",
    `  license: ${JSON.stringify(LICENSE)},`,
    `  repo: ${JSON.stringify(REPO)},`,
    `  commit: ${JSON.stringify(PINNED_COMMIT)},`,
    "});",
    "",
  ];
  const source = lines.join("\n");
  mkdirSync(genDir, { recursive: true });
  const entryPath = join(genDir, ENTRY_FILENAME);
  writeFileSync(entryPath, source, "utf8");
  return { entryPath, source };
}

function validateEntries(entries) {
  if (!Array.isArray(entries) || !entries.length) throw die("generated entry did not export a non-empty `entries` array.");
  const seen = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") throw die("generated entry contains a non-object entry.");
    for (const field of REQUIRED_ENTRY_FIELDS) {
      if (entry[field] === undefined || entry[field] === null) throw die(`entry ${entry.id || "?"} is missing field "${field}".`);
    }
    if (!String(entry.id).startsWith(PROJECT_ID + ":")) throw die(`entry id must be namespaced: ${entry.id}`);
    if (typeof entry.sourceId !== "string" || !entry.sourceId) throw die(`entry ${entry.id} has no sourceId.`);
    if (seen.has(entry.id)) throw die(`duplicate entry id: ${entry.id}`);
    seen.add(entry.id);
    if (typeof entry.name !== "string" || !entry.name) throw die(`entry ${entry.id} has no name.`);
    if (!KNOWN_CATEGORIES.has(entry.category)) throw die(`entry ${entry.id} has unknown category "${entry.category}".`);
    if (!Array.isArray(entry.size) || entry.size.length !== 2 || !entry.size.every((v) => Number.isInteger(v) && v > 0 && v <= 1024)) {
      throw die(`entry ${entry.id} has an invalid size: ${JSON.stringify(entry.size)}`);
    }
    if (!Array.isArray(entry.origin) || entry.origin.length !== 2 || !entry.origin.every((v) => Number.isFinite(v))) {
      throw die(`entry ${entry.id} has an invalid origin: ${JSON.stringify(entry.origin)}`);
    }
    if (!Number.isFinite(entry.duration) || entry.duration <= 0) throw die(`entry ${entry.id} has an invalid duration.`);
    if (typeof entry.loop !== "boolean") throw die(`entry ${entry.id} has an invalid loop flag.`);
    if (!Number.isInteger(entry.fps) || entry.fps < 1 || entry.fps > 60) throw die(`entry ${entry.id} has an invalid fps.`);
    if (!Number.isInteger(entry.frameCount) || entry.frameCount < 2) throw die(`entry ${entry.id} has an invalid frameCount.`);
    if (!Array.isArray(entry.frameDurations) || entry.frameDurations.length !== entry.frameCount) {
      throw die(`entry ${entry.id} has inconsistent frame durations.`);
    }
    const frameSum = entry.frameDurations.reduce((a, b) => a + b, 0);
    if (Math.abs(frameSum / entry.fps - entry.duration) > 1e-6) throw die(`entry ${entry.id} duration does not match its frame durations.`);
    if (!Array.isArray(entry.tags) || !entry.tags.includes("jeff")) throw die(`entry ${entry.id} must keep the "jeff" tag.`);
    if (entry.style !== "pixel") throw die(`entry ${entry.id} must have style "pixel".`);
    if (typeof entry.sourcePath !== "string" || !entry.sourcePath.startsWith("src/presets/")) {
      throw die(`entry ${entry.id} has an invalid sourcePath: ${entry.sourcePath}`);
    }
    if (typeof entry.create !== "function") throw die(`entry ${entry.id} has no create() function.`);
  }
  return entries;
}

function readNotices(checkoutDir, warnings) {
  const notices = [];
  const licensePath = join(checkoutDir, "LICENSE");
  const licenseText = readFileSync(licensePath, "utf8").replace(/\r\n/g, "\n").trim();
  notices.push({ title: "Jeff FX — MIT License (jeff-fx-forge)", text: licenseText });
  const noticePath = join(checkoutDir, "NOTICE.md");
  if (existsSync(noticePath)) {
    const noticeText = readFileSync(noticePath, "utf8").replace(/\r\n/g, "\n").trim();
    notices.push({ title: "Jeff FX — NOTICE (third-party attribution)", text: noticeText });
  } else {
    warnings.push("NOTICE.md is missing from the pinned checkout; only the MIT LICENSE text was collected.");
  }
  return notices;
}

export async function prepare({ root, checkoutDir, expectCommit } = {}) {
  const repoRoot = root ? resolve(root) : DEFAULT_ROOT;
  const expected = String(expectCommit || PINNED_COMMIT);
  const dir = checkoutDir ? resolve(checkoutDir) : join(repoRoot, "work", "reference", PROJECT_ID);

  if (!existsSync(dir)) {
    throw checkoutError(dir, "pinned upstream checkout is missing.");
  }
  const commit = readHead(dir);
  if (commit !== expected) {
    throw checkoutError(dir, `upstream checkout is at ${commit}, expected ${expected}.`, expected);
  }

  const genDir = join(repoRoot, "gallery", ".gen");
  const { entryPath, source } = generateEntry(genDir, dir);

  // Import the generated browser entry in Node: it must not touch the DOM, and its exported entries are
  // the single source of truth for the build-time metadata (same code the browser runs).
  const loaded = await import(pathToFileURL(entryPath).href + "?v=" + Date.now());
  const entries = validateEntries(loaded.entries);

  const warnings = [];
  const notices = readNotices(dir, warnings);
  const byCategory = {};
  let frames = 0;
  let seconds = 0;
  for (const entry of entries) {
    byCategory[entry.category] = (byCategory[entry.category] || 0) + 1;
    frames += entry.frameCount;
    seconds += entry.duration;
  }
  const stats = {
    total: entries.length,
    live: entries.length,
    offline: 0,
    byCategory,
    frames,
    seconds: Math.round(seconds * 1000) / 1000,
    entryBytes: Buffer.byteLength(source, "utf8"),
    generator: "gallery/sources/jeff-fx-forge.mjs",
  };
  return { commit, entries, runtimeModule: entryPath, notices, warnings, stats };
}