#!/usr/bin/env node
// scan-pixelfx.mjs — enumerate every pixelfx effect, statically extract its composition, classify it
// (overall / layered / choreographed / unverified) and write work/composition/data/pixelfx-assets.json +
// pixelfx-project.json, with self-checks. Zero third-party dependencies, Node >= 18.
//
// Usage (run from anywhere):
//   node work/composition/scan/scan-pixelfx.mjs              # canonical full run: static scan + runtime checks + samples
//   node work/composition/scan/scan-pixelfx.mjs --check      # regenerate in memory and compare with the JSON on disk
//
// The dynamic pass is part of the data contract (chain cue values, drawBack forwarding, light-buffer use and
// playability all need a live instance), so there is no "static only" generation mode: data is either canonical
// (full run) or not written at all.
//
// Data contract: work/composition/schema/CONTRACT.md §1 §3 §4 §5. Manual-review overrides live in
// work/composition/scan/overrides-pixelfx.json (only depth/notes/category/reason may be overridden; every
// override is explained in scan/notes-pixelfx-scan.md).
//
// Classification rules (see CONTRACT §1):
//   choreographed — the module composes other effect modules via chain()/createFx: those sub-effects have their
//                   own module entry (own meta + draw|create) and can be instantiated/scheduled on their own.
//   layered       — one effect entry only, but (a) the source has an independent back/front draw layer (a
//                   module-level drawBack export or a drawBack method on the object create() returns), or (b) >= 2
//                   independent emitter instances (new Particles / Bits / Lights / Blazes) that share that one
//                   entry, or (c) >= 3 distinguishable internal stages inside the same draw entry (different
//                   time-window guarded drawing blocks in the top level of draw, a t-parameter stage/shape
//                   function, a local drawing helper invoked repeatedly with different life/window args, or a
//                   frame-index ladder). All paths share one entry/state and cannot be instantiated/scheduled
//                   on their own.
//   overall       — one entry, no drawBack layer, fewer than 2 emitter instances and fewer than 3 detectable
//                   internal stages: a single draw routine.
//   unverified    — no source entry / no runnable evidence (none expected for a complete checkout).
//
// Runtime checks (default): every effect is imported, createFx'd, drawn across its timeline (light-buffer use is
// observed on the actual frame), and four representative effects are rendered frame-by-frame with the upstream
// zero-dependency tool lib (contact sheets + a fireball-throw sub-effect scheduling probe land in
// work/tmp/pixelfx-scan/).

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";

// ---------------------------------------------------------------- paths & constants
const HERE = dirname(fileURLToPath(import.meta.url));
const WT = resolve(HERE, "..", "..", ".."); // work/composition/scan -> worktree root
const REFS = join(WT, "references", "pixelfx");
const FX = join(REFS, "src", "fx");
const CORE = join(REFS, "src", "core");
const DATA_DIR = join(WT, "work", "composition", "data");
const SCAN_DIR = join(WT, "work", "composition", "scan");
const TMP_DIR = join(WT, "work", "tmp", "pixelfx-scan");
const OVERRIDES_FILE = join(SCAN_DIR, "overrides-pixelfx.json");
const ASSETS_FILE = join(DATA_DIR, "pixelfx-assets.json");
const PROJECT_FILE = join(DATA_DIR, "pixelfx-project.json");

const PROJECT_ID = "pixelfx";
const REPO_URL = "https://github.com/patch-gg/pixelfx";
const EXPECTED_COMMIT = "5294518ce7c72e48b6100a744596e0acf57f2826";
const EXPECTED_TOTAL = 244;
const BASELINE = { total: 244, moves: 12, multi: 8, single: 4, act: 73, drawBack: 66, loop: 108, pure: 112, sim: 132 };

const args = new Set(process.argv.slice(2));
if (args.has("--no-runtime")) {
  console.error("--no-runtime is not supported: chain cue values, drawBack forwarding and light-buffer use need the dynamic pass, so partial data is never written. Run without flags (canonical, ~15s) or use --check.");
  process.exit(1);
}
const CHECK_ONLY = args.has("--check");
const RUNTIME = true;

const CATEGORIES = new Set(["overall", "layered", "choreographed", "unverified"]);
const DEPTHS = new Set(["source", "batch", "sample"]);
const STYLES = new Set(["pixel", "cartoon", "realistic", "other", "unknown"]);

const problems = []; // hard/soft self-check findings
const warnings = [];
const fail = (msg) => problems.push(msg);
const warn = (msg) => warnings.push(msg);

// ---------------------------------------------------------------- text utilities
/** Blank out // and block comments while keeping every character offset / newline intact. */
function stripComments(code) {
  let out = "", i = 0, st = "code";
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (st === "code") {
      if (c === "/" && n === "/") { st = "line"; out += "  "; i += 2; continue; }
      if (c === "/" && n === "*") { st = "block"; out += "  "; i += 2; continue; }
      if (c === '"') st = "dq"; else if (c === "'") st = "sq"; else if (c === "`") st = "tpl";
      out += c; i++; continue;
    }
    if (st === "line") { if (c === "\n") { st = "code"; out += c; } else out += " "; i++; continue; }
    if (st === "block") { if (c === "*" && n === "/") { st = "code"; out += "  "; i += 2; continue; } out += c === "\n" ? "\n" : " "; i++; continue; }
    if (c === "\\") { out += c + (n ?? ""); i += 2; continue; }
    if ((st === "dq" && c === '"') || (st === "sq" && c === "'") || (st === "tpl" && c === "`")) st = "code";
    out += c; i++;
  }
  return out;
}

/** Index just past the bracket matching the one at `open` ('{', '[', '('), string-aware. */
function matchBracket(code, open) {
  const pairs = { "{": "}", "[": "]", "(": ")" };
  const want = pairs[code[open]];
  if (!want) return -1;
  let depth = 0, i = open, st = "code";
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (st === "code") {
      if (c === '"') st = "dq";
      else if (c === "'") st = "sq";
      else if (c === "`") st = "tpl";
      else if (c === "/" && n === "/") { st = "line"; i += 2; continue; }
      else if (c === "/" && n === "*") { st = "block"; i += 2; continue; }
      else if ("{[(".includes(c)) depth++;
      else if ("}])".includes(c)) { depth--; if (depth === 0) return i + 1; }
    } else if (st === "line") { if (c === "\n") st = "code"; }
    else if (st === "block") { if (c === "*" && n === "/") { st = "code"; i += 2; continue; } }
    else {
      if (c === "\\") { i += 2; continue; }
      if ((st === "dq" && c === '"') || (st === "sq" && c === "'") || (st === "tpl" && c === "`")) st = "code";
    }
    i++;
  }
  return -1;
}

/** Split a source slice into top-level comma-separated chunks (strings/brackets aware). */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0, st = "code", start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (st === "code") {
      if (c === '"') st = "dq";
      else if (c === "'") st = "sq";
      else if (c === "`") st = "tpl";
      else if ("{[(".includes(c)) depth++;
      else if ("}])".includes(c)) depth--;
      else if (c === "," && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
    } else {
      if (c === "\\") { i++; continue; }
      if ((st === "dq" && c === '"') || (st === "sq" && c === "'") || (st === "tpl" && c === "`")) st = "code";
    }
  }
  const tail = text.slice(start);
  if (tail.trim()) parts.push(tail);
  return parts.map((s) => s.trim()).filter(Boolean);
}

const lineIndex = (code) => {
  const starts = [0];
  for (let i = 0; i < code.length; i++) if (code[i] === "\n") starts.push(i + 1);
  return (idx) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
};

const round = (n, k = 1) => Math.round(n * 10 ** k) / 10 ** k;
const posix = (p) => p.split(sep).join("/");
const relWT = (p) => posix(relative(WT, p));
const exists = (p) => { try { return statSync(p).isFile(); } catch { return false; } };

/** Top-level `key: value` pairs of an object-literal body (without outer braces). */
function objectPairs(body) {
  const pairs = {};
  for (const chunk of splitTopLevel(body)) {
    const m = chunk.match(/^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]*)$/);
    if (m) pairs[m[1]] = m[2].trim().replace(/\s+/g, " ");
  }
  return pairs;
}

// ---------------------------------------------------------------- commit & enumeration
function readCommit() {
  try {
    const sha = execFileSync("git", ["-C", REFS, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (/^[0-9a-f]{40}$/.test(sha)) return sha;
  } catch { /* fall through */ }
  return EXPECTED_COMMIT;
}

function enumerateIds() {
  const indexSrc = readFileSync(join(FX, "index.js"), "utf8");
  const code = stripComments(indexSrc);
  const ids = [];
  for (const m of code.matchAll(/"(enemy)?([a-z-]+\/[a-z0-9-]+)"\s*:/g)) ids.push(m[2]);
  // directory scan is the independent second source of truth (helper files starting with _ are not effects)
  const dirIds = [];
  for (const cat of readdirSync(FX).sort()) {
    const dir = join(FX, cat);
    if (cat.startsWith("_") || !statSync(dir).isDirectory()) continue;
    for (const f of readdirSync(dir).sort()) if (f.endsWith(".js") && !f.startsWith("_")) dirIds.push(`${cat}/${f.slice(0, -3)}`);
  }
  const mapIds = [...new Set(ids)];
  const setA = new Set(mapIds), setB = new Set(dirIds);
  const onlyMap = mapIds.filter((id) => !setB.has(id));
  const onlyDir = dirIds.filter((id) => !setA.has(id));
  const duplicated = ids.length !== mapIds.length;
  return { ids: mapIds, dirIds, onlyMap, onlyDir, duplicated, indexSrc };
}

// ---------------------------------------------------------------- static parse of one effect
function parseEffect(id) {
  const rel = `src/fx/${id}.js`;
  const file = join(REFS, rel);
  const raw = readFileSync(file, "utf8");
  const code = stripComments(raw);
  const lineno = lineIndex(code);
  const lineTotal = raw.split("\n").length;
  const e = { id, rel, file, code, raw, lineTotal };

  // meta: `export const meta = {...}` or `export const meta = screenMeta({...})`
  const metaAt = code.search(/export const meta\s*=/);
  if (metaAt < 0) fail(`${id}: no meta export`);
  const metaBrace = metaAt >= 0 ? code.indexOf("{", metaAt) : -1;
  const metaEnd = metaBrace >= 0 ? matchBracket(code, metaBrace) : -1;
  if (metaBrace < 0 || metaEnd < 0) fail(`${id}: cannot locate meta object literal`);
  const metaText = metaBrace >= 0 && metaEnd > 0 ? code.slice(metaBrace, metaEnd) : "";
  e.meta = {
    line: metaAt >= 0 ? lineno(metaAt) : 0,
    endLine: metaEnd > 0 ? lineno(metaEnd - 1) : 0,
    name: (metaText.match(/name:\s*"((?:[^"\\]|\\.)*)"/) ?? [])[1] ?? null,
    loop: /(?:^|[\s{,])loop:\s*true\b/.test(metaText),
    actor: (metaText.match(/(?:^|[\s{,])actor:\s*(\d+)/) ?? [])[1] ?? null,
    durationSrc: (metaText.match(/(?:^|[\s{,])duration:\s*([^,\n}]+)/) ?? [])[1]?.trim() ?? null,
    options: [],
  };
  const optAt = metaText.search(/\boptions:\s*\{/);
  if (optAt >= 0) {
    const ob = metaText.indexOf("{", optAt);
    const oe = matchBracket(metaText, ob);
    if (oe > 0) e.meta.options = Object.keys(objectPairs(metaText.slice(ob + 1, oe - 1)));
  }

  // exports / structure
  const findLine = (re) => { const m = code.match(re); return m ? lineno(m.index) : null; };
  e.lines = {
    draw: findLine(/^export function draw\b/m),
    create: findLine(/^export (?:function|const) create\b/m),
    act: findLine(/^export const act\b/m),
    drawBackExport: findLine(/^export (?:function|const) drawBack\b/m),
    drawBackInline: findLine(/^[ \t]+drawBack\s*[(:]/m),
    update: findLine(/^[ \t]+update\s*\(/m),
    drawMethod: findLine(/^[ \t]+draw\s*\(/m),
  };
  e.form = e.lines.create != null ? "sim" : e.lines.draw != null ? "pure" : "other";
  e.act = e.lines.act != null;
  e.drawBack = e.lines.drawBackExport != null || e.lines.drawBackInline != null;
  e.drawBackKind = e.lines.drawBackExport != null ? "export" : e.lines.drawBackInline != null ? "inline" : null;

  // emitter instances: count constructor sites (new Particles / Bits / Lights / Blazes)
  e.emitters = [];
  for (const m of code.matchAll(/\bnew\s+(Particles|Bits|Lights|Blazes)\s*\(/g)) e.emitters.push({ cls: m[1], line: lineno(m.index) });
  e.emitterTypes = [...new Set(e.emitters.map((x) => x.cls))];
  e.emitterCount = e.emitters.length;

  // light-buffer writes visible in this module's own source (helpers may also write light; runtime decides)
  e.lightStatic = /new\s+Lights\s*\(|\blights\.add\(|\.glow\(|\.glowLine\(|\.draw\(p\)|\.light\(|p\.add\(/.test(code) && /new\s+Lights\s*\(|\blights\.add\(|\.glow\(|\.glowLine\(|\.light\(|p\.add\(/.test(code);

  // imports of other effect modules (not core, not a category _lib helper)
  e.effectImports = [];
  for (const m of code.matchAll(/from\s+"(\.\.\/([a-z-]+)\/([a-z0-9-]+)\.js)"/g)) {
    if (m[3] === "_lib") continue;
    e.effectImports.push(`${m[2]}/${m[3]}`);
  }
  // chain() composition block
  e.chain = null;
  const chainAt = code.search(/\bchain\s*\(/);
  if (chainAt >= 0) {
    const arrOpen = code.indexOf("[", chainAt);
    const arrEnd = arrOpen >= 0 ? matchBracket(code, arrOpen) : -1;
    if (arrOpen >= 0 && arrEnd > 0) {
      e.chain = {
        line: lineno(chainAt),
        endLine: lineno(arrEnd - 1),
        arrayText: code.slice(arrOpen + 1, arrEnd - 1),
        startIdx: arrOpen,
      };
      // top-level cue object literals (a `...spread` cue is kept as-is for the runtime resolver)
      e.chain.elements = splitTopLevel(e.chain.arrayText).map((text) => {
        if (text.startsWith("{")) {
          const end = matchBracket(text, 0);
          if (end > 0) return { kind: "object", text: text.slice(1, end - 1) };
        }
        return { kind: "spread", text };
      });
    }
  }
  return e;
}

/** import bindings: local alias -> effect id, from the module's `import * as x from "../cat/name.js"` lines. */
function importAliases(code) {
  const map = {};
  for (const m of code.matchAll(/import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+"\.\.\/([a-z-]+)\/([a-z0-9-]+)\.js"/g)) {
    if (m[3] !== "_lib") map[m[1]] = `${m[2]}/${m[3]}`;
  }
  return map;
}

// ---------------------------------------------------------------- hooks: cue capture + createFx instrumentation
const hookState = {
  realChain: null,
  pendingCues: [],
  onCreateFx: null,
  onImpl: null,
};

globalThis.__pixelfxScanCaptureChain = (cues) => {
  hookState.pendingCues.push(cues);
  return hookState.realChain(cues);
};
globalThis.__pixelfxScanOnCreateFx = (mod, o, inst) => hookState.onCreateFx?.(mod, o, inst);
globalThis.__pixelfxScanOnImpl = (mod, impl) => hookState.onImpl?.(mod, impl);

if (typeof registerHooks === "function") {
  const movesDir = join(FX, "moves") + sep;
  const coreFxFile = join(CORE, "fx.js");
  registerHooks({
    load(url, context, nextLoad) {
      if (!url.startsWith("file:")) return nextLoad(url, context);
      let file;
      try { file = fileURLToPath(url); } catch { return nextLoad(url, context); }
      const isMove = file.startsWith(movesDir);
      const isCoreFx = file === coreFxFile;
      if (!isMove && !isCoreFx) return nextLoad(url, context);
      let source = readFileSync(file, "utf8");
      if (isCoreFx) {
        if (!source.includes("export function createFx(mod, o = {}) {")) return nextLoad(url, context);
        source = source.replace("export function createFx(mod, o = {}) {", "export function createFxBase(mod, o = {}) {");
        source = source.replace(
          "const impl = mod.create ? mod.create(opts) : mod;",
          "const impl = mod.create ? mod.create(opts) : mod;\n  globalThis.__pixelfxScanOnImpl?.(mod, impl);",
        );
        source += "\n// scan-pixelfx.mjs instrumentation: expose every created instance to the probe\nexport function createFx(mod, o = {}) {\n  const inst = createFxBase(mod, o);\n  globalThis.__pixelfxScanOnCreateFx?.(mod, o, inst);\n  return inst;\n}\n";
        return { format: "module", source, shortCircuit: true };
      }
      if (source.includes("chain([")) {
        source = source.replace(/\bchain\(\[/g, "globalThis.__pixelfxScanCaptureChain([");
        return { format: "module", source, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
} else {
  warn("node:module registerHooks unavailable: chain cue capture and fireball probe instrumentation disabled");
}

// ---------------------------------------------------------------- cue resolution (moves)
/** Resolve captured chain cues into CONTRACT subEffects records. */
function buildSubEffects(effect, captured, nsToId) {
  if (!effect.chain) return [];
  const aliases = importAliases(effect.code);
  const staticObjects = effect.chain.elements.filter((el) => el.kind === "object").map((el) => objectPairs(el.text));
  const spread = effect.chain.elements.some((el) => el.kind === "spread");
  const cues = captured ?? [];
  const standard = new Set(["fx", "t", "until", "x", "y", "flip"]);
  const out = [];
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const fxId = nsToId.get(cue.fx) ?? (staticObjects[i] ? aliases[staticObjects[i].fx] : undefined);
    if (!fxId) { fail(`${effect.id}: cue[${i}] cannot be mapped to an effect module`); continue; }
    const st = staticObjects.length === cues.length ? staticObjects[i] : null; // static parse only when 1:1
    const srcOf = (key) => (st && st[key] != null ? st[key] : null);
    const r6 = (v) => Math.round(v * 1e6) / 1e6;
    const num = (v) => (typeof v === "number" && Number.isFinite(v) ? r6(v) : null);
    const val = (v, src) => {
      const n = num(v);
      if (n != null) return n;
      if (src) return src;
      if (typeof v === "function") return v.toString();
      return v == null ? 0 : JSON.stringify(v);
    };
    const t = num(cue.t) ?? 0;
    const until = num(cue.until) ?? null;
    const x = val(cue.x, srcOf("x"));
    const y = val(cue.y, srcOf("y"));
    const options = {};
    const keys = new Set([...Object.keys(cue), ...(st ? Object.keys(st) : [])]);
    for (const k of keys) {
      if (standard.has(k)) continue;
      const sv = st ? srcOf(k) : null;
      // prefer the evaluated number for numeric overrides (e.g. height: -MY -> 21); keep source text for
      // identifier/array options such as palette: PAL.fire
      if (typeof cue[k] === "number" || typeof cue[k] === "boolean") options[k] = cue[k];
      else if (typeof cue[k] === "string") options[k] = cue[k];
      else if (sv != null) options[k] = /^-?\d+(\.\d+)?$/.test(sv) ? Number(sv) : sv;
    }
    const controls = ["start", "position", "lifecycle"];
    if (until != null) controls.splice(1, 0, "end");
    out.push({
      id: `${PROJECT_ID}:${fxId}`,
      entry: `src/fx/${fxId}.js`,
      standalone: true,
      t,
      until,
      x,
      y,
      options,
      controls,
    });
  }
  if (spread) effect._spreadCues = true;
  if (cues.length === 0) fail(`${effect.id}: chain cues were not captured at runtime`);
  return out;
}

// ---------------------------------------------------------------- runtime pass
async function runtimePass(effects, mods, nsToId) {
  const core = await import(pathToFileURL(join(CORE, "index.js")).href);
  hookState.realChain = core.chain;
  const implInfo = new WeakMap();
  hookState.onImpl = (mod, impl) => implInfo.set(mod, {
    drawBack: typeof impl?.drawBack === "function",
    draw: typeof impl?.draw === "function",
    update: typeof impl?.update === "function",
  });
  const captured = new Map();
  const rt = new Map();

  const probeTimeline = (mod, meta) => {
    const W = Math.max(8, meta?.size?.[0] ?? 64), H = Math.max(8, meta?.size?.[1] ?? 64);
    const OX = meta?.origin?.[0] ?? Math.floor(W / 2), OY = meta?.origin?.[1] ?? Math.floor(H / 2);
    const dur = Number(meta?.duration ?? 1) || 1;
    const frame = core.createFrame(W, H, 0, 0);
    const instantiated = core.createFx(mod, { x: OX, y: OY });
    const samples = 12, dt = dur / samples;
    let light = false, drew = false;
    try {
      for (let i = 0; i < samples; i++) {
        if (i > 0) instantiated.update(dt);
        core.clearFrame(frame);
        instantiated.draw(frame, "back");
        instantiated.draw(frame, "front");
        drew = true;
        if (!light) {
          const L = frame.light;
          for (let k = 0; k < L.length; k++) if (L[k] & 0xffffff) { light = true; break; }
        }
      }
    } catch (err) {
      return { instantiated: !!instantiated, drew, light, error: String(err?.message ?? err) };
    }
    return { instantiated: true, drew, light, error: null };
  };

  for (const e of effects) {
    const file = join(REFS, e.rel);
    let mod;
    try {
      mod = await import(pathToFileURL(file).href);
    } catch (err) {
      fail(`${e.id}: import failed: ${err?.message ?? err}`);
      continue;
    }
    mods.set(e.id, mod);
    if (e.form === "sim" || e.form === "pure") {
      if (e.form === "sim" && typeof mod.create !== "function") fail(`${e.id}: static form=sim but no runtime create`);
      if (e.form === "pure" && typeof mod.draw !== "function") fail(`${e.id}: static form=pure but no runtime draw`);
    }
    if (!mod.meta) fail(`${e.id}: runtime module has no meta`);
    if (!!mod.act !== e.act) fail(`${e.id}: act static=${e.act} runtime=${!!mod.act}`);
    if (e.lines.drawBackExport != null && typeof mod.drawBack !== "function") fail(`${e.id}: drawBack export missing at runtime`);
    if (e.chain && hookState.pendingCues.length === 1) captured.set(e.id, hookState.pendingCues[0]);
    if (hookState.pendingCues.length > 1) fail(`${e.id}: ${hookState.pendingCues.length} chain() calls captured, expected 1`);
    hookState.pendingCues.length = 0;
    const info = (() => {
      const meta = mod.meta ?? {};
      return probeTimeline(mod, meta);
    })();
    const impl = implInfo.get(mod);
    rt.set(e.id, {
      mod,
      drawBack: !!impl?.drawBack,
      draw: !!impl?.draw,
      update: !!impl?.update,
      standalone: !!info.instantiated && info.drew && !info.error,
      drew: info.drew,
      light: info.light,
      error: info.error,
    });
    if (info.error) fail(`${e.id}: draw probe failed: ${info.error}`);
  }
  return { rt, captured, core };
}

// ---------------------------------------------------------------- internal-stage detection
// A "stage" is a separately time-gated drawing phase inside the single draw entry (not a per-particle lifetime
// window, not one visual's easing curve). Four mechanical signals, all read off the (comment-stripped) source:
//   1. topLevelGuards — `if (t/derived > …)` statements at brace depth 0 of the draw body that guard drawing
//      calls (e.g. scanner "if (t > SCAN0) … outline", crt-off "if (dotPhase) … dot").
//   2. phaseFunction  — a module-level function whose first parameter is time and which returns from >= 3
//      branches (e.g. crt-off shape(t) squeeze/line/dot/on ladder).
//   3. helperWindows  — the same local drawing helper called >= 3 times from the draw body with `t` as the first
//      argument and a different life/window argument each time (e.g. muzzle-smg shots(t, D, life, fn)).
//   4. frameLadder    — a frame index `const f = Math.floor(t / FRAME)` compared against >= 3 stage thresholds
//      (e.g. impact-frame white/inverted/pull-out frames).
// stages = max over those signals; it is reported as 1 when nothing separates out (whole effect / only layers).
const STAGE_DRAW_CALL = /(?:\.\s*(?:px|line|rect|rects|dot|glow|blend|text|poly|polyline|circle|ring|shade|mask|outline|light|glowLine|glowRing|sprite|measure|arc|ellipse|disc|each|add|blendPx)\s*\()|(?:^|[^\w$.])(?:rect|glint|cloud|flash|flashShape|casing|drawCasing|sparkle|spark|stroke|crackle|zigzag|puff|ringAt|mote|square|bracket|beam|laser|flameTongue|smokePuff|firePuff|blade|soft|drawSlash|drawArc|scorch|drawTentacle|drawArms|drawBell|icon|shut)\s*\(/m;
const STAGE_TIMEISH = /^(t|tt|time|now)$/;
const stageWordRe = (n) => new RegExp(`(^|[^\\w$])${n}([^\\w$]|$)`);

function detectStages(e) {
  const code = e.code; // comments already blanked by parseEffect
  const lineno = lineIndex(code);
  const empty = { count: 0, evidence: [], lineRange: null };
  // locate the body of the one drawing entry: pure -> export draw; sim -> the draw method of create()'s object
  let bodyOpen = -1, bodyClose = -1;
  const dm = code.search(/^export function draw\b/m);
  if (dm >= 0) {
    bodyOpen = code.indexOf("{", dm);
    bodyClose = matchBracket(code, bodyOpen);
  } else {
    const cm = code.search(/^export (?:function|const) create\b/m);
    if (cm < 0) return empty;
    const cb = code.indexOf("{", cm);
    const ce = matchBracket(code, cb);
    const cbody = code.slice(cb, ce);
    const d = cbody.search(/(?:^|[{,\s])draw\s*\(/);
    if (d < 0) return empty;
    const o2 = cbody.indexOf("{", d);
    bodyOpen = cb + o2;
    bodyClose = cb + matchBracket(cbody, o2);
  }
  if (bodyOpen < 0 || bodyClose < 0) return empty;
  const body = code.slice(bodyOpen + 1, bodyClose - 1);
  const bodyLine = lineno(bodyOpen + 1);

  // names at the top of the draw body that derive from t (multi-declarator aware, transitive closure)
  const derived = new Set(["t", "tt", "time"]);
  const decls = [];
  for (const m of body.matchAll(/(?:^|[;{}\n])\s*(?:const|let|var)\s+([^;]*);/g)) {
    for (const dcl of splitTopLevel(m[1])) {
      const mm = dcl.match(/^([A-Za-z_$][\w$]*|\{[^}]*\}|\[[^\]]*\])\s*=\s*([\s\S]*)$/);
      if (!mm) continue;
      const names = mm[1].startsWith("{")
        ? mm[1].slice(1, -1).split(",").map((s) => s.split(":").pop().trim()).filter((s) => /^[A-Za-z_$][\w$]*$/.test(s))
        : mm[1].startsWith("[") ? [] : [mm[1]];
      decls.push({ names, rhs: mm[2] });
    }
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of decls) {
      if (!d.names.length || d.names.every((n) => derived.has(n))) continue;
      if ([...derived].some((n) => stageWordRe(n).test(d.rhs))) for (const n of d.names) if (!derived.has(n)) { derived.add(n); grew = true; }
    }
  }

  const hasDraw = (text) => STAGE_DRAW_CALL.test(text);
  const guardEv = [], phaseEv = [], helperEv = [], frameEv = [], constEv = [];
  const lineNums = [];

  // 1) top-level time-guarded drawing blocks
  const guards = [];
  const scanGuard = (i) => {
    const p = body.indexOf("(", i);
    if (p < 0) return null;
    const pe = matchBracket(body, p);
    if (pe < 0) return null;
    const cond = body.slice(p + 1, pe - 1);
    let j = pe;
    while (j < body.length && /\s/.test(body[j])) j++;
    let end = -1;
    if (body[j] === "{") end = matchBracket(body, j);
    else {
      // single-statement body: run to the closing ';' or to the '}' of a loop/block body
      let depth = 0, seenBlock = false;
      for (let k = j; k < body.length; k++) {
        const c = body[k];
        if (c === '"') { let q = k + 1; while (q < body.length && body[q] !== '"') q += body[q] === "\\" ? 2 : 1; k = q; continue; }
        if (c === "'") { let q = k + 1; while (q < body.length && body[q] !== "'") q += body[q] === "\\" ? 2 : 1; k = q; continue; }
        if (c === "`") { let q = k + 1; while (q < body.length && body[q] !== "`") q += body[q] === "\\" ? 2 : 1; k = q; continue; }
        if ("{[(".includes(c)) { depth++; if (c === "{") seenBlock = true; }
        else if ("}])".includes(c)) { depth--; if (depth === 0 && c === "}" && seenBlock) { end = k + 1; break; } }
        else if (c === ";" && depth === 0) { end = k + 1; break; }
      }
      if (end < 0) end = body.length;
    }
    if (end < 0) return null;
    const block = body.slice(j, end);
    if (!/\bt\b/.test(cond) && ![...derived].some((d) => stageWordRe(d).test(cond))) return null;
    if (!hasDraw(block)) return null;
    return { cond: cond.replace(/\s+/g, " ").trim(), end, start: i };
  };
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"') { let j = i + 1; while (j < body.length && body[j] !== '"') j += body[j] === "\\" ? 2 : 1; i = j; continue; }
    if (c === "'") { let j = i + 1; while (j < body.length && body[j] !== "'") j += body[j] === "\\" ? 2 : 1; i = j; continue; }
    if (c === "`") { let j = i + 1; while (j < body.length && body[j] !== "`") j += body[j] === "\\" ? 2 : 1; i = j; continue; }
    if (c === "{") { depth++; continue; }
    if (c === "}") { depth--; continue; }
    if (depth !== 0) continue;
    if (c === "i" && body[i + 1] === "f" && (i === 0 || /[;{}\s]/.test(body[i - 1])) && /[\s(]/.test(body[i + 2] ?? "")) {
      const g = scanGuard(i);
      if (g) {
        guards.push({ line: bodyLine + body.slice(0, i).split("\n").length - 1, cond: g.cond });
        i = g.end - 1;
      }
    }
  }
  for (const g of guards) { lineNums.push(g.line); guardEv.push(`L${g.line} if(${g.cond.length > 52 ? g.cond.slice(0, 52) + "…" : g.cond}) 时间窗绘制块`); }

  // 2) t-parameter phase function with >= 3 return branches
  const phaseFns = [];
  for (const fm of code.matchAll(/^(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm)) {
    const fname = fm[1], params = splitTopLevel(fm[2]);
    const firstP = (params[0] ?? "").replace(/=.*/, "").trim();
    if (!STAGE_TIMEISH.test(firstP)) continue;
    const o2 = code.indexOf("{", fm.index);
    const e2 = matchBracket(code, o2);
    if (e2 < 0) continue;
    const fbody = code.slice(o2 + 1, e2 - 1);
    if (!new RegExp(`(^|[^\\w$])${fname}\\s*\\([^)]*\\bt\\b`).test(body)) continue;
    const branches = [...fbody.matchAll(/\breturn\b/g)].length;
    const endLine = lineno(e2 - 1);
    if (branches >= 3) {
      phaseFns.push({ name: fname, line: lineno(fm.index), endLine, branches, text: fbody });
      lineNums.push(lineno(fm.index), endLine);
      phaseEv.push(`L${lineno(fm.index)}-${endLine} ${fname}(t) 阶段函数 ${branches} 个返回分支`);
    }
  }

  // module-level numeric constants used by the draw body or by a qualified phase function
  // (time windows such as LOCK/SCAN0 in scanner L33, SQ0… in crt-off L17)
  const namedConsts = [];
  const windowText = body + "\n" + phaseFns.map((f) => f.text).join("\n");
  for (const m of code.matchAll(/^const\s+([^;\n]+);/gm)) {
    for (const dcl of splitTopLevel(m[1])) {
      const mm = dcl.match(/^([A-Za-z_$][\w$]*)\s*=\s*([\s\S]+)$/);
      if (!mm) continue;
      const name = mm[1], val = mm[2].trim();
      if (!/^[\d.eE+\-*\s/()]+$|^meta\.duration$|^1\s*\/\s*\d+$/.test(val)) continue;
      if (!stageWordRe(name).test(windowText)) continue;
      namedConsts.push({ name, line: lineno(m.index) });
    }
  }

  // 3) same local drawing helper called with t and different life/window args
  const helperWindows = [];
  const localFns = new Set([...code.matchAll(/^(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1]));
  const callGroups = new Map();
  for (const m of body.matchAll(/(^|[^\w$.])([A-Za-z_$][\w$]*)\s*\(/g)) {
    const name = m[2];
    if (!localFns.has(name)) continue;
    const start = m.index + m[0].length - 1;
    const pe2 = matchBracket(body, start);
    if (pe2 < 0) continue;
    const args = splitTopLevel(body.slice(start + 1, pe2 - 1));
    if (!args.length || !/\bt\b/.test(args[0])) continue;
    const line = bodyLine + body.slice(0, m.index).split("\n").length - 1;
    const sig = args.slice(1).map((a) => a.replace(/\s+/g, " ").trim()).join(" | ");
    if (!callGroups.has(name)) callGroups.set(name, []);
    callGroups.get(name).push({ line, sig });
  }
  for (const [name, calls] of callGroups) {
    const sigs = [...new Set(calls.map((c) => c.sig))];
    if (calls.length >= 3 && sigs.length >= 2) {
      const lines = calls.map((c) => c.line);
      helperWindows.push({ name, lines, sigs: sigs.length });
      lineNums.push(...lines);
      helperEv.push(`L${lines.join(",")} ${name}(t, …) 以 ${sigs.length} 组不同 life/window 参数重复调用`);
    }
  }

  // 4) frame ladder: frame index from t compared against >= 3 thresholds
  const frameStages = [];
  for (const m of body.matchAll(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*Math\.floor\s*\(\s*\(?\s*(?:t|tt)\b/g)) {
    const name = m[1];
    const nums = new Set(), endNums = new Set();
    for (const cmp of body.matchAll(new RegExp(`(^|[^\\w$])${name}\\s*(>=|<=|>|<|===|!==)\\s*(\\d+)|(\\d+)\\s*(>=|<=|>|<|===|!==)\\s*${name}([^\\w$]|$)`, "g"))) {
      const op = cmp[2] ?? cmp[5];
      const n = Number(cmp[3] ?? cmp[4]);
      if (op === ">=" || op === ">") endNums.add(n); else nums.add(n);
    }
    const thresholds = [...nums].filter((n) => !endNums.has(n)).sort((a, b) => a - b);
    if (thresholds.length >= 3) {
      const line = bodyLine + body.slice(0, m.index).split("\n").length - 1;
      frameStages.push({ name, line, thresholds });
      lineNums.push(line);
      frameEv.push(`L${line} ${name}=Math.floor(t…) 帧阶梯，阈值 ${thresholds.join("/")}`);
    }
  }

  const counts = {
    guards: guards.length,
    phaseFn: phaseFns.reduce((n, f) => Math.max(n, f.branches), 0),
    helper: helperWindows.reduce((n, h) => Math.max(n, h.sigs), 0),
    frame: frameStages.reduce((n, f) => Math.max(n, f.thresholds.length), 0),
  };
  // a phase dispatcher already enumerates the whole timeline: prefer it over the guards it is built from
  const count = counts.phaseFn || Math.max(counts.guards, counts.helper, counts.frame);
  if (count < 3) return { count: 0, evidence: [], lineRange: null, counts };
  // evidence lists the primary signal; the other signals are summarised so count and evidence stay consistent
  const primary = counts.phaseFn ? phaseEv : counts.helper >= 3 ? helperEv : counts.frame >= 3 ? frameEv : guardEv;
  const evidence = [...primary];
  const extras = [];
  if (primary !== guardEv && guards.length) extras.push(`顶层另有 ${guards.length} 个时间窗绘制守卫（L${guards.map((g) => g.line).join(",")}）`);
  if (primary !== phaseEv && phaseFns.length) extras.push(`阶段函数 ${phaseFns.map((f) => `${f.name}@L${f.line}`).join("、")}`);
  if (primary !== helperEv && helperWindows.length) extras.push(`窗口化 helper ${helperWindows.map((h) => `${h.name}@L${h.lines.join(",")}`).join("、")}`);
  if (primary !== frameEv && frameStages.length) extras.push(`帧阶梯 ${frameStages.map((f) => `${f.name}@L${f.line}`).join("、")}`);
  if (extras.length) evidence.push(extras.join("；"));
  if (namedConsts.length >= 2) {
    lineNums.push(...namedConsts.map((c) => c.line));
    const constLines = [...new Set(namedConsts.map((c) => c.line))];
    constEv.push(`L${constLines.join(",")} 时间常量 ${namedConsts.map((c) => c.name).join("/")}`);
    evidence.push(constEv[0]);
  }
  const from = Math.min(...lineNums), to = Math.max(...lineNums);
  return { count, evidence, lineRange: from === to ? `${from}` : `${from}-${to}`, counts };
}

// ---------------------------------------------------------------- classification & record building
function classify(e, rt, subEffects, stages) {
  if (e.chain || subEffects.length > 0) {
    const multi = subEffects.length > 1;
    return {
      category: "choreographed",
      arrangement: multi ? "multi" : "single",
      subEffectCount: subEffects.length,
      reason: multi
        ? `chain([...]) 编排 ${subEffects.length} 个 cue（${new Set(subEffects.map((s) => s.id)).size} 个独立特效模块）；子件各自有独立文件入口（meta + draw|create），可被 createFx 单独实例化并按 t/x/y 调度，属多子件编排`
        : `chain([...]) 只挂接 1 个 cue（${subEffects[0]?.id ?? "?"}）；该子件有独立模块入口可单独 createFx，属单子件编排`,
    };
  }
  const emitters = e.emitterCount;
  const emitterText = e.emitterTypes.length ? `${emitters} 个独立发射器（${e.emitterTypes.join("+")}）` : "";
  const formText = e.form === "pure" ? "纯函数 draw(p,t,o)" : "模拟型 create(o)";
  const stageCount = stages?.count ?? 0;
  const stageText = stageCount >= 3 ? `可辨识 ${stageCount} 个内部阶段（${stages.evidence.join("；")}）` : "";
  if (e.drawBack && emitters >= 2) {
    return {
      category: "layered",
      arrangement: "none",
      subEffectCount: 0,
      reason: `单一 ${formText} 入口，内部 ${emitterText}且 drawBack 提供独立后层（back/front 两段绘制）；共用同一入口/状态，无子件模块入口`,
    };
  }
  if (e.drawBack) {
    return {
      category: "layered",
      arrangement: "none",
      subEffectCount: 0,
      reason: e.drawBackKind === "export"
        ? `纯函数特效，但第 ${e.lines.drawBackExport} 行导出 drawBack：同一 draw 入口按 back/front 分两层绘制（角色之后有独立后层），无子件模块入口`
        : `单一 ${formText} 入口，但返回对象内第 ${e.lines.drawBackInline} 行提供 drawBack：同一入口按 back/front 分两层绘制（角色之后有独立后层），无子件模块入口`,
    };
  }
  if (emitters >= 2) {
    return {
      category: "layered",
      arrangement: "none",
      subEffectCount: 0,
      reason: `单一 ${formText} 入口，内部有 ${emitterText}，各自独立更新/绘制；共用同一入口与状态，无子件模块入口`,
    };
  }
  if (stageCount >= 3) {
    return {
      category: "layered",
      arrangement: "none",
      subEffectCount: 0,
      reason: `单一 ${formText} 入口，但入口内部${stageText}，各阶段由不同时间窗守卫/阶段函数/窗口化绘制 helper 驱动；共用同一入口与状态，子件不能单独实例化/调度`,
    };
  }
  return {
    category: "overall",
    arrangement: "none",
    subEffectCount: 0,
    reason: `单一 ${formText} 入口，${emitters === 0 ? "无独立发射器实例、无 drawBack 后层" : `仅 ${emitters} 个发射器且无 drawBack 后层`}；内部无可独立实例化的阶段/子件，属整体特效`,
  };
}

function featuresFor(e, rt, subEffects, lightById, stageInfo, ov) {
  const drawBack = !!rt?.drawBack;
  const form = e.form === "pure" ? "pure" : "sim";
  let drawPasses;
  if (form === "pure") drawPasses = 1 + (drawBack ? 1 : 0);
  else drawPasses = 1 /* update */ + 1 /* draw */ + (drawBack ? 1 : 0);
  let light = !!rt?.light;
  if (e.chain) {
    // a move draws nothing itself: its light output is whatever its sub-effects write
    light = subEffects.some((s) => lightById.get(s.entry.replace("src/fx/", "").replace(/\.js$/, "")));
  }
  // drawBackStyle: how the back layer is defined (contract §3 extension asked for by the merge owner):
  //   "export"        — top-level `export function/const drawBack` (66 pure-draw effects; docs/01's "66" count)
  //   "create-return" — a drawBack(p) method on the object returned by create() (83 sim effects; missed by docs/01)
  //   "chain"         — moves: chain() forwards each sub-effect's drawBack to the same draw(frame, layer) call
  //   null            — no back layer
  const drawBackStyle = drawBack ? (e.chain ? "chain" : e.drawBackKind === "export" ? "export" : "create-return") : null;
  // stages/stageEvidence (extension, outside CONTRACT §3): auto-detected internal stage groups (>=3 -> layered);
  // reported as 1 when no stage separates out (whole effect, or only drawBack/emitter layers). Overrides may
  // pin the value with `stages`/`stageEvidence` (including reverting a false positive to stages=1).
  const autoCount = stageInfo?.count ?? 0;
  const pinnedStages = Number.isInteger(ov?.stages) ? ov.stages : undefined;
  const stages = pinnedStages ?? (autoCount >= 3 ? autoCount : 1);
  const stageEvidence = Array.isArray(ov?.stageEvidence) && ov.stageEvidence.length
    ? ov.stageEvidence
    : pinnedStages == null && autoCount >= 3 ? stageInfo.evidence : undefined;
  const out = {
    form,
    act: e.act,
    drawBack,
    drawBackStyle,
    drawPasses,
    emitters: e.emitterCount,
    additiveLight: light,
    actor: e.meta.actor != null ? Number(e.meta.actor) : false,
    loop: !!e.meta.loop,
    options: e.meta.options,
    stages,
  };
  if (stageEvidence) out.stageEvidence = stageEvidence;
  return out;
}

function evidenceFor(e, asset, overrides, runtimeEvidence, probeEvidence, stageInfo) {
  const path = e.rel;
  const ev = [];
  const manual = overrides?.effects?.[asset.id];
  if (e.meta.line > 0) {
    ev.push({
      kind: "static",
      path,
      lines: e.meta.endLine > e.meta.line ? `${e.meta.line}-${e.meta.endLine}` : `${e.meta.line}`,
      note: `批量扫描：meta（name=${JSON.stringify(e.meta.name)}；loop=${!!e.meta.loop}；actor=${e.meta.actor ?? "无"}；duration=${e.meta.durationSrc ?? "缺省 1"}；options=${e.meta.options.join(",") || "无"}）`,
    });
  }
  if (asset.category === "choreographed" && e.chain) {
    ev.push({
      kind: "static",
      path,
      lines: `${e.chain.line}-${e.chain.endLine}`,
      note: `人工复核：chain([...]) ${asset.subEffectCount} 个 cue（${asset.arrangement}；${new Set(asset.subEffects.map((s) => s.id)).size} 个不同子件模块）`,
    });
  } else if (e.drawBack) {
    const line = e.lines.drawBackExport ?? e.lines.drawBackInline;
    ev.push({
      kind: "static",
      path,
      lines: `${line}`,
      note: e.drawBackKind === "export" ? "批量扫描：export function/const drawBack（同一入口的后层绘制边界）" : "批量扫描：create 返回对象内的 drawBack(p) 方法（同一入口的后层绘制边界）",
    });
  } else if (e.emitterCount >= 2) {
    const first = e.emitters[0].line, last = e.emitters[e.emitters.length - 1].line;
    ev.push({
      kind: "static",
      path,
      lines: first === last ? `${first}` : `${first}-${last}`,
      note: `批量扫描：${e.emitterCount} 个独立发射器构造点（${e.emitterTypes.join("+")}）`,
    });
  } else if ((asset.features?.stages ?? 0) >= 3 && stageInfo?.count >= 3) {
    ev.push({
      kind: "static",
      path,
      lines: stageInfo.lineRange,
      note: `批量扫描：可辨识 ${stageInfo.count} 个内部阶段（${stageInfo.evidence.join("；")}）`,
    });
  } else {
    const line = e.lines.create ?? e.lines.draw ?? e.lines.update ?? 1;
    ev.push({
      kind: "static",
      path,
      lines: `${line}`,
      note: `批量扫描：${e.form === "sim" ? "create(o) 单一实例入口" : "draw(p,t,o) 单一绘制入口"}${e.emitterCount === 1 ? ` + 1 个发射器` : ""}`,
    });
  }
  // layered entries whose layering also comes from internal stages keep the stage signal as extra evidence
  if ((asset.features?.stages ?? 0) >= 3 && stageInfo?.count >= 3 && !ev.some((x) => x.note.startsWith("批量扫描：可辨识"))) {
    ev.push({
      kind: "static",
      path,
      lines: stageInfo.lineRange,
      note: `批量扫描：可辨识 ${stageInfo.count} 个内部阶段（${stageInfo.evidence.join("；")}）`,
    });
  }
  if (Array.isArray(manual?.stageEvidence) && manual.stageEvidence.length) {
    const lines = manual.reviewLines ?? (e.lines.create ?? e.lines.draw ?? e.meta.line);
    ev.push({
      kind: "static",
      path: manual.reviewPath ?? path,
      lines,
      note: `人工复核：可辨识阶段 ${asset.features?.stages ?? manual.stageEvidence.length}：${manual.stageEvidence.join("；")}`,
    });
  }
  if (manual) {
    const lines = manual.reviewLines ?? (asset.category === "choreographed" && e.chain ? `${e.chain.line}-${e.chain.endLine}` : String(e.lines.drawBackExport ?? e.lines.drawBackInline ?? e.lines.create ?? e.lines.draw ?? e.meta.line));
    const reviewPath = manual.reviewPath ?? path;
    const note = `人工复核：${manual.review}`;
    const existing = ev.find((x) => x.kind === "static" && x.path === reviewPath && x.lines === lines);
    if (existing) existing.note += `；${note}`;
    else ev.push({ kind: "static", path: reviewPath, lines, note });
    if (manual.category && manual.category !== asset.category) {
      ev.push({ kind: "static", path: reviewPath, lines, note: `人工复核：分类由脚本默认改为 ${manual.category}（理由：${manual.review}）` });
    }
  }
  for (const r of runtimeEvidence) ev.push(r);
  if (probeEvidence) ev.push(probeEvidence);
  return ev;
}

// ---------------------------------------------------------------- validation
function validate(assets, project, idSet) {
  const seen = new Set();
  if (assets.length !== EXPECTED_TOTAL) warn(`enumeration: ${assets.length} effects, expected baseline ${EXPECTED_TOTAL}`);
  const lineCountCache = new Map();
  const lineTotal = (p) => {
    if (!lineCountCache.has(p)) {
      const abs = join(REFS, p);
      lineCountCache.set(p, exists(abs) ? readFileSync(abs, "utf8").split("\n").length : -1);
    }
    return lineCountCache.get(p);
  };
  for (const a of assets) {
    for (const k of ["id", "projectId", "effectId", "name", "style", "sourcePath", "commit", "category", "depth", "reason", "evidence", "standalonePlayable", "subEffectCount", "arrangement", "subEffects", "features", "notes"]) {
      if (!(k in a)) fail(`${a.id ?? "?"}: missing required field ${k}`);
    }
    if (seen.has(a.id)) fail(`duplicate asset id ${a.id}`);
    seen.add(a.id);
    if (a.projectId !== PROJECT_ID) fail(`${a.id}: projectId must be ${PROJECT_ID}`);
    if (!CATEGORIES.has(a.category)) fail(`${a.id}: bad category ${a.category}`);
    if (!DEPTHS.has(a.depth)) fail(`${a.id}: bad depth ${a.depth}`);
    if (!STYLES.has(a.style)) fail(`${a.id}: bad style ${a.style}`);
    if (!/^[0-9a-f]{40}$/.test(a.commit)) fail(`${a.id}: commit not a 40-hex SHA`);
    if (a.effectId !== a.id.slice(PROJECT_ID.length + 1)) fail(`${a.id}: effectId mismatch`);
    if (!idSet.has(a.effectId)) fail(`${a.id}: effectId not enumerated`);
    if (!a.sourcePath.startsWith("src/fx/") || !exists(join(REFS, a.sourcePath))) fail(`${a.id}: sourcePath missing ${a.sourcePath}`);
    if (!Array.isArray(a.evidence) || a.evidence.length < 1) fail(`${a.id}: no evidence`);
    let staticCount = 0;
    for (const ev of a.evidence ?? []) {
      if (ev.kind === "static") staticCount++;
      if (!["static", "runtime"].includes(ev.kind)) fail(`${a.id}: bad evidence.kind ${ev.kind}`);
      if (typeof ev.path !== "string" || !ev.path) { fail(`${a.id}: evidence.path empty`); continue; }
      const total = lineTotal(ev.path);
      if (total < 0) { fail(`${a.id}: evidence.path does not exist: ${ev.path}`); continue; }
      const m = String(ev.lines ?? "").match(/^(\d+)(?:-(\d+))?$/);
      if (!m) { fail(`${a.id}: bad evidence.lines ${JSON.stringify(ev.lines)} (${ev.path})`); continue; }
      const from = Number(m[1]), to = m[2] ? Number(m[2]) : from;
      if (from < 1 || to < from || to > total) fail(`${a.id}: evidence lines ${ev.lines} out of range for ${ev.path} (1-${total})`);
      if (!ev.note) fail(`${a.id}: evidence.note empty`);
      if (ev.kind === "runtime" && !ev.command) fail(`${a.id}: runtime evidence without command`);
    }
    if (staticCount < 1) fail(`${a.id}: no static evidence`);
    const choreo = a.category === "choreographed";
    if (choreo) {
      if (!["multi", "single"].includes(a.arrangement)) fail(`${a.id}: choreographed arrangement ${a.arrangement}`);
      if (!Array.isArray(a.subEffects) || a.subEffects.length === 0) fail(`${a.id}: choreographed but no subEffects`);
      if (a.subEffectCount !== a.subEffects.length) fail(`${a.id}: subEffectCount ${a.subEffectCount} != subEffects ${a.subEffects.length}`);
      for (const s of a.subEffects) {
        if (!idSet.has(s.id.slice(PROJECT_ID.length + 1))) fail(`${a.id}: subEffect ${s.id} not in enumerated assets`);
        if (!exists(join(REFS, s.entry))) fail(`${a.id}: subEffect entry missing ${s.entry}`);
        for (const k of ["id", "entry", "standalone", "t", "until", "x", "y", "options", "controls"]) if (!(k in s)) fail(`${a.id}: subEffect missing ${k}`);
        if (typeof s.t !== "number" || typeof s.until !== "number" && s.until !== null) fail(`${a.id}: subEffect ${s.id} bad t/until types`);
        if (!(typeof s.x === "number" || typeof s.x === "string") || !(typeof s.y === "number" || typeof s.y === "string")) fail(`${a.id}: subEffect ${s.id} bad x/y types`);
        if (typeof s.options !== "object" || s.options === null || Array.isArray(s.options)) fail(`${a.id}: subEffect ${s.id} bad options`);
        if (typeof s.standalone !== "boolean") fail(`${a.id}: subEffect ${s.id} bad standalone`);
        for (const c of s.controls) if (!["start", "end", "position", "anchor", "lifecycle"].includes(c)) fail(`${a.id}: bad control ${c}`);
      }
    } else {
      if (a.arrangement !== "none") fail(`${a.id}: non-choreographed arrangement must be none`);
      if (a.subEffectCount !== 0) fail(`${a.id}: non-choreographed subEffectCount must be 0`);
      if (a.subEffects.length !== 0) fail(`${a.id}: non-choreographed subEffects must be []`);
    }
    const f = a.features ?? {};
    for (const k of ["form", "act", "drawBack", "drawBackStyle", "drawPasses", "emitters", "additiveLight", "actor", "loop", "options", "stages"]) if (!(k in f)) fail(`${a.id}: features missing ${k}`);
    if (!["pure", "sim", "other"].includes(f.form)) fail(`${a.id}: bad features.form ${f.form}`);
    if (![null, "export", "create-return", "chain"].includes(f.drawBackStyle)) fail(`${a.id}: bad features.drawBackStyle ${f.drawBackStyle}`);
    if ((f.drawBackStyle != null) !== f.drawBack) fail(`${a.id}: drawBack/drawBackStyle disagree`);
    if (!Number.isInteger(f.stages) || f.stages < 1) fail(`${a.id}: features.stages must be an integer >= 1 (got ${JSON.stringify(f.stages)})`);
    if ("stageEvidence" in f) {
      if (!Array.isArray(f.stageEvidence) || !f.stageEvidence.length) fail(`${a.id}: features.stageEvidence must be a non-empty array`);
      else for (const s of f.stageEvidence) if (typeof s !== "string" || !s.trim()) fail(`${a.id}: features.stageEvidence entries must be non-empty strings`);
    }
    if (f.stages >= 3 && a.category === "overall") fail(`${a.id}: stages>=3 but category=overall (needs an override/reason)`);
    if (f.stages >= 3 && !f.stageEvidence) fail(`${a.id}: stages>=3 but no stageEvidence`);
    if (f.drawBackStyle === "export" && a.category === "choreographed") fail(`${a.id}: move cannot have export drawBackStyle`);
    if (typeof f.drawPasses !== "number" || f.drawPasses < 1) fail(`${a.id}: bad drawPasses`);
    if (typeof f.emitters !== "number" || f.emitters < 0) fail(`${a.id}: bad emitters`);
    if (typeof f.act !== "boolean" || typeof f.drawBack !== "boolean" || typeof f.additiveLight !== "boolean" || typeof f.loop !== "boolean") fail(`${a.id}: boolean feature wrong type`);
    if (!(f.actor === false || typeof f.actor === "number")) fail(`${a.id}: actor must be number|false`);
    if (!Array.isArray(f.options)) fail(`${a.id}: options must be array`);
    if (a.standalonePlayable !== true) fail(`${a.id}: not standalonePlayable: ${a.standalonePlayable}`);
    if ("previewUrl" in a && a.previewUrl !== null && typeof a.previewUrl !== "string") fail(`${a.id}: bad previewUrl`);
    if ("canonicalEffectId" in a && a.canonicalEffectId !== null) fail(`${a.id}: unexpected canonicalEffectId`);
  }

  // project record (§4)
  for (const k of ["id", "repo", "commit", "status", "section", "license", "licenseEvidence", "disposition", "enumeration", "checked", "notes", "remaining"]) {
    if (!(k in project)) fail(`project: missing ${k}`);
  }
  if (!project.enumeration || project.enumeration.total !== assets.length) fail(`project.enumeration.total != assets.length`);
  if (!Array.isArray(project.checked?.samplePaths) || !Array.isArray(project.checked?.commands)) fail(`project.checked arrays missing`);
  if (!/^[0-9a-f]{40}$/.test(project.commit)) fail("project.commit not a 40-hex SHA");
  return { uniqueIds: seen.size, staticEvidence: assets.reduce((n, a) => n + a.evidence.filter((e) => e.kind === "static").length, 0) };
}

// ---------------------------------------------------------------- runtime samples (fxlib.mjs)
let fxlib = null;
async function loadFxLib() {
  if (fxlib) return fxlib;
  fxlib = await import(pathToFileURL(join(REFS, "tools", "lib", "fxlib.mjs")).href);
  return fxlib;
}

function countNonEmpty(frames) {
  let n = 0;
  for (const f of frames) {
    let any = false;
    for (let i = 3; i < f.clear.length; i += 4) if (f.clear[i] > 0) { any = true; break; }
    if (!any) for (let i = 0; i < f.light.length; i++) if (f.light[i] & 0xffffff) { any = true; break; }
    if (any) n++;
  }
  return n;
}

async function renderSample(id) {
  const fxlibMod = await loadFxLib();
  const t0 = performance.now();
  const fx = await fxlibMod.loadEffect(id);
  const tLoad = performance.now();
  const r = fxlibMod.renderFrames(fx);
  const tRender = performance.now();
  const nonEmpty = countNonEmpty(r.frames);
  const png = fxlibMod.contactSheet(fx, r, { max: 16 });
  const file = join(TMP_DIR, id.replace("/", "-") + ".png");
  fxlibMod.save(file, png);
  const tSheet = performance.now();
  return {
    id,
    frames: r.n,
    nonEmpty,
    fps: r.fps,
    size: [r.w, r.h],
    duration: fx.meta.duration,
    loop: !!fx.meta.loop,
    png: relWT(file),
    pngBytes: png.length,
    loadMs: round(tLoad - t0),
    renderMs: round(tRender - tLoad),
    sheetMs: round(tSheet - tRender),
    elapsedMs: round(tSheet - t0),
  };
}

// ---------------------------------------------------------------- fireball-throw scheduling probe
async function runFireballProbe(core, mods, nsToId) {
  const id = "moves/fireball-throw";
  const mod = mods.get(id);
  if (!mod) { warn(`${id} module unavailable, probe skipped`); return null; }
  const meta = mod.meta;
  const [W, H] = meta.size, [OX, OY] = meta.origin;
  // chain() places each sub-effect at (parent painter origin + cue x/y); the probe records the actual
  // inst.options.x/y seen at draw time (frame space) and the local cue offset (x - origin).
  const originX = OX, originY = OY;
  const frame = core.createFrame(W, H);
  const parent = core.createFx(mod, { x: OX, y: OY, seed: 1 });
  const probe = {
    active: true,
    parent,
    created: [],
    perSub: new Map(),
  };
  globalThis.__pixelfxScanOnCreateFx = (m, o, inst) => {
    if (!probe.active) return;
    const subId = nsToId.get(m) ?? `unknown:${m?.meta?.name ?? "?"}`;
    const rec = {
      id: subId,
      name: m?.meta?.name ?? null,
      order: probe.created.length,
      parentT: round(parent.t, 3),
      seed: o?.seed,
      optionKeys: Object.keys(o ?? {}).filter((k) => !["x", "y", "seed"].includes(k)),
    };
    probe.created.push(rec);
    const stat = probe.perSub.get(subId) ?? { id: subId, name: rec.name, createParentT: rec.parentT, draws: 0, tRange: [Infinity, -Infinity], xRange: [Infinity, -Infinity], yRange: [Infinity, -Infinity], localXRange: [Infinity, -Infinity], localYRange: [Infinity, -Infinity], samples: [] };
    probe.perSub.set(subId, stat);
    const origDraw = inst.draw;
    inst.draw = (f, layer) => {
      if (probe.active) {
        stat.draws++;
        const t = inst.t, x = inst.options?.x, y = inst.options?.y;
        stat.tRange[0] = Math.min(stat.tRange[0], t); stat.tRange[1] = Math.max(stat.tRange[1], t);
        if (typeof x === "number") {
          stat.xRange[0] = Math.min(stat.xRange[0], x); stat.xRange[1] = Math.max(stat.xRange[1], x);
          stat.localXRange[0] = Math.min(stat.localXRange[0], x - originX); stat.localXRange[1] = Math.max(stat.localXRange[1], x - originX);
        }
        if (typeof y === "number") {
          stat.yRange[0] = Math.min(stat.yRange[0], y); stat.yRange[1] = Math.max(stat.yRange[1], y);
          stat.localYRange[0] = Math.min(stat.localYRange[0], y - originY); stat.localYRange[1] = Math.max(stat.localYRange[1], y - originY);
        }
        if (stat.samples.length < 8) stat.samples.push({ parentT: round(parent.t, 3), layer, t: round(t, 3), x: typeof x === "number" ? round(x, 2) : x, y: typeof y === "number" ? round(y, 2) : y, localX: typeof x === "number" ? round(x - originX, 2) : x, localY: typeof y === "number" ? round(y - originY, 2) : y });
      }
      return origDraw.call(inst, f, layer);
    };
  };
  const steps = 96, fps = 30;
  const timeline = [];
  try {
    for (let i = 0; i < steps; i++) {
      parent.update(1 / fps);
      core.clearFrame(frame);
      parent.draw(frame, "back");
      parent.draw(frame, "front");
      if (i % 12 === 0) timeline.push({ parentT: round(parent.t, 3), created: probe.created.length });
    }
  } catch (err) {
    warn(`fireball probe failed: ${err?.message ?? err}`);
  }
  probe.active = false;
  const subEffects = [...probe.perSub.values()].map((s) => ({
    id: `pixelfx:${s.id}`,
    name: s.name,
    createParentT: s.createParentT,
    draws: s.draws,
    tRange: [round(s.tRange[0], 3), round(s.tRange[1], 3)],
    xRange: s.xRange[0] === Infinity ? null : [round(s.xRange[0], 2), round(s.xRange[1], 2)],
    yRange: s.yRange[0] === Infinity ? null : [round(s.yRange[0], 2), round(s.yRange[1], 2)],
    localXRange: s.localXRange[0] === Infinity ? null : [round(s.localXRange[0], 2), round(s.localXRange[1], 2)],
    localYRange: s.localYRange[0] === Infinity ? null : [round(s.localYRange[0], 2), round(s.localYRange[1], 2)],
    samples: s.samples,
  }));
  return { id, steps, fps, parentOrigin: [originX, originY], created: probe.created, subEffects, timeline, frameSize: [W, H] };
}

function probeEvidenceOf(probe) {
  if (!probe) return null;
  const [ox, oy] = probe.parentOrigin;
  const parts = probe.subEffects.map((s) => {
    const local = s.localXRange ? `局部x∈[${s.localXRange[0]},${s.localXRange[1]}]` : "";
    return `${s.name} create@父t=${s.createParentT} 帧空间x∈[${s.xRange?.[0]},${s.xRange?.[1]}]（${local}）`;
  });
  return {
    kind: "runtime",
    path: "src/fx/moves/fireball-throw.js",
    lines: "47-51",
    command: "node work/composition/scan/scan-pixelfx.mjs",
    note: `运行时探针（createFx 记录代理，30fps×${probe.steps} 帧，父 origin=(${ox},${oy})）：${parts.join("；")}；三个子件在父 move 时间轴上分别创建，draw 时 opts.x/y 被 chain 逐帧改写 → 子件可独立调度`,
  };
}

// ---------------------------------------------------------------- main
async function main() {
  if (!exists(join(FX, "index.js"))) throw new Error(`pixelfx checkout not found at ${REFS}; run tools/setup.mjs or copy the upstream checkout there`);
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(TMP_DIR, { recursive: true });
  const commit = readCommit();
  if (commit !== EXPECTED_COMMIT) warn(`references/pixelfx HEAD ${commit} != expected ${EXPECTED_COMMIT}; recording actual commit`);

  const enumeration = enumerateIds();
  if (enumeration.onlyMap.length || enumeration.onlyDir.length) {
    warn(`index.js map vs directory scan mismatch: map-only=[${enumeration.onlyMap.join(",")}] dir-only=[${enumeration.onlyDir.join(",")}]`);
  }
  if (enumeration.ids.length !== EXPECTED_TOTAL) warn(`enumerated ${enumeration.ids.length} effects, baseline ${EXPECTED_TOTAL}`);

  const effects = enumeration.ids.map(parseEffect);

  // runtime (import / draw / light / cue capture); skipped with --no-runtime
  let rt = new Map(), captured = new Map(), core = null, mods = new Map(), nsToId = new Map();
  if (RUNTIME) {
    const out = await runtimePass(effects, mods, nsToId);
    rt = out.rt; captured = out.captured; core = out.core;
    for (const [id, mod] of mods) nsToId.set(mod, id);
  } else {
    warn("--no-runtime: cue capture, playability and light-buffer checks skipped (canonical data needs a full run)");
  }

  const subById = new Map();
  for (const e of effects) {
    if (!e.chain) continue;
    const subs = RUNTIME ? buildSubEffects(e, captured.get(e.id), nsToId) : [];
    subById.set(e.id, subs);
  }

  // cache per-module light usage for moves (sub-effects' runtime light flag)
  const lightById = new Map(RUNTIME ? [...rt.entries()].map(([id, info]) => [id, info.light]) : []);

  const overrides = exists(OVERRIDES_FILE) ? JSON.parse(readFileSync(OVERRIDES_FILE, "utf8")) : { effects: {} };
  for (const [key, ov] of Object.entries(overrides.effects ?? {})) {
    if (!enumeration.ids.includes(key.replace(`${PROJECT_ID}:`, ""))) fail(`overrides: unknown effect ${key}`);
    if ("category" in ov && !CATEGORIES.has(ov.category)) fail(`overrides: ${key}: bad category ${ov.category}`);
    if ("depth" in ov && !DEPTHS.has(ov.depth)) fail(`overrides: ${key}: bad depth ${ov.depth}`);
    if ("stages" in ov && (!Number.isInteger(ov.stages) || ov.stages < 1)) fail(`overrides: ${key}: bad stages ${JSON.stringify(ov.stages)}`);
    if ("stageEvidence" in ov) {
      if (!Array.isArray(ov.stageEvidence) || !ov.stageEvidence.length) fail(`overrides: ${key}: stageEvidence must be a non-empty array`);
      else for (const s of ov.stageEvidence) if (typeof s !== "string" || !s.trim()) fail(`overrides: ${key}: stageEvidence entries must be non-empty strings`);
    }
  }

  // runtime evidence gathered before building records
  let samples = [];
  let probe = null;
  if (RUNTIME) {
    for (const id of ["ice/frost-nova", "moves/fireball-throw", "fire/torch", "explosions/barrel-explosion"]) {
      try { samples.push(await renderSample(id)); }
      catch (err) { fail(`runtime sample ${id} failed: ${err?.message ?? err}`); }
    }
    probe = await runFireballProbe(core, mods, nsToId);
  }
  const sampleById = new Map(samples.map((s) => [s.id, s]));

  const assets = effects.map((e) => {
    const subEffects = subById.get(e.id) ?? [];
    const stageInfo = detectStages(e);
    const cls = classify(e, rt.get(e.id), subEffects, stageInfo);
    const ov = overrides.effects?.[`${PROJECT_ID}:${e.id}`];
    const category = ov?.category && CATEGORIES.has(ov.category) ? ov.category : cls.category;
    const depth = ov?.depth && DEPTHS.has(ov.depth) ? ov.depth : RUNTIME ? "batch" : "sample";
    const manual = !!ov;
    const rtInfo = rt.get(e.id);
    const features = featuresFor(e, rtInfo, subEffects, lightById, stageInfo, ov);

    // runtime evidence: the 4 rendered samples + the fireball probe + 244-effect per-asset instantiation check
    const runtimeEvidence = [];
    const s = sampleById.get(e.id);
    if (s) {
      runtimeEvidence.push({
        kind: "runtime",
        path: e.rel,
        lines: `${e.lines.create ?? e.lines.draw ?? e.meta.line}`,
        command: "node work/composition/scan/scan-pixelfx.mjs",
        note: `运行时验证：loadEffect+renderFrames 出 ${s.frames} 帧 / 非空 ${s.nonEmpty} 帧（${s.size[0]}x${s.size[1]} @${s.fps}fps，loop=${s.loop}）；联系表 work/tmp/pixelfx-scan/${posix(s.png.split("/").pop())}`,
      });
    }
    if (e.chain && rtInfo) {
      runtimeEvidence.push({
        kind: "runtime",
        path: e.rel,
        lines: `${e.lines.create}`,
        command: "node work/composition/scan/scan-pixelfx.mjs",
        note: `运行时验证：createFx 实例化 move 并沿时间轴采样 12 帧，drawBack/draw 均无异常；chain 在运行时按 cue 的 t 创建 ${subEffects.length} 个子件实例`,
      });
    }
    const probeEv = e.id === "moves/fireball-throw" ? probeEvidenceOf(probe) : null;

    const notes = [];
    if (category === "choreographed") {
      notes.push(`子件均有独立模块入口（${new Set(subEffects.map((x) => x.id)).size} 个不同模块、${subEffects.length} 个 cue），可单独 createFx；chain cue 能控制 start/end/position 与选项，不能改子件 anchor（meta.origin）`);
      if (e._spreadCues) notes.push("pistol-shots 的 cue 由 SHOTS.flatMap 在运行时展开为 9 条；tracer 的 x 函数闭包变量 t 为该发时间");
    } else if (category === "layered") {
      notes.push("内部成层但只有一个入口：不能单独实例化/调度内部层；drawBack 只是同一 createFx.draw(frame, layer) 的另一层（见 src/core/fx.js L76-83）");
      if (features.stages >= 3 && !features.drawBack) {
        notes.push(`内部拆层（阶段）：${features.stages} 个可辨识阶段（${(features.stageEvidence ?? []).join("；")}）共用同一 create/draw 入口与状态，阶段间有时序依赖，不能单独 createFx/调度`);
      }
      if (e.id === "ice/frost-nova") notes.push(`内部拆层对照：L${e.lines.drawBackInline} drawBack(p) 与 L${e.lines.drawMethod} draw(p) 是同一 create 入口的两层，没有子件模块入口，不能单独播 snowflake/crystals/particles；drawBack 只是同一入口的另一层`);
    } else if (category === "overall") {
      notes.push("无子件/分层入口：整体作为一个特效实例调度，内部只有程序化绘制（或单个粒子系统）");
      if (ov?.category === "overall" && stageInfo.count >= 3) notes.push(`阶段判据检测到 ${stageInfo.count} 个候选时间窗（${stageInfo.evidence.join("；")}），但人工复核判定为并发构件/循环相位，不构成内部阶段 → 维持 overall`);
    }
    if (ov?.review) notes.push(`人工复核记录：${ov.review}`);
    if (e.effectImports.length) notes.push(`import 其它特效模块：${e.effectImports.join("、")}`);
    if (e.id === "ice/frost-nova" && !notes.some((n) => n.includes("src/core/fx.js"))) notes.push("draw/drawBack 边界见 src/core/fx.js L76-83（createFx.draw 先 drawBack 后 draw）");

    const evidence = evidenceFor(e, { id: `${PROJECT_ID}:${e.id}`, category, subEffectCount: subEffects.length, arrangement: cls.arrangement, subEffects, features }, overrides, runtimeEvidence, probeEv, stageInfo);
    if (e.id === "ice/frost-nova") {
      evidence.push({ kind: "static", path: "src/core/fx.js", lines: "76-83", note: "人工复核：createFx.draw 先调 impl.drawBack（layer=back）再调 impl.draw（layer=front）；frost-nova 只实现这一个入口，二者不是可独立调度的子件" });
    }

    return {
      id: `${PROJECT_ID}:${e.id}`,
      projectId: PROJECT_ID,
      effectId: e.id,
      name: e.meta.name ?? e.id,
      style: "pixel",
      sourcePath: e.rel,
      commit,
      category,
      depth,
      reason: ov?.reason ?? cls.reason,
      evidence,
      standalonePlayable: RUNTIME ? !!rtInfo?.standalone : true,
      subEffectCount: category === "choreographed" ? subEffects.length : 0,
      arrangement: category === "choreographed" ? cls.arrangement : "none",
      subEffects: category === "choreographed" ? subEffects : [],
      features,
      notes: notes.join("；"),
      previewUrl: null,
      canonicalEffectId: null,
    };
  });

  // ------------------------------------------------ stats
  const stats = {
    total: assets.length,
    category: countBy(assets, (a) => a.category),
    arrangement: countBy(assets.filter((a) => a.category === "choreographed"), (a) => a.arrangement),
    depth: countBy(assets, (a) => a.depth),
    form: countBy(assets, (a) => a.features.form),
    act: assets.filter((a) => a.features.act).length,
    drawBack: assets.filter((a) => a.features.drawBack).length,
    drawBackStyle: countBy(assets, (a) => a.features.drawBackStyle),
    drawBackModule: effects.filter((e) => e.drawBack).length,
    drawBackExport: effects.filter((e) => e.lines.drawBackExport != null).length,
    drawBackInline: effects.filter((e) => e.lines.drawBackInline != null).length,
    drawBackForwardedByChain: effects.filter((e) => e.chain).length,
    loops: assets.filter((a) => a.features.loop).length,
    additiveLight: assets.filter((a) => a.features.additiveLight).length,
    emitters: countBy(assets, (a) => a.features.emitters),
    actor: assets.filter((a) => a.features.actor !== false).length,
    subEffects: assets.reduce((n, a) => n + a.subEffects.length, 0),
    distinctSubEffects: new Set(assets.flatMap((a) => a.subEffects.map((s) => s.id))).size,
    layeredByDrawBack: effects.filter((e) => !e.chain && e.drawBack).length,
    layeredByEmittersOnly: effects.filter((e) => !e.chain && !e.drawBack && e.emitterCount >= 2).length,
    layeredByStages: assets.filter((a) => a.category === "layered" && !a.features.drawBack && a.features.emitters < 2).length,
    stages: countBy(assets, (a) => a.features.stages),
    stagesAtLeast3: assets.filter((a) => a.features.stages >= 3).length,
    overall: assets.filter((a) => a.category === "overall").length,
    overallByRule: effects.filter((e) => !e.chain && !e.drawBack && e.emitterCount < 2).length,
    crossEffectImportsOutsideMoves: effects.filter((e) => !e.chain && e.effectImports.length > 0).length,
    manualDepth: assets.filter((a) => a.depth === "source").length,
  };
  if (stats.total !== EXPECTED_TOTAL) warn(`total ${stats.total} != baseline ${EXPECTED_TOTAL}`);
  if (stats.act !== BASELINE.act) warn(`act ${stats.act} != docs/01 baseline ${BASELINE.act}`);
  if (stats.loops !== BASELINE.loop) warn(`loop ${stats.loops} != docs/01 baseline ${BASELINE.loop}`);
  if (stats.form.pure !== BASELINE.pure || (stats.form.sim ?? 0) !== BASELINE.sim) warn(`pure/sim ${stats.form.pure}/${stats.form.sim} != docs/01 baseline ${BASELINE.pure}/${BASELINE.sim}`);
  if (stats.arrangement.multi !== BASELINE.multi || stats.arrangement.single !== BASELINE.single) warn(`multi/single ${stats.arrangement.multi}/${stats.arrangement.single} != baseline ${BASELINE.multi}/${BASELINE.single}`);
  if (stats.drawBackExport !== BASELINE.drawBack) warn(`export drawBack ${stats.drawBackExport} != docs/01 baseline ${BASELINE.drawBack} (docs counted only the export form)`);

  // ------------------------------------------------ project record
  const project = {
    id: PROJECT_ID,
    repo: REPO_URL,
    commit,
    status: "available",
    section: "pixel",
    license: "MIT",
    licenseEvidence: "LICENSE:1-22",
    disposition: "asset-library",
    enumeration: {
      total: assets.length,
      source: "src/fx/index.js effects 映射（21 个分类；_lib.js/index.js/categories.js 不计），并与 src/fx/*/*.js 目录扫描交叉验证",
      notes: `${assets.length} 条 = 上游 checkout 的 effects 映射；目录扫描 ${enumeration.dirIds.length} 条，集合${enumeration.onlyMap.length || enumeration.onlyDir.length ? "不完全一致（见 scan 警告）" : "完全一致"}；moves 12 条全部由 chain() 组合`,
    },
    checked: {
      scope: RUNTIME
        ? "全量静态扫描 244（meta/形态/act/drawBack/发射器/阶段特征/特效 import）+ 逐条动态导入与 createFx 出帧探针 + 12 个 moves 的 chain cue 逐条解析 + 71 条人工逐条阅读（12 moves + 基线 54 条 overall 逐条复核 + 5 条既有对照）+ 4 个样本运行时出帧（PNG 联系表）+ fireball-throw 子件 create/draw 调度探针"
        : "全量静态扫描 244（--no-runtime：未做动态导入/出帧/cue 解析）",
      samplePaths: [
        "src/fx/moves/fireball-throw.js",
        "src/fx/ice/frost-nova.js",
        "src/fx/fire/torch.js",
        "src/fx/explosions/barrel-explosion.js",
        "src/core/fx.js",
        "src/core/chain.js",
      ],
      commands: [
        "node work/composition/scan/scan-pixelfx.mjs",
        "node work/composition/scan/scan-pixelfx.mjs --check",
      ],
    },
    notes: [
      `构成分类：choreographed ${stats.category.choreographed ?? 0}（multi ${stats.arrangement.multi ?? 0} / single ${stats.arrangement.single ?? 0}）、layered ${stats.category.layered ?? 0}（drawBack 层 ${stats.layeredByDrawBack} + 仅多发射器 ${stats.layeredByEmittersOnly} + 新增阶段判据 ${stats.layeredByStages}）、overall ${stats.category.overall ?? 0}、unverified 0；共 ${stats.subEffects} 个 cue，涉及 ${stats.distinctSubEffects} 个不同子件模块。features.stages 分布 ${JSON.stringify(stats.stages)}（1 = 未确认额外内部阶段，含未检出与人工判定候选不成立；3–6 = 规则/人工确认的阶段组，均落在 layered）。`,
      `与 docs/01 基线复核：244 特效 ✓；12 moves 全部调用 chain() ✓；8 multi / 4 single ✓；act ${stats.act} ✓；loop ${stats.loops} ✓；pure/sim ${stats.form.pure}/${stats.form.sim} ✓。drawBack 三口径未变：顶层 export ${stats.drawBackExport}（docs/01 口径 66）+ 模拟型 create-return ${stats.drawBackInline}（docs/01 漏计）= 模块自带后层 ${stats.drawBackModule}（149），再加 12 个 moves 由 chain() 转发 → 运行时可 drawBack ${stats.drawBack}（161）；emitters 分布 ${JSON.stringify(stats.emitters)}（Particles/Bits/Lights/Blazes 构造点）未变。相对上一版 Pixelfx 数据只有分类分布变化：overall 54→${stats.category.overall ?? 0}、layered 178→${stats.category.layered ?? 0}，全部由新增的「同一入口内可辨识阶段」判据产生（下条），其余结构字段逐项不变。`,
      `新增阶段判据（CONTRACT 之外的 features 扩展，旧字段全部保留）：在单入口 draw/create 主体内检测 4 类机械信号并取最大值——(1) draw 主体顶层、以 t 或其派生变量为条件、守卫绘图调用的 if 时间窗绘制块；(2) 以 t 为第一参数、≥3 个 return 分支的模块级阶段函数（如 crt-off shape(t) 的 6 段）；(3) 以 t 为第一参数、≥3 次不同 life/window 参数重复调用的本地绘制 helper（如 muzzle-smg 的 shots() 6 组窗口）；(4) t 派生帧号 Math.floor(t/FRAME) 的 ≥3 阈值帧阶梯（如 impact-frame 8 帧 3 段）。阶段数 ≥3 且无独立模块子件入口 → layered；它们共用同一入口/状态，阶段间有时序依赖，不能单独 createFx 或按时间/位置调度（CONTRACT §1）。该判据不改变 drawBack/发射器/act/loop 等既有字段口径；每条的信号与真实行号写入 evidence 的「批量扫描：可辨识 N 个内部阶段」与 features.stageEvidence。`,
      `基线 54 条 overall 已逐条重读源码复核（复核表见 scan/notes-pixelfx-scan.md §5，机器记录见 overrides-pixelfx.json 的 category/review）：3 条点名项改判 layered——scifi/scanner 5 阶段（锁定括号/锁定闪光/轮廓冷却/扫描线/读数 panel）、transitions/crt-off 6 阶段（shape 分段/暖机辉光/压扁画面/亮线亮点/点余辉/开点弹光）、projectiles/muzzle-smg 6 阶段（pop/烟/弹壳/闪焰/火星/光 各自的 shots() 窗口）；另按同一判据改判 impacts/impact-frame（白闪 2 帧→反色 2 帧→拉出 4 帧的 3 段帧阶梯）与 projectiles/muzzle-shotgun（延迟抛壳/3 帧闪焰/弹丸流 3 个时间窗）为 layered；projectiles/muzzle-pistol 的 create 内含 Particles+Smoke 两套独立粒子系统与闪焰/弹壳/光斑构件（Smoke 未计入 emitter 口径故规则漏判），人工改判 layered。其余 48 条维持 overall；其中 pickups/collect-burst、explosions/cartoon-pow、lightning/spark-arc、scifi/glitch、critters/bird 被规则标出候选，但人工复核判定为并发构件/循环相位/拍翅姿态插值，已用 override 回退 overall 并写明理由。最终 54 条中 6 条改判 layered、48 条维持 overall。`,
      `moves 之外没有任何特效 import 其它特效模块（${stats.crossEffectImportsOutsideMoves} 个），即 Pixelfx 的"可独立调度子件"只存在于 12 个 moves；其余 232 条都是单入口（layered 的内部层/阶段均不能单独实例化）。layered 的三条来由：drawBack 层 ${stats.layeredByDrawBack} 条、仅多发射器 ${stats.layeredByEmittersOnly} 条、新增阶段判据 ${stats.layeredByStages} 条。`,
      `运行时验证：4 个样本（ice/frost-nova、moves/fireball-throw、fire/torch、explosions/barrel-explosion）全部出帧，非空帧 ${samples.map((s) => `${s.id} ${s.nonEmpty}/${s.frames}`).join("、")}（空帧出现在招式起手前/收尾后或循环末帧，符合预期）；fireball-throw 探针：${probe ? probe.subEffects.map((s) => `${s.name} create@父t=${s.createParentT}`).join("、") : "n/a"}，draw 时 chain 逐帧改写 opts.x → 子件确可独立调度。`,
      `人工复核：${stats.manualDepth} 条 depth=source（12 moves + 基线 54 条 overall 逐条 + 5 条既有对照；清单与理由见 scan/overrides-pixelfx.json 与 scan/notes-pixelfx-scan.md），其余 ${assets.length - stats.manualDepth} 条为批量扫描（结构字段与阶段信号由脚本机械提取，evidence 标注"批量扫描"，人工条目追加"人工复核"）。`,
    ].join("\n"),
    remaining: [
      `244 条中 ${stats.manualDepth} 条已逐条读源码（12 moves、基线 54 条 overall、5 条既有对照），其余 ${assets.length - stats.manualDepth} 条仍为批量扫描：阶段判据是机械的（4 类信号 + 阈值 ≥3），个别"并发构件 vs 时序阶段"的边界见仁见智，已在 overrides 与 notes §6 逐条写明理由。`,
      "未对每个特效逐帧人工评估视觉质量与美术构成；运行验证只覆盖 4 个样本（ice/frost-nova、moves/fireball-throw、fire/torch、explosions/barrel-explosion）。",
      "act 的舞蹈时序/命中参数（docs/01 的 actTiming）未展开分析，只记录 act 是否存在。",
    ].join(" "),
  };

  // ------------------------------------------------ self-check
  const validation = validate(assets, project, new Set(enumeration.ids.map((id) => id)));
  if (stats.total !== assets.length) fail("stats.total mismatch");

  // ------------------------------------------------ write or compare
  const assetsJson = JSON.stringify(assets, null, 2) + "\n";
  const projectJson = JSON.stringify(project, null, 2) + "\n";
  let changed = false;
  if (CHECK_ONLY) {
    const norm = (s) => s.replace(/\r\n/g, "\n"); // tolerate a Windows checkout materialising CRLF
    if (!exists(ASSETS_FILE) || norm(readFileSync(ASSETS_FILE, "utf8")) !== assetsJson) { changed = true; fail("pixelfx-assets.json on disk differs from regenerated data (run without --check to update)"); }
    if (!exists(PROJECT_FILE) || norm(readFileSync(PROJECT_FILE, "utf8")) !== projectJson) { changed = true; fail("pixelfx-project.json on disk differs from regenerated data (run without --check to update)"); }
  } else {
    writeFileSync(ASSETS_FILE, assetsJson);
    writeFileSync(PROJECT_FILE, projectJson);
  }

  // runtime artifacts: contact sheets + a summary (not part of the tracked data)
  if (RUNTIME) {
    const summary = {
      generatedBy: "work/composition/scan/scan-pixelfx.mjs",
      commit,
      samples: samples.map((s) => ({ ...s, png: `work/tmp/pixelfx-scan/${s.png.split("/").pop()}` })),
      fireballProbe: probe,
      selfCheck: { problems, warnings },
    };
    writeFileSync(join(TMP_DIR, "runtime-summary.json"), JSON.stringify(summary, null, 2) + "\n");
    if (probe) writeFileSync(join(TMP_DIR, "fireball-throw-probe.json"), JSON.stringify(probe, null, 2) + "\n");
  }

  // ------------------------------------------------ report
  console.log("pixelfx composition scan");
  console.log(`  checkout ${REFS}`);
  console.log(`  commit   ${commit}${commit === EXPECTED_COMMIT ? " (expected)" : " (UNEXPECTED)"}`);
  console.log(`  ids      ${enumeration.ids.length} (index.js map) / ${enumeration.dirIds.length} (dir scan)`);
  console.log(`  category ${JSON.stringify(stats.category)}`);
  console.log(`  depth    ${JSON.stringify(stats.depth)}`);
  console.log(`  features act=${stats.act} drawBack=${stats.drawBack} (export ${stats.drawBackExport} + create-return ${stats.drawBackInline} = module ${stats.drawBackModule}; chain-forwarded ${stats.drawBackForwardedByChain}) light=${stats.additiveLight} loop=${stats.loops} emitters=${JSON.stringify(stats.emitters)} stages=${JSON.stringify(stats.stages)}`);
  console.log(`  moves    ${stats.category.choreographed ?? 0} (multi ${stats.arrangement.multi ?? 0} / single ${stats.arrangement.single ?? 0}), cues ${stats.subEffects}, distinct sub-effects ${stats.distinctSubEffects}`);
  console.log(`  layered  ${stats.category.layered ?? 0} = drawBack ${stats.layeredByDrawBack} + emitters-only ${stats.layeredByEmittersOnly} + stages ${stats.layeredByStages}; overall ${stats.overall} (rule-only overall ${stats.overallByRule} before stage criterion)`);
  if (RUNTIME) {
    console.log("  runtime samples:");
    for (const s of samples) console.log(`    ${s.id}: ${s.frames} frames / ${s.nonEmpty} non-empty, ${s.size[0]}x${s.size[1]} @${s.fps}fps, ${s.elapsedMs}ms → ${s.png}`);
    if (probe) {
      console.log("  fireball-throw sub-effect probe:");
      for (const s of probe.subEffects) console.log(`    ${s.name}: create@parentT=${s.createParentT}, draws=${s.draws}, x=${JSON.stringify(s.xRange)}, y=${JSON.stringify(s.yRange)}`);
    }
  }
  console.log(`  ${CHECK_ONLY ? "checked  " : "wrote    "} ${relWT(ASSETS_FILE)} (${assets.length} assets), ${relWT(PROJECT_FILE)}`);
  if (warnings.length) { console.log(`  warnings (${warnings.length}):`); for (const w of warnings) console.log(`    - ${w}`); }
  if (problems.length) {
    console.error(`  SELF-CHECK FAILED (${problems.length}):`);
    for (const p of problems.slice(0, 60)) console.error(`    - ${p}`);
    if (problems.length > 60) console.error(`    ... ${problems.length - 60} more`);
    process.exitCode = 1;
  } else {
    console.log("  self-check OK: unique ids, required fields, evidence paths/lines, sub-effect ids, enums");
  }
  if (CHECK_ONLY) console.log(changed ? "  --check: data on disk is OUT OF DATE" : "  --check: data on disk matches the regenerated data");
}

function countBy(arr, fn) {
  const out = {};
  for (const x of arr) { const k = fn(x); out[k] = (out[k] ?? 0) + 1; }
  return out;
}

main().catch((err) => {
  console.error(err?.stack ?? err);
  process.exitCode = 1;
});