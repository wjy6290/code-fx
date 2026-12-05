#!/usr/bin/env node
// sync-vendor-provenance.mjs — regenerate or verify vendor/pixelfx/PROVENANCE.md.
//
// The vendored tree `work/oblique/samples/vendor/pixelfx/` is a byte-for-byte copy of upstream
// `patch-gg/pixelfx` at the pinned commit (MIT), except for the documented local shim
// `src/core/index.js` and the generated `PROVENANCE.md` itself. This tool derives the whole
// provenance document from the tree on disk, the pinned upstream git blobs in `references/pixelfx/`
// and the import closures of the registered oblique samples, then either checks it or rewrites it.
//
//   node work/oblique/samples/tools/sync-vendor-provenance.mjs            # same as --check
//   node work/oblique/samples/tools/sync-vendor-provenance.mjs --check    # verify (exit 0 = ok)
//   node work/oblique/samples/tools/sync-vendor-provenance.mjs --write    # rewrite PROVENANCE.md
//   node work/oblique/samples/tools/sync-vendor-provenance.mjs --self-test  # LF/CRLF + content-mutation checks
//
// Line endings: the tracked PROVENANCE.md records **git blob bytes** (upstream files) and **LF-normalised
// bytes** (the local shim) only — never raw working-tree bytes — so the same commit produces the identical
// tracked document on an LF checkout and a CRLF (Windows core.autocrlf=true) checkout. Raw on-disk byte
// hashes are still useful for debugging; they are written to the gitignored diagnostic log
// `work/tmp/vendor-provenance-diagnostics.log` instead of the tracked file.
//
// --check passes only when:
//   (a) every file in the vendor tree (except PROVENANCE.md) is either byte-identical (CRLF→LF
//       normalised) to its blob at the pinned upstream commit, or the documented local shim;
//   (b) every vendored file is reachable from at least one sample/compat import closure, or is a
//       documented upstream licence/notice file;
//   (c) every vendored import of every registered sample resolves to an existing file (and each
//       sample's `referenceEffectId` matches the vendored original it imports);
//   (d) PROVENANCE.md on disk equals the regenerated document (LF-normalised, deterministic — no
//       timestamps, stable ordering).
//
// Exit codes: 0 pass · 1 verification failure · 2 upstream checkout / pinned blob unavailable
// (the actionable message says to run `node tools/setup.mjs` first).
//
// Batch attribution is derived from `BATCH1-ADAPTATION-MATRIX.md` §3 statuses
// (`delivered-round1` / `batch-1` / `delivered-g2`…`delivered-g10` / `delivered-gp2`) plus each
// module's `referenceEffectId`; no sample list is hard-coded here, so growth batches map
// automatically once their matrix rows are marked delivered. A file needed by several batches is
// listed once under the earliest batch and names the others in its `batches` column.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..', '..');
const VENDOR = path.join(ROOT, 'work', 'oblique', 'samples', 'vendor', 'pixelfx');
const REFS = path.join(ROOT, 'references', 'pixelfx');
const SAMPLES_INDEX = path.join(ROOT, 'work', 'oblique', 'samples', 'index.mjs');
const MATRIX = path.join(ROOT, 'work', 'oblique', 'samples', 'BATCH1-ADAPTATION-MATRIX.md');
const OBLIQUE = path.join(ROOT, 'work', 'oblique');
const PROVENANCE = path.join(VENDOR, 'PROVENANCE.md');
const DIAGNOSTICS = path.join(ROOT, 'work', 'tmp', 'vendor-provenance-diagnostics.log');
const COMMIT = '5294518ce7c72e48b6100a744596e0acf57f2826';
const SHIM_REL = 'src/core/index.js';
const LICENCE_RELS = new Set(['LICENSE', 'NOTICE.md']);

// The documented shim. Kept here on purpose: --check compares the shim's LF-normalised bytes with
// this exact content, so an undocumented change to the shim is a provenance failure. When the shim
// is intentionally updated, update this constant in the same commit.
const SHIM_CONTENT = [
  '// Vendored pixelfx core entry shim.',
  '//',
  '// The vendored effect sources below are byte-identical copies of pixelfx at the pinned commit',
  `// ${COMMIT} (MIT, see ../PROVENANCE.md). Upstream imports the core as the`,
  '// relative URL "../../core/index.js"; this shim resolves that specifier to the repository runtime copy',
  '// (runtime/core/index.js), which `docs/08-html-runtime.md` keeps as a byte-identical copy of the upstream',
  '// core at the same commit (only the finite-number guard in painter.js differs, and the sandbox copy carries',
  '// the same patch). Keeping the shim instead of copying 15 core files means the vendored effect sources stay',
  '// byte-identical to upstream.',
  'export * from "../../../../../../../runtime/core/index.js";',
].join('\n');

// Section labels for the two batches that predate the growth expansion.
const FIXED_BATCHES = new Map([
  ['round-1', { key: 'round-1', label: 'Round-1 sources', order: 0, kind: 'fixed' }],
  ['batch-1', { key: 'batch-1', label: 'Batch-1 additions', order: 1, kind: 'fixed' }],
]);

const relToRoot = (abs) => path.relative(ROOT, abs).replaceAll('\\', '/');
const relToVendor = (abs) => path.relative(VENDOR, abs).replaceAll('\\', '/');
const readText = (file) => fs.readFileSync(file, 'utf8');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// Byte-level CRLF -> LF: drop 0x0d bytes that precede 0x0a (exactly what a Windows checkout adds).
function normalizeLf(buf) {
  const out = Buffer.allocUnsafe(buf.length);
  let n = 0;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] === 0x0d && buf[i + 1] === 0x0a) continue;
    out[n++] = buf[i];
  }
  return out.subarray(0, n);
}

function usage(message, exitCode = 1) {
  if (message) console.error(`[vendor-provenance] ${message}`);
  console.error(
    'usage: node work/oblique/samples/tools/sync-vendor-provenance.mjs [--check | --write]\n' +
      '  --check  (default) verify vendored bytes, upstream blobs, sample import closures and PROVENANCE.md\n' +
      '  --write  regenerate PROVENANCE.md deterministically (refuses when verification fails)'
  );
  process.exit(exitCode);
}

// ---------------------------------------------------------------------------------------------
// upstream checkout access (exit 2 when unavailable, with an actionable message)
// ---------------------------------------------------------------------------------------------
class UpstreamUnavailable extends Error {}

function upstreamDie(detail) {
  console.error(`[vendor-provenance] ${detail}`);
  console.error('[vendor-provenance] run `node tools/setup.mjs` first (from the repository root) to create the');
  console.error(`[vendor-provenance] gitignored upstream checkout references/pixelfx at the pinned commit.`);
  console.error(`[vendor-provenance] pinned commit: ${COMMIT}`);
  console.error('[vendor-provenance] if the checkout already exists, fetch the pin explicitly:');
  console.error(`[vendor-provenance]   git -C references/pixelfx fetch --depth 1 origin ${COMMIT}`);
  process.exit(2);
}

function git(args) {
  try {
    return execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') upstreamDie('git executable not found (required to read the pinned upstream blobs)');
    throw error;
  }
}

function assertUpstreamAvailable() {
  if (!fs.existsSync(REFS)) upstreamDie(`upstream checkout ${relToRoot(REFS)}/ is missing`);
  try {
    git(['-C', REFS, 'rev-parse', '--git-dir']);
  } catch {
    upstreamDie(`${relToRoot(REFS)}/ exists but is not a git checkout`);
  }
  try {
    git(['-C', REFS, 'cat-file', '-e', `${COMMIT}^{commit}`]);
  } catch {
    upstreamDie(`${relToRoot(REFS)}/ does not contain pinned commit ${COMMIT}`);
  }
}

/**
 * Read every pinned upstream blob in one `git cat-file --batch` call (one process instead of one per
 * file; the growth batches add 150+ vendored files). Returns Map<relPath, Buffer|null>; null means the
 * path does not exist at the pinned commit (i.e. a vendored file that is not upstream).
 */
function loadUpstreamBlobs(relPaths) {
  const result = new Map();
  if (!relPaths.length) return result;
  const input = `${relPaths.map((relPath) => `${COMMIT}:${relPath}`).join('\n')}\n`;
  let output;
  try {
    output = execFileSync('git', ['-C', REFS, 'cat-file', '--batch'], {
      input,
      maxBuffer: 256 * 1024 * 1024,
      windowsHide: true,
    });
  } catch (error) {
    if (error && error.code === 'ENOENT') upstreamDie('git executable not found (required to read the pinned upstream blobs)');
    throw new UpstreamUnavailable(`failed to read pinned upstream blobs: ${error.message}`);
  }
  let position = 0;
  for (const relPath of relPaths) {
    const headerEnd = output.indexOf(0x0a, position);
    if (headerEnd < 0) throw new UpstreamUnavailable(`truncated git cat-file output while reading ${relPath}`);
    const header = output.subarray(position, headerEnd).toString('utf8');
    position = headerEnd + 1;
    if (header.endsWith(' missing')) {
      result.set(relPath, null);
      continue;
    }
    const match = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header);
    if (!match) throw new UpstreamUnavailable(`unexpected git cat-file header for ${relPath}: ${header}`);
    const size = Number(match[2]);
    if (match[1] !== 'blob') {
      // A directory/other object at this path is not a vendored upstream file.
      result.set(relPath, null);
      position += size + 1;
      continue;
    }
    result.set(relPath, output.subarray(position, position + size));
    position += size + 1; // content is followed by one LF
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// matrix (§3 rows) + batch status parsing
// ---------------------------------------------------------------------------------------------
function splitTableRow(line) {
  const cells = [];
  let current = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '\\' && line[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function batchFromStatus(statusToken) {
  if (statusToken === 'delivered-round1') return FIXED_BATCHES.get('round-1');
  if (statusToken === 'batch-1') return FIXED_BATCHES.get('batch-1');
  // `verified-gpN` is the keep-UID / index-only delivery status (e.g. GP1 sky art); it owns no
  // sample module, so its vendored originals are declared directly from the matrix (see §2b below).
  const growth = /^(?:delivered|verified)-(g|gp)(\d+)$/i.exec(statusToken);
  if (growth) {
    const family = growth[1].toLowerCase();
    const index = Number(growth[2]);
    return {
      key: `${family}${index}`,
      label: family === 'g' ? `G${index}` : `GP${index}`,
      // G2..G10 run in delivery order after batch-1; GP1/GP2 are the parked bands listed after them.
      order: family === 'g' ? 1 + index : 100 + index,
      kind: 'growth',
    };
  }
  return null;
}

function parseMatrix() {
  if (!fs.existsSync(MATRIX)) throw new Error(`matrix not found: ${relToRoot(MATRIX)}`);
  const lines = readText(MATRIX).split(/\r?\n/);
  const start = lines.findIndex((line) => /^## 3\./.test(line));
  const end = lines.findIndex((line, index) => index > start && /^## 4\./.test(line));
  if (start < 0 || end < 0) throw new Error('matrix §3 (full adaptation matrix) not found');
  const rows = new Map();
  for (const line of lines.slice(start, end)) {
    const match = /^\|\s*`pixelfx:([^`]+)`\s*\|/.exec(line);
    if (!match) continue;
    const cells = splitTableRow(line);
    if (cells.length !== 12) throw new Error(`matrix §3 row for ${match[1]} has ${cells.length} cells, expected 12: ${line.slice(0, 120)}`);
    const id = match[1];
    const statusCell = cells[9];
    const statusToken = statusCell.split(/[；;]/)[0].trim();
    if (rows.has(id)) throw new Error(`duplicate matrix §3 row for pixelfx:${id}`);
    rows.set(id, { id, handling: cells[8], statusToken, batch: batchFromStatus(statusToken), notes: cells[10] });
  }
  if (!rows.size) throw new Error('matrix §3 parsed 0 effect rows');
  return rows;
}

// ---------------------------------------------------------------------------------------------
// source scanning: import specifiers, vendor resolution, import closures
// ---------------------------------------------------------------------------------------------
// Only `import` / `export ... from` statements are needed. Anchoring statements at a line start or
// after a semicolon avoids matching prose in comments; `[^;]*?` cannot run past the statement's
// terminating semicolon.
const FROM_RE = /(?:^|[;\n])[ \t]*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/g;
const SIDE_EFFECT_RE = /(?:^|[;\n])[ \t]*import\s*["']([^"']+)["']/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

function importSpecifiers(source) {
  const specs = new Set();
  for (const re of [FROM_RE, SIDE_EFFECT_RE, DYNAMIC_IMPORT_RE]) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(source)) !== null) specs.add(match[1]);
  }
  return [...specs];
}

/** Resolve one import specifier relative to the importing file. */
function resolveSpecifier(fromAbs, spec) {
  if (!spec.startsWith('.')) return { kind: 'external', spec };
  const targetAbs = path.resolve(path.dirname(fromAbs), spec);
  const rel = path.relative(VENDOR, targetAbs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return { kind: 'external', spec, targetAbs };
  const vendorRel = rel.replaceAll('\\', '/');
  let stat;
  try {
    stat = fs.statSync(targetAbs);
  } catch {
    return { kind: 'missing', spec, target: vendorRel };
  }
  if (stat.isDirectory()) return { kind: 'missing', spec, target: vendorRel };
  return { kind: 'vendor', spec, rel: vendorRel };
}

const EFFECT_FILE_RE = /^src\/fx\/([^/]+)\/([^/]+)\.js$/;
/** Bare upstream effect id (`cat/name`) for a vendored source file, or null for helpers. */
function effectIdFromVendorRel(rel) {
  const match = EFFECT_FILE_RE.exec(rel);
  if (!match) return null;
  const [, category, name] = match;
  if (name.startsWith('_') || name === 'index') return null;
  return `${category}/${name}`;
}

const vendorImportCache = new Map();
function vendorImports(rel) {
  if (vendorImportCache.has(rel)) return vendorImportCache.get(rel);
  if (!fs.existsSync(path.join(VENDOR, ...rel.split('/')))) throw new Error(`vendored file is missing: ${rel}`);
  const abs = path.join(VENDOR, ...rel.split('/'));
  const info = { vendor: [], missing: [], external: [] };
  for (const spec of importSpecifiers(readText(abs))) {
    const resolved = resolveSpecifier(abs, spec);
    if (resolved.kind === 'vendor') info.vendor.push(resolved.rel);
    else if (resolved.kind === 'missing') info.missing.push(resolved);
    else info.external.push(resolved);
  }
  vendorImportCache.set(rel, info);
  return info;
}

function walkFiles(dir, filter = () => true) {
  const out = [];
  const walk = (current) => {
    for (const name of fs.readdirSync(current).sort()) {
      const abs = path.join(current, name);
      const stat = fs.statSync(abs);
      if (stat.isDirectory()) walk(abs);
      else if (filter(abs)) out.push(abs);
    }
  };
  walk(dir);
  return out;
}

/** Non-production helper scripts (tests, verify-* drivers, tools) are not import-closure roots. */
function isNonProductionSource(rel) {
  return (
    /(^|\/)(test|tests|tools)\//.test(rel) ||
    /\.test\.(mjs|js)$/.test(rel) ||
    /(^|\/)test\.(mjs|js)$/.test(rel) ||
    /(^|\/)(verify|verify-)[^/]*\.(mjs|js)$/.test(rel)
  );
}

// ---------------------------------------------------------------------------------------------
// root discovery: registered samples + screen-compat consumers
// ---------------------------------------------------------------------------------------------
function discoverSamples() {
  if (!fs.existsSync(SAMPLES_INDEX)) throw new Error(`samples entry not found: ${relToRoot(SAMPLES_INDEX)}`);
  const registered = new Set();
  for (const spec of importSpecifiers(readText(SAMPLES_INDEX))) {
    if (!spec.startsWith('.')) continue;
    const abs = path.resolve(path.dirname(SAMPLES_INDEX), spec);
    const rel = relToRoot(abs);
    if (!/^work\/oblique\/samples\/fx\/[^/]+\.(mjs|js)$/.test(rel)) continue;
    if (!fs.existsSync(abs)) throw new Error(`work/oblique/samples/index.mjs imports a missing module: ${rel}`);
    registered.add(rel);
  }
  // Sample modules are every .mjs under samples/fx/ (the location defined by the sample contract),
  // scanned from disk rather than hard-coded so a delivery keeps working even if index.mjs
  // registration lands one commit later. index.mjs registration is cross-checked as a warning.
  const fxDir = path.join(ROOT, 'work', 'oblique', 'samples', 'fx');
  const sampleFiles = new Map();
  if (fs.existsSync(fxDir)) {
    for (const abs of walkFiles(fxDir, (file) => /\.(mjs|js)$/.test(file) && !path.basename(file).startsWith('_'))) {
      sampleFiles.set(relToRoot(abs), abs);
    }
  }
  if (!sampleFiles.size) throw new Error('no sample modules found under work/oblique/samples/fx/');
  const unregistered = [...sampleFiles.keys()].filter((rel) => !registered.has(rel));
  const roots = [];
  for (const [rel, abs] of [...sampleFiles.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const source = readText(abs);
    const refMatch = /export\s+const\s+referenceEffectId\s*=\s*["']([^"']+)["']/.exec(source);
    if (!refMatch) throw new Error(`${rel}: missing the exported referenceEffectId required by the sample contract`);
    const referenceEffectId = refMatch[1];
    const resolved = importSpecifiers(source).map((spec) => resolveSpecifier(abs, spec));
    const vendorTargets = resolved.filter((item) => item.kind === 'vendor').map((item) => item.rel);
    const missing = resolved.filter((item) => item.kind === 'missing');
    const directEffectIds = [...new Set(vendorTargets.map(effectIdFromVendorRel).filter(Boolean))];
    let effectIds;
    if (referenceEffectId.startsWith('pixelfx:')) {
      effectIds = [referenceEffectId.slice('pixelfx:'.length)];
    } else {
      // Non-pixelfx samples normally use repository originals; if one still imports vendored
      // sources (e.g. a comparison playback), attribute the vendor files to those effect ids.
      effectIds = directEffectIds;
    }
    roots.push({
      kind: 'sample',
      rel,
      abs,
      name: path.basename(abs).replace(/\.(mjs|js)$/, ''),
      referenceEffectId,
      effectIds,
      directEffectIds,
      vendorTargets,
      missing,
    });
  }
  return { roots, unregistered };
}

function discoverCompatRoots(sampleRels) {
  const roots = [];
  for (const abs of walkFiles(OBLIQUE, (file) => /\.(mjs|js)$/.test(file))) {
    const rel = relToRoot(abs);
    if (rel.startsWith('work/oblique/samples/vendor/')) continue;
    if (rel.startsWith('work/oblique/samples/fx/')) continue;
    if (sampleRels.has(rel)) continue;
    if (isNonProductionSource(rel)) continue;
    const source = readText(abs);
    if (!source.includes('vendor')) continue;
    const resolved = importSpecifiers(source).map((spec) => resolveSpecifier(abs, spec));
    const vendorTargets = resolved.filter((item) => item.kind === 'vendor').map((item) => item.rel);
    if (!vendorTargets.length) continue;
    const directEffectIds = [...new Set(vendorTargets.map(effectIdFromVendorRel).filter(Boolean))];
    roots.push({
      kind: 'compat',
      rel,
      abs,
      name: rel,
      effectIds: directEffectIds,
      directEffectIds,
      vendorTargets,
      missing: resolved.filter((item) => item.kind === 'missing'),
    });
  }
  return roots;
}

function rootClosure(root) {
  const seen = new Set();
  const missing = [...root.missing];
  const external = new Set();
  const queue = [...root.vendorTargets];
  while (queue.length) {
    const rel = queue.pop();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const info = vendorImports(rel);
    for (const item of info.missing) missing.push(item);
    for (const item of info.external) external.add(JSON.stringify(item));
    for (const target of info.vendor) if (!seen.has(target)) queue.push(target);
  }
  return { files: seen, missing, external: [...external] };
}

// ---------------------------------------------------------------------------------------------
// analysis
// ---------------------------------------------------------------------------------------------
function analyze({ mode }) {
  const problems = [];
  const warnings = [];
  const matrix = parseMatrix();
  assertUpstreamAvailable();
  if (!fs.existsSync(VENDOR)) throw new Error(`vendored tree not found: ${relToRoot(VENDOR)}/`);

  // ---- 1. every file in the vendor tree vs the pinned upstream blobs (or the documented shim)
  const vendorFiles = [];
  const mismatchProblems = [];
  const allVendorRels = walkFiles(VENDOR)
    .map(relToVendor)
    .filter((rel) => rel !== 'PROVENANCE.md')
    .sort((a, b) => a.localeCompare(b));
  const upstreamBlobs = loadUpstreamBlobs(allVendorRels.filter((rel) => rel !== SHIM_REL));
  for (const rel of allVendorRels) {
    const abs = path.join(VENDOR, ...rel.split('/'));
    const disk = fs.readFileSync(abs);
    const lf = normalizeLf(disk);
    const entry = {
      rel,
      disk,
      diskBytes: disk.length,
      diskSha: sha256(disk),
      lfBytes: lf.length,
      lfSha: sha256(lf),
      checkoutCrlf: disk.includes(Buffer.from('\r\n')),
    };
    if (rel === SHIM_REL) {
      entry.kind = 'shim';
      entry.blob = null;
      if (normalizeLf(disk).toString('utf8') !== SHIM_CONTENT) {
        mismatchProblems.push(`${rel}: local shim does not match its documented content`);
      }
    } else {
      const blob = upstreamBlobs.get(rel) ?? null;
      if (!blob) {
        entry.kind = LICENCE_RELS.has(rel) ? 'licence' : 'extra';
        mismatchProblems.push(`${rel}: not present in pinned upstream commit ${COMMIT.slice(0, 8)}`);
      } else {
        entry.kind = LICENCE_RELS.has(rel) ? 'licence' : 'upstream';
        entry.blob = blob;
        entry.blobBytes = blob.length;
        entry.blobSha16 = sha256(blob).slice(0, 16);
        entry.blobShaFull = sha256(blob);
        if (Buffer.compare(normalizeLf(disk), blob) !== 0) {
          mismatchProblems.push(
            `${rel}: on-disk bytes differ from pinned upstream blob (normalised ${normalizeLf(disk).length} B vs upstream ${blob.length} B)`
          );
        }
      }
    }
    vendorFiles.push(entry);
  }
  problems.push(...mismatchProblems);
  for (const rel of LICENCE_RELS) {
    if (!allVendorRels.includes(rel)) problems.push(`documented upstream licence/notice file is missing from the vendor tree: ${rel}`);
  }

  // ---- 2. roots + import closures
  const { roots: sampleRoots, unregistered } = discoverSamples();
  for (const rel of unregistered) {
    warnings.push(`${rel}: sample module is not imported by work/oblique/samples/index.mjs yet`);
  }
  const compatRoots = discoverCompatRoots(new Set(sampleRoots.map((root) => root.rel)));
  const roots = [...sampleRoots, ...compatRoots];
  const reached = new Map(); // vendor rel -> { samples:number, batches:Set, unassigned:boolean }
  const missingProblems = [];
  const consistencyProblems = [];
  const effectBuckets = new Map(); // batch key -> Map(id -> {id, handling, batch, consumers:Set})
  const unassignedEffects = new Map(); // id -> {id, reason, roots:Set}

  for (const root of roots) {
    const effectInfo = [];
    for (const id of root.effectIds) {
      const row = matrix.get(id);
      if (!row) {
        effectInfo.push({ id, batch: null, handling: null, reason: 'not in matrix §3' });
        const item = unassignedEffects.get(id) ?? { id, reason: 'not in matrix §3', roots: new Set() };
        item.roots.add(root.name);
        unassignedEffects.set(id, item);
      } else if (!row.batch) {
        const reason = row.statusToken === 'pending' ? 'matrix status pending' : `matrix status ${row.statusToken}`;
        effectInfo.push({ id, batch: null, handling: row.handling, reason });
        const item = unassignedEffects.get(id) ?? { id, reason, roots: new Set() };
        item.roots.add(root.name);
        unassignedEffects.set(id, item);
      } else {
        effectInfo.push({ id, batch: row.batch, handling: row.handling, reason: null });
      }
    }
    if (root.kind === 'sample' && root.referenceEffectId.startsWith('pixelfx:')) {
      const expected = root.referenceEffectId.slice('pixelfx:'.length);
      if (!root.directEffectIds.includes(expected)) {
        consistencyProblems.push(
          `${root.rel}: referenceEffectId ${root.referenceEffectId} but its vendored original import is ${
            root.directEffectIds.length ? root.directEffectIds.join(', ') : 'missing'
          }`
        );
      }
    }
    if (root.kind === 'compat' && !root.effectIds.length) {
      warnings.push(`${root.rel}: imports vendored files but no direct effect module, so it cannot be batch-attributed`);
    }
    for (const item of root.missing) {
      missingProblems.push(`missing vendored import in ${root.rel}: "${item.spec}" -> ${item.target} does not exist`);
    }
    const closure = rootClosure(root);
    for (const item of closure.missing) {
      missingProblems.push(`missing vendored import from ${root.rel} closure: "${item.spec}" -> ${item.target} does not exist`);
    }
    const deliveredBatches = effectInfo.filter((info) => info.batch).map((info) => info.batch);
    const hasUnassigned = effectInfo.some((info) => !info.batch);
    for (const rel of closure.files) {
      const slot = reached.get(rel) ?? { samples: 0, batches: new Map(), unassigned: false };
      if (root.kind === 'sample') slot.samples += 1;
      for (const batch of deliveredBatches) slot.batches.set(batch.key, batch);
      if (hasUnassigned) slot.unassigned = true;
      reached.set(rel, slot);
    }
    for (const info of effectInfo) {
      if (!info.batch) continue;
      const bucket = effectBuckets.get(info.batch.key) ?? new Map();
      const effect = bucket.get(info.id) ?? { id: info.id, handling: info.handling, batch: info.batch, consumers: new Set() };
      if (root.kind === 'compat') effect.consumers.add(root.rel);
      bucket.set(info.id, effect);
      effectBuckets.set(info.batch.key, bucket);
    }
  }
  problems.push(...missingProblems, ...consistencyProblems);

  // ---- 2b. keep-UID / index-only delivery bands (screen-compat, not-spatial index-only) ----
  // G10 / GP1 have no sample modules and (for GP1) no screen-compat consumer: the matrix delivery
  // status is the only declaration that the vendored original is legitimately kept. Treat each such
  // delivered row whose upstream module is vendored as a consumer of that file for its band.
  const keepUidDeclarations = [];
  for (const row of matrix.values()) {
    if (!row.batch) continue;
    if (row.handling !== 'screen-compat' && row.handling !== 'not-spatial index-only') continue;
    const rel = `src/fx/${row.id}.js`;
    if (!allVendorRels.includes(rel)) continue;
    const slot = reached.get(rel) ?? { samples: 0, batches: new Map(), unassigned: false };
    slot.batches.set(row.batch.key, row.batch);
    reached.set(rel, slot);
    const bucket = effectBuckets.get(row.batch.key) ?? new Map();
    const effect = bucket.get(row.id) ?? { id: row.id, handling: row.handling, batch: row.batch, consumers: new Set() };
    effect.consumers.add('matrix:keep-UID');
    bucket.set(row.id, effect);
    effectBuckets.set(row.batch.key, bucket);
    keepUidDeclarations.push(rel);
  }

  // ---- 3. reachability: every vendored file must be used (licence/notice excepted)
  const unreachable = [];
  for (const entry of vendorFiles) {
    if (entry.kind === 'licence') continue;
    if (!reached.has(entry.rel)) unreachable.push(entry.rel);
  }
  for (const rel of unreachable) problems.push(`unreachable vendored file: ${rel} (not in any sample/screen-compat/matrix keep-UID import closure)`);

  // ---- 4. batch buckets for the document
  const filesByBatch = new Map();
  const unassignedFiles = [];
  for (const entry of vendorFiles) {
    if (entry.kind === 'shim' || entry.kind === 'licence') continue;
    const slot = reached.get(entry.rel);
    entry.samples = slot ? slot.samples : 0;
    entry.batches = slot ? [...slot.batches.values()].sort((a, b) => a.order - b.order) : [];
    entry.sharedUnassigned = slot ? slot.unassigned : false;
    const assigned = entry.batches[0] ?? null;
    entry.batch = assigned;
    if (!assigned) {
      unassignedFiles.push(entry);
      continue;
    }
    const bucket = filesByBatch.get(assigned.key) ?? [];
    bucket.push(entry);
    filesByBatch.set(assigned.key, bucket);
  }
  const orderedBatches = [...new Set([...filesByBatch.keys(), ...effectBuckets.keys()])]
    .map((key) => {
      const fromFiles = filesByBatch.get(key)?.[0]?.batch;
      const fromEffects = effectBuckets.get(key)?.values().next().value?.batch;
      return fromFiles ?? fromEffects;
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order);
  // De-duplicate by key (a batch can appear once via files and once via effects).
  const batches = [];
  const seenBatchKeys = new Set();
  for (const batch of orderedBatches) {
    if (seenBatchKeys.has(batch.key)) continue;
    seenBatchKeys.add(batch.key);
    batches.push({
      ...batch,
      files: (filesByBatch.get(batch.key) ?? []).slice().sort((a, b) => a.rel.localeCompare(b.rel)),
      effects: [...(effectBuckets.get(batch.key)?.values() ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    });
  }
  unassignedFiles.sort((a, b) => a.rel.localeCompare(b.rel));
  const unassignedEffectList = [...unassignedEffects.values()].sort((a, b) => a.id.localeCompare(b.id));

  // ---- 5. document: generate, and in --check compare with disk
  let generated = null;
  let docProblem = null;
  let docNote = null;
  if (!problems.length) {
    generated = buildProvenanceDoc({ vendorFiles, batches, unassignedFiles, unassignedEffectList, matrix, sampleRoots, compatRoots });
    if (mode === 'write') {
      // The document content is deterministic and line-ending independent. Keep the existing checkout's
      // line endings when rewriting, so a Windows CRLF checkout stays git-clean (git normalises the blob to
      // LF on commit); the tracked bytes are identical from an LF or CRLF checkout.
      let output = generated;
      try {
        if (fs.readFileSync(PROVENANCE).includes('\r\n')) output = generated.replace(/\n/g, '\r\n');
      } catch {
        /* first write: use LF */
      }
      fs.writeFileSync(PROVENANCE, output, 'utf8');
    } else if (!fs.existsSync(PROVENANCE)) {
      docProblem = 'PROVENANCE.md is missing; run --write to regenerate it';
    } else {
      const raw = fs.readFileSync(PROVENANCE);
      const disk = normalizeLf(raw).toString('utf8');
      const checkoutHadCrlf = raw.includes('\r\n');
      if (disk !== generated) {
        docProblem = `PROVENANCE.md is stale vs the regenerated document (${describeDocDiff(disk, generated)}); run --write`;
      } else {
        docNote = checkoutHadCrlf ? 'content identical after CRLF→LF normalisation' : 'byte-identical';
      }
    }
  }
  if (docProblem) problems.push(docProblem);

  // ---- 6. diagnostic log (gitignored): raw checkout bytes, never part of the tracked document ----
  let diagnosticsPath = null;
  try {
    fs.mkdirSync(path.dirname(DIAGNOSTICS), { recursive: true });
    const rows = ['# raw on-disk vendor bytes (diagnostic only; not tracked)'];
    rows.push(`# generated by sync-vendor-provenance.mjs (mode=${mode}); line endings: ${modeLineEndings(vendorFiles)}`);
    for (const entry of vendorFiles.slice().sort((a, b) => a.rel.localeCompare(b.rel))) {
      rows.push(
        `${entry.rel}\tdisk_bytes=${entry.diskBytes}\tdisk_sha256=${entry.diskSha}\tlf_bytes=${entry.lfBytes}\tlf_sha256=${entry.lfSha}\tcrlf=${entry.checkoutCrlf}`
      );
    }
    fs.writeFileSync(DIAGNOSTICS, rows.join('\n') + '\n', 'utf8');
    diagnosticsPath = relToRoot(DIAGNOSTICS);
  } catch (error) {
    warnings.push(`could not write diagnostic log ${relToRoot(DIAGNOSTICS)}: ${error && error.message ? error.message : error}`);
  }

  // ---- 6. summary numbers
  const upstreamFiles = vendorFiles.filter((entry) => entry.kind === 'upstream' || entry.kind === 'licence');
  const shimFiles = vendorFiles.filter((entry) => entry.kind === 'shim');
  const registeredSamples = sampleRoots.length;
  const samplesWithVendor = sampleRoots.filter((root) => root.vendorTargets.length > 0).length;
  const matrixDelivered = [...matrix.values()].filter((row) => row.batch).length;
  const coveredEffects = new Set();
  for (const bucket of effectBuckets.values()) for (const id of bucket.keys()) coveredEffects.add(id);
  const summary = {
    commit: COMMIT,
    filesChecked: vendorFiles.length,
    upstreamCount: upstreamFiles.length,
    fxCount: upstreamFiles.filter((entry) => entry.rel.startsWith('src/fx/')).length,
    shimCount: shimFiles.length,
    batches,
    reached,
    sampleRoots,
    compatRoots,
    registeredSamples,
    samplesWithVendor,
    matrixDelivered,
    coveredEffects: coveredEffects.size,
    unassignedRefs: unassignedEffectList.length,
    unassignedFiles: unassignedFiles.length,
    mismatches: mismatchProblems,
    unreachable,
    diagnosticsPath,
    missing: missingProblems,
    consistency: consistencyProblems,
    docNote,
    docProblem,
    problems,
    warnings,
    generated,
  };
  return summary;
}

function describeDocDiff(disk, generated) {
  const a = disk.split('\n');
  const b = generated.split('\n');
  let index = 0;
  while (index < a.length && index < b.length && a[index] === b[index]) index += 1;
  const clip = (value) => (value === undefined ? '<EOF>' : JSON.stringify(value.length > 100 ? `${value.slice(0, 97)}...` : value));
  return `${a.length} lines on disk vs ${b.length} regenerated; first difference at line ${index + 1}: disk ${clip(
    a[index]
  )} vs regenerated ${clip(b[index])}`;
}

// ---------------------------------------------------------------------------------------------
// document generation (deterministic: no timestamps, stable ordering)
// ---------------------------------------------------------------------------------------------
function batchToken(batch) {
  return batch.key === 'round-1' || batch.key === 'batch-1' ? batch.key : batch.label;
}

function effectIdLine(effects, unassigned = null) {
  if (unassigned) {
    return `Unassigned upstream effect ids (${unassigned.length}): ${unassigned
      .map((item) => `\`${item.id}\` (${item.reason})`)
      .join(', ')}.`;
  }
  if (!effects.length) return 'No delivered upstream effect ids reach this batch yet.';
  const byHandling = new Map();
  for (const effect of effects) {
    const handling = effect.handling || 'unclassified';
    const list = byHandling.get(handling) ?? [];
    list.push(effect);
    byHandling.set(handling, list);
  }
  const order = ['spatial-adapt', 'screen-compat'];
  const handlings = [...byHandling.keys()].sort((a, b) => {
    const ai = order.indexOf(a);
    const bi = order.indexOf(b);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return a.localeCompare(b);
  });
  const parts = handlings.map((handling) => {
    const list = byHandling.get(handling);
    const consumers = [...new Set(list.flatMap((effect) => [...effect.consumers]))].sort();
    const consumerNote = consumers.length ? ` (consumer: ${consumers.map((rel) => `\`${rel}\``).join(', ')})` : '';
    return `${handling} (${list.length}) — ${list.map((effect) => `\`${effect.id}\``).join(', ')}${consumerNote}`;
  });
  return `Upstream effect ids covered by this batch (${effects.length}): ${parts.join('; ')}.`;
}

function modeLineEndings(files) {
  const crlf = files.filter((entry) => entry.checkoutCrlf).length;
  return `${crlf}/${files.length} files checked out with CRLF`;
}

function blobTable(files) {
  const lines = [
    '| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |',
    '|---|---|---:|---:|---:|---|',
  ];
  for (const entry of files) {
    const batches = [...entry.batches.map(batchToken)];
    if (entry.sharedUnassigned) batches.push('unassigned');
    const samples = entry.samples > 0 ? String(entry.samples) : '—';
    lines.push(
      `| \`${entry.rel}\` | \`${entry.rel}\` | ${entry.blobBytes} | \`${entry.blobSha16}\` | ${samples} | ${
        batches.length ? batches.join(', ') : '—'
      } |`
    );
  }
  return lines;
}

function buildProvenanceDoc({ vendorFiles, batches, unassignedFiles, unassignedEffectList, matrix, sampleRoots, compatRoots }) {
  const upstream = vendorFiles.filter((entry) => entry.kind === 'upstream' || entry.kind === 'licence');
  const shim = vendorFiles.find((entry) => entry.kind === 'shim');
  if (!shim) throw new Error('vendor tree has no src/core/index.js shim');
  const licenceFiles = vendorFiles.filter((entry) => entry.kind === 'licence');
  const fxCount = upstream.filter((entry) => entry.rel.startsWith('src/fx/')).length;
  const growthBatches = batches.filter((batch) => batch.kind === 'growth');
  const lines = [];

  lines.push(
    '# Vendored pixelfx reference sources (provenance)',
    '',
    'This directory contains the **side-view original** effect sources used by the horizontal reference',
    'players (`/work/oblique/samples/index.mjs` → `createReferencePlayer`), plus the screen-compat sources',
    'played by `work/oblique/scene/*-compat.mjs`. They are unmodified copies of',
    '[`patch-gg/pixelfx`](https://github.com/patch-gg/pixelfx) at the pinned commit used by this repository:',
    '',
    '| field | value |',
    '|---|---|',
    '| upstream | `patch-gg/pixelfx` |',
    `| commit | \`${COMMIT}\` |`,
    '| license | MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez |',
    '| local checkout of record | `references/pixelfx/` (gitignored, recreated by `node tools/setup.mjs`) |',
    '',
    '**Generated file — do not edit by hand.** Regenerate it with',
    '`node work/oblique/samples/tools/sync-vendor-provenance.mjs --write` (deterministic: no timestamps, stable',
    'ordering) and verify it with `--check`, which fails unless every vendored byte, pinned upstream blob,',
    'sample import closure and row below agree. The document content is line-ending independent; `--check`',
    'normalises a CRLF checkout before comparing, and `--write` preserves the checkout\'s existing line endings',
    'so the committed blob stays byte-identical from LF and CRLF checkouts.',
    '',
    `The tree currently holds **${upstream.length} upstream files** (${fxCount} under \`src/fx/\` plus ${licenceFiles.length} upstream`,
    `licence/notice file${licenceFiles.length === 1 ? '' : 's'}) and **1 local shim** (\`${SHIM_REL}\`), grouped by delivery batch below.`,
    '',
    '## Files',
    '',
    'Sizes/hashes below are of the **git blob content** (LF-normalised repo bytes, what `git show <commit>:<path>`',
    'emits), not of the Windows working-tree checkout (`core.autocrlf=true` adds CRLF on checkout but the committed',
    'bytes are identical). Every upstream file in this directory is listed exactly once, under the delivery batch',
    'that first needs it; a file reached by several batches keeps its earliest batch and names the others in the',
    '`batches` column. `samples` is the number of sample modules under `samples/fx/` whose import closure reaches the file',
    '(`—` when only a screen-compat consumer does). Batch membership is derived from',
    '`BATCH1-ADAPTATION-MATRIX.md` §3 statuses plus each module\'s `referenceEffectId`; no sample list is',
    'hard-coded in the generator. A delivered batch whose effects do not vendor sources from this directory',
    'does not appear below. Verify one blob with:',
    '',
    '```bash',
    `git -C references/pixelfx show ${COMMIT}:src/fx/holy/heal-aoe.js | sha256sum`,
    '```',
    ''
  );

  const fixedRound = batches.find((batch) => batch.key === 'round-1');
  if (fixedRound) {
    lines.push('### Round-1 sources', '', effectIdLine(fixedRound.effects), '', ...blobTable(fixedRound.files), '');
  }
  const fixedBatch1 = batches.find((batch) => batch.key === 'batch-1');
  if (fixedBatch1) {
    lines.push('### Batch-1 additions', '', effectIdLine(fixedBatch1.effects), '', ...blobTable(fixedBatch1.files), '');
  }

  lines.push('### Growth additions', '');
  if (growthBatches.length) {
    lines.push(
      'Batches delivered after batch-1, in delivery order. Each band lists the upstream files it first needs and',
      'the upstream effect ids its samples cover (batch bands appear here automatically as matrix §3 rows get their',
      '`delivered-g*` / `delivered-gp*` status).',
      ''
    );
    for (const batch of growthBatches) {
      lines.push(`#### ${batch.label}`, '', effectIdLine(batch.effects), '', ...blobTable(batch.files), '');
    }
  } else {
    lines.push(
      'No delivered growth-batch sources are vendored yet: no matrix §3 row is marked `delivered-g2`–`delivered-g10`',
      'or `delivered-gp2` for a sample whose import closure reaches this directory. Files whose matrix rows are',
      'still `pending` are listed under [Unassigned](#unassigned-not-yet-registered-in-the-matrix) below; the',
      'bands will appear here automatically (`#### G2`, `#### G3`, …) once such samples are merged.',
      ''
    );
  }

  if (unassignedFiles.length) {
    lines.push(
      '### Unassigned (not yet registered in the matrix)',
      '',
      'These files are reachable from samples/compat consumers whose upstream effect is not marked delivered in',
      `matrix §3 (see \`BATCH1-ADAPTATION-MATRIX.md\`), so they cannot be attributed to a delivery batch yet.`,
      'They are reported rather than treated as failures; re-run `--write` after the matrix rows are updated.',
      ''
    );
    if (unassignedEffectList.length) lines.push(effectIdLine([], unassignedEffectList), '');
    lines.push(...blobTable(unassignedFiles), '');
  }

  lines.push(
    '### Licence and notice',
    '',
    'Upstream MIT licence and notice files, copied verbatim for attribution and not imported by any sample:',
    '',
    '| file | upstream path | blob bytes | SHA-256 (16) |',
    '|---|---|---:|---|'
  );
  for (const entry of licenceFiles) {
    lines.push(`| \`${entry.rel}\` | \`${entry.rel}\` | ${entry.blobBytes} | \`${entry.blobSha16}\` |`);
  }
  lines.push(
    '',
    `Every one of the ${upstream.length} upstream blobs above compares byte-for-byte \`Buffer.compare === 0\` against the`,
    'pinned upstream commit after CRLF→LF normalisation; the 1 local shim is compared against its documented content.',
    '',
    '### Local shim (`src/core/index.js`)',
    '',
    '`src/core/index.js` is **not** an upstream file — it is a small local shim (`export * from',
    '"../../../../../../../runtime/core/index.js"`) that maps upstream\'s `../../core/index.js` import to the',
    'repository runtime core. `runtime/core` is the repo\'s copy of the same upstream core (`docs/08-html-runtime.md`',
    '§3.1/§3.3); it is byte-identical to upstream **except the documented 3-line `Painter.line(NaN)` finite-number',
    'guard** (`patches/painter.js`, docs/08 §3.1), which the sandbox carries too. The vendored *effect* files above',
    'are byte-identical to upstream, so the reference players run the exact upstream effect code on the same core',
    'plus that one documented guard. `--check` verifies the shim\'s LF-normalised bytes against the documented',
    'content compiled into `tools/sync-vendor-provenance.mjs` and requires it to be reachable through the effect',
    'files\' `../../core/index.js` imports.',
    '',
    '## Attribution notes carried by upstream',
    '',
    'The vendored files keep their own upstream file headers. In particular:',
    '',
    '- `src/fx/holy/_lib.js` adapts Sprite Fusion\'s open-source heal',
    '  (<https://www.spritefusion.com/pixel-art-vfx/heal>), MIT, Copyright (c) 2026 Hugo Duprez.',
    '- `src/fx/arcane/spell-charge.js` adapts Sprite Fusion\'s energy charge',
    '  (<https://www.spritefusion.com/pixel-art-vfx/energy>), MIT, Copyright (c) 2026 Hugo Duprez.',
    '- `src/fx/explosions/small-explosion.js` adapts Sprite Fusion\'s explosion',
    '  (<https://www.spritefusion.com/pixel-art-vfx/explosion>), MIT, Copyright (c) 2026 Hugo Duprez.',
    '- The upstream `NOTICE.md` (copied here) records Hugo Duprez (`src/core/sim.js`) and Hollow Crown',
    '  (`src/core/act.js`); both files are reached through the runtime core shim, whose attribution lives in',
    '  `runtime/README.md` and the repository root `NOTICE.md`.',
    '',
    '## Local shim record (LF-normalised bytes)',
    '',
    'The local shim has no upstream blob; its machine-independent record is the SHA-256 of its **LF-normalised**',
    'content (the same bytes on an LF checkout and on a Windows CRLF checkout):',
    '',
    '| file | LF bytes | SHA-256 (LF-normalised) | upstream blob |',
    '|---|---:|---|---|',
    `| \`${shim.rel}\` | ${shim.lfBytes} | \`${shim.lfSha}\` | n/a (local file) |`,
    '',
    '## Line-ending policy and diagnostic log',
    '',
    '**This document contains no raw working-tree byte hashes.** Every tracked record is either a pinned upstream',
    '**git blob** (LF-normalised repo bytes — what `git show <commit>:<path>` emits) or, for the shim, the',
    'LF-normalised bytes above. `--check` normalises a CRLF checkout before comparing, so the same commit on an',
    'LF checkout and on a Windows `core.autocrlf=true` checkout must both pass and must generate this identical',
    'document. Raw on-disk checkout bytes (useful when debugging a mismatch) are written to the gitignored',
    'diagnostic log `work/tmp/vendor-provenance-diagnostics.log`; they are never part of this tracked file.',
    '',
    'Re-verify a file and the whole document with:',
    '',
    '```bash',
    `git -C references/pixelfx show ${COMMIT}:src/fx/holy/heal-aoe.js | sha256sum   # compare with the Files table`,
    'node work/oblique/samples/tools/sync-vendor-provenance.mjs --check           # whole tree + this document',
    'node work/oblique/samples/tools/sync-vendor-provenance.mjs --self-test       # LF/CRLF + mutation negative cases',
    '```'
  );
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------------
// reporting
// ---------------------------------------------------------------------------------------------
function printSummary(summary, mode) {
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const batchText = summary.batches.length
    ? summary.batches
        .map((batch) => `${batch.label} — ${plural(batch.effects.length, 'effect id')}, ${plural(batch.files.length, 'file')}`)
        .join(' · ')
    : 'none';
  const growth = summary.batches.filter((batch) => batch.kind === 'growth');
  const growthText = growth.length ? growth.map((batch) => `${batch.label} (${plural(batch.files.length, 'file')})`).join(', ') : 'none';
  console.log(`[vendor-provenance] pixelfx @ ${COMMIT.slice(0, 8)} (references/pixelfx)`);
  console.log(
    `  files checked: ${summary.filesChecked} (${summary.upstreamCount} upstream blobs + ${summary.shimCount} local shim)`
  );
  console.log(`  batches: ${batchText}`);
  console.log(`  growth: ${growthText}`);
  console.log(
    `  samples: ${summary.registeredSamples} sample modules (${summary.samplesWithVendor} importing vendored originals); screen-compat consumers: ${summary.compatRoots.length}`
  );
  console.log(
    `  matrix delivered effect ids: ${summary.matrixDelivered} · covered through the vendor tree: ${summary.coveredEffects}`
  );
  if (mode === 'check') {
    console.log(
      `  mismatches: ${summary.mismatches.length} · unreachable: ${summary.unreachable.length} · missing imports: ${summary.missing.length} · unassigned effects: ${summary.unassignedRefs}`
    );
  }
  for (const warning of summary.warnings) console.log(`  [warn] ${warning}`);
}

function printProblems(problems) {
  console.error(`[vendor-provenance] FAIL (${problems.length} problem${problems.length === 1 ? '' : 's'})`);
  for (const problem of problems) console.error(`  - ${problem}`);
}

/**
 * --self-test: prove the comparison is line-ending independent and content-sensitive.
 *   * LF bytes == upstream blob -> pass;
 *   * the same content checked out with CRLF -> normalises back to the blob -> pass;
 *   * a non-line-ending byte mutation -> must be rejected.
 */
function runSelfTest() {
  const rel = 'src/fx/holy/heal-aoe.js';
  const abs = path.join(VENDOR, ...rel.split('/'));
  if (!fs.existsSync(abs)) {
    console.error(`[vendor-provenance] self-test: missing ${rel}`);
    return 1;
  }
  const blobs = loadUpstreamBlobs([rel]);
  const blob = blobs.get(rel);
  if (!blob) {
    console.error(`[vendor-provenance] self-test: pinned blob unavailable for ${rel}`);
    return 2;
  }
  const disk = fs.readFileSync(abs);
  const lf = normalizeLf(disk);
  const failures = [];
  const check = (name, ok, detail) => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
    if (!ok) failures.push(name);
  };
  const equals = (a, b) => Buffer.compare(a, b) === 0;
  check('LF checkout bytes normalise to the pinned upstream blob', equals(lf, blob), `${lf.length} B`);
  const crlf = Buffer.from(lf.toString('binary').replace(/\n/g, '\r\n'), 'binary');
  check('CRLF checkout bytes normalise to the pinned upstream blob too', equals(normalizeLf(crlf), blob), `${crlf.length} B on disk`);
  const mutated = Buffer.from(lf);
  const index = mutated.findIndex((byte) => byte !== 0x0a && byte !== 0x0d);
  mutated[index] = mutated[index] ^ 0x01;
  check('a non-line-ending byte mutation is rejected', !equals(normalizeLf(mutated), blob), `byte ${index}: ${lf[index]} -> ${mutated[index]}`);
  if (failures.length) {
    console.error(`[vendor-provenance] SELF-TEST FAILED (${failures.length} case(s))`);
    return 1;
  }
  console.log('[vendor-provenance] SELF-TEST PASS (LF/CRLF equivalence + content mutation rejection)');
  return 0;
}

function main() {
  const argv = process.argv.slice(2);
  const known = new Set(['--check', '--write', '--self-test', '--help', '-h']);
  const unknown = argv.filter((arg) => !known.has(arg));
  if (unknown.length) usage(`unknown argument(s): ${unknown.join(', ')}`);
  if (argv.includes('--help') || argv.includes('-h')) {
    usage(null, 0);
    return;
  }
  if (argv.includes('--self-test')) {
    process.exit(runSelfTest());
  }
  const writeMode = argv.includes('--write');
  if (writeMode && argv.includes('--check')) usage('--check and --write are mutually exclusive');
  const mode = writeMode ? 'write' : 'check';

  let summary;
  try {
    summary = analyze({ mode });
  } catch (error) {
    if (error instanceof UpstreamUnavailable) {
      upstreamDie(error.message);
      return;
    }
    console.error(`[vendor-provenance] FAIL — ${error.message}`);
    process.exit(1);
  }

  printSummary(summary, mode);
  if (summary.problems.length) {
    if (summary.docProblem) console.error(`  doc: ${summary.docProblem}`);
    printProblems(summary.problems);
    if (mode === 'write') console.error('[vendor-provenance] PROVENANCE.md was NOT rewritten; fix the problems above first.');
    process.exit(1);
  }

  if (writeMode) {
    const plural = (count, word, pluralWord = `${word}s`) => `${count} ${count === 1 ? word : pluralWord}`;
    console.log(
      `  wrote ${relToRoot(PROVENANCE)} (${summary.generated.split('\n').length - 1} lines: ${plural(summary.upstreamCount, 'upstream file')} in ${plural(summary.batches.length, 'batch', 'batches')}, ${plural(summary.unassignedFiles, 'unassigned file')})`
    );
    console.log('[ok] vendor provenance regenerated; run --check to verify');
    return;
  }
  console.log(`  PROVENANCE.md: up to date (${summary.docNote})`);
  if (summary.diagnosticsPath) console.log(`  diagnostics: ${summary.diagnosticsPath} (raw checkout bytes; gitignored)`);
  if (summary.unassignedRefs || summary.unassignedFiles) {
    const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
    console.log(
      `  [note] ${plural(summary.unassignedFiles, 'file')} from ${plural(summary.unassignedRefs, 'effect id')} are recorded under "Unassigned": update matrix §3 when the batch lands`
    );
  }
  console.log(`[ok] vendor provenance PASS (${summary.filesChecked} files, ${summary.batches.length} batch(es), deterministic document)`);
}

main();