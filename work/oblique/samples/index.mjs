// Entry point for the fixed-camera 2D oblique pixel samples.
//
// Each sample module exports the agreed interface:
//   id, name, referenceEffectId, duration,                // duration = total seconds / loop period
//   loop?,                                               // true for periodic samples (frameAt wraps t)
//   scene?,                                              // optional extra actors / props / actor movement
//   frameAt(t, { seed, facing, resolveAnchor, characterPixels }) -> ObliqueItem[],
//   createReferencePlayer({ canvas, seed }) -> { render(t), dispose() }   // horizontal side-view original
//
// plus (non-interface, useful for the preview/docs/tests): description, keyframes, debug hooks.
//
// Host contract for frameAt items (see README.md / BATCH1-CONTRACT.md):
//   * layer: "ground" | "world" | "screen";
//   * groundPoint: { x, y } — the item's ground sort anchor (required on ground/world, not on screen);
//   * optional actor + relativeOrder (-1 = draw before the actor / behind, +1 = draw after / in front);
//   * optional replaceActor: <actorId> — take over that actor's sprite in its depth slot;
//   * draw(ctx, project) draws only the item's own content; the host clears, sorts, isolates Canvas state and
//     passes its own projection.
//
// Batch-1 (`codex/fx-oblique-first-batch`) adds 20 spatial adaptations on top of the first-round three samples;
// transitions/iris stays on its original UID as a screen-compat case (work/oblique/scene/iris-compat.*).

import * as healAoe from "./fx/heal-aoe.mjs";
import * as fireballThrow from "./fx/fireball-throw.mjs";
import * as afterimageRecall from "./fx/afterimage-recall.mjs";
// ---- batch-1 spatial adaptations (pixelfx upstream UID in each module's referenceEffectId) -------------
import * as arcaneBeam from "./fx/arcane-beam.mjs";
import * as bat from "./fx/bat.mjs";
import * as bigExplosion from "./fx/big-explosion.mjs";
import * as campfire from "./fx/campfire.mjs";
import * as divineShield from "./fx/divine-shield.mjs";
import * as iceSpikes from "./fx/ice-spikes.mjs";
import * as heavyLanding from "./fx/heavy-landing.mjs";
import * as chainLightning from "./fx/chain-lightning.mjs";
import * as uppercut from "./fx/uppercut.mjs";
import * as swordCombo from "./fx/sword-combo.mjs";
import * as rootSnare from "./fx/root-snare.mjs";
import * as lootBeam from "./fx/loot-beam.mjs";
import * as homingMissile from "./fx/homing-missile.mjs";
import * as laserGrid from "./fx/laser-grid.mjs";
import * as blackHole from "./fx/black-hole.mjs";
import * as disintegrate from "./fx/disintegrate.mjs";
import * as stunned from "./fx/stunned.mjs";
import * as damageNumber from "./fx/damage-number.mjs";
import * as waterfall from "./fx/waterfall.mjs";
import * as rain from "./fx/rain.mjs";
// ---- growth GP2 (NEW-1 underwater volume): two critters rebuilt inside a real water body ----------------
import * as fishSchool from "./fx/fish-school.mjs";
import * as jellyfish from "./fx/jellyfish.mjs";

export const samples = Object.freeze([
  // first-round samples (regression baseline)
  healAoe,
  fireballThrow,
  afterimageRecall,
  // batch-1
  arcaneBeam,
  bat,
  bigExplosion,
  campfire,
  divineShield,
  iceSpikes,
  heavyLanding,
  chainLightning,
  uppercut,
  swordCombo,
  rootSnare,
  lootBeam,
  homingMissile,
  laserGrid,
  blackHole,
  disintegrate,
  stunned,
  damageNumber,
  waterfall,
  rain,
  // growth GP2 (NEW-1 water volume)
  fishSchool,
  jellyfish,
]);

/** Lookup by sample id (`heal-aoe`, `fireball-throw`, `afterimage-recall`, `campfire`, …). */
export const samplesById = Object.freeze(new Map(samples.map((sample) => [sample.id, sample])));

export function sampleById(id) {
  const sample = samplesById.get(id);
  if (!sample) throw new Error(`unknown oblique sample "${id}" (known: ${[...samplesById.keys()].join(", ")})`);
  return sample;
}

export default samples;