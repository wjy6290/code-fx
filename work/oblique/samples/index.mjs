// Entry point for the fixed-camera 2D oblique pixel samples.
//
// Each sample module exports the agreed interface:
//   id, name, referenceEffectId, duration,
//   frameAt(t, { seed, facing, resolveAnchor }) -> ObliqueItem[],
//   createReferencePlayer({ canvas, seed }) -> { render(t), dispose() }   // horizontal side-view original
//
// plus (non-interface, useful for the preview/docs/tests): description, keyframes, debug hooks.
//
// Host contract for frameAt items (see README.md):
//   * layer: "ground" | "world";
//   * groundPoint: { x, y } — the item's ground sort anchor (required on both layers);
//   * optional actor + relativeOrder (-1 = draw before the actor / behind, +1 = draw after / in front);
//   * draw(ctx, project) draws only the item's own content; the host clears, sorts, isolates Canvas state and
//     passes its own projection.

import * as healAoe from "./fx/heal-aoe.mjs";
import * as fireballThrow from "./fx/fireball-throw.mjs";
import * as afterimageRecall from "./fx/afterimage-recall.mjs";

export const samples = Object.freeze([healAoe, fireballThrow, afterimageRecall]);

/** Lookup by sample id (`heal-aoe`, `fireball-throw`, `afterimage-recall`). */
export const samplesById = Object.freeze(new Map(samples.map((sample) => [sample.id, sample])));

export function sampleById(id) {
  const sample = samplesById.get(id);
  if (!sample) throw new Error(`unknown oblique sample "${id}" (known: ${[...samplesById.keys()].join(", ")})`);
  return sample;
}

export default samples;