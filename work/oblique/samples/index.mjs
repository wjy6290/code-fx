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
import * as arcaneMissiles from "./fx/arcane-missiles.mjs";
import * as arrowShot from "./fx/arrow-shot.mjs";
import * as arrow from "./fx/arrow.mjs";
import * as blessing from "./fx/blessing.mjs";
import * as bluntHit from "./fx/blunt-hit.mjs";
import * as boulder from "./fx/boulder.mjs";
import * as bulletImpact from "./fx/bullet-impact.mjs";
import * as bulletTracer from "./fx/bullet-tracer.mjs";
import * as cannonball from "./fx/cannonball.mjs";
import * as clawSwipe from "./fx/claw-swipe.mjs";
import * as critHit from "./fx/crit-hit.mjs";
import * as daggerFlurry from "./fx/dagger-flurry.mjs";
import * as dashStrike from "./fx/dash-strike.mjs";
import * as doubleSlash from "./fx/double-slash.mjs";
import * as earthStomp from "./fx/earth-stomp.mjs";
import * as energyDisc from "./fx/energy-disc.mjs";
import * as featherBurst from "./fx/feather-burst.mjs";
import * as fireBreath from "./fx/fire-breath.mjs";
import * as fireball from "./fx/fireball.mjs";
import * as flamethrower from "./fx/flamethrower.mjs";
import * as flare from "./fx/flare.mjs";
import * as groundPound from "./fx/ground-pound.mjs";
import * as halo from "./fx/halo.mjs";
import * as hammerSmash from "./fx/hammer-smash.mjs";
import * as heal from "./fx/heal.mjs";
import * as heavyCleave from "./fx/heavy-cleave.mjs";
import * as hitSpark from "./fx/hit-spark.mjs";
import * as holySmite from "./fx/holy-smite.mjs";
import * as iceLanceThrow from "./fx/ice-lance-throw.mjs";
import * as iceLance from "./fx/ice-lance.mjs";
import * as laserBolt from "./fx/laser-bolt.mjs";
import * as lifeSteal from "./fx/life-steal.mjs";
import * as lightningCall from "./fx/lightning-call.mjs";
import * as magicMissile from "./fx/magic-missile.mjs";
import * as meteorCall from "./fx/meteor-call.mjs";
import * as meteor from "./fx/meteor.mjs";
import * as muzzlePistol from "./fx/muzzle-pistol.mjs";
import * as muzzleShotgun from "./fx/muzzle-shotgun.mjs";
import * as muzzleSmg from "./fx/muzzle-smg.mjs";
import * as parry from "./fx/parry.mjs";
import * as pistolShots from "./fx/pistol-shots.mjs";
import * as plasmaShot from "./fx/plasma-shot.mjs";
import * as ricochet from "./fx/ricochet.mjs";
import * as rocketLauncher from "./fx/rocket-launcher.mjs";
import * as rocket from "./fx/rocket.mjs";
import * as scytheReap from "./fx/scythe-reap.mjs";
import * as shieldBlock from "./fx/shield-block.mjs";
import * as soulDrain from "./fx/soul-drain.mjs";
import * as spearSweep from "./fx/spear-sweep.mjs";
import * as spinSlash from "./fx/spin-slash.mjs";
import * as swordSlash from "./fx/sword-slash.mjs";
import * as thrust from "./fx/thrust.mjs";
import * as vineWhip from "./fx/vine-whip.mjs";
import * as whipCrack from "./fx/whip-crack.mjs";
import * as bleeding from "./fx/bleeding.mjs";
import * as blinkIn from "./fx/blink-in.mjs";
import * as blinkOut from "./fx/blink-out.mjs";
import * as burning from "./fx/burning.mjs";
import * as chargeUp from "./fx/charge-up.mjs";
import * as charmed from "./fx/charmed.mjs";
import * as coinDrop from "./fx/coin-drop.mjs";
import * as confused from "./fx/confused.mjs";
import * as critNumber from "./fx/crit-number.mjs";
import * as curse from "./fx/curse.mjs";
import * as cursed from "./fx/cursed.mjs";
import * as dissolveBurn from "./fx/dissolve-burn.mjs";
import * as electrified from "./fx/electrified.mjs";
import * as exclamation from "./fx/exclamation.mjs";
import * as freeze from "./fx/freeze.mjs";
import * as frozen from "./fx/frozen.mjs";
import * as glitch from "./fx/glitch.mjs";
import * as haste from "./fx/haste.mjs";
import * as hitFlash from "./fx/hit-flash.mjs";
import * as leafStorm from "./fx/leaf-storm.mjs";
import * as levelUp from "./fx/level-up.mjs";
import * as petrified from "./fx/petrified.mjs";
import * as poisoned from "./fx/poisoned.mjs";
import * as poof from "./fx/poof.mjs";
import * as rage from "./fx/rage.mjs";
import * as respawnBeam from "./fx/respawn-beam.mjs";
import * as resurrection from "./fx/resurrection.mjs";
import * as shatterDeath from "./fx/shatter-death.mjs";
import * as sleep from "./fx/sleep.mjs";
import * as slowed from "./fx/slowed.mjs";
import * as soulRise from "./fx/soul-rise.mjs";
import * as warpIn from "./fx/warp-in.mjs";
import * as warpOut from "./fx/warp-out.mjs";
import * as acidSplash from "./fx/acid-splash.mjs";
import * as barrelExplosion from "./fx/barrel-explosion.mjs";
import * as bird from "./fx/bird.mjs";
import * as blizzardVortex from "./fx/blizzard-vortex.mjs";
import * as blizzard from "./fx/blizzard.mjs";
import * as butterfly from "./fx/butterfly.mjs";
import * as cartoonPow from "./fx/cartoon-pow.mjs";
import * as cherryBlossoms from "./fx/cherry-blossoms.mjs";
import * as chestOpen from "./fx/chest-open.mjs";
import * as coinSpin from "./fx/coin-spin.mjs";
import * as collectBurst from "./fx/collect-burst.mjs";
import * as crystalShard from "./fx/crystal-shard.mjs";
import * as darkExplosion from "./fx/dark-explosion.mjs";
import * as dirtExplosion from "./fx/dirt-explosion.mjs";
import * as earthSpike from "./fx/earth-spike.mjs";
import * as empBlast from "./fx/emp-blast.mjs";
import * as eyeball from "./fx/eyeball.mjs";
import * as fallingLeaves from "./fx/falling-leaves.mjs";
import * as fireRing from "./fx/fire-ring.mjs";
import * as fireflies from "./fx/fireflies.mjs";
import * as fireworkBurst from "./fx/firework-burst.mjs";
import * as fireworkRocket from "./fx/firework-rocket.mjs";
import * as flyingSkull from "./fx/flying-skull.mjs";
import * as fog from "./fx/fog.mjs";
import * as forceField from "./fx/force-field.mjs";
import * as frog from "./fx/frog.mjs";
import * as frostNova from "./fx/frost-nova.mjs";
import * as gemSpin from "./fx/gem-spin.mjs";
import * as ghost from "./fx/ghost.mjs";
import * as graspingHands from "./fx/grasping-hands.mjs";
import * as grenade from "./fx/grenade.mjs";
import * as groundSlam from "./fx/ground-slam.mjs";
import * as heartPickup from "./fx/heart-pickup.mjs";
import * as hexSigil from "./fx/hex-sigil.mjs";
import * as iceShatter from "./fx/ice-shatter.mjs";
import * as implosion from "./fx/implosion.mjs";
import * as keyGlint from "./fx/key-glint.mjs";
import * as lightningStrike from "./fx/lightning-strike.mjs";
import * as magicCircleCast from "./fx/magic-circle-cast.mjs";
import * as manaBurst from "./fx/mana-burst.mjs";
import * as nuke from "./fx/nuke.mjs";
import * as plasmaExplosion from "./fx/plasma-explosion.mjs";
import * as poisonCloud from "./fx/poison-cloud.mjs";
import * as potion from "./fx/potion.mjs";
import * as powerStar from "./fx/power-star.mjs";
import * as quake from "./fx/quake.mjs";
import * as rainSplash from "./fx/rain-splash.mjs";
import * as ripples from "./fx/ripples.mjs";
import * as shadowFlames from "./fx/shadow-flames.mjs";
import * as shadowTendrils from "./fx/shadow-tendrils.mjs";
import * as slime from "./fx/slime.mjs";
import * as smallExplosion from "./fx/small-explosion.mjs";
import * as smite from "./fx/smite.mjs";
import * as smokeBomb from "./fx/smoke-bomb.mjs";
import * as snake from "./fx/snake.mjs";
import * as snow from "./fx/snow.mjs";
import * as snowflakeBurst from "./fx/snowflake-burst.mjs";
import * as spawnPortal from "./fx/spawn-portal.mjs";
import * as splash from "./fx/splash.mjs";
import * as sporeBurst from "./fx/spore-burst.mjs";
import * as starFall from "./fx/star-fall.mjs";
import * as stormCloud from "./fx/storm-cloud.mjs";
import * as storm from "./fx/storm.mjs";
import * as summonRise from "./fx/summon-rise.mjs";
import * as thorns from "./fx/thorns.mjs";
import * as thunderclap from "./fx/thunderclap.mjs";
import * as toxicPuddle from "./fx/toxic-puddle.mjs";
import * as waveCrash from "./fx/wave-crash.mjs";
import * as whirlpool from "./fx/whirlpool.mjs";
import * as wisp from "./fx/wisp.mjs";
import * as xpOrb from "./fx/xp-orb.mjs";
import * as zapHit from "./fx/zap-hit.mjs";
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
  arcaneMissiles,
  arrowShot,
  arrow,
  blessing,
  bluntHit,
  boulder,
  bulletImpact,
  bulletTracer,
  cannonball,
  clawSwipe,
  critHit,
  daggerFlurry,
  dashStrike,
  doubleSlash,
  earthStomp,
  energyDisc,
  featherBurst,
  fireBreath,
  fireball,
  flamethrower,
  flare,
  groundPound,
  halo,
  hammerSmash,
  heal,
  heavyCleave,
  hitSpark,
  holySmite,
  iceLanceThrow,
  iceLance,
  laserBolt,
  lifeSteal,
  lightningCall,
  magicMissile,
  meteorCall,
  meteor,
  muzzlePistol,
  muzzleShotgun,
  muzzleSmg,
  parry,
  pistolShots,
  plasmaShot,
  ricochet,
  rocketLauncher,
  rocket,
  scytheReap,
  shieldBlock,
  soulDrain,
  spearSweep,
  spinSlash,
  swordSlash,
  thrust,
  vineWhip,
  whipCrack,
  bleeding,
  blinkIn,
  blinkOut,
  burning,
  chargeUp,
  charmed,
  coinDrop,
  confused,
  critNumber,
  curse,
  cursed,
  dissolveBurn,
  electrified,
  exclamation,
  freeze,
  frozen,
  glitch,
  haste,
  hitFlash,
  leafStorm,
  levelUp,
  petrified,
  poisoned,
  poof,
  rage,
  respawnBeam,
  resurrection,
  shatterDeath,
  sleep,
  slowed,
  soulRise,
  warpIn,
  warpOut,
  acidSplash,
  barrelExplosion,
  bird,
  blizzardVortex,
  blizzard,
  butterfly,
  cartoonPow,
  cherryBlossoms,
  chestOpen,
  coinSpin,
  collectBurst,
  crystalShard,
  darkExplosion,
  dirtExplosion,
  earthSpike,
  empBlast,
  eyeball,
  fallingLeaves,
  fireRing,
  fireflies,
  fireworkBurst,
  fireworkRocket,
  flyingSkull,
  fog,
  forceField,
  frog,
  frostNova,
  gemSpin,
  ghost,
  graspingHands,
  grenade,
  groundSlam,
  heartPickup,
  hexSigil,
  iceShatter,
  implosion,
  keyGlint,
  lightningStrike,
  magicCircleCast,
  manaBurst,
  nuke,
  plasmaExplosion,
  poisonCloud,
  potion,
  powerStar,
  quake,
  rainSplash,
  ripples,
  shadowFlames,
  shadowTendrils,
  slime,
  smallExplosion,
  smite,
  smokeBomb,
  snake,
  snow,
  snowflakeBurst,
  spawnPortal,
  splash,
  sporeBurst,
  starFall,
  stormCloud,
  storm,
  summonRise,
  thorns,
  thunderclap,
  toxicPuddle,
  waveCrash,
  whirlpool,
  wisp,
  xpOrb,
  zapHit,
]);

/** Lookup by sample id (`heal-aoe`, `fireball-throw`, `afterimage-recall`, `campfire`, …). */
export const samplesById = Object.freeze(new Map(samples.map((sample) => [sample.id, sample])));

export function sampleById(id) {
  const sample = samplesById.get(id);
  if (!sample) throw new Error(`unknown oblique sample "${id}" (known: ${[...samplesById.keys()].join(", ")})`);
  return sample;
}

export default samples;