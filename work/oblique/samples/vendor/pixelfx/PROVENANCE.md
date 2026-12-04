# Vendored pixelfx reference sources (provenance)

This directory contains the **side-view original** effect sources used by the horizontal reference
players (`/work/oblique/samples/index.mjs` → `createReferencePlayer`), plus the screen-compat sources
played by `work/oblique/scene/*-compat.mjs`. They are unmodified copies of
[`patch-gg/pixelfx`](https://github.com/patch-gg/pixelfx) at the pinned commit used by this repository:

| field | value |
|---|---|
| upstream | `patch-gg/pixelfx` |
| commit | `5294518ce7c72e48b6100a744596e0acf57f2826` |
| license | MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez |
| local checkout of record | `references/pixelfx/` (gitignored, recreated by `node tools/setup.mjs`) |

**Generated file — do not edit by hand.** Regenerate it with
`node work/oblique/samples/tools/sync-vendor-provenance.mjs --write` (deterministic: no timestamps, stable
ordering) and verify it with `--check`, which fails unless every vendored byte, pinned upstream blob,
sample import closure and row below agree. The document is generated with LF line endings; `--check`
normalises a CRLF checkout before comparing.

The tree currently holds **266 upstream files** (264 under `src/fx/` plus 2 upstream
licence/notice files) and **1 local shim** (`src/core/index.js`), grouped by delivery batch below.

## Files

Sizes/hashes below are of the **git blob content** (LF-normalised repo bytes, what `git show <commit>:<path>`
emits), not of the Windows working-tree checkout (`core.autocrlf=true` adds CRLF on checkout but the committed
bytes are identical). Every upstream file in this directory is listed exactly once, under the delivery batch
that first needs it; a file reached by several batches keeps its earliest batch and names the others in the
`batches` column. `samples` is the number of sample modules under `samples/fx/` whose import closure reaches the file
(`—` when only a screen-compat consumer does). Batch membership is derived from
`BATCH1-ADAPTATION-MATRIX.md` §3 statuses plus each module's `referenceEffectId`; no sample list is
hard-coded in the generator. A delivered batch whose effects do not vendor sources from this directory
does not appear below. Verify one blob with:

```bash
git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:src/fx/holy/heal-aoe.js | sha256sum
```

### Round-1 sources

Upstream effect ids covered by this batch (2): spatial-adapt (2) — `holy/heal-aoe`, `moves/fireball-throw`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/_lib.js` | `src/fx/arcane/_lib.js` | 8608 | `08615fc869f6b6a1` | 12 | round-1, batch-1, G2, G3, G4, G8 |
| `src/fx/arcane/spell-charge.js` | `src/fx/arcane/spell-charge.js` | 7036 | `cc424b77b0b989a8` | 3 | round-1, G3, G4 |
| `src/fx/explosions/small-explosion.js` | `src/fx/explosions/small-explosion.js` | 8733 | `86b8b0bc9ab75823` | 3 | round-1, G2, G4 |
| `src/fx/fire/_lib.js` | `src/fx/fire/_lib.js` | 17250 | `ffa1d5e92b65c7bb` | 14 | round-1, batch-1, G2, G3, G4 |
| `src/fx/fire/fireball.js` | `src/fx/fire/fireball.js` | 6070 | `22b286d263274221` | 2 | round-1, G4 |
| `src/fx/holy/_lib.js` | `src/fx/holy/_lib.js` | 8983 | `6768e3763ff7c5d5` | 11 | round-1, batch-1, G2, G3, G4, G5, G8 |
| `src/fx/holy/heal-aoe.js` | `src/fx/holy/heal-aoe.js` | 8071 | `f9e9d5523abdff4a` | 1 | round-1 |
| `src/fx/moves/fireball-throw.js` | `src/fx/moves/fireball-throw.js` | 1941 | `7a8b4d21dd9fe702` | 1 | round-1 |

### Batch-1 additions

Upstream effect ids covered by this batch (21): spatial-adapt (20) — `arcane/arcane-beam`, `critters/bat`, `explosions/big-explosion`, `fire/campfire`, `holy/divine-shield`, `ice/ice-spikes`, `impacts/heavy-landing`, `lightning/chain-lightning`, `melee/uppercut`, `moves/sword-combo`, `nature/root-snare`, `pickups/loot-beam`, `projectiles/homing-missile`, `scifi/laser-grid`, `shadow/black-hole`, `spawn/disintegrate`, `status/stunned`, `ui/damage-number`, `water/waterfall`, `weather/rain`; screen-compat (1) — `transitions/iris` (consumer: `matrix:keep-UID`, `work/oblique/scene/iris-compat.mjs`, `work/oblique/scene/screen-compat/cases/iris.mjs`).

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/arcane-beam.js` | `src/fx/arcane/arcane-beam.js` | 5991 | `ddddbe158c663cf1` | 1 | batch-1 |
| `src/fx/critters/_lib.js` | `src/fx/critters/_lib.js` | 16187 | `168a5d6d7a9c68a6` | 12 | batch-1, G7, GP2 |
| `src/fx/critters/bat.js` | `src/fx/critters/bat.js` | 5119 | `943d6dd606d0f512` | 1 | batch-1 |
| `src/fx/explosions/_lib.js` | `src/fx/explosions/_lib.js` | 23224 | `3571c77ac617a36b` | 10 | batch-1, G2 |
| `src/fx/explosions/big-explosion.js` | `src/fx/explosions/big-explosion.js` | 12462 | `3f0eea9e36abfd9d` | 1 | batch-1 |
| `src/fx/fire/campfire.js` | `src/fx/fire/campfire.js` | 10240 | `9e406f69bac94a7a` | 1 | batch-1 |
| `src/fx/holy/divine-shield.js` | `src/fx/holy/divine-shield.js` | 6593 | `cacb8e765140eb39` | 1 | batch-1 |
| `src/fx/ice/_lib.js` | `src/fx/ice/_lib.js` | 16487 | `a81ae57b7f90a1e8` | 7 | batch-1, G2, G3, G4, G6 |
| `src/fx/ice/ice-spikes.js` | `src/fx/ice/ice-spikes.js` | 13387 | `7bb75052f982b28f` | 1 | batch-1 |
| `src/fx/impacts/_lib.js` | `src/fx/impacts/_lib.js` | 10310 | `0f47f85f805295ea` | 10 | batch-1, G2, G4, G5 |
| `src/fx/impacts/heavy-landing.js` | `src/fx/impacts/heavy-landing.js` | 6033 | `317027b70876cdbc` | 1 | batch-1 |
| `src/fx/lightning/_lib.js` | `src/fx/lightning/_lib.js` | 10421 | `6fa0eba00e706590` | 11 | batch-1, G2, G3, G4, G6, G9 |
| `src/fx/lightning/chain-lightning.js` | `src/fx/lightning/chain-lightning.js` | 9704 | `da2b9b377af6339a` | 1 | batch-1 |
| `src/fx/melee/_lib.js` | `src/fx/melee/_lib.js` | 11083 | `e81ce122e878fec4` | 11 | batch-1, G5 |
| `src/fx/melee/double-slash.js` | `src/fx/melee/double-slash.js` | 5713 | `22d5e8ac55c58cc6` | 2 | batch-1, G5 |
| `src/fx/melee/heavy-cleave.js` | `src/fx/melee/heavy-cleave.js` | 11914 | `86b8cba64882f09e` | 2 | batch-1, G5 |
| `src/fx/melee/sword-slash.js` | `src/fx/melee/sword-slash.js` | 6587 | `3abcde4466df41bd` | 3 | batch-1, G4, G5 |
| `src/fx/melee/uppercut.js` | `src/fx/melee/uppercut.js` | 6130 | `349a45248305c333` | 1 | batch-1 |
| `src/fx/moves/sword-combo.js` | `src/fx/moves/sword-combo.js` | 1560 | `1342b9372a171129` | 1 | batch-1 |
| `src/fx/nature/_lib.js` | `src/fx/nature/_lib.js` | 15435 | `680109e1707dea41` | 12 | batch-1, G2, G3, G4, G6 |
| `src/fx/nature/root-snare.js` | `src/fx/nature/root-snare.js` | 10135 | `47297ec71140bd63` | 1 | batch-1 |
| `src/fx/pickups/_lib.js` | `src/fx/pickups/_lib.js` | 20925 | `85312a8df8ee5ae7` | 11 | batch-1, G7 |
| `src/fx/pickups/loot-beam.js` | `src/fx/pickups/loot-beam.js` | 9016 | `78d196e056ae2d55` | 1 | batch-1 |
| `src/fx/projectiles/_lib.js` | `src/fx/projectiles/_lib.js` | 14155 | `d1211e9dc805ba6e` | 15 | batch-1, G4 |
| `src/fx/projectiles/homing-missile.js` | `src/fx/projectiles/homing-missile.js` | 10221 | `64bbdee4f09f9de2` | 1 | batch-1 |
| `src/fx/scifi/_lib.js` | `src/fx/scifi/_lib.js` | 7000 | `3e2558e03980b319` | 9 | batch-1, G2, G3 |
| `src/fx/scifi/laser-grid.js` | `src/fx/scifi/laser-grid.js` | 7995 | `51d127848b6d6688` | 1 | batch-1 |
| `src/fx/shadow/_lib.js` | `src/fx/shadow/_lib.js` | 15394 | `ed341e0aa203e465` | 11 | batch-1, G2, G3, G4, G6 |
| `src/fx/shadow/black-hole.js` | `src/fx/shadow/black-hole.js` | 7933 | `ec0a19b590ba4bb9` | 1 | batch-1 |
| `src/fx/spawn/_lib.js` | `src/fx/spawn/_lib.js` | 1848 | `3fc1e30b3e58e714` | 5 | batch-1, G8 |
| `src/fx/spawn/disintegrate.js` | `src/fx/spawn/disintegrate.js` | 9699 | `1e970c4983acef36` | 1 | batch-1 |
| `src/fx/status/_lib.js` | `src/fx/status/_lib.js` | 12198 | `4e6b6d0fff28f8c2` | 13 | batch-1, G6 |
| `src/fx/status/stunned.js` | `src/fx/status/stunned.js` | 5058 | `c0287339fd48ce6a` | 1 | batch-1 |
| `src/fx/transitions/_lib.js` | `src/fx/transitions/_lib.js` | 8190 | `e5759d1ff63d0bd4` | — | batch-1, G10 |
| `src/fx/transitions/iris.js` | `src/fx/transitions/iris.js` | 6689 | `af9b4ee367a27e50` | — | batch-1 |
| `src/fx/ui/_lib.js` | `src/fx/ui/_lib.js` | 9311 | `f87956224dfa2da6` | 3 | batch-1, G6, G10 |
| `src/fx/ui/damage-number.js` | `src/fx/ui/damage-number.js` | 4224 | `f5b84c09633783be` | 1 | batch-1 |
| `src/fx/water/_lib.js` | `src/fx/water/_lib.js` | 9701 | `367d4014ef7c173a` | 12 | batch-1, G2, G3 |
| `src/fx/water/waterfall.js` | `src/fx/water/waterfall.js` | 15511 | `b5c42cbbf32237be` | 1 | batch-1 |
| `src/fx/weather/_lib.js` | `src/fx/weather/_lib.js` | 14751 | `21ef7ecb43876b21` | 8 | batch-1, G9 |
| `src/fx/weather/rain.js` | `src/fx/weather/rain.js` | 7142 | `af054eb7622571dc` | 1 | batch-1 |

### Growth additions

Batches delivered after batch-1, in delivery order. Each band lists the upstream files it first needs and
the upstream effect ids its samples cover (batch bands appear here automatically as matrix §3 rows get their
`delivered-g*` / `delivered-gp*` status).

#### G2

Upstream effect ids covered by this batch (45): spatial-adapt (45) — `arcane/magic-circle-cast`, `arcane/mana-burst`, `arcane/star-fall`, `explosions/barrel-explosion`, `explosions/cartoon-pow`, `explosions/dirt-explosion`, `explosions/firework-burst`, `explosions/firework-rocket`, `explosions/grenade`, `explosions/implosion`, `explosions/nuke`, `explosions/plasma-explosion`, `explosions/small-explosion`, `explosions/smoke-bomb`, `fire/fire-ring`, `holy/smite`, `ice/blizzard-vortex`, `ice/frost-nova`, `ice/ice-shatter`, `ice/snowflake-burst`, `impacts/ground-slam`, `lightning/lightning-strike`, `lightning/thunderclap`, `lightning/zap-hit`, `nature/acid-splash`, `nature/earth-spike`, `nature/poison-cloud`, `nature/quake`, `nature/spore-burst`, `nature/thorns`, `nature/toxic-puddle`, `scifi/emp-blast`, `scifi/force-field`, `shadow/dark-explosion`, `shadow/grasping-hands`, `shadow/hex-sigil`, `shadow/shadow-flames`, `shadow/shadow-tendrils`, `spawn/spawn-portal`, `spawn/summon-rise`, `water/rain-splash`, `water/ripples`, `water/splash`, `water/wave-crash`, `water/whirlpool`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/magic-circle-cast.js` | `src/fx/arcane/magic-circle-cast.js` | 15179 | `bbb2c41a4137040a` | 2 | G2, G4 |
| `src/fx/arcane/mana-burst.js` | `src/fx/arcane/mana-burst.js` | 6567 | `5e13cd03df803020` | 1 | G2 |
| `src/fx/arcane/star-fall.js` | `src/fx/arcane/star-fall.js` | 5399 | `424c0a90e86df6a0` | 1 | G2 |
| `src/fx/explosions/barrel-explosion.js` | `src/fx/explosions/barrel-explosion.js` | 12244 | `6c0a96a36bc57df3` | 1 | G2 |
| `src/fx/explosions/cartoon-pow.js` | `src/fx/explosions/cartoon-pow.js` | 5844 | `0305c6a848c790c2` | 1 | G2 |
| `src/fx/explosions/dirt-explosion.js` | `src/fx/explosions/dirt-explosion.js` | 6008 | `69ee4892a7eeb6ec` | 1 | G2 |
| `src/fx/explosions/firework-burst.js` | `src/fx/explosions/firework-burst.js` | 7239 | `3d532f7a54ae16ac` | 1 | G2 |
| `src/fx/explosions/firework-rocket.js` | `src/fx/explosions/firework-rocket.js` | 7629 | `ba70fde4a72f3083` | 1 | G2 |
| `src/fx/explosions/grenade.js` | `src/fx/explosions/grenade.js` | 9790 | `5b22fb2bea44b7dc` | 1 | G2 |
| `src/fx/explosions/implosion.js` | `src/fx/explosions/implosion.js` | 5844 | `131f8898e7238d0b` | 1 | G2 |
| `src/fx/explosions/nuke.js` | `src/fx/explosions/nuke.js` | 10698 | `f8cbb8803d593847` | 1 | G2 |
| `src/fx/explosions/plasma-explosion.js` | `src/fx/explosions/plasma-explosion.js` | 6246 | `28856fa225a42594` | 1 | G2 |
| `src/fx/explosions/smoke-bomb.js` | `src/fx/explosions/smoke-bomb.js` | 9616 | `7e252d16a14434c8` | 1 | G2 |
| `src/fx/fire/fire-ring.js` | `src/fx/fire/fire-ring.js` | 8486 | `6c61ba5dfef87b36` | 1 | G2 |
| `src/fx/holy/smite.js` | `src/fx/holy/smite.js` | 10001 | `f0958ff226cb9114` | 2 | G2, G4 |
| `src/fx/ice/blizzard-vortex.js` | `src/fx/ice/blizzard-vortex.js` | 6972 | `0a41523a83f39d03` | 1 | G2 |
| `src/fx/ice/frost-nova.js` | `src/fx/ice/frost-nova.js` | 11206 | `8aec281488236f64` | 1 | G2 |
| `src/fx/ice/ice-shatter.js` | `src/fx/ice/ice-shatter.js` | 12999 | `3019c63190db3141` | 1 | G2 |
| `src/fx/ice/snowflake-burst.js` | `src/fx/ice/snowflake-burst.js` | 6534 | `7a7820355463f86b` | 2 | G2, G4 |
| `src/fx/impacts/ground-slam.js` | `src/fx/impacts/ground-slam.js` | 9506 | `5e62e89d63ae6892` | 2 | G2, G4 |
| `src/fx/lightning/lightning-strike.js` | `src/fx/lightning/lightning-strike.js` | 14169 | `bbb6485615807a74` | 2 | G2, G4 |
| `src/fx/lightning/thunderclap.js` | `src/fx/lightning/thunderclap.js` | 7983 | `4127605c987643e2` | 1 | G2 |
| `src/fx/lightning/zap-hit.js` | `src/fx/lightning/zap-hit.js` | 6506 | `ad93c93f57babccc` | 1 | G2 |
| `src/fx/nature/acid-splash.js` | `src/fx/nature/acid-splash.js` | 11183 | `ae7344c19cd68088` | 1 | G2 |
| `src/fx/nature/earth-spike.js` | `src/fx/nature/earth-spike.js` | 14083 | `2d702ba98f099e42` | 2 | G2, G4 |
| `src/fx/nature/poison-cloud.js` | `src/fx/nature/poison-cloud.js` | 6291 | `7f5b7d0bde966321` | 1 | G2 |
| `src/fx/nature/quake.js` | `src/fx/nature/quake.js` | 7686 | `a72bd9585da26156` | 1 | G2 |
| `src/fx/nature/spore-burst.js` | `src/fx/nature/spore-burst.js` | 8137 | `823242f628caeee9` | 1 | G2 |
| `src/fx/nature/thorns.js` | `src/fx/nature/thorns.js` | 8641 | `0d4ccb1499d6972c` | 1 | G2 |
| `src/fx/nature/toxic-puddle.js` | `src/fx/nature/toxic-puddle.js` | 7980 | `99eccc21b17c6015` | 1 | G2 |
| `src/fx/scifi/emp-blast.js` | `src/fx/scifi/emp-blast.js` | 10559 | `df362c6f3bd19023` | 1 | G2 |
| `src/fx/scifi/force-field.js` | `src/fx/scifi/force-field.js` | 14715 | `850dcdb9864d7131` | 1 | G2 |
| `src/fx/shadow/dark-explosion.js` | `src/fx/shadow/dark-explosion.js` | 16954 | `23b5383cd80b0705` | 1 | G2 |
| `src/fx/shadow/grasping-hands.js` | `src/fx/shadow/grasping-hands.js` | 9725 | `1be3c9a79912cb7f` | 1 | G2 |
| `src/fx/shadow/hex-sigil.js` | `src/fx/shadow/hex-sigil.js` | 8706 | `8ca5b67f2e9a904c` | 1 | G2 |
| `src/fx/shadow/shadow-flames.js` | `src/fx/shadow/shadow-flames.js` | 5389 | `107009555d9b7ae5` | 1 | G2 |
| `src/fx/shadow/shadow-tendrils.js` | `src/fx/shadow/shadow-tendrils.js` | 9760 | `9b47a7ff65556acd` | 1 | G2 |
| `src/fx/spawn/spawn-portal.js` | `src/fx/spawn/spawn-portal.js` | 15620 | `7fd44a9b60f3b2e7` | 1 | G2 |
| `src/fx/spawn/summon-rise.js` | `src/fx/spawn/summon-rise.js` | 21942 | `733440802ec249f0` | 1 | G2 |
| `src/fx/water/rain-splash.js` | `src/fx/water/rain-splash.js` | 8303 | `9e13b70c904426b9` | 1 | G2 |
| `src/fx/water/ripples.js` | `src/fx/water/ripples.js` | 3940 | `2a4fbf4544d03947` | 1 | G2 |
| `src/fx/water/splash.js` | `src/fx/water/splash.js` | 12985 | `511a1f4e5b95c7c9` | 1 | G2 |
| `src/fx/water/wave-crash.js` | `src/fx/water/wave-crash.js` | 11957 | `c787fa13943c2ce5` | 1 | G2 |
| `src/fx/water/whirlpool.js` | `src/fx/water/whirlpool.js` | 4596 | `1a096054e162acd8` | 1 | G2 |

#### G3

Upstream effect ids covered by this batch (37): spatial-adapt (37) — `arcane/arcane-orb`, `arcane/portal`, `arcane/rune-circle`, `arcane/spell-charge`, `arcane/time-stop`, `fire/brazier`, `fire/candle`, `fire/fire-tornado`, `fire/flame-pillar`, `fire/spirit-flame`, `fire/torch`, `holy/holy-pillar`, `holy/sunburst`, `ice/frost-breath`, `ice/ice-crystal`, `ice/icicle-fall`, `lightning/ball-lightning`, `lightning/plasma-ball`, `lightning/spark-arc`, `lightning/tesla-coil`, `nature/healing-bloom`, `nature/tornado`, `scifi/energy-core`, `scifi/hologram`, `scifi/jetpack`, `scifi/scanner`, `scifi/teleporter-pad`, `scifi/tractor-beam`, `shadow/necro-skulls`, `shadow/void-orb`, `spawn/egg-hatch`, `water/bubbles`, `water/drip`, `water/fountain`, `water/geyser`, `water/water-jet`, `water/water-orb`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/arcane-orb.js` | `src/fx/arcane/arcane-orb.js` | 5952 | `22e7651d13482d95` | 1 | G3 |
| `src/fx/arcane/portal.js` | `src/fx/arcane/portal.js` | 8931 | `e623a552ef6441bc` | 1 | G3 |
| `src/fx/arcane/rune-circle.js` | `src/fx/arcane/rune-circle.js` | 5245 | `30ba86abbcc1e2bb` | 1 | G3 |
| `src/fx/arcane/time-stop.js` | `src/fx/arcane/time-stop.js` | 10350 | `9321448d81549eb5` | 1 | G3 |
| `src/fx/fire/brazier.js` | `src/fx/fire/brazier.js` | 5498 | `8f2fc814817b2750` | 1 | G3 |
| `src/fx/fire/candle.js` | `src/fx/fire/candle.js` | 5847 | `267fb6c01137a704` | 1 | G3 |
| `src/fx/fire/fire-tornado.js` | `src/fx/fire/fire-tornado.js` | 6175 | `679f2a0231fffa35` | 1 | G3 |
| `src/fx/fire/flame-pillar.js` | `src/fx/fire/flame-pillar.js` | 11582 | `348910dcff7d5f69` | 1 | G3 |
| `src/fx/fire/spirit-flame.js` | `src/fx/fire/spirit-flame.js` | 5240 | `fdf670cb1baeb7da` | 1 | G3 |
| `src/fx/fire/torch.js` | `src/fx/fire/torch.js` | 3661 | `68050786ef0cbb9d` | 1 | G3 |
| `src/fx/holy/holy-pillar.js` | `src/fx/holy/holy-pillar.js` | 10792 | `d65de3c0a32bf6c0` | 1 | G3 |
| `src/fx/holy/sunburst.js` | `src/fx/holy/sunburst.js` | 3497 | `64c28225db3b858a` | 1 | G3 |
| `src/fx/ice/frost-breath.js` | `src/fx/ice/frost-breath.js` | 6119 | `3d9ef4563c1c8619` | 1 | G3 |
| `src/fx/ice/ice-crystal.js` | `src/fx/ice/ice-crystal.js` | 6525 | `8872044281a9ed31` | 1 | G3 |
| `src/fx/ice/icicle-fall.js` | `src/fx/ice/icicle-fall.js` | 12419 | `948d0632ac7e712c` | 1 | G3 |
| `src/fx/lightning/ball-lightning.js` | `src/fx/lightning/ball-lightning.js` | 4393 | `559d1766a4833cec` | 1 | G3 |
| `src/fx/lightning/plasma-ball.js` | `src/fx/lightning/plasma-ball.js` | 6030 | `f2f0a3f5f3964cf9` | 1 | G3 |
| `src/fx/lightning/spark-arc.js` | `src/fx/lightning/spark-arc.js` | 5836 | `5e904fe8138dc30c` | 1 | G3 |
| `src/fx/lightning/tesla-coil.js` | `src/fx/lightning/tesla-coil.js` | 10977 | `e75d420615852a7d` | 1 | G3 |
| `src/fx/nature/healing-bloom.js` | `src/fx/nature/healing-bloom.js` | 10106 | `ae8d43690d723de9` | 1 | G3 |
| `src/fx/nature/tornado.js` | `src/fx/nature/tornado.js` | 9496 | `3c001cf25bc81fa5` | 1 | G3 |
| `src/fx/scifi/energy-core.js` | `src/fx/scifi/energy-core.js` | 9725 | `536a7c7cd3b4a529` | 1 | G3 |
| `src/fx/scifi/hologram.js` | `src/fx/scifi/hologram.js` | 7036 | `6f7e5ab05283ed71` | 1 | G3 |
| `src/fx/scifi/jetpack.js` | `src/fx/scifi/jetpack.js` | 5782 | `ce19a44397a98063` | 1 | G3 |
| `src/fx/scifi/scanner.js` | `src/fx/scifi/scanner.js` | 6930 | `8be1f1a0fdae4660` | 1 | G3 |
| `src/fx/scifi/teleporter-pad.js` | `src/fx/scifi/teleporter-pad.js` | 5606 | `7f89e54e36f192a9` | 1 | G3 |
| `src/fx/scifi/tractor-beam.js` | `src/fx/scifi/tractor-beam.js` | 12125 | `1a63f3f3178c6325` | 1 | G3 |
| `src/fx/shadow/necro-skulls.js` | `src/fx/shadow/necro-skulls.js` | 5121 | `5798304bd71979ca` | 1 | G3 |
| `src/fx/shadow/void-orb.js` | `src/fx/shadow/void-orb.js` | 9180 | `db92a6c6bf55654b` | 1 | G3 |
| `src/fx/spawn/egg-hatch.js` | `src/fx/spawn/egg-hatch.js` | 15875 | `d01d5f88fa7ae46c` | 1 | G3 |
| `src/fx/water/bubbles.js` | `src/fx/water/bubbles.js` | 7021 | `09c394ca41163cea` | 1 | G3 |
| `src/fx/water/drip.js` | `src/fx/water/drip.js` | 6042 | `b024a58d39ddcd66` | 1 | G3 |
| `src/fx/water/fountain.js` | `src/fx/water/fountain.js` | 8426 | `6df76a2b9a99c4d1` | 1 | G3 |
| `src/fx/water/geyser.js` | `src/fx/water/geyser.js` | 14844 | `6d72bef805689b54` | 1 | G3 |
| `src/fx/water/water-jet.js` | `src/fx/water/water-jet.js` | 4643 | `63dbf2653cbb23eb` | 1 | G3 |
| `src/fx/water/water-orb.js` | `src/fx/water/water-orb.js` | 5864 | `945e1a40366a3462` | 1 | G3 |

#### G4

Upstream effect ids covered by this batch (32): spatial-adapt (32) — `arcane/arcane-missiles`, `fire/fire-breath`, `fire/fireball`, `fire/flamethrower`, `fire/meteor`, `ice/ice-lance`, `moves/arrow-shot`, `moves/dash-strike`, `moves/earth-stomp`, `moves/ground-pound`, `moves/holy-smite`, `moves/ice-lance-throw`, `moves/lightning-call`, `moves/meteor-call`, `moves/pistol-shots`, `moves/rocket-launcher`, `nature/boulder`, `nature/vine-whip`, `projectiles/arrow`, `projectiles/bullet-tracer`, `projectiles/cannonball`, `projectiles/energy-disc`, `projectiles/flare`, `projectiles/laser-bolt`, `projectiles/magic-missile`, `projectiles/muzzle-pistol`, `projectiles/muzzle-shotgun`, `projectiles/muzzle-smg`, `projectiles/plasma-shot`, `projectiles/rocket`, `shadow/life-steal`, `shadow/soul-drain`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/arcane-missiles.js` | `src/fx/arcane/arcane-missiles.js` | 8322 | `44bd7deeb8437987` | 1 | G4 |
| `src/fx/fire/fire-breath.js` | `src/fx/fire/fire-breath.js` | 6222 | `6ba420159eb18431` | 1 | G4 |
| `src/fx/fire/flamethrower.js` | `src/fx/fire/flamethrower.js` | 7189 | `5d42831d42f50284` | 1 | G4 |
| `src/fx/fire/meteor.js` | `src/fx/fire/meteor.js` | 11280 | `f41fb6b0f67e883c` | 2 | G4 |
| `src/fx/ice/ice-lance.js` | `src/fx/ice/ice-lance.js` | 5427 | `4d5168e7ce7a5fc1` | 2 | G4 |
| `src/fx/impacts/crit-hit.js` | `src/fx/impacts/crit-hit.js` | 5684 | `c6af9303f0e46305` | 2 | G4, G5 |
| `src/fx/impacts/hit-spark.js` | `src/fx/impacts/hit-spark.js` | 4254 | `b0f2d0e5337ab2ff` | 3 | G4, G5 |
| `src/fx/moves/arrow-shot.js` | `src/fx/moves/arrow-shot.js` | 1563 | `8bda0609fe4bbf69` | 1 | G4 |
| `src/fx/moves/dash-strike.js` | `src/fx/moves/dash-strike.js` | 2283 | `97dc3c75928505ae` | 1 | G4 |
| `src/fx/moves/earth-stomp.js` | `src/fx/moves/earth-stomp.js` | 1254 | `b6c75ac793152734` | 1 | G4 |
| `src/fx/moves/ground-pound.js` | `src/fx/moves/ground-pound.js` | 1887 | `cd1c4f1b592050a4` | 1 | G4 |
| `src/fx/moves/holy-smite.js` | `src/fx/moves/holy-smite.js` | 1227 | `5ff0b2eaa5a787ee` | 1 | G4 |
| `src/fx/moves/ice-lance-throw.js` | `src/fx/moves/ice-lance-throw.js` | 1753 | `bb2329e36623a11c` | 1 | G4 |
| `src/fx/moves/lightning-call.js` | `src/fx/moves/lightning-call.js` | 1372 | `c60cc09c353c21fb` | 1 | G4 |
| `src/fx/moves/meteor-call.js` | `src/fx/moves/meteor-call.js` | 1758 | `410312b2a6197bc2` | 1 | G4 |
| `src/fx/moves/pistol-shots.js` | `src/fx/moves/pistol-shots.js` | 1629 | `563827b9df692477` | 1 | G4 |
| `src/fx/moves/rocket-launcher.js` | `src/fx/moves/rocket-launcher.js` | 1897 | `3b90b3ec55f341ae` | 1 | G4 |
| `src/fx/nature/boulder.js` | `src/fx/nature/boulder.js` | 8490 | `3df677e420c78b80` | 1 | G4 |
| `src/fx/nature/vine-whip.js` | `src/fx/nature/vine-whip.js` | 11671 | `054ac55151761024` | 1 | G4 |
| `src/fx/projectiles/arrow.js` | `src/fx/projectiles/arrow.js` | 3356 | `eea09af0fcda7a75` | 2 | G4 |
| `src/fx/projectiles/bullet-tracer.js` | `src/fx/projectiles/bullet-tracer.js` | 3747 | `55b4689ca6c48892` | 2 | G4 |
| `src/fx/projectiles/cannonball.js` | `src/fx/projectiles/cannonball.js` | 5653 | `9106182596f7ffac` | 1 | G4 |
| `src/fx/projectiles/energy-disc.js` | `src/fx/projectiles/energy-disc.js` | 3631 | `7f9185ee65846ce4` | 1 | G4 |
| `src/fx/projectiles/flare.js` | `src/fx/projectiles/flare.js` | 5828 | `e365937f7b0381c9` | 1 | G4 |
| `src/fx/projectiles/laser-bolt.js` | `src/fx/projectiles/laser-bolt.js` | 3097 | `f51c5a185184fccd` | 1 | G4 |
| `src/fx/projectiles/magic-missile.js` | `src/fx/projectiles/magic-missile.js` | 5643 | `26d9785bf2fe2aef` | 1 | G4 |
| `src/fx/projectiles/muzzle-pistol.js` | `src/fx/projectiles/muzzle-pistol.js` | 4153 | `895cb4834b95c0fb` | 2 | G4 |
| `src/fx/projectiles/muzzle-shotgun.js` | `src/fx/projectiles/muzzle-shotgun.js` | 6106 | `efcbcb66c2155751` | 2 | G4 |
| `src/fx/projectiles/muzzle-smg.js` | `src/fx/projectiles/muzzle-smg.js` | 4991 | `f7a87265eea89542` | 1 | G4 |
| `src/fx/projectiles/plasma-shot.js` | `src/fx/projectiles/plasma-shot.js` | 5667 | `73a6f1722a9fffee` | 1 | G4 |
| `src/fx/projectiles/rocket.js` | `src/fx/projectiles/rocket.js` | 7908 | `e657a3b5404ecd8e` | 2 | G4 |
| `src/fx/shadow/life-steal.js` | `src/fx/shadow/life-steal.js` | 7067 | `64454a5b0352754a` | 1 | G4 |
| `src/fx/shadow/soul-drain.js` | `src/fx/shadow/soul-drain.js` | 6390 | `c3f1a8b37cd19038` | 1 | G4 |

#### G5

Upstream effect ids covered by this batch (22): spatial-adapt (22) — `holy/blessing`, `holy/feather-burst`, `holy/halo`, `holy/heal`, `impacts/blunt-hit`, `impacts/bullet-impact`, `impacts/crit-hit`, `impacts/hit-spark`, `impacts/parry`, `impacts/ricochet`, `impacts/shield-block`, `melee/claw-swipe`, `melee/dagger-flurry`, `melee/double-slash`, `melee/hammer-smash`, `melee/heavy-cleave`, `melee/scythe-reap`, `melee/spear-sweep`, `melee/spin-slash`, `melee/sword-slash`, `melee/thrust`, `melee/whip-crack`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/holy/blessing.js` | `src/fx/holy/blessing.js` | 5077 | `93c8ffe12d7def0f` | 1 | G5 |
| `src/fx/holy/feather-burst.js` | `src/fx/holy/feather-burst.js` | 4205 | `01919dee6a522cfc` | 1 | G5 |
| `src/fx/holy/halo.js` | `src/fx/holy/halo.js` | 3553 | `e5e7b95ed0270b4c` | 1 | G5 |
| `src/fx/holy/heal.js` | `src/fx/holy/heal.js` | 8798 | `534929f686943027` | 1 | G5 |
| `src/fx/impacts/blunt-hit.js` | `src/fx/impacts/blunt-hit.js` | 6484 | `7fb2f0ce2990d4ad` | 1 | G5 |
| `src/fx/impacts/bullet-impact.js` | `src/fx/impacts/bullet-impact.js` | 5087 | `aba76cf2a5a1e75b` | 1 | G5 |
| `src/fx/impacts/parry.js` | `src/fx/impacts/parry.js` | 4266 | `ba31c0c5ee19e032` | 1 | G5 |
| `src/fx/impacts/ricochet.js` | `src/fx/impacts/ricochet.js` | 5403 | `776de66636999f2b` | 1 | G5 |
| `src/fx/impacts/shield-block.js` | `src/fx/impacts/shield-block.js` | 6319 | `04c5f971c93483e2` | 1 | G5 |
| `src/fx/melee/claw-swipe.js` | `src/fx/melee/claw-swipe.js` | 5754 | `d24c6611f475e87e` | 1 | G5 |
| `src/fx/melee/dagger-flurry.js` | `src/fx/melee/dagger-flurry.js` | 6353 | `d58ec0ed52330729` | 1 | G5 |
| `src/fx/melee/hammer-smash.js` | `src/fx/melee/hammer-smash.js` | 12756 | `05172666b181af90` | 1 | G5 |
| `src/fx/melee/scythe-reap.js` | `src/fx/melee/scythe-reap.js` | 7139 | `3ffe8d576b6f42f2` | 1 | G5 |
| `src/fx/melee/spear-sweep.js` | `src/fx/melee/spear-sweep.js` | 4886 | `0b7c40a67b89f3b8` | 1 | G5 |
| `src/fx/melee/spin-slash.js` | `src/fx/melee/spin-slash.js` | 7863 | `242a0ef74279a773` | 1 | G5 |
| `src/fx/melee/thrust.js` | `src/fx/melee/thrust.js` | 7059 | `ac2f2257fafb9dec` | 1 | G5 |
| `src/fx/melee/whip-crack.js` | `src/fx/melee/whip-crack.js` | 7550 | `fd602fe7287335d9` | 1 | G5 |

#### G6

Upstream effect ids covered by this batch (24): spatial-adapt (24) — `ice/freeze`, `impacts/hit-flash`, `lightning/charge-up`, `lightning/electrified`, `nature/leaf-storm`, `scifi/glitch`, `scifi/warp-in`, `scifi/warp-out`, `shadow/curse`, `status/bleeding`, `status/burning`, `status/charmed`, `status/confused`, `status/cursed`, `status/frozen`, `status/haste`, `status/petrified`, `status/poisoned`, `status/rage`, `status/sleep`, `status/slowed`, `ui/crit-number`, `ui/exclamation`, `ui/level-up`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/ice/freeze.js` | `src/fx/ice/freeze.js` | 22792 | `e59f8ae35e2d6542` | 1 | G6 |
| `src/fx/impacts/hit-flash.js` | `src/fx/impacts/hit-flash.js` | 4762 | `9a850b202c9d524e` | 1 | G6 |
| `src/fx/lightning/charge-up.js` | `src/fx/lightning/charge-up.js` | 9045 | `43fd8250bc825185` | 1 | G6 |
| `src/fx/lightning/electrified.js` | `src/fx/lightning/electrified.js` | 5471 | `79f5d868962691bf` | 1 | G6 |
| `src/fx/nature/leaf-storm.js` | `src/fx/nature/leaf-storm.js` | 4915 | `ba1d249655e24aed` | 1 | G6 |
| `src/fx/scifi/glitch.js` | `src/fx/scifi/glitch.js` | 6140 | `9f5dfc1a14d21ca6` | 1 | G6 |
| `src/fx/scifi/warp-in.js` | `src/fx/scifi/warp-in.js` | 14338 | `07dff6edb338a834` | 1 | G6 |
| `src/fx/scifi/warp-out.js` | `src/fx/scifi/warp-out.js` | 7969 | `0ec72849b73aa0f0` | 1 | G6 |
| `src/fx/shadow/curse.js` | `src/fx/shadow/curse.js` | 13734 | `35c3523ebd6d6746` | 1 | G6 |
| `src/fx/status/bleeding.js` | `src/fx/status/bleeding.js` | 6377 | `a92277ba1660dfde` | 1 | G6 |
| `src/fx/status/burning.js` | `src/fx/status/burning.js` | 7020 | `e31756d72bbf0e8c` | 1 | G6 |
| `src/fx/status/charmed.js` | `src/fx/status/charmed.js` | 4582 | `20457617ee285424` | 1 | G6 |
| `src/fx/status/confused.js` | `src/fx/status/confused.js` | 4892 | `dcf29056f03fdb13` | 1 | G6 |
| `src/fx/status/cursed.js` | `src/fx/status/cursed.js` | 6377 | `c79dc754c619338c` | 1 | G6 |
| `src/fx/status/frozen.js` | `src/fx/status/frozen.js` | 8321 | `29f1c4f49ee39d5c` | 1 | G6 |
| `src/fx/status/haste.js` | `src/fx/status/haste.js` | 5156 | `141fb1c06ebe581a` | 1 | G6 |
| `src/fx/status/petrified.js` | `src/fx/status/petrified.js` | 9408 | `d0d2d9f1e4f7156a` | 1 | G6 |
| `src/fx/status/poisoned.js` | `src/fx/status/poisoned.js` | 7461 | `790e97c314015fe4` | 1 | G6 |
| `src/fx/status/rage.js` | `src/fx/status/rage.js` | 8534 | `d18edded46bed19f` | 1 | G6 |
| `src/fx/status/sleep.js` | `src/fx/status/sleep.js` | 4758 | `64f223e0796099ae` | 1 | G6 |
| `src/fx/status/slowed.js` | `src/fx/status/slowed.js` | 5650 | `499eb6fffe3eaeeb` | 1 | G6 |
| `src/fx/ui/crit-number.js` | `src/fx/ui/crit-number.js` | 11666 | `ee40a40a93d80716` | 1 | G6 |
| `src/fx/ui/exclamation.js` | `src/fx/ui/exclamation.js` | 5531 | `39599d83caf3bdeb` | 1 | G6 |
| `src/fx/ui/level-up.js` | `src/fx/ui/level-up.js` | 18369 | `df7b4658a505a1e9` | 1 | G6 |

#### G7

Upstream effect ids covered by this batch (19): spatial-adapt (19) — `critters/bird`, `critters/butterfly`, `critters/eyeball`, `critters/flying-skull`, `critters/frog`, `critters/ghost`, `critters/slime`, `critters/snake`, `critters/wisp`, `pickups/chest-open`, `pickups/coin-spin`, `pickups/collect-burst`, `pickups/crystal-shard`, `pickups/gem-spin`, `pickups/heart-pickup`, `pickups/key-glint`, `pickups/potion`, `pickups/power-star`, `pickups/xp-orb`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/critters/bird.js` | `src/fx/critters/bird.js` | 5902 | `e958dcf7e5fc4a8a` | 1 | G7 |
| `src/fx/critters/butterfly.js` | `src/fx/critters/butterfly.js` | 5966 | `41b396b6d6fca5db` | 1 | G7 |
| `src/fx/critters/eyeball.js` | `src/fx/critters/eyeball.js` | 6959 | `85aab3cc7259963b` | 1 | G7 |
| `src/fx/critters/flying-skull.js` | `src/fx/critters/flying-skull.js` | 12104 | `f9723ebaf5c73e52` | 1 | G7 |
| `src/fx/critters/frog.js` | `src/fx/critters/frog.js` | 7895 | `57ce8f467990b6cd` | 1 | G7 |
| `src/fx/critters/ghost.js` | `src/fx/critters/ghost.js` | 5677 | `2db25342b4cefc4a` | 1 | G7 |
| `src/fx/critters/slime.js` | `src/fx/critters/slime.js` | 14135 | `355ade085030897a` | 1 | G7 |
| `src/fx/critters/snake.js` | `src/fx/critters/snake.js` | 4864 | `ccda0ff0ec6bf942` | 1 | G7 |
| `src/fx/critters/wisp.js` | `src/fx/critters/wisp.js` | 4310 | `ebda35dc59ca9b47` | 1 | G7 |
| `src/fx/pickups/chest-open.js` | `src/fx/pickups/chest-open.js` | 19791 | `2efcdb292ba64e18` | 1 | G7 |
| `src/fx/pickups/coin-spin.js` | `src/fx/pickups/coin-spin.js` | 2146 | `37a7426ff7ddf3cc` | 1 | G7 |
| `src/fx/pickups/collect-burst.js` | `src/fx/pickups/collect-burst.js` | 4255 | `14e767332f999978` | 1 | G7 |
| `src/fx/pickups/crystal-shard.js` | `src/fx/pickups/crystal-shard.js` | 7036 | `75c652d37f8af29a` | 1 | G7 |
| `src/fx/pickups/gem-spin.js` | `src/fx/pickups/gem-spin.js` | 2825 | `f96d7222340f8258` | 1 | G7 |
| `src/fx/pickups/heart-pickup.js` | `src/fx/pickups/heart-pickup.js` | 3200 | `d51cac54692e4000` | 1 | G7 |
| `src/fx/pickups/key-glint.js` | `src/fx/pickups/key-glint.js` | 4943 | `ee029526604e1daa` | 1 | G7 |
| `src/fx/pickups/potion.js` | `src/fx/pickups/potion.js` | 6334 | `cf2e1ddcc2acfa91` | 1 | G7 |
| `src/fx/pickups/power-star.js` | `src/fx/pickups/power-star.js` | 5911 | `59d074462262f4c9` | 1 | G7 |
| `src/fx/pickups/xp-orb.js` | `src/fx/pickups/xp-orb.js` | 3289 | `c6f29f420e5f5747` | 1 | G7 |

#### G8

Upstream effect ids covered by this batch (9): spatial-adapt (9) — `arcane/blink-in`, `arcane/blink-out`, `holy/resurrection`, `spawn/coin-drop`, `spawn/dissolve-burn`, `spawn/poof`, `spawn/respawn-beam`, `spawn/shatter-death`, `spawn/soul-rise`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/blink-in.js` | `src/fx/arcane/blink-in.js` | 6794 | `b5439fbdb31b26b4` | 1 | G8 |
| `src/fx/arcane/blink-out.js` | `src/fx/arcane/blink-out.js` | 6494 | `5554d07dd8e29d91` | 1 | G8 |
| `src/fx/holy/resurrection.js` | `src/fx/holy/resurrection.js` | 21996 | `815062b11a0c5b00` | 1 | G8 |
| `src/fx/spawn/coin-drop.js` | `src/fx/spawn/coin-drop.js` | 7367 | `98a937f3dce615a8` | 1 | G8 |
| `src/fx/spawn/dissolve-burn.js` | `src/fx/spawn/dissolve-burn.js` | 7288 | `2c3cd4ac6597327a` | 1 | G8 |
| `src/fx/spawn/poof.js` | `src/fx/spawn/poof.js` | 6963 | `2c67b046e2062be1` | 1 | G8 |
| `src/fx/spawn/respawn-beam.js` | `src/fx/spawn/respawn-beam.js` | 9271 | `19d0234011d9f783` | 1 | G8 |
| `src/fx/spawn/shatter-death.js` | `src/fx/spawn/shatter-death.js` | 14771 | `86267ef0f3a238b9` | 1 | G8 |
| `src/fx/spawn/soul-rise.js` | `src/fx/spawn/soul-rise.js` | 7420 | `303f8f4f8221ba92` | 1 | G8 |

#### G9

Upstream effect ids covered by this batch (8): spatial-adapt (8) — `lightning/storm-cloud`, `weather/blizzard`, `weather/cherry-blossoms`, `weather/falling-leaves`, `weather/fireflies`, `weather/fog`, `weather/snow`, `weather/storm`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/lightning/storm-cloud.js` | `src/fx/lightning/storm-cloud.js` | 9070 | `a8a45891f7b3ba88` | 1 | G9 |
| `src/fx/weather/blizzard.js` | `src/fx/weather/blizzard.js` | 5471 | `9c7cc6aef2febb4c` | 1 | G9 |
| `src/fx/weather/cherry-blossoms.js` | `src/fx/weather/cherry-blossoms.js` | 5654 | `ed3fe9b896fef71b` | 1 | G9 |
| `src/fx/weather/falling-leaves.js` | `src/fx/weather/falling-leaves.js` | 6755 | `72372bc6e42e89cf` | 1 | G9 |
| `src/fx/weather/fireflies.js` | `src/fx/weather/fireflies.js` | 5751 | `8e2e8d7edde08e83` | 1 | G9 |
| `src/fx/weather/fog.js` | `src/fx/weather/fog.js` | 4719 | `947b1fc98ec068e1` | 1 | G9 |
| `src/fx/weather/snow.js` | `src/fx/weather/snow.js` | 6142 | `b2ec9fc21e279318` | 1 | G9 |
| `src/fx/weather/storm.js` | `src/fx/weather/storm.js` | 18149 | `830efedfb8710f02` | 1 | G9 |

#### G10

Upstream effect ids covered by this batch (18): screen-compat (18) — `impacts/impact-frame`, `transitions/blinds`, `transitions/burn-away`, `transitions/crt-off`, `transitions/diamond-wipe`, `transitions/glitch-wipe`, `transitions/pixel-dissolve`, `transitions/shatter-wipe`, `transitions/slash-wipe`, `transitions/star-iris`, `ui/achievement`, `ui/coin-collect`, `ui/combo-counter`, `ui/confetti`, `ui/countdown`, `ui/health-bar-hit`, `ui/heart-lost`, `ui/quest-complete` (consumer: `matrix:keep-UID`, `work/oblique/scene/screen-compat/cases/transitions.mjs`, `work/oblique/scene/screen-compat/cases/ui.mjs`).

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/impacts/impact-frame.js` | `src/fx/impacts/impact-frame.js` | 3603 | `09c52a74082d6626` | — | G10 |
| `src/fx/transitions/blinds.js` | `src/fx/transitions/blinds.js` | 5484 | `8fe468a3a9766ed6` | — | G10 |
| `src/fx/transitions/burn-away.js` | `src/fx/transitions/burn-away.js` | 15759 | `9df5c637f8975d82` | — | G10 |
| `src/fx/transitions/crt-off.js` | `src/fx/transitions/crt-off.js` | 5074 | `da0c1fa24c71f577` | — | G10 |
| `src/fx/transitions/diamond-wipe.js` | `src/fx/transitions/diamond-wipe.js` | 4905 | `9f1a8eed6e410b53` | — | G10 |
| `src/fx/transitions/glitch-wipe.js` | `src/fx/transitions/glitch-wipe.js` | 6455 | `5060a2b6911c0274` | — | G10 |
| `src/fx/transitions/pixel-dissolve.js` | `src/fx/transitions/pixel-dissolve.js` | 5984 | `c94fa0707381f562` | — | G10 |
| `src/fx/transitions/shatter-wipe.js` | `src/fx/transitions/shatter-wipe.js` | 15248 | `da122838ec6e613c` | — | G10 |
| `src/fx/transitions/slash-wipe.js` | `src/fx/transitions/slash-wipe.js` | 11241 | `5fea77bb14a6e642` | — | G10 |
| `src/fx/transitions/star-iris.js` | `src/fx/transitions/star-iris.js` | 5667 | `aaac87ad41c304ba` | — | G10 |
| `src/fx/ui/achievement.js` | `src/fx/ui/achievement.js` | 6442 | `439e45fc7ca65a60` | — | G10 |
| `src/fx/ui/coin-collect.js` | `src/fx/ui/coin-collect.js` | 9740 | `1353216b9b2caa54` | — | G10 |
| `src/fx/ui/combo-counter.js` | `src/fx/ui/combo-counter.js` | 7012 | `c7219cfa737f0e2f` | — | G10 |
| `src/fx/ui/confetti.js` | `src/fx/ui/confetti.js` | 7906 | `7bd43bfa31ea7e46` | — | G10 |
| `src/fx/ui/countdown.js` | `src/fx/ui/countdown.js` | 9860 | `55808a615cfa314c` | — | G10 |
| `src/fx/ui/health-bar-hit.js` | `src/fx/ui/health-bar-hit.js` | 5356 | `518b98f7ec96d180` | — | G10 |
| `src/fx/ui/heart-lost.js` | `src/fx/ui/heart-lost.js` | 7475 | `05238a29c405e8fa` | — | G10 |
| `src/fx/ui/quest-complete.js` | `src/fx/ui/quest-complete.js` | 8740 | `92de84ad350431e7` | — | G10 |

#### GP1

Upstream effect ids covered by this batch (5): not-spatial index-only (5) — `shadow/eclipse`, `weather/aurora`, `weather/clouds`, `weather/god-rays`, `weather/shooting-stars` (consumer: `matrix:keep-UID`).

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/shadow/eclipse.js` | `src/fx/shadow/eclipse.js` | 4476 | `98a5e82fc3847f21` | — | GP1 |
| `src/fx/weather/aurora.js` | `src/fx/weather/aurora.js` | 8025 | `0ef659ed7f6103d1` | — | GP1 |
| `src/fx/weather/clouds.js` | `src/fx/weather/clouds.js` | 5370 | `c418c2f58555efb1` | — | GP1 |
| `src/fx/weather/god-rays.js` | `src/fx/weather/god-rays.js` | 5344 | `fc9782d584a0be0f` | — | GP1 |
| `src/fx/weather/shooting-stars.js` | `src/fx/weather/shooting-stars.js` | 6319 | `283e2d5dc46b9e67` | — | GP1 |

#### GP2

Upstream effect ids covered by this batch (2): needs-new-capability (2) — `critters/fish-school`, `critters/jellyfish`.

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/critters/fish-school.js` | `src/fx/critters/fish-school.js` | 5983 | `c9ea13a16d4801cf` | 1 | GP2 |
| `src/fx/critters/jellyfish.js` | `src/fx/critters/jellyfish.js` | 10758 | `3c0b982905bc4484` | 1 | GP2 |

### Licence and notice

Upstream MIT licence and notice files, copied verbatim for attribution and not imported by any sample:

| file | upstream path | blob bytes | SHA-256 (16) |
|---|---|---:|---|
| `LICENSE` | `LICENSE` | 1093 | `0a77565a50c34628` |
| `NOTICE.md` | `NOTICE.md` | 620 | `d12932473f98b1a3` |

Every one of the 266 upstream blobs above compares byte-for-byte `Buffer.compare === 0` against the
pinned upstream commit after CRLF→LF normalisation; the 1 local shim is compared against its documented content.

### Local shim (`src/core/index.js`)

`src/core/index.js` is **not** an upstream file — it is a small local shim (`export * from
"../../../../../../../runtime/core/index.js"`) that maps upstream's `../../core/index.js` import to the
repository runtime core. `runtime/core` is the repo's copy of the same upstream core (`docs/08-html-runtime.md`
§3.1/§3.3); it is byte-identical to upstream **except the documented 3-line `Painter.line(NaN)` finite-number
guard** (`patches/painter.js`, docs/08 §3.1), which the sandbox carries too. The vendored *effect* files above
are byte-identical to upstream, so the reference players run the exact upstream effect code on the same core
plus that one documented guard. `--check` verifies the shim's LF-normalised bytes against the documented
content compiled into `tools/sync-vendor-provenance.mjs` and requires it to be reachable through the effect
files' `../../core/index.js` imports.

## Attribution notes carried by upstream

The vendored files keep their own upstream file headers. In particular:

- `src/fx/holy/_lib.js` adapts Sprite Fusion's open-source heal
  (<https://www.spritefusion.com/pixel-art-vfx/heal>), MIT, Copyright (c) 2026 Hugo Duprez.
- `src/fx/arcane/spell-charge.js` adapts Sprite Fusion's energy charge
  (<https://www.spritefusion.com/pixel-art-vfx/energy>), MIT, Copyright (c) 2026 Hugo Duprez.
- `src/fx/explosions/small-explosion.js` adapts Sprite Fusion's explosion
  (<https://www.spritefusion.com/pixel-art-vfx/explosion>), MIT, Copyright (c) 2026 Hugo Duprez.
- The upstream `NOTICE.md` (copied here) records Hugo Duprez (`src/core/sim.js`) and Hollow Crown
  (`src/core/act.js`); both files are reached through the runtime core shim, whose attribution lives in
  `runtime/README.md` and the repository root `NOTICE.md`.

## Checkout-byte hashes (every file in this tree)

The blob tables above are the machine-independent record (what a Linux checkout of this repository stores).
For completeness this table lists **every file in this directory except this document itself**, with the full
SHA-256 and size of its on-disk bytes on the checkout that generated this file (`core.autocrlf=true`: upstream
files are checked out with CRLF, hence `bytes` here is larger than `blob bytes` above; on an LF checkout these
numbers differ — regenerate with `--write` on the checkout you are recording). `upstream blob` is the full
SHA-256 of the corresponding pinned upstream git blob, so each row can be checked against
`git -C references/pixelfx cat-file blob 5294518ce7c72e48b6100a744596e0acf57f2826:<path>`; the local shim carries `n/a`.

| file | batch | bytes | SHA-256 (checkout bytes) | upstream blob SHA-256 |
|---|---|---:|---|---|
| `LICENSE` | — | 1115 | `553c30b19cb6dc6f717885e3f1c96ce905085399f82645a2ab14a7671a3eb48f` | `0a77565a50c3462831244452f129c38d2adc4fd07897cbeba8adc943f958604e` |
| `NOTICE.md` | — | 631 | `2f55a853d19896ca41af3d35a47324ec51c1a07a23d90266b0691f2564d89716` | `d12932473f98b1a3f0b5820ae23d568b52e39294ba7c2d60c0649a93a808af3b` |
| `src/core/index.js` | — | 769 | `d45dfeb9a548424362371b7612b97007abf8139a80c6b49c80b43a39244d4abc` | n/a (local file) |
| `src/fx/arcane/_lib.js` | round-1 | 8768 | `bbfb38a6e83bcf5afba76609931e4a8f97a749062e5fe7cc47b4886b85167fba` | `08615fc869f6b6a171f630fdccc42696cb14639ec7ccb93bc350130549bcf37a` |
| `src/fx/arcane/arcane-beam.js` | batch-1 | 6111 | `a1e8a9f8d32691b14e1d7861b1c441c916192eb8e715c47dbcd6941a3fbfd4eb` | `ddddbe158c663cf19abea746ac875299b720bfc0c1139e1808bd382e6291acb1` |
| `src/fx/arcane/arcane-missiles.js` | G4 | 8322 | `44bd7deeb84379870ebcaa12ab1056a4e7f20a1ed1092c47e5fa6e175565461d` | `44bd7deeb84379870ebcaa12ab1056a4e7f20a1ed1092c47e5fa6e175565461d` |
| `src/fx/arcane/arcane-orb.js` | G3 | 5952 | `22e7651d13482d9558b3ade048f86322ae0c116cf88f2834d7dd373499ebde9f` | `22e7651d13482d9558b3ade048f86322ae0c116cf88f2834d7dd373499ebde9f` |
| `src/fx/arcane/blink-in.js` | G8 | 6931 | `46665bf016401e4fb9fd7227b0845f658b8891d8d472d51b731b4e35a554b90d` | `b5439fbdb31b26b45038164f4f5d129445eaa5b8aa4ec111c28bfbd0c325661e` |
| `src/fx/arcane/blink-out.js` | G8 | 6627 | `098131d94fc6de6beceb8834d0295b6e37fccd2f43c3822dca0ab5d2516f171b` | `5554d07dd8e29d912f9bf3a8440d36369f3d6843f73ec59dfd33e4ac3b0c3186` |
| `src/fx/arcane/magic-circle-cast.js` | G2 | 15464 | `9c8ce8fbd062353179d66b289e382a2a84ab4db46948d1e0609582f421112153` | `bbb2c41a4137040aac88c4b76d1ba7af6306c240656f26a85cfb63b6a1364dc3` |
| `src/fx/arcane/mana-burst.js` | G2 | 6701 | `f0f006342184d792fb25dd73093ae790ca028cc1c10480250a5786d1aba656ae` | `5e13cd03df803020cdae40c62b9113548d41ca1a1c268c6221616413840b06ee` |
| `src/fx/arcane/portal.js` | G3 | 8931 | `e623a552ef6441bce613beecb7aa1f1c3417c6d4875ee91927144aaf632962af` | `e623a552ef6441bce613beecb7aa1f1c3417c6d4875ee91927144aaf632962af` |
| `src/fx/arcane/rune-circle.js` | G3 | 5245 | `30ba86abbcc1e2bb2a35b94acb0e4f2830a1fe0b22b663ec9961a1e8bfceb062` | `30ba86abbcc1e2bb2a35b94acb0e4f2830a1fe0b22b663ec9961a1e8bfceb062` |
| `src/fx/arcane/spell-charge.js` | round-1 | 7170 | `d77e5822c48b5d98fc092885385d8e1bfd2bf43a285efddbd4faed0c158f5af3` | `cc424b77b0b989a8dfc7fae793848c2be0966bde0248a14699ad2733d1e4bec0` |
| `src/fx/arcane/star-fall.js` | G2 | 5517 | `4a18b076a232db761e38441866d969d2db131a7b3fafbfe9c679a9ff51e51bba` | `424c0a90e86df6a0645f476b8f0bf56ea8a9f775959b3067b2420ed51b9b5613` |
| `src/fx/arcane/time-stop.js` | G3 | 10350 | `9321448d81549eb55fbb7bcd1a597fc718bbd32e67f25d1b040d3a48b886bc8b` | `9321448d81549eb55fbb7bcd1a597fc718bbd32e67f25d1b040d3a48b886bc8b` |
| `src/fx/critters/_lib.js` | batch-1 | 16543 | `14762cedad51a3cd93b96c775724ebb241bad077b8e59526e96585e24f5690f1` | `168a5d6d7a9c68a6b5eacec49226e81516b51da145229b0a6d03422cee090dd7` |
| `src/fx/critters/bat.js` | batch-1 | 5226 | `334aabc214716acce1a25aaeb5d81d6ccab9f321d5fba83a31cdd1bc9b4a1ccb` | `943d6dd606d0f512d950f71a2772a2171794275856825c345f9b63d1910e04dd` |
| `src/fx/critters/bird.js` | G7 | 6027 | `80b0fcc07b881436afbb05f9cec5fe4c4578f40d7fc769efec7b7fefd7ebda5a` | `e958dcf7e5fc4a8ae25cde84c94ed4ec2494e465ac64e46c4ed892e45f024834` |
| `src/fx/critters/butterfly.js` | G7 | 6105 | `59e11ccde43a19885cefb66a3630ed7b8b19dc6e56d26dfa58a9da7e607a6168` | `41b396b6d6fca5dbca1f77fff6c2bd6748e29206e1e773d54b26369d0dabd2cf` |
| `src/fx/critters/eyeball.js` | G7 | 7106 | `3d35f13dd48e5439daff311c7997e9058215fb754fea7785f67de9e36c6283a7` | `85aab3cc7259963b5655efe1e61e88040c97025a58dda4552045532be25f1c5f` |
| `src/fx/critters/fish-school.js` | GP2 | 6097 | `6cdbe4dfef557391c36711605e72cad7386e16a1dc01efa5a7c0e26773a6e447` | `c9ea13a16d4801cf94b8599b96241e3c3df6a4786f87ff4ac872c9e522358afa` |
| `src/fx/critters/flying-skull.js` | G7 | 12326 | `35dd62c3f6c91c3b9c375266ba8806649ac149de9b1f5006040845359dcddf35` | `f9723ebaf5c73e5287fdcafc46d0cbfcc04d9bddda044962bdea3340c3183966` |
| `src/fx/critters/frog.js` | G7 | 8063 | `1dd79637b2314dce472bb899fc8c9619b76a8877ec0f2bf753b87df6468417f5` | `57ce8f467990b6cd78c7b2588b2ee3699eccb2af1287b9a2b846999c4755c965` |
| `src/fx/critters/ghost.js` | G7 | 5803 | `271fc52c55170c6aedf689e9bc8e68ffccce9e4a0e5f084b3f49d15d51c89f47` | `2db25342b4cefc4a0118ca35209892aa005554f1d3d212e4dd4429964463e614` |
| `src/fx/critters/jellyfish.js` | GP2 | 10984 | `f3b139aaf1ae5e24e732dc0c57689626986ae92c2d0fc7f588a5d798fd897855` | `3c0b982905bc44849ec75387cea37cea8c272e2327d31d06646b391b2b101d14` |
| `src/fx/critters/slime.js` | G7 | 14410 | `08f4a86680b42648d0e8934a8833069b97ee079ccf4c8b5871599a4d8eea63c8` | `355ade085030897ac55589cc76a4065951d139a6a9142276f637a6c27225b748` |
| `src/fx/critters/snake.js` | G7 | 4974 | `1c742868334e707340744b1152319263fcbcb8ebf5250764d6a63a391b22992e` | `ccda0ff0ec6bf942c7ed0a3bc4acfdf37f09a3a00cf30de01b5c8abcf530700a` |
| `src/fx/critters/wisp.js` | G7 | 4389 | `5aaef9cf29ba0bd5f9c00ec345e3b6d8318bc36afb8329a1fe3642aa1dbafbc9` | `ebda35dc59ca9b47ff5149186ad0721258cb645c9d6d8ce48ba09dde213b2fd6` |
| `src/fx/explosions/_lib.js` | batch-1 | 23678 | `c02ac27ef6168e12ffdd0a5db7b35aa25943d396de48f037365dc59edd98fb3d` | `3571c77ac617a36b6dd1c4c3b6f4c157dc317ca0033139fe460a737b004d936c` |
| `src/fx/explosions/barrel-explosion.js` | G2 | 12467 | `c236b304e8333de82b770d839ffcc0925c78f95f7a25dc6c185f7d848d4a7da3` | `6c0a96a36bc57df38f9c19cdf9e874bfd682fb7cefe67fa6520a40f4e5264807` |
| `src/fx/explosions/big-explosion.js` | batch-1 | 12656 | `f261f04f404ed7998e5e7848e2e01529363170ff1d502de143df737b7d2dd15c` | `3f0eea9e36abfd9d8c1b15430fc13412c4b18abb55545f5f589e882ad50b4b0a` |
| `src/fx/explosions/cartoon-pow.js` | G2 | 5941 | `d6e392911a8a868a3ccbc405cc171d2d39fbe1b96ed3062dc39cea61e269cf3c` | `0305c6a848c790c2362f1ef0dcad13f08c9dbd08bf9f0f22287981ce35e5be48` |
| `src/fx/explosions/dirt-explosion.js` | G2 | 6114 | `612405f3aed7876c3698775d8e99d1716e53ca8b221ec13ff04c8af4ab275ae8` | `69ee4892a7eeb6ec436c045c296a25ad4f92ea5ca19f66ac711a7322199fb35d` |
| `src/fx/explosions/firework-burst.js` | G2 | 7386 | `7624e87076fdbc82ec3c70ce20d2029defb135702854f87fba0acad3541ecbc5` | `3d532f7a54ae16aceb476fff57033e423ae5e12c32625e0a6d8b6e4d935783aa` |
| `src/fx/explosions/firework-rocket.js` | G2 | 7772 | `198dd9ca269c1922704557d707484fe46c7c706151a07576034134c653ff8a60` | `ba70fde4a72f308307427bf73abab775408559f292ded337973a08f00abfa8a3` |
| `src/fx/explosions/grenade.js` | G2 | 9976 | `60948737e45a9422aa5131b8e6bcafad11e768e12508ed30598a795b1bf6d54d` | `5b22fb2bea44b7dcbe8d9796a5d9d42176e1bebba6b2c5f2f3101df6de1b8e39` |
| `src/fx/explosions/implosion.js` | G2 | 5956 | `9ef213c4258547c6c1fea9c8a6a72eeee792c7c1e2af73f65aac3ae06d09b693` | `131f8898e7238d0b5d7dde08cb0b856d1cbe787ad1d36b058993e96086b2be79` |
| `src/fx/explosions/nuke.js` | G2 | 10880 | `e5730dfb916144845a59e4b6d417811858886d84c84edc2e307a00ac71e59dfe` | `f8cbb8803d5938471af29b493f31e1c5a233a25249ec34313c06ddc9e0781560` |
| `src/fx/explosions/plasma-explosion.js` | G2 | 6374 | `008c7b85e0b141f7c194d139db7f8cb7fa652a24dec6619ac2e271a6ec0c952c` | `28856fa225a4259423721458785ab5305785ae283da6d94f78cc6b2eae3dd771` |
| `src/fx/explosions/small-explosion.js` | round-1 | 8883 | `c180df55752bfe549811590577babcc20461352f16ede7f1331030ad0e1433f6` | `86b8b0bc9ab758233f06cad3686f0d6037ed674d3637381b1fbebf6cbcd63d54` |
| `src/fx/explosions/smoke-bomb.js` | G2 | 9805 | `0250fac3fcaffd39d74a126d68e500a7370615012b9c18fe4281524ddeedf264` | `7e252d16a14434c82ae7dd4b6173bd51b8998993f8dce22ba70dc72712f80d78` |
| `src/fx/fire/_lib.js` | round-1 | 17576 | `66feb3c5fdd5437ae02face106d6d7e73e377dfd17360532c9fedb7280181c09` | `ffa1d5e92b65c7bbac94baa63a0f1dff9feb249c084552ed149876bcf42191da` |
| `src/fx/fire/brazier.js` | G3 | 5498 | `8f2fc814817b27506f72bbd714edbf08297e409e9253fcb08e886b6e3c0878b4` | `8f2fc814817b27506f72bbd714edbf08297e409e9253fcb08e886b6e3c0878b4` |
| `src/fx/fire/campfire.js` | batch-1 | 10427 | `53b8db45371cab69ead284738b17ac7b5e6fed05681796458fe7c75768033e0b` | `9e406f69bac94a7a81ebe37fb09860b909807b05be0d2fa562b65afcb213103b` |
| `src/fx/fire/candle.js` | G3 | 5847 | `267fb6c01137a7040381a9ed2c6bed29cbe2eef283a51f9ac0ede473c21b8253` | `267fb6c01137a7040381a9ed2c6bed29cbe2eef283a51f9ac0ede473c21b8253` |
| `src/fx/fire/fire-breath.js` | G4 | 6222 | `6ba420159eb18431c2cdbb4d45ddad7d153ea03e33d2fb3254481df725bf975d` | `6ba420159eb18431c2cdbb4d45ddad7d153ea03e33d2fb3254481df725bf975d` |
| `src/fx/fire/fire-ring.js` | G2 | 8650 | `152e38c3a2d8485a4c37aca2ded3f8e13eecc2da5877ab0b029753d978e01fce` | `6c61ba5dfef87b36c4bb3c8e3b3a10f2d8e40c10f093b0077d623f1bbccca832` |
| `src/fx/fire/fire-tornado.js` | G3 | 6175 | `679f2a0231fffa35a2b479aa8e1dc9b8bfde14ebb000b0a5e56abbe9549c3aa9` | `679f2a0231fffa35a2b479aa8e1dc9b8bfde14ebb000b0a5e56abbe9549c3aa9` |
| `src/fx/fire/fireball.js` | round-1 | 6178 | `e2cb969ab03dc20f79e20b4344164b650ac475b93739e773b025caa7cc56535a` | `22b286d2632742216940e775a931a91d3bbe3ef914bc150b70b041dbe5e02bb4` |
| `src/fx/fire/flame-pillar.js` | G3 | 11582 | `348910dcff7d5f69287912dd0b5a130cb31f03553884d50fc4eb07abc1aff659` | `348910dcff7d5f69287912dd0b5a130cb31f03553884d50fc4eb07abc1aff659` |
| `src/fx/fire/flamethrower.js` | G4 | 7189 | `5d42831d42f502847958136b2cdb669be64aa1dc3ca73c010d0f669131f2713e` | `5d42831d42f502847958136b2cdb669be64aa1dc3ca73c010d0f669131f2713e` |
| `src/fx/fire/meteor.js` | G4 | 11280 | `f41fb6b0f67e883c2d0b05f42381b1158ad72307e3ac5b9c51ebb8d0578c48d8` | `f41fb6b0f67e883c2d0b05f42381b1158ad72307e3ac5b9c51ebb8d0578c48d8` |
| `src/fx/fire/spirit-flame.js` | G3 | 5240 | `fdf670cb1baeb7dac158fb3bcbb7743159ffb3413d549ed3a5c71117538c22a2` | `fdf670cb1baeb7dac158fb3bcbb7743159ffb3413d549ed3a5c71117538c22a2` |
| `src/fx/fire/torch.js` | G3 | 3661 | `68050786ef0cbb9d188b70766bb1b28e514b1fdb3f835b70ffaf06361dec1caa` | `68050786ef0cbb9d188b70766bb1b28e514b1fdb3f835b70ffaf06361dec1caa` |
| `src/fx/holy/_lib.js` | round-1 | 9171 | `05fb67fb1949a9bf893755f243640ee80c595f6bf06aca0bab324bd3ba024b95` | `6768e3763ff7c5d5294308cb92137319a979ff365881dc3b101f3f2a01e6ec27` |
| `src/fx/holy/blessing.js` | G5 | 5077 | `93c8ffe12d7def0fd8d427128a598b912d85c0ee61442a2f03c860809b287018` | `93c8ffe12d7def0fd8d427128a598b912d85c0ee61442a2f03c860809b287018` |
| `src/fx/holy/divine-shield.js` | batch-1 | 6729 | `2852deec2089497bb8875d5a8c3dce37899fc5e19dabe68e34d1663f7358b2cb` | `cacb8e765140eb39dcbbfc1d64771037d78dee60b6c4a7053e5cb6f6360ae0c5` |
| `src/fx/holy/feather-burst.js` | G5 | 4205 | `01919dee6a522cfcc1d42216370ca57ea36e12e24ea3ec04ae3079f2f9b3efe8` | `01919dee6a522cfcc1d42216370ca57ea36e12e24ea3ec04ae3079f2f9b3efe8` |
| `src/fx/holy/halo.js` | G5 | 3553 | `e5e7b95ed0270b4c3c0d20e7b968f0e61636f10bfec061c6bf359556076346fc` | `e5e7b95ed0270b4c3c0d20e7b968f0e61636f10bfec061c6bf359556076346fc` |
| `src/fx/holy/heal-aoe.js` | round-1 | 8227 | `8db52919a670e15232fa933460d436d4812dd688e128876e433f782f202ba619` | `f9e9d5523abdff4a003d6661a2bcbca7432897018592b5c86a3c72efea8d6c3a` |
| `src/fx/holy/heal.js` | G5 | 8798 | `534929f686943027954b5501e42e42b689db50483370a4a927e53e50c48a6bbc` | `534929f686943027954b5501e42e42b689db50483370a4a927e53e50c48a6bbc` |
| `src/fx/holy/holy-pillar.js` | G3 | 10792 | `d65de3c0a32bf6c0816a5729248efcbb128290d6ce980ed8130eea8016d137e3` | `d65de3c0a32bf6c0816a5729248efcbb128290d6ce980ed8130eea8016d137e3` |
| `src/fx/holy/resurrection.js` | G8 | 22406 | `48246f34ec722177f96b46a6edc128f61f8beb012f675c6df363bd4b748c8c76` | `815062b11a0c5b00505ef71956088ad7436fdb6ba72781e0175027cf653349ca` |
| `src/fx/holy/smite.js` | G2 | 10180 | `f0bc421a514f3ba53415b8492dc5aec5649e55134f835bc2c5f1156d2ffdfad9` | `f0958ff226cb9114de31722b917c50867f715b9029f210c251186565895ea69b` |
| `src/fx/holy/sunburst.js` | G3 | 3497 | `64c28225db3b858adc4cd2691ad659b2d1437e88843e8d4012fea17ff2f90b30` | `64c28225db3b858adc4cd2691ad659b2d1437e88843e8d4012fea17ff2f90b30` |
| `src/fx/ice/_lib.js` | batch-1 | 16842 | `b1a3acfe7061f14bee85365ef6415c0aa435e4d2957e78693b21543b5f6dbdc9` | `a81ae57b7f90a1e8266cf2f7f6f11dd4551a088220ddeac03d4539dfb40e5782` |
| `src/fx/ice/blizzard-vortex.js` | G2 | 7102 | `369a64077b22ab11a2e85b392812aa440ec13e1892ca7e4374d3403427114f12` | `0a41523a83f39d038397c7841ec25d3305a7a610b9e454d6dfa313f4b6c26c5d` |
| `src/fx/ice/freeze.js` | G6 | 23201 | `56a62ebcc968381b537cde88d26faf022033cc68c171f69ce1adbde0cf848f7e` | `e59f8ae35e2d6542d4e0dfedad8cc41ca53c72d0a69d1e1bc44d4b5f25f37075` |
| `src/fx/ice/frost-breath.js` | G3 | 6119 | `3d9ef4563c1c8619c9d58231e7b81e25df6ab7e9d74fb926ab57fa6e786fd6cf` | `3d9ef4563c1c8619c9d58231e7b81e25df6ab7e9d74fb926ab57fa6e786fd6cf` |
| `src/fx/ice/frost-nova.js` | G2 | 11421 | `6a3d7a4e08b7e2329b70332b22fc4b31c2e8a01cfe6dc437ca1086dd62730394` | `8aec281488236f64c727c466ac1109deef53fb0db6067b749fbb21669b3747f8` |
| `src/fx/ice/ice-crystal.js` | G3 | 6525 | `8872044281a9ed3134dddbe6b3c5ed56294126789b8d8cfe0505027e6b2d0e3b` | `8872044281a9ed3134dddbe6b3c5ed56294126789b8d8cfe0505027e6b2d0e3b` |
| `src/fx/ice/ice-lance.js` | G4 | 5427 | `4d5168e7ce7a5fc1f37e150c6d8227258962833d47e7b42dcc3da792f2e063a4` | `4d5168e7ce7a5fc1f37e150c6d8227258962833d47e7b42dcc3da792f2e063a4` |
| `src/fx/ice/ice-shatter.js` | G2 | 13236 | `6a3a856f3791191cc0dfb208380717da79ac961ee20009d35042ffcf35061b41` | `3019c63190db31416371ee1ba51d3611996d4f2312536d37bc376d4b51b0b12e` |
| `src/fx/ice/ice-spikes.js` | batch-1 | 13606 | `0545bb9d8b92c891ae5b848e37b710653b1f59564005f327dec7d20b59428bfb` | `7bb75052f982b28f2f93c87b0473f2075a49f3c18314ee22f798eafbc7812912` |
| `src/fx/ice/icicle-fall.js` | G3 | 12419 | `948d0632ac7e712c94355dc73cee8f18d9f23e5a9b57b645712631927d5cb359` | `948d0632ac7e712c94355dc73cee8f18d9f23e5a9b57b645712631927d5cb359` |
| `src/fx/ice/snowflake-burst.js` | G2 | 6664 | `df1ccfeebf21846460c6b805b94ca63e775ee0340866fd3fa5ab45354866fe7b` | `7a7820355463f86b0d77e9a60fa52006fb75e994de4d8b0d647c542ce653216c` |
| `src/fx/impacts/_lib.js` | batch-1 | 10507 | `43950b54c0c6de11254084366bef58940b673e7558359f7714207b6b6ec50872` | `0f47f85f805295eac267f159e27ce88a8766bbcd4e3b31c75359c97471861d9f` |
| `src/fx/impacts/blunt-hit.js` | G5 | 6484 | `7fb2f0ce2990d4ade7f05b3473f03c56673e292f19e0c7c115670e8982a1556c` | `7fb2f0ce2990d4ade7f05b3473f03c56673e292f19e0c7c115670e8982a1556c` |
| `src/fx/impacts/bullet-impact.js` | G5 | 5087 | `aba76cf2a5a1e75b96e55ed1738d684fa9f6e74f428facf5a69613d404716072` | `aba76cf2a5a1e75b96e55ed1738d684fa9f6e74f428facf5a69613d404716072` |
| `src/fx/impacts/crit-hit.js` | G4 | 5684 | `c6af9303f0e463051696796a5886236d91182594e1d4fadee2067b9cf82ba857` | `c6af9303f0e463051696796a5886236d91182594e1d4fadee2067b9cf82ba857` |
| `src/fx/impacts/ground-slam.js` | G2 | 9670 | `0425502ca5d812672520ac7f1d283d8b6219164be1fd1d2c2078d09c2b356da9` | `5e62e89d63ae68929b4e3ba5b1cf9e210866a5e0180107f9bc32b0cd9e344cc3` |
| `src/fx/impacts/heavy-landing.js` | batch-1 | 6151 | `0999220f34a4c58fff25a3495b23747eff93a1f7e1ff1f5e226684fefab64ecf` | `317027b70876cdbc974d74c982935e698327215fdd98335ec5c98cf984aed6a7` |
| `src/fx/impacts/hit-flash.js` | G6 | 4865 | `cdae895dd7e934a66feac571b2ee98f4633da235b6c8fe1107f093fdc32d8874` | `9a850b202c9d524edd2fe0c4f0a5945f99b8e5870a5a941cdcfe5b0b1335684b` |
| `src/fx/impacts/hit-spark.js` | G4 | 4254 | `b0f2d0e5337ab2fff3a6a8995e6404fed72512bdcd1bc92838a60bf879bc732a` | `b0f2d0e5337ab2fff3a6a8995e6404fed72512bdcd1bc92838a60bf879bc732a` |
| `src/fx/impacts/impact-frame.js` | G10 | 3679 | `501fdd9329a877c310d72c1b063d5df39ba3565deebd87397ce348347ad89475` | `09c52a74082d6626f04eee0e32bc7ff3df3e56bee6b44f50f9910d5e892d0a0b` |
| `src/fx/impacts/parry.js` | G5 | 4266 | `ba31c0c5ee19e032ee3de7f1db57846200683529db52d383623ddc4b240941ca` | `ba31c0c5ee19e032ee3de7f1db57846200683529db52d383623ddc4b240941ca` |
| `src/fx/impacts/ricochet.js` | G5 | 5403 | `776de66636999f2bc0d847b72f25927012eb711f73ce639cb320c7b4991eb22d` | `776de66636999f2bc0d847b72f25927012eb711f73ce639cb320c7b4991eb22d` |
| `src/fx/impacts/shield-block.js` | G5 | 6319 | `04c5f971c93483e208655529a66e7fbbe39bd0f9c2d8a49947e8d49fda0a0df8` | `04c5f971c93483e208655529a66e7fbbe39bd0f9c2d8a49947e8d49fda0a0df8` |
| `src/fx/lightning/_lib.js` | batch-1 | 10627 | `cedf88a1d8b8970feb310c3bba9af631fa2237fe3fcc118899a99a6cce710e42` | `6fa0eba00e706590865c0cadbcb0c79b07ae934f0f40dbf72426e45b51ccf487` |
| `src/fx/lightning/ball-lightning.js` | G3 | 4393 | `559d1766a4833ceceae6110087855315d90d35ecf1cd11836cb0f0e70ae8dc17` | `559d1766a4833ceceae6110087855315d90d35ecf1cd11836cb0f0e70ae8dc17` |
| `src/fx/lightning/chain-lightning.js` | batch-1 | 9897 | `2e5cd0818e7b7deb6592839fef34996643951b2f1f8ec5cb5dc7aa6d22292eab` | `da2b9b377af6339ac2020dee990f4fb8e1b128ac6af05456bea85655bd6c4879` |
| `src/fx/lightning/charge-up.js` | G6 | 9220 | `d462162a316ed364811f868e889bdcfc1c9921af4f7316bcf7d08d9d286310f6` | `43fd8250bc825185716595bf3be424f56e9db7b3a2fb1a5b0704e5cb782f1aff` |
| `src/fx/lightning/electrified.js` | G6 | 5587 | `760c4981e839e7be083500e2095ba8187eddd767b1100141c1a06789e80c82ce` | `79f5d868962691bff3de1a4ac677a8e73e249e587b603fa51ec3c7fec4ce2781` |
| `src/fx/lightning/lightning-strike.js` | G2 | 14428 | `a40ec64f956e6153695f55dfef46773e59797dda812b90e0ba316a0e137a0642` | `bbb6485615807a740df19f5196a81c033f938fc7081deefeb750d941790fddec` |
| `src/fx/lightning/plasma-ball.js` | G3 | 6030 | `f2f0a3f5f3964cf9a6c867b5d2359ab4f3ccacbe35a0523ffc76a312eb5a882c` | `f2f0a3f5f3964cf9a6c867b5d2359ab4f3ccacbe35a0523ffc76a312eb5a882c` |
| `src/fx/lightning/spark-arc.js` | G3 | 5836 | `5e904fe8138dc30cfbd20ed69c5d759443bb2108c91d87fd84ad16f544ea844b` | `5e904fe8138dc30cfbd20ed69c5d759443bb2108c91d87fd84ad16f544ea844b` |
| `src/fx/lightning/storm-cloud.js` | G9 | 9222 | `c3be41247f7154f1ef0b6162a0b38e7f71fe5aa9084db93aa39dc92ad62d5693` | `a8a45891f7b3ba8830012662fe2c6d7a062f4e6d9626ac8667faec52777d9f63` |
| `src/fx/lightning/tesla-coil.js` | G3 | 10977 | `e75d420615852a7de210e41eb18bb3570c549efceb6be8772c67b7caaefff2c4` | `e75d420615852a7de210e41eb18bb3570c549efceb6be8772c67b7caaefff2c4` |
| `src/fx/lightning/thunderclap.js` | G2 | 8132 | `a63b083433a4e1f522a26bf09f766868ee31ced5a49c61f898c62f1413b3fa9e` | `4127605c987643e214a7a01995b6f929b72e42327d5b1f6d652b164e2449220d` |
| `src/fx/lightning/zap-hit.js` | G2 | 6641 | `00688e811cb3339e097e8f33e16da28acc02220bd4e6f9eef533976af2a0b673` | `ad93c93f57babccc82ac1a20c7027b1f950e417b5e5a6969b35445ed23fff83a` |
| `src/fx/melee/_lib.js` | batch-1 | 11293 | `3f5a372c21ac442e1c3213893d9cc2b7ecc5bc751218192765b3526ef38d33f5` | `e81ce122e878fec4d510ae17e8849fa5b8e0c70aa96caa6350157bf0d87f31f9` |
| `src/fx/melee/claw-swipe.js` | G5 | 5754 | `d24c6611f475e87e93da6538cb839d6e153a2566cf136ea48558c676c16c02ba` | `d24c6611f475e87e93da6538cb839d6e153a2566cf136ea48558c676c16c02ba` |
| `src/fx/melee/dagger-flurry.js` | G5 | 6353 | `d58ec0ed5233072950077fd09a883b4f6df83680fdccf6ccce0bcc225c854190` | `d58ec0ed5233072950077fd09a883b4f6df83680fdccf6ccce0bcc225c854190` |
| `src/fx/melee/double-slash.js` | batch-1 | 5835 | `71e385c45454bd9f1e1111403d0f723c61c1269c85144b633e0d9bf92523a0d6` | `22d5e8ac55c58cc65fb95c76ce561d964c01fe498351e3d866d9085b1b4dcf99` |
| `src/fx/melee/hammer-smash.js` | G5 | 12756 | `05172666b181af90a50356307977341fb8314d7c89f01d8b773c9953d37384cd` | `05172666b181af90a50356307977341fb8314d7c89f01d8b773c9953d37384cd` |
| `src/fx/melee/heavy-cleave.js` | batch-1 | 12123 | `fd3710f300de13e8facec10c511b86cf48b14f7ad05986eb4d81d68513085f25` | `86b8cba64882f09e6ce6a993d0b470e2588015d066a13bb72743557dc3919b27` |
| `src/fx/melee/scythe-reap.js` | G5 | 7139 | `3ffe8d576b6f42f246d2c83631bbfa83ed76113e17ad7ba261b6b91c93c71ce9` | `3ffe8d576b6f42f246d2c83631bbfa83ed76113e17ad7ba261b6b91c93c71ce9` |
| `src/fx/melee/spear-sweep.js` | G5 | 4886 | `0b7c40a67b89f3b880d2341e327ba9e978dbb7d1c74670901d201667f1e4d075` | `0b7c40a67b89f3b880d2341e327ba9e978dbb7d1c74670901d201667f1e4d075` |
| `src/fx/melee/spin-slash.js` | G5 | 7863 | `242a0ef74279a7735339afe0452fe08aa2ac7d8c94c54d0144b94b5bc87c58d6` | `242a0ef74279a7735339afe0452fe08aa2ac7d8c94c54d0144b94b5bc87c58d6` |
| `src/fx/melee/sword-slash.js` | batch-1 | 6725 | `8a5b90c9003e611e1af531897d870bd3cb412277ba0c924a659c98579af4de42` | `3abcde4466df41bddd1da0c9c9824aa2450185de39c61c3b7d156272dcc9327a` |
| `src/fx/melee/thrust.js` | G5 | 7059 | `ac2f2257fafb9dec3bdcb8e75020db952e14810c700eea6b232be7b348eb261d` | `ac2f2257fafb9dec3bdcb8e75020db952e14810c700eea6b232be7b348eb261d` |
| `src/fx/melee/uppercut.js` | batch-1 | 6247 | `9c39162d655103d16e46fd8ab038869fa32f37bdf7077115254e7495f5c07974` | `349a45248305c333ab9968de8fd678709d11b8b6a84b8e9f522dbd7a68c0bc35` |
| `src/fx/melee/whip-crack.js` | G5 | 7550 | `fd602fe7287335d9a6f1655ba93e4e6afcf5a1446c220ecf7b6c4362e1376e16` | `fd602fe7287335d9a6f1655ba93e4e6afcf5a1446c220ecf7b6c4362e1376e16` |
| `src/fx/moves/arrow-shot.js` | G4 | 1563 | `8bda0609fe4bbf69cbdcdb611c96afa3609b9e4e38536745166ca3f1205c6679` | `8bda0609fe4bbf69cbdcdb611c96afa3609b9e4e38536745166ca3f1205c6679` |
| `src/fx/moves/dash-strike.js` | G4 | 2283 | `97dc3c75928505aece40aa1e53f3fb8f3d224f23873a480b441ef5752b013f81` | `97dc3c75928505aece40aa1e53f3fb8f3d224f23873a480b441ef5752b013f81` |
| `src/fx/moves/earth-stomp.js` | G4 | 1254 | `b6c75ac793152734ae30178a33858fc0d6b3e94adc4db350a2a379e6e054fa07` | `b6c75ac793152734ae30178a33858fc0d6b3e94adc4db350a2a379e6e054fa07` |
| `src/fx/moves/fireball-throw.js` | round-1 | 1992 | `bf6b517d7cf4e849a468f839bd67de4c3287e4965d210489123ec94ad9ef85cb` | `7a8b4d21dd9fe7023f70bf5545efb0919ccfe7606056fc71ccee4b747821a2bf` |
| `src/fx/moves/ground-pound.js` | G4 | 1887 | `cd1c4f1b592050a42bf79732f565114db1aef371267ece29628e0e412139706b` | `cd1c4f1b592050a42bf79732f565114db1aef371267ece29628e0e412139706b` |
| `src/fx/moves/holy-smite.js` | G4 | 1227 | `5ff0b2eaa5a787eec5cce58fc87195f41f60418957a6c6b20fd19f3125ea2953` | `5ff0b2eaa5a787eec5cce58fc87195f41f60418957a6c6b20fd19f3125ea2953` |
| `src/fx/moves/ice-lance-throw.js` | G4 | 1753 | `bb2329e36623a11c5c33a8cc042e61e98202b3b01e8de2cdbba9d1625aa3a616` | `bb2329e36623a11c5c33a8cc042e61e98202b3b01e8de2cdbba9d1625aa3a616` |
| `src/fx/moves/lightning-call.js` | G4 | 1372 | `c60cc09c353c21fb5f942617bd107e2d88f037c97979ed2ec27b9e2730a91761` | `c60cc09c353c21fb5f942617bd107e2d88f037c97979ed2ec27b9e2730a91761` |
| `src/fx/moves/meteor-call.js` | G4 | 1758 | `410312b2a6197bc212c729da6a30a3bad31b0d85ec667b5e6bc48556bd4a59b3` | `410312b2a6197bc212c729da6a30a3bad31b0d85ec667b5e6bc48556bd4a59b3` |
| `src/fx/moves/pistol-shots.js` | G4 | 1629 | `563827b9df69247794d460d3b013ec0ca5cdf88bb88265f0d42c4a0914e85fc2` | `563827b9df69247794d460d3b013ec0ca5cdf88bb88265f0d42c4a0914e85fc2` |
| `src/fx/moves/rocket-launcher.js` | G4 | 1897 | `3b90b3ec55f341ae5543e49f31eb4ade3049feb92e89306a1921e45ef3024a8e` | `3b90b3ec55f341ae5543e49f31eb4ade3049feb92e89306a1921e45ef3024a8e` |
| `src/fx/moves/sword-combo.js` | batch-1 | 1600 | `5e01f51ea8ce9982ee5befef8e955339ab8a98b50c7564051fac4f339377e597` | `1342b9372a171129c197f90ed07cb47b4b509b7126bd949bf135995eb26fefc0` |
| `src/fx/nature/_lib.js` | batch-1 | 15777 | `e4f3e9b34a838a6f05bfd99cab7e6fa2a82694e7905bd0066322468864be0dfe` | `680109e1707dea41439ee1a632dc983336227c7834a83571452c124e0b37d322` |
| `src/fx/nature/acid-splash.js` | G2 | 11390 | `09c12f011ef125c071133ad3925e2d0871d60c36dfb780328fd2a959e70fe21b` | `ae7344c19cd680881818c4dd17886605ccbeb27285e817ab3863ee4337f29bd6` |
| `src/fx/nature/boulder.js` | G4 | 8490 | `3df677e420c78b80178ff5aeb7fd045d6f4738caaa2a066a74a10dee374124e9` | `3df677e420c78b80178ff5aeb7fd045d6f4738caaa2a066a74a10dee374124e9` |
| `src/fx/nature/earth-spike.js` | G2 | 14310 | `b6adf594b7bcf4ee341b3429dcb62ca25a176be452ba9297cf29f17284b6cac9` | `2d702ba98f099e42270b4be16997b1eb6bdb81c3db3f3ed8f64526bb83eefceb` |
| `src/fx/nature/healing-bloom.js` | G3 | 10106 | `ae8d43690d723de9ce4a88211591a4de2c016ef6eee116638bb515dffc5cf013` | `ae8d43690d723de9ce4a88211591a4de2c016ef6eee116638bb515dffc5cf013` |
| `src/fx/nature/leaf-storm.js` | G6 | 5022 | `5da2c9b9acebde8b02a6f1f5359184125b069a698abba9bb22575fa9240346a5` | `ba1d249655e24aedd1afce43b8e1024b7f189578c119c3b6fac3057a390737a9` |
| `src/fx/nature/poison-cloud.js` | G2 | 6415 | `ae5a78fb147ff8425c6a5ac0f5c9598807ce23b5d7b810503862d549ce3619b5` | `7f5b7d0bde966321383ef17ba76d4107c9e5a659b62c880f5be081eca51482c4` |
| `src/fx/nature/quake.js` | G2 | 7822 | `cd77e977fa44b7b8fa8a05bdd8405d1e2f0f3829c6ed353b2c823b81af23df6c` | `a72bd9585da26156423b6500560c41b4a48df2977eaf852698dc30b3ddb9881e` |
| `src/fx/nature/root-snare.js` | batch-1 | 10321 | `388c52e3cafec1fb67b899a0e5c27fdb1f763406b3876124dce9829db69ff28c` | `47297ec71140bd63a4effefc6057d3ae5f4b40068c6c178bee3658dd86b45a54` |
| `src/fx/nature/spore-burst.js` | G2 | 8289 | `8dba6ee063534fcc6b23c96d8b138bab910c7629f88195d7f26aa201c27eadfc` | `823242f628caeee905540a9aa60267cf7d4df6d9bf2be57e3f79cd1b3f702e1e` |
| `src/fx/nature/thorns.js` | G2 | 8799 | `7dfcf996679f43413b9120002db6f01dc0ebd96462db72872cf34ef101f02595` | `0d4ccb1499d6972c2a6be891806083c4a1e2688372801bf480561e1f892e3a69` |
| `src/fx/nature/tornado.js` | G3 | 9496 | `3c001cf25bc81fa512189f77df0e61fd8b8e61216c0af15c1dde39ed176d5074` | `3c001cf25bc81fa512189f77df0e61fd8b8e61216c0af15c1dde39ed176d5074` |
| `src/fx/nature/toxic-puddle.js` | G2 | 8128 | `9bd16c089a1d36171f18b7593781778db5a78ab11fdf86f2716199dfdb51fba1` | `99eccc21b17c6015a9e946da38260c39f4421303dd570b517ffb93295e638d6a` |
| `src/fx/nature/vine-whip.js` | G4 | 11671 | `054ac55151761024d6f4a3ab1535a098e59a38fa6310e9e76d21a7a65ca1f987` | `054ac55151761024d6f4a3ab1535a098e59a38fa6310e9e76d21a7a65ca1f987` |
| `src/fx/pickups/_lib.js` | batch-1 | 21334 | `e3e8700dd4c82e78c41edbf78e6b91a3bd8058273a598226762985d63cc3b5cd` | `85312a8df8ee5ae76a296ebf6da73bb3ffa11db451db999013a960fc59e062de` |
| `src/fx/pickups/chest-open.js` | G7 | 20199 | `0c0754acbbcd391345bcc513b692d1ff66f7e4784e0e00e07bb6e8924ee186d3` | `2efcdb292ba64e18600203e5393a14ab6686cd9fed5c6b1f045a438064ce5ae2` |
| `src/fx/pickups/coin-spin.js` | G7 | 2189 | `cbb21c8d75cad5e3be99e216e615d79688104c520e1b7875dcae839a387078cb` | `37a7426ff7ddf3ccc770b47d5044e2550a24e247fe0ff6890cc315343e4abcd9` |
| `src/fx/pickups/collect-burst.js` | G7 | 4344 | `3d0f58fa6bb91bae5ebad8b32ffd7dce3af5e05bf6b36317eb6e074d50499263` | `14e767332f999978b6234165dde880f7dd21e77eec11f8bb094ae58d9a4d667b` |
| `src/fx/pickups/crystal-shard.js` | G7 | 7164 | `e1412c5fe1a0a0a79323a7d3fd5d322911690c445c24a402566f1172dc1ee167` | `75c652d37f8af29a322cb8fcb01eb85fd4762518c2b174623fd249974a374219` |
| `src/fx/pickups/gem-spin.js` | G7 | 2880 | `0c5b62247ec1847485bc2cedc773d96e37c483812143b387865d3a69e27355f1` | `f96d7222340f8258a0357023b1e55aad31c47aa0a8cf7eba8a7160f1347e0b31` |
| `src/fx/pickups/heart-pickup.js` | G7 | 3266 | `a8be3c6de1607639c5eb7f8c9e983620e13e49cf49f1f03a32da2287489e40bc` | `d51cac54692e40009624c85eb0889b422b3d3c14a4c75664a902bd5ece65fdc1` |
| `src/fx/pickups/key-glint.js` | G7 | 5040 | `852047be36ceed7387354599f8de2ae1d33acb45d4198c1ec253696e0c71bef9` | `ee029526604e1daa8b0668af8a75e5d0a9ce8525dfb742583d21518dd31ecbac` |
| `src/fx/pickups/loot-beam.js` | batch-1 | 9201 | `6dee1b51bc6090c06416c34c9d40609e3b8b055f17d794cd1577a89b97dd9ffd` | `78d196e056ae2d55f98a23d2a1c4d6cc2fe904029f0f62334223616b70b68916` |
| `src/fx/pickups/potion.js` | G7 | 6454 | `64280ec08997d6447cf49318ae4fc8cddcf66d116e672e8b487e6fa530d347eb` | `cf2e1ddcc2acfa9166a011a31e3d34abbdee7326e4894dc5fb9c627e2e78f883` |
| `src/fx/pickups/power-star.js` | G7 | 6024 | `928a0df6e9964c7c54fb15995ee3c26d00b55a0bd1dd1405fd2126fcfea0d3c8` | `59d074462262f4c9af4e404683d48548882df323920f4e59cdf2519299e210d7` |
| `src/fx/pickups/xp-orb.js` | G7 | 3355 | `3fc433582cdaea526635095d1aa0986f8d04d69b45a0e8aa3b5985a71d976bcc` | `c6f29f420e5f57479b92e07d5633f0d877568ad961f8c7aa604758ce61a209d8` |
| `src/fx/projectiles/_lib.js` | batch-1 | 14459 | `8a4de1f310ac63d72e887a3a1170adff5ce889deee4bf8899d4ba4cee0ceda35` | `d1211e9dc805ba6e9c0d5545bb487129305fb578bb3f3d834ae021b03a91b2e6` |
| `src/fx/projectiles/arrow.js` | G4 | 3356 | `eea09af0fcda7a753fb3601095214b4d763e279996dc1e5941322a17614d09b3` | `eea09af0fcda7a753fb3601095214b4d763e279996dc1e5941322a17614d09b3` |
| `src/fx/projectiles/bullet-tracer.js` | G4 | 3747 | `55b4689ca6c48892ed75a35b1c57f7b4c369be68efe788f2918a8fb0d4860def` | `55b4689ca6c48892ed75a35b1c57f7b4c369be68efe788f2918a8fb0d4860def` |
| `src/fx/projectiles/cannonball.js` | G4 | 5653 | `9106182596f7ffacbdd1484c5e35dd6912b398eb378be80369f9084b3d4a4e8a` | `9106182596f7ffacbdd1484c5e35dd6912b398eb378be80369f9084b3d4a4e8a` |
| `src/fx/projectiles/energy-disc.js` | G4 | 3631 | `7f9185ee65846ce4147f014d67cd1e448932b85aea493bd34b6293dfd6a8cdd6` | `7f9185ee65846ce4147f014d67cd1e448932b85aea493bd34b6293dfd6a8cdd6` |
| `src/fx/projectiles/flare.js` | G4 | 5828 | `e365937f7b0381c9a7b9e5bba00da2e348bea25b0e615b529ed54fb4a840cb55` | `e365937f7b0381c9a7b9e5bba00da2e348bea25b0e615b529ed54fb4a840cb55` |
| `src/fx/projectiles/homing-missile.js` | batch-1 | 10395 | `12d4e8946a1b776fe8da9470545e79c78518d5ccbf690f139094e6e441e22c38` | `64bbdee4f09f9de24f6bbc8efde1dfe9809b894984f8c4fab5d4cbb4eb214825` |
| `src/fx/projectiles/laser-bolt.js` | G4 | 3097 | `f51c5a185184fccdf431ba7ed8d9a8af4b55ed46134162d877c77555f23473b4` | `f51c5a185184fccdf431ba7ed8d9a8af4b55ed46134162d877c77555f23473b4` |
| `src/fx/projectiles/magic-missile.js` | G4 | 5643 | `26d9785bf2fe2aef2922385e5cc769fe69220e9ec309a92e7f1033c2f760ff27` | `26d9785bf2fe2aef2922385e5cc769fe69220e9ec309a92e7f1033c2f760ff27` |
| `src/fx/projectiles/muzzle-pistol.js` | G4 | 4153 | `895cb4834b95c0fb39f51607794037494f31eefcd7c378769de7bcb5f80b9eda` | `895cb4834b95c0fb39f51607794037494f31eefcd7c378769de7bcb5f80b9eda` |
| `src/fx/projectiles/muzzle-shotgun.js` | G4 | 6106 | `efcbcb66c2155751e29ac120da690d9705947e05ccc950448ee81b05070cd729` | `efcbcb66c2155751e29ac120da690d9705947e05ccc950448ee81b05070cd729` |
| `src/fx/projectiles/muzzle-smg.js` | G4 | 4991 | `f7a87265eea89542ba2f4d3a5323f56ff703b187d8472273f5c51377d92940ba` | `f7a87265eea89542ba2f4d3a5323f56ff703b187d8472273f5c51377d92940ba` |
| `src/fx/projectiles/plasma-shot.js` | G4 | 5667 | `73a6f1722a9fffee413b20ad49123469e39996dadab5468bd716c687031f4036` | `73a6f1722a9fffee413b20ad49123469e39996dadab5468bd716c687031f4036` |
| `src/fx/projectiles/rocket.js` | G4 | 7908 | `e657a3b5404ecd8e6773d544e79af9946703fa40d4d3d5550b2c9b8b2db86f10` | `e657a3b5404ecd8e6773d544e79af9946703fa40d4d3d5550b2c9b8b2db86f10` |
| `src/fx/scifi/_lib.js` | batch-1 | 7167 | `435c02e07414bdf17374b213f50e6b58e9ad28fc1f465876fea0eb6b0f8b9ea2` | `3e2558e03980b319826efd20d47dc01a313fd8c6da5c9a9187c6b3f161e4ae67` |
| `src/fx/scifi/emp-blast.js` | G2 | 10753 | `2ef318426894b9cd0028d47bafa7bed76b2016cb1bb49f3899c5bd76f6afd2de` | `df362c6f3bd190234c0b68f297118f5c4a2b5ce729b3640a8e960c3fcd5bba75` |
| `src/fx/scifi/energy-core.js` | G3 | 9725 | `536a7c7cd3b4a52983ec1d6697a36bdc68d5308b07d4238ef9ccdd221c50d4fe` | `536a7c7cd3b4a52983ec1d6697a36bdc68d5308b07d4238ef9ccdd221c50d4fe` |
| `src/fx/scifi/force-field.js` | G2 | 15010 | `208f899e931d79324b2e1f6a368ca75f937df177927f1a7342d551269c886e2d` | `850dcdb9864d7131f663571a4eecd224311a606ec95324498c582530a6953b6b` |
| `src/fx/scifi/glitch.js` | G6 | 6269 | `7f52d45359f2064639b6fcff382df1ca7eaa5a0415dd58f2f8a8717a5cbba517` | `9f5dfc1a14d21ca644639a0bd680550670c10764e9b00fed5ac796ba7662f217` |
| `src/fx/scifi/hologram.js` | G3 | 7036 | `6f7e5ab05283ed71895db0841a0d07c7473c6c2cb4bfa8793569dddcb9034123` | `6f7e5ab05283ed71895db0841a0d07c7473c6c2cb4bfa8793569dddcb9034123` |
| `src/fx/scifi/jetpack.js` | G3 | 5782 | `ce19a44397a980638b69804355aeb95d73e695b0f7221a973863a96029aa3f4e` | `ce19a44397a980638b69804355aeb95d73e695b0f7221a973863a96029aa3f4e` |
| `src/fx/scifi/laser-grid.js` | batch-1 | 8155 | `cbe6a83851590e0cca86c195aee1433682c321b6b87f2abb7067000ec0cc7601` | `51d127848b6d66887f201a5d43f71b8395cdaefc4632304a52c93eb8f2cbbcb8` |
| `src/fx/scifi/scanner.js` | G3 | 6930 | `8be1f1a0fdae4660bc4549354ddc322c721ad24b6ca06978293333a44b7d99c2` | `8be1f1a0fdae4660bc4549354ddc322c721ad24b6ca06978293333a44b7d99c2` |
| `src/fx/scifi/teleporter-pad.js` | G3 | 5606 | `7f89e54e36f192a915e2855d7645a05c8d8f2ba13a238e0b71c4f7d50d0cdd6f` | `7f89e54e36f192a915e2855d7645a05c8d8f2ba13a238e0b71c4f7d50d0cdd6f` |
| `src/fx/scifi/tractor-beam.js` | G3 | 12125 | `1a63f3f3178c6325298758021619cf3c40fdd3b736d885ea92f530d516d0b02b` | `1a63f3f3178c6325298758021619cf3c40fdd3b736d885ea92f530d516d0b02b` |
| `src/fx/scifi/warp-in.js` | G6 | 14616 | `1d992d01d3f2badfde57777c7cd657565a79d372d4a5ccfa3c230c6954fd7003` | `07dff6edb338a834c3c248aae6684ce15d8d33c6dc891f33056f499c4f43f042` |
| `src/fx/scifi/warp-out.js` | G6 | 8120 | `d5449b3c651518a1c55374efa972544856b9b05ac11b19cd3af26e3a2af6e066` | `0ec72849b73aa0f08ac4142d4e72ed9f32ff14b6d9126a03ebf00543100f92e0` |
| `src/fx/shadow/_lib.js` | batch-1 | 15745 | `16df0db78b54244c3a92c35e4e84cbac343dcf1ec6be9fd10978854f928bb7cd` | `ed341e0aa203e465fd3a7ada6faefc9aefbb161eac8bf836514bb6c12e79f7a0` |
| `src/fx/shadow/black-hole.js` | batch-1 | 8086 | `e4265f664fc61f8031ffd9ef4b61f3a3380f5cf5fb0968cfa510b49801a6c28d` | `ec0a19b590ba4bb9c5aea9d1361146afcd6caf17f1225a5349a3edee58baf2c7` |
| `src/fx/shadow/curse.js` | G6 | 13990 | `2b05ca7d92b1d5c1b0c06be30db456dd2b8f5f18f67f8df919d8b8c8d6549726` | `35c3523ebd6d6746e2d9f265464201e249c59b634354532fb897242c13656078` |
| `src/fx/shadow/dark-explosion.js` | G2 | 17277 | `c4de319ee8631913138636ac12a9ac8dfdf63bb2a98a2e828e826abc2625ebe5` | `23b5383cd80b07053ec88649d4eb7d8bc6cc2b63c51ba17d79c3181b045e29aa` |
| `src/fx/shadow/eclipse.js` | GP1 | 4566 | `a22833eea760c2be33ea759217f9dfb4803c714e96b1950a346ed5b00c13c954` | `98a5e82fc3847f21350b9bab3491bc9e527deb5fbf3e5b5aad39e515339f7b67` |
| `src/fx/shadow/grasping-hands.js` | G2 | 9912 | `37b2a7a29cd549122dfc4047f2f3b29dc94a07209dc2681dd05f00ed4a38b37d` | `1be3c9a79912cb7f2fc7e58b145975c84dd75abdbe59c16c480bed66a3a2b226` |
| `src/fx/shadow/hex-sigil.js` | G2 | 8866 | `7efce233f27de09bbbe31f1722bbf52fd9fe5cd39b467d15c07fa4e57fd7bbc9` | `8ca5b67f2e9a904cc28878b35f84b39d4c4075b8caa38a1aa3dda5d4c211b392` |
| `src/fx/shadow/life-steal.js` | G4 | 7067 | `64454a5b0352754a11c27d9932ad1f4eda713ac71e938cecc0f6bce554fb8ece` | `64454a5b0352754a11c27d9932ad1f4eda713ac71e938cecc0f6bce554fb8ece` |
| `src/fx/shadow/necro-skulls.js` | G3 | 5121 | `5798304bd71979cabd26834c3714856cbc47b9a4631cd267bd4f1e62ae62e765` | `5798304bd71979cabd26834c3714856cbc47b9a4631cd267bd4f1e62ae62e765` |
| `src/fx/shadow/shadow-flames.js` | G2 | 5491 | `3c062bae21c2a270bc52a40ae8ccc31644be05c757d1aa345c2ba1977b5ed03f` | `107009555d9b7ae56c8f49719fe661f3b18983abe912ed8c384b781429bfb2df` |
| `src/fx/shadow/shadow-tendrils.js` | G2 | 9954 | `85970d4ebd24603809bdd3aa0ef9b76092c5e464f471ba6bb9df5fdfe08b6554` | `9b47a7ff65556acd844f29a66c7e06894934bc16fefa7506efeafdca66921514` |
| `src/fx/shadow/soul-drain.js` | G4 | 6390 | `c3f1a8b37cd19038e5033f15f39f28af993fb8f2c133c835f850a30f02415c66` | `c3f1a8b37cd19038e5033f15f39f28af993fb8f2c133c835f850a30f02415c66` |
| `src/fx/shadow/void-orb.js` | G3 | 9180 | `db92a6c6bf55654b39cee74c233e30002dd2a55f6b1da973a4fa56bc972a5a94` | `db92a6c6bf55654b39cee74c233e30002dd2a55f6b1da973a4fa56bc972a5a94` |
| `src/fx/spawn/_lib.js` | batch-1 | 1882 | `70223f20e6abaf100f2eda3ac94379bb9634a3d1814ca59fa8a0d2aa4f0c1489` | `3fc1e30b3e58e714941b11f09f11dfbcfb1207ef892d484f017224475e971e19` |
| `src/fx/spawn/coin-drop.js` | G8 | 7534 | `2bf94483cac7c54004d44ffd12307af06fade8c017df559aae46c59fea44d88b` | `98a937f3dce615a891760e2e859de1da099db33e112321596abf7786c26ad624` |
| `src/fx/spawn/disintegrate.js` | batch-1 | 9904 | `f4f0179e1bf84d37c31f568141fe9438d92b41561f7ad936c866dc93550ac762` | `1e970c4983acef36dc56741f5bb12bf537e3efe31c1f26cab83c5bda8421e650` |
| `src/fx/spawn/dissolve-burn.js` | G8 | 7429 | `c8a396a566acaa1531d95350cb707cdc45c64e0649dcdfb8db72fecd2acc103b` | `2c3cd4ac6597327a5fce1dfc0ec2213acffc45db18725e40c8b2d19062125d53` |
| `src/fx/spawn/egg-hatch.js` | G3 | 15875 | `d01d5f88fa7ae46ce06b8ca9afb94b90e1b70b30417411b1a001cd97b1015e79` | `d01d5f88fa7ae46ce06b8ca9afb94b90e1b70b30417411b1a001cd97b1015e79` |
| `src/fx/spawn/poof.js` | G8 | 7104 | `b4b0508a4d96d8ae43f732965b666431cad334c8df42b003767da677a5c95d44` | `2c67b046e2062be1503f22637df9214c0577b0373116aa42aca019b75a47122a` |
| `src/fx/spawn/respawn-beam.js` | G8 | 9452 | `c8ef8a220243fdeda1caec85e9b3f61268d23c9928276921c0478d63fdffb4aa` | `19d0234011d9f783e5f655963eb386554612a9c01241559e3c4e3d92fca8cbf1` |
| `src/fx/spawn/shatter-death.js` | G8 | 15054 | `4ad47463b52850dac9942904c897ad80fe13e587dd169fa2881e5716d94b5769` | `86267ef0f3a238b972e11ab455702fd79dfb0504b07e4d9e9937b7305eac6d81` |
| `src/fx/spawn/soul-rise.js` | G8 | 7575 | `ac8a31c2464ee59155d39d0f76151328325881511e93300a549efc3e4bb92843` | `303f8f4f8221ba9227b809570d9cb43badd43825619e7cfab4a408df7a984621` |
| `src/fx/spawn/spawn-portal.js` | G2 | 15905 | `c2baa3825f17aad37d36789ccc7e48f69c97e13739ef1f7b96bfd7f333eb6783` | `7fd44a9b60f3b2e7dfee74f90c07b72af62d8bde168c931727387d0e9810052d` |
| `src/fx/spawn/summon-rise.js` | G2 | 22354 | `04f3d75bde418d8f0bfc9a658d6b05680a9fdd3fd2d9747f10acb3a2393fa2d3` | `733440802ec249f07c7681fa63c6e7b7ffe2b255f5d36609ca61edba810fa949` |
| `src/fx/status/_lib.js` | batch-1 | 12459 | `e791f8fd2f4e47a049ea71a87ec18505c80bed11f0efbf901d705e73e1849ec6` | `4e6b6d0fff28f8c2cfdbc0245be59284d141c5a461521a176a2e2c1bca254c90` |
| `src/fx/status/bleeding.js` | G6 | 6516 | `4cc0260dc14bebeceff9176f099df99f6652386be01d126b92d65d367e149af0` | `a92277ba1660dfde6dfd0e718fcd9d3649f5928125634d30199b89e9aae8df52` |
| `src/fx/status/burning.js` | G6 | 7153 | `c23d529edbef7fbd8ea551c0a7d4a4ccf0e3ba2de210742891b46dc639f0e5d0` | `e31756d72bbf0e8cd4c7c1ea483c55bb1062779cca1d191790cedb284b189d3e` |
| `src/fx/status/charmed.js` | G6 | 4674 | `0843963c9f70dcc7cfe268fdefdc77c28f74227c7cffa8a6794139d1e8c3f9b0` | `20457617ee285424e968381337cbeebaaef153e109f7c0587a3f9f96c08cd464` |
| `src/fx/status/confused.js` | G6 | 5006 | `168c00706bec463cd53ab4b1c8818f3f1fc05f5dc30ebd2cba669cfef04f0af9` | `dcf29056f03fdb1392cfb984861970748d75dd664a1b962c0c0207585dcc1abb` |
| `src/fx/status/cursed.js` | G6 | 6515 | `5fd768d871ef02d4dd0e21748531747eb9b0be648cc2a4b15cd2284cf98129ab` | `c79dc754c619338c2b674fd3a219bf9f5b793c018838552f26ca532b6c9950b1` |
| `src/fx/status/frozen.js` | G6 | 8485 | `2e357bcb39d918fcee8d756e305243808cc6b3113c2f44dcd81b77427c134bfd` | `29f1c4f49ee39d5c51909797502dbbae3252366d542ad38725b391b408264fb4` |
| `src/fx/status/haste.js` | G6 | 5260 | `04324e864217c991584b27732cfea47c5a443cc86957cca5e921d037c7434fb6` | `141fb1c06ebe581afd7d76a2f8ea6f7dd67e4b8babbd1417b5eb787bf4cb1946` |
| `src/fx/status/petrified.js` | G6 | 9580 | `8f0e5d46f2ce606e1bdf4bd661ea6e693a6d3b944f640da0302c542294187ac3` | `d0d2d9f1e4f7156a1a5051fff9179e238290c571cab7a38c73c90209421d3417` |
| `src/fx/status/poisoned.js` | G6 | 7615 | `1eef7bafeca39d5888e619f45f655c3ce5c4339fda3ba8b54c1b7ae29d68e205` | `790e97c314015fe4828cc276f22f3a902092e43d93635ae863c91221b6de7754` |
| `src/fx/status/rage.js` | G6 | 8697 | `2b697a4f1757defcba149bc0e80302461cb1ac945833b8a25613934844cedc33` | `d18edded46bed19fda5ad01f5fc7d4645559b3d91166291433e5e8736d639dff` |
| `src/fx/status/sleep.js` | G6 | 4861 | `c63e0a681dd6290c605e31c5b6d9efebd336e22293710f054a9a887692e3d318` | `64f223e0796099ae71ba7c3f6c1b5ab557a697566ccea2d5bda7061d348613c8` |
| `src/fx/status/slowed.js` | G6 | 5767 | `aeaa55ec1a9f447448923ad3c59829766a4dfa215698d6a523d672fcc5b8ba97` | `499eb6fffe3eaeebb9a6c098712c3ec8cdd989d281caa289e1e0c430a291e178` |
| `src/fx/status/stunned.js` | batch-1 | 5166 | `c8e61d2089680fd976a7e292cb9b3515f3f85bdea654ea46a7c5d6785af75c64` | `c0287339fd48ce6aedc117707dfd0ff1038b24b11f6ca9437d42b4beea556d55` |
| `src/fx/transitions/_lib.js` | batch-1 | 8393 | `e1c5d7ae9b7b14672f92130c02ac4ace58f1343e87619e05789ff21a15615e1b` | `e5759d1ff63d0bd467277874b15ac3c5b69a1244c38be8a33006ad5bd2759b1e` |
| `src/fx/transitions/blinds.js` | G10 | 5579 | `81d4e4d12c5ff33fee0be5359d9d17c4bf97ad0d1c44ebbde0ab908d75611b97` | `8fe468a3a9766ed617d1cd9e52f1af46c50d7900ed7301700dc9d48db13817f9` |
| `src/fx/transitions/burn-away.js` | G10 | 16021 | `98ac2de83849445aca36f3f8664e37da21a8bde34776a25ecf95642f8882f84e` | `9df5c637f8975d828aed408a0c999e70c5eaed5eda013721226dcfc5d94d78d1` |
| `src/fx/transitions/crt-off.js` | G10 | 5161 | `1a5766318e7389c1c24cb6feeb550b418f77d8ce3815425a5843276a7debcf17` | `da0c1fa24c71f5772d0dd411a677f8d30f5ac0ef76fd9ba2665f387de4868d19` |
| `src/fx/transitions/diamond-wipe.js` | G10 | 4994 | `5ab1909ba66f1eeec33bfe55af4f8720015e714ee0ac172398fc76548690cc0d` | `9f1a8eed6e410b537b349b82c297066e81004beab2176f0fb6e58d1305d39f28` |
| `src/fx/transitions/glitch-wipe.js` | G10 | 6557 | `d26458eb2042151d7f72e4f6967370b781d1885de9f6c187129ccc8715bfec27` | `5060a2b6911c02741a05fefa866983a94b0e1776421ef6cc8f5b66785e0ce8e7` |
| `src/fx/transitions/iris.js` | batch-1 | 6810 | `08b3d93dcc6b3ce480e3d71943ee87a4824498d368f2e752387fdd79809d7c22` | `af9b4ee367a27e50329cef9df29bf93591e1e206325835626b83158e136bdab6` |
| `src/fx/transitions/pixel-dissolve.js` | G10 | 6091 | `aee0b5148026ca0516b93a521ebdaeed38da5a57fb5d86d7033fb30d2b620a90` | `c94fa0707381f562c36b87a112c3178b7d6da3db82675c5ec6c5afcda7394072` |
| `src/fx/transitions/shatter-wipe.js` | G10 | 15528 | `92898867b7ae407cb8773aaa4a4d0f15131c4c89dada14314514d5014544375e` | `da122838ec6e613c59d70b9b6f8abed011fedd64dc9b3996c931cffff930a2e9` |
| `src/fx/transitions/slash-wipe.js` | G10 | 11442 | `f1f3fac95c7b8e2a61e217b007d7c20f447ffc5e3797f1f6b4ae201cac913bf1` | `5fea77bb14a6e642644e7f75519ebf21af04ad1fe3a15806c1783a785d0818c2` |
| `src/fx/transitions/star-iris.js` | G10 | 5783 | `0c536528f5fab75e762ecc34209157e3c8b607a94754a69a42d6d43fc79a3acc` | `aaac87ad41c304ba10b9df897fd9e12020bf11efd5504fa18461effb4babcc7e` |
| `src/fx/ui/_lib.js` | batch-1 | 9506 | `d58fb4ece2f426daadc494e1647650fa72f9369e502dae13b66d66831660f06a` | `f87956224dfa2da62ec556f73f3f1fe952b5467060d4962eb328d3649e62c5ce` |
| `src/fx/ui/achievement.js` | G10 | 6558 | `6f9462f0553001c3d4ba7d4de180ca35f281449b622fe0a69973cd0a6f8267bf` | `439e45fc7ca65a6074beeb922c714018da44d4d072dcefbd3f43d90c356c97ef` |
| `src/fx/ui/coin-collect.js` | G10 | 9916 | `7933e000be240bb8561e6e1d5540e83ab388b6e21027d2b6199d7e2d10ada11b` | `1353216b9b2caa543e6d1d733a6944397bc50742727ff4d43268cb14e4c4e0c5` |
| `src/fx/ui/combo-counter.js` | G10 | 7141 | `95a3675a2a0c6d5e1fd930bb62b0ac98d7970a1bc0b6c11b3b4baddc4404621d` | `c7219cfa737f0e2fe532dfd0ccf0f8abc9e4d8c744e73ad0cf4591e08baa3a8b` |
| `src/fx/ui/confetti.js` | G10 | 8074 | `8d2552bec9708b0affaab089167f6ca1ab35ceeb2196459d6eae599c73177145` | `7bd43bfa31ea7e468bef95df2f7da38a7f017d9d69d87a78f9911fd3fc466a56` |
| `src/fx/ui/countdown.js` | G10 | 10036 | `d0d1dd39e6d1776f29e904207bdf4dc376ca1a8c57aa1b99d722a0d816672b2b` | `55808a615cfa314c580529b2b308da8e7456d543808b44dd60d4cc2a284bf91b` |
| `src/fx/ui/crit-number.js` | G6 | 11863 | `1ffa0a03fbb4e962d0e6491e221ebc78e067a7d501a214cc7ab65a37672c1084` | `ee40a40a93d807166fdeb7dcd71410b36e4cc06244f135e508ee00434ef820ad` |
| `src/fx/ui/damage-number.js` | batch-1 | 4313 | `7d61183eece9d8ac33d28f90ff168a38e39ef846be3089cd2bc804f85e72031b` | `f5b84c09633783bec5f01ab06663504d0d8f2a6e32a6b4335c089f6034356fe2` |
| `src/fx/ui/exclamation.js` | G6 | 5651 | `1c562a5a0c9257b0f2de84186eff1d72e1206c2c5c395105316b99f6348b6c5b` | `39599d83caf3bdebb3933c54d45a8b6cd89b2a8717f5f65fcd5d6acb3ba5d556` |
| `src/fx/ui/health-bar-hit.js` | G10 | 5452 | `109c133de3854f828275b4e14e130ec79c7938171fd06fe556a12860baa0dc62` | `518b98f7ec96d180b275378463c6bd99bc135ec834a30afcb69f1f6e18b0d50f` |
| `src/fx/ui/heart-lost.js` | G10 | 7634 | `65a901dd1a47b946f968ae426deba62c08d54a4e8d9ec05548f6a6ca8e599118` | `05238a29c405e8faf095d143aa5462872bb2d155e0d3ff26fd576b04960244c8` |
| `src/fx/ui/level-up.js` | G6 | 18705 | `9ba4ecbfb05ec5e4160cb583d6fd51dbfa695472c36295fd5a2f04313405b49f` | `df7b4658a505a1e9ee85c24f9c33ed353fd472286675d516e33ba5af792555a3` |
| `src/fx/ui/quest-complete.js` | G10 | 8905 | `27e94db37de47b2ade1b1245e3e8c2fa31b322172d24cf99afac84ca42fde084` | `92de84ad350431e73803b1c9d3b537a63ac226031f7249c132b9ffd4326e29b7` |
| `src/fx/water/_lib.js` | batch-1 | 9932 | `89177df0867cad3b10b816ac039fe192aa8f8d73d77a93263e67dde866946005` | `367d4014ef7c173a722cde22b9a132e61b39e5942e5cee6fa0a7737beaa4fd2a` |
| `src/fx/water/bubbles.js` | G3 | 7021 | `09c394ca41163cea1be27dd8e133ad361a68ca95a16f60103f9b5c642f8ec71d` | `09c394ca41163cea1be27dd8e133ad361a68ca95a16f60103f9b5c642f8ec71d` |
| `src/fx/water/drip.js` | G3 | 6042 | `b024a58d39ddcd66ddf746440cc1d54397705febd54975473c9fc06632595896` | `b024a58d39ddcd66ddf746440cc1d54397705febd54975473c9fc06632595896` |
| `src/fx/water/fountain.js` | G3 | 8426 | `6df76a2b9a99c4d1f21282a8e736c9284a9c847c00a403c411e8772b2c18537f` | `6df76a2b9a99c4d1f21282a8e736c9284a9c847c00a403c411e8772b2c18537f` |
| `src/fx/water/geyser.js` | G3 | 14844 | `6d72bef805689b54e1aa19318c9098ef80365ab128e5602364ed3b76ecb37497` | `6d72bef805689b54e1aa19318c9098ef80365ab128e5602364ed3b76ecb37497` |
| `src/fx/water/rain-splash.js` | G2 | 8471 | `138f1f88b5fd949275ab3bbeafe0e79ce224120eb423a864c178c226a9890e35` | `9e13b70c904426b92b17f30cdd7fa0d73e2340152d242294375e1278376efa8e` |
| `src/fx/water/ripples.js` | G2 | 4040 | `3bbe89a9e4713c66289ae40f28b40f456819a150d0a3fb128f0858468a02c943` | `2a4fbf4544d03947b185cd7888b78f15fd89b67fe3f6aa98426e1f577a97a9ed` |
| `src/fx/water/splash.js` | G2 | 13235 | `be3aa8702ce718b66a576dce6a9e70c5ee7bec80a5a7057771336aa98b0b617d` | `511a1f4e5b95c7c9c92db61fad587f6ff990a000bcda232412bf3efe5a6ba3eb` |
| `src/fx/water/water-jet.js` | G3 | 4643 | `63dbf2653cbb23ebdc64029fdb2dfe29ec1b96407934dbc0e69687a8c3c3ffd3` | `63dbf2653cbb23ebdc64029fdb2dfe29ec1b96407934dbc0e69687a8c3c3ffd3` |
| `src/fx/water/water-orb.js` | G3 | 5864 | `945e1a40366a34624b8cdf57586945d3a8294a44fe6b79106761ace51aea9ff3` | `945e1a40366a34624b8cdf57586945d3a8294a44fe6b79106761ace51aea9ff3` |
| `src/fx/water/waterfall.js` | batch-1 | 15801 | `b7564a90ff0edbe7ffa34de5500a089615cd0889c2c90737aabaf9ff5dd3b7fb` | `b5c42cbbf32237be897924af19e493e602fe20e9750da37e19f9e31f98590850` |
| `src/fx/water/wave-crash.js` | G2 | 12185 | `a6c0abde44bdb3b55c15dc25eaf9ca3eb6c8519f5799a14026d1dff394899f96` | `c787fa13943c2ce5b5fd5f7b8f24d22a364c8c2358e76443b9cb7f68fe0cc5bc` |
| `src/fx/water/whirlpool.js` | G2 | 4681 | `c4aa53737f132b3526120a2dc81691258b0094bf3e514243b26a1969cac1fb4a` | `1a096054e162acd847d903d1d1a01dcf487a80a6bdd25f6436d374d940db0007` |
| `src/fx/weather/_lib.js` | batch-1 | 15061 | `e40c89da8585c2190622cf1754208641ffdeaa3e9592eac53b4a2b50986bb7ee` | `21ef7ecb43876b21d64e12126db7735d879ed6cdf119a8b17ce1cc0970ce8b84` |
| `src/fx/weather/aurora.js` | GP1 | 8178 | `a014037c09b1d043a113c50039b7114ee63fbdbcc9c485be321e067b20697386` | `0ef659ed7f6103d18b6fe05d11c5a3d3008af0f36b16f1a3df959aa52986d7a5` |
| `src/fx/weather/blizzard.js` | G9 | 5587 | `480f0e6df0568f7e5d2a6a92c29c756211ca542d376d6e5a42ffae77057d62d9` | `9c7cc6aef2febb4c753279e9d8b2d774d1bf9426568d203ecb0b4d7ce719133b` |
| `src/fx/weather/cherry-blossoms.js` | G9 | 5779 | `3fa57a124d6fb9a5ac76f5bd5f02b0ff211470fb511fe7a30a45756b19b1b664` | `ed3fe9b896fef71b007b90a98a4ce6831329f246b35997966600a1582865d65e` |
| `src/fx/weather/clouds.js` | GP1 | 5472 | `419838a828cebf70d3b5a67e63d14a562d8d312d1ee32d1911261ef10299af83` | `c418c2f58555efb1a658e000f7c4af59c5e09218c41ee26996275a1259e489cb` |
| `src/fx/weather/falling-leaves.js` | G9 | 6896 | `7891cf1d70caacd5bd9d6d1a5e3f88841dd971984265c502e564183e5e466c0a` | `72372bc6e42e89cfd36bc64ecb8db71ef7a962d8137b9b8b23688b302a2fcd91` |
| `src/fx/weather/fireflies.js` | G9 | 5876 | `cc11f429959175862a450c1276809953d432eca80bed6f0db009657eb4d2f14f` | `8e2e8d7edde08e8361c7db7a64d3bd96e7b7a66f68fd479641f3927c3620d51d` |
| `src/fx/weather/fog.js` | G9 | 4820 | `b1f6065dc55b9be973533fe587f4b3302db8590ec6ecd2ef92ed4e8b0b974a40` | `947b1fc98ec068e1041736417f52c68be336e70aad5288aa9c22ba12ec680ec0` |
| `src/fx/weather/god-rays.js` | GP1 | 5461 | `cfa9c80ea3fe182e4a88f92990b89a66ec434f94d1945fe6bb1604c6993d3377` | `fc9782d584a0be0f46f8f54633e9cf83aedb9ed89366383afa099ca2ef611cdb` |
| `src/fx/weather/rain.js` | batch-1 | 7300 | `979f5401a0d32fedcb0d359de9dd1378f3e1c3ee26c86d0b29f4a8a6febae541` | `af054eb7622571dc63e765026c764d81bf17bd9f3d2ebdf6564d9b574ba0ee63` |
| `src/fx/weather/shooting-stars.js` | GP1 | 6440 | `5202d19120c1fe77215ff4a85a5fdbaaecf19b110d718a2b3e774f7f39573ef5` | `283e2d5dc46b9e67e8e9451b349335a9ce00952e445bfc5a7c340982e1f00c29` |
| `src/fx/weather/snow.js` | G9 | 6270 | `36715d5353f2a902482163b835fdee92a60067c59857274f45c1788ba69036f2` | `b2ec9fc21e2793183bb92a0a1a54c64f9e7581c1c556cfd1830288d8559d6203` |
| `src/fx/weather/storm.js` | G9 | 18533 | `43d8194be87f6f134240d11e58a56358006f8c905625ec9d310614004cd37fd4` | `830efedfb8710f024642ecffdbe92adde79a3014124e81bd7a40799389b12e64` |

Re-verify a file and the whole document with:

```bash
git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:src/fx/holy/heal-aoe.js | sha256sum   # compare with the tables above
node work/oblique/samples/tools/sync-vendor-provenance.mjs --check           # whole tree + this document
```
