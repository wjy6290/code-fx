// Interface, determinism, jump-to-time and end-clearing checks shared by all three samples.
import { samples, samplesById, sampleById } from "../index.mjs";
import { FACING_8 } from "../lib/math.mjs";
import { keyTimes, standardScene, trace, validateItems } from "./support.mjs";

export const title = "interface / determinism / jump-to-time / clearing";

const EXPECTED = {
  "heal-aoe": "pixelfx:holy/heal-aoe",
  "fireball-throw": "pixelfx:moves/fireball-throw",
  "afterimage-recall": "code-fx:melee/afterimage-recall",
};

export async function run(h) {
  h.check(samples.length >= 3, `at least three samples exported (got ${samples.length})`);
  h.check(new Set(samples.map((s) => s.id)).size === samples.length, "sample ids are unique");
  h.check(samplesById.size === samples.length, "samplesById indexes all samples");
  h.check(sampleById("heal-aoe") === samplesById.get("heal-aoe"), "sampleById returns the same module");

  const scene = standardScene();
  for (const sample of samples) {
    const where = `[${sample.id}]`;
    if (EXPECTED[sample.id]) {
      h.check(EXPECTED[sample.id] === sample.referenceEffectId, `${where} referenceEffectId = ${EXPECTED[sample.id]}`);
    } else {
      h.check(typeof sample.referenceEffectId === "string" && sample.referenceEffectId.length > 0, `${where} declares a horizontal referenceEffectId`);
    }
    h.check(typeof sample.name === "string" && sample.name.length > 0, `${where} has a display name`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `${where} duration is a positive number (${sample.duration}s)`);
    h.check(typeof sample.frameAt === "function", `${where} frameAt is a function`);
    h.check(typeof sample.createReferencePlayer === "function", `${where} createReferencePlayer is a function`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4, `${where} documents key times`);
    h.check(sample.description && sample.description.length > 8, `${where} has a one-line description`);

    // ---- item contract at several times ---------------------------------------------------------
    const times = [0.12, sample.duration * 0.3, sample.duration * 0.62, sample.duration - 0.01];
    for (const t of times) {
      const { items } = trace(sample, t, { scene });
      const validation = validateItems(sample, items);
      h.check(validation.ok, `${where} frameAt(${t.toFixed(2)}) items valid${validation.ok ? ` (${validation.count} items)` : `: ${validation.issues.slice(0, 3).join("; ")}`}`);
    }

    // ---- every facing is accepted and stays contract-valid --------------------------------------
    let allValid = true;
    for (const facing of FACING_8) {
      const { items } = trace(sample, sample.duration * 0.35, { scene, facing });
      if (!validateItems(sample, items).ok) allValid = false;
    }
    h.check(allValid, `${where} all eight facings produce valid frames`);

    // ---- determinism: same seed + time = same draw trace ----------------------------------------
    const tDet = sample.keyframes[2].t;
    const a = trace(sample, tDet, { scene, seed: 7 });
    const b = trace(sample, tDet, { scene, seed: 7 });
    h.check(a.hash === b.hash, `${where} same seed@${tDet.toFixed(2)}s reproduces the identical frame (hash ${a.hash.toString(16)})`);

    // ---- seed sensitivity: some frame must change with the seed ---------------------------------
    let seedChanges = false;
    for (const t of keyTimes(sample)) {
      if (trace(sample, t, { scene, seed: 1 }).hash !== trace(sample, t, { scene, seed: 2 }).hash) {
        seedChanges = true;
        break;
      }
    }
    h.check(seedChanges, `${where} a different seed changes at least one keyframe`);

    // ---- jump-to-time: frameAt(t) is stateless (evaluate keyframes out of order, then compare) ---
    const timesAsc = keyTimes(sample);
    const direct = new Map(timesAsc.map((t) => [t, trace(sample, t, { scene }).hash]));
    const reverse = new Map();
    for (let i = timesAsc.length - 1; i >= 0; i--) reverse.set(timesAsc[i], trace(sample, timesAsc[i], { scene }).hash);
    const shuffled = [...timesAsc].sort((x, y) => (x * 7919) % 11 - (y * 7919) % 11);
    const randomOrder = new Map();
    for (const t of shuffled) randomOrder.set(t, trace(sample, t, { scene }).hash);
    let stateless = true;
    for (const t of timesAsc) {
      if (reverse.get(t) !== direct.get(t) || randomOrder.get(t) !== direct.get(t)) stateless = false;
    }
    h.check(stateless, `${where} keyframes evaluated in reverse/random order match a linear pass (${timesAsc.length} times)`);

    // ---- one-shot end contract: [] at/after duration; loop samples: periodic + never empty -------------
    if (sample.loop) {
      const base = sample.duration * 0.31;
      const a = trace(sample, base, { scene }).hash;
      const b = trace(sample, base + sample.duration, { scene }).hash;
      const c = trace(sample, base + 2 * sample.duration, { scene }).hash;
      h.check(a === b && b === c, `${where} loop sample repeats across two period boundaries (hash ${a.toString(16)})`);
      const end = sample.frameAt(sample.duration, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
      h.check(Array.isArray(end) && end.length > 0, `${where} loop sample still draws at the period boundary`);
    } else {
      const end = sample.frameAt(sample.duration, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
      const past = sample.frameAt(sample.duration + 1.5, { seed: 3, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
      h.check(Array.isArray(end) && end.length === 0, `${where} frameAt(duration=${sample.duration}) returns []`);
      h.check(Array.isArray(past) && past.length === 0, `${where} frameAt(duration+1.5) returns []`);
    }

    // ---- tolerance: no resolver / no facing / NaN time still returns an array ------------------
    // The three first-round samples are contract-bound to run without host context; batch-1 samples that
    // use extra targets/props require the host anchor context (covered by batch1-generic.test.mjs).
    let tolerant = false;
    try {
      tolerant = Array.isArray(sample.frameAt(sample.duration * 0.4)) && Array.isArray(sample.frameAt(NaN)) && Array.isArray(sample.frameAt(sample.duration * 0.4, { facing: { x: 0, y: 0 } }));
    } catch (error) {
      tolerant = false;
    }
    if (EXPECTED[sample.id]) {
      h.check(tolerant, `${where} works without resolveAnchor/facing (fallbacks) and with a zero facing`);
    } else {
      // batch-1: host context is required; still must tolerate NaN time and a zero facing.
      let tolerantWithHost = false;
      try {
        tolerantWithHost =
          Array.isArray(sample.frameAt(NaN, { seed: 1, facing: { x: 0, y: 0 }, resolveAnchor: scene.resolveAnchor })) &&
          Array.isArray(sample.frameAt(sample.duration * 0.4, { seed: 1, facing: { x: 0, y: 0 }, resolveAnchor: scene.resolveAnchor }));
      } catch {
        tolerantWithHost = false;
      }
      h.check(tolerantWithHost, `${where} tolerates NaN time / zero facing with host anchors`);
    }

    // ---- crisp pixels: every fill is aligned to the design pixel grid ---------------------------
    let integerPixels = true;
    for (const t of keyTimes(sample)) {
      const { fills } = trace(sample, t, { scene });
      for (const fill of fills) {
        if (![fill.x, fill.y, fill.w, fill.h].every((v) => Number.isInteger(v))) {
          integerPixels = false;
          break;
        }
      }
      if (!integerPixels) break;
    }
    h.check(integerPixels, `${where} all fillRect calls are whole design pixels (crisp, no half-pixel edges)`);
  }

  // ---- non-empty representative frames ---------------------------------------------------------
  const representatives = [
    ["heal-aoe", 0.66],
    ["fireball-throw", 1.62],
    ["afterimage-recall", 0.33],
  ];
  for (const [id, t] of representatives) {
    const { pixels } = trace(samplesById.get(id), t, { scene });
    h.check(pixels > 120, `[${id}] representative frame t=${t}s draws real pixels (${pixels} px)`);
  }
}