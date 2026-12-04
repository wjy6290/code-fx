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

import * as arcaneOrb from "./fx/arcane-orb.mjs";
import * as ballLightning from "./fx/ball-lightning.mjs";
import * as brazier from "./fx/brazier.mjs";
import * as bubbles from "./fx/bubbles.mjs";
import * as candle from "./fx/candle.mjs";
import * as drip from "./fx/drip.mjs";
import * as eggHatch from "./fx/egg-hatch.mjs";
import * as energyCore from "./fx/energy-core.mjs";
import * as fireTornado from "./fx/fire-tornado.mjs";
import * as flamePillar from "./fx/flame-pillar.mjs";
import * as fountain from "./fx/fountain.mjs";
import * as frostBreath from "./fx/frost-breath.mjs";
import * as geyser from "./fx/geyser.mjs";
import * as healingBloom from "./fx/healing-bloom.mjs";
import * as hologram from "./fx/hologram.mjs";
import * as holyPillar from "./fx/holy-pillar.mjs";
import * as iceCrystal from "./fx/ice-crystal.mjs";
import * as icicleFall from "./fx/icicle-fall.mjs";
import * as jetpack from "./fx/jetpack.mjs";
import * as necroSkulls from "./fx/necro-skulls.mjs";
import * as plasmaBall from "./fx/plasma-ball.mjs";
import * as portal from "./fx/portal.mjs";
import * as runeCircle from "./fx/rune-circle.mjs";
import * as scanner from "./fx/scanner.mjs";
import * as sparkArc from "./fx/spark-arc.mjs";
import * as spellCharge from "./fx/spell-charge.mjs";
import * as spiritFlame from "./fx/spirit-flame.mjs";
import * as sunburst from "./fx/sunburst.mjs";
import * as teleporterPad from "./fx/teleporter-pad.mjs";
import * as teslaCoil from "./fx/tesla-coil.mjs";
import * as timeStop from "./fx/time-stop.mjs";
import * as torch from "./fx/torch.mjs";
import * as tornado from "./fx/tornado.mjs";
import * as tractorBeam from "./fx/tractor-beam.mjs";
import * as voidOrb from "./fx/void-orb.mjs";
import * as waterJet from "./fx/water-jet.mjs";
import * as waterOrb from "./fx/water-orb.mjs";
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
  arcaneOrb,
  ballLightning,
  brazier,
  bubbles,
  candle,
  drip,
  eggHatch,
  energyCore,
  fireTornado,
  flamePillar,
  fountain,
  frostBreath,
  geyser,
  healingBloom,
  hologram,
  holyPillar,
  iceCrystal,
  icicleFall,
  jetpack,
  necroSkulls,
  plasmaBall,
  portal,
  runeCircle,
  scanner,
  sparkArc,
  spellCharge,
  spiritFlame,
  sunburst,
  teleporterPad,
  teslaCoil,
  timeStop,
  torch,
  tornado,
  tractorBeam,
  voidOrb,
  waterJet,
  waterOrb,
]);

/** Lookup by sample id (`heal-aoe`, `fireball-throw`, `afterimage-recall`, `campfire`, …). */
export const samplesById = Object.freeze(new Map(samples.map((sample) => [sample.id, sample])));

export function sampleById(id) {
  const sample = samplesById.get(id);
  if (!sample) throw new Error(`unknown oblique sample "${id}" (known: ${[...samplesById.keys()].join(", ")})`);
  return sample;
}

export default samples;