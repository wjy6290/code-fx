// Case schema + validation for the G10 screen-compat harness (one case per upstream UID that keeps its UID).
//
// A case is a plain data descriptor consumed by `screen-compat.mjs` (renderer/compositor) and
// `test/screen-compat.test.mjs` (generic assertion engine). Case modules only import the ORIGINAL vendored
// pixelfx module, copy the upstream timing constants and describe what the original frames should look like;
// they never re-author the effect.
//
// Required fields
//   uid              upstream UID that is kept verbatim (e.g. "pixelfx:transitions/blinds")
//   group            "transitions" | "hud" | "impact" | "iris-regression"
//   module           the imported original module (has .meta / .create)
//   vendorPath       repo-relative vendored source path (byte-identical upstream copy)
//   referencePath    repo-relative `references/pixelfx/...` path (checkout of record; optional in absent checkout)
//   keyTimes         >=4 {t, label} playback beats used by the acceptance record (sorted, inside [0, duration])
//   timings          the upstream source constants mirrored for phase evidence (duration + thresholds)
//   sourceConstants  [{key, value} | {key, expr}] constants asserted against the vendored source text
//   phases           contiguous [{name, from, to}] tiling [0, meta.duration] (see phaseTable helper)
//   expectations     [{t, label, coverage?, probes?, composite?}] frame/composite assertions (>=8 checks/case total)
// Optional fields
//   seed             player seed (default 1)
//   anchor           overlay placement rule, default "native-center" (see overlayAnchorFor)
//   record           free-form acceptance-doc payload (reuse notes, palette, derivation)
//   assertExtra(h, env)  extra case-specific checks (env: render(t) / probe / stats helpers)
//
// expectation fields (each specified numeric range yields one assertion)
//   coverage:  { opaqueRatio: [min,max], translucentRatio: [min,max], transparentRatio: [min,max] }
//   probes:    [{ x, y, alpha: [min,max], label? }]   // x/y are DESIGN (320x180) screen pixels
//   composite: { hiddenRatio: [min,max], partialRatio: [min,max], sceneVisibleRatio: [min,max], exactSceneRatio: [min,max] }
//
// The engine is strict about the schema so a typo in a case file fails loudly instead of silently skipping checks.

export const DESIGN = Object.freeze({ width: 320, height: 180 });
export const GROUPS = Object.freeze(["transitions", "hud", "impact", "iris-regression"]);
export const COVERAGE_KEYS = Object.freeze(["opaqueRatio", "translucentRatio", "transparentRatio"]);
export const COMPOSITE_KEYS = Object.freeze(["hiddenRatio", "partialRatio", "sceneVisibleRatio", "exactSceneRatio"]);

const fail = (message) => {
  throw new TypeError(`defineCase: ${message}`);
};
const isRange = (value) => Array.isArray(value) && value.length === 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]) && value[0] <= value[1];

/** Build a contiguous phase table from [name, toTime] pairs; the last phase ends at `duration`. */
export function phaseTable(duration, entries) {
  if (!Number.isFinite(duration) || duration <= 0) fail(`phaseTable: duration must be a positive number, got ${duration}`);
  if (!Array.isArray(entries) || entries.length < 3) fail("phaseTable: need at least 3 phases");
  const phases = [];
  let from = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const [name, to] = entries[i];
    if (typeof name !== "string" || !name) fail(`phaseTable: phase ${i} needs a name`);
    const end = i === entries.length - 1 ? duration : to;
    if (!Number.isFinite(end) || end <= from) fail(`phaseTable: phase ${name} ends at ${end} (starts ${from})`);
    phases.push({ name, from, to: end });
    from = end;
  }
  if (Math.abs(from - duration) > 1e-9) fail(`phaseTable: phases end at ${from}, duration is ${duration}`);
  return phases;
}

/** Validate + freeze one case descriptor (see file header for the schema). */
export function defineCase(def) {
  if (!def || typeof def !== "object") fail("case descriptor must be an object");
  for (const key of ["uid", "group", "module", "vendorPath", "referencePath", "keyTimes", "timings", "sourceConstants", "phases", "expectations"]) {
    if (def[key] === undefined) fail(`missing required field "${key}"`);
  }
  if (!GROUPS.includes(def.group)) fail(`unknown group "${def.group}"`);
  if (!/^pixelfx:[a-z-]+\/[a-z0-9-]+$/.test(def.uid)) fail(`uid must be an upstream UID like pixelfx:<category>/<name>, got "${def.uid}"`);
  if (!def.module || typeof def.module !== "object" || !def.module.meta) fail("module must be the imported original effect module with .meta");

  const meta = def.module.meta;
  if (typeof meta.duration !== "number" || !(meta.duration > 0)) fail("module.meta.duration must be a positive number");
  if (!Array.isArray(meta.size) || meta.size.length !== 2) fail("module.meta.size must be [w, h]");
  if (!Array.isArray(meta.origin) || meta.origin.length !== 2) fail("module.meta.origin must be [x, y]");

  const keyTimes = def.keyTimes.map((entry) => {
    if (!entry || typeof entry.label !== "string" || !Number.isFinite(entry.t)) fail("keyTimes entries must be { t, label }");
    if (entry.t < 0 || entry.t > meta.duration) fail(`key time ${entry.label} at t=${entry.t} is outside [0, ${meta.duration}]`);
    return { t: entry.t, label: entry.label };
  });
  if (keyTimes.length < 4) fail(`keyTimes needs >= 4 entries, got ${keyTimes.length}`);
  for (let i = 1; i < keyTimes.length; i += 1) {
    if (keyTimes[i].t <= keyTimes[i - 1].t) fail("keyTimes must be strictly increasing");
  }

  const phases = def.phases.map((phase, i) => {
    if (!phase || typeof phase.name !== "string" || !Number.isFinite(phase.from) || !Number.isFinite(phase.to)) fail("phases entries must be { name, from, to }");
    if (phase.to <= phase.from) fail(`phase "${phase.name}" has a non-positive span`);
    if (i === 0 && Math.abs(phase.from) > 1e-9) fail("phases must start at 0");
    if (i > 0 && Math.abs(phase.from - def.phases[i - 1].to) > 1e-9) fail(`phase "${phase.name}" does not continue from the previous phase`);
    return { name: phase.name, from: phase.from, to: phase.to };
  });
  if (Math.abs(phases[phases.length - 1].to - meta.duration) > 1e-9) fail(`phases must end at the effect duration ${meta.duration}`);

  const sourceConstants = def.sourceConstants.map((entry) => {
    if (!entry || typeof entry.key !== "string") fail("sourceConstants entries must be { key, value } or { key, expr }");
    if (entry.expr === undefined && !Number.isFinite(entry.value)) fail(`source constant ${entry.key} needs a finite value or an expr string`);
    return entry.expr === undefined ? { key: entry.key, value: entry.value } : { key: entry.key, expr: entry.expr };
  });

  const expectations = def.expectations.map((exp, i) => {
    if (!exp || typeof exp.label !== "string" || !Number.isFinite(exp.t)) fail(`expectations[${i}] must be { t, label, ... }`);
    if (exp.t < 0 || exp.t > meta.duration) fail(`expectation "${exp.label}" at t=${exp.t} is outside [0, ${meta.duration}]`);
    if (exp.coverage) {
      for (const key of Object.keys(exp.coverage)) {
        if (!COVERAGE_KEYS.includes(key)) fail(`expectation "${exp.label}": unknown coverage key "${key}"`);
        if (!isRange(exp.coverage[key])) fail(`expectation "${exp.label}": coverage.${key} must be [min, max]`);
      }
    }
    if (exp.probes) {
      for (const p of exp.probes) {
        if (!Number.isInteger(p.x) || !Number.isInteger(p.y) || !isRange(p.alpha)) fail(`expectation "${exp.label}": probes need integer x/y and alpha [min,max]`);
        if (p.x < 0 || p.y < 0 || p.x >= DESIGN.width || p.y >= DESIGN.height) fail(`expectation "${exp.label}": probe (${p.x},${p.y}) is outside the 320x180 design screen`);
      }
    }
    if (exp.composite) {
      for (const key of Object.keys(exp.composite)) {
        if (!COMPOSITE_KEYS.includes(key)) fail(`expectation "${exp.label}": unknown composite key "${key}"`);
        if (!isRange(exp.composite[key])) fail(`expectation "${exp.label}": composite.${key} must be [min, max]`);
      }
    }
    if (!exp.coverage && !exp.probes && !exp.composite) fail(`expectation "${exp.label}" asserts nothing`);
    return exp;
  });

  const caseDef = {
    ...def,
    uid: def.uid,
    meta,
    seed: Number.isFinite(def.seed) ? def.seed : meta.options?.seed ?? 1,
    anchor: def.anchor ?? "native-center",
    keyTimes,
    phases,
    sourceConstants,
    expectations,
    record: def.record ?? {},
    assertExtra: typeof def.assertExtra === "function" ? def.assertExtra : null,
  };
  return Object.freeze(caseDef);
}