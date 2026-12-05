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
sample import closure and row below agree. The document content is line-ending independent; `--check`
normalises a CRLF checkout before comparing, and `--write` preserves the checkout's existing line endings
so the committed blob stays byte-identical from LF and CRLF checkouts.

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

## Local shim record (LF-normalised bytes)

The local shim has no upstream blob; its machine-independent record is the SHA-256 of its **LF-normalised**
content (the same bytes on an LF checkout and on a Windows CRLF checkout):

| file | LF bytes | SHA-256 (LF-normalised) | upstream blob |
|---|---:|---|---|
| `src/core/index.js` | 760 | `ec5149e753d7c77649fee87face3de3979c588c322377affb564792bb7a09aec` | n/a (local file) |

## Line-ending policy and diagnostic log

**This document contains no raw working-tree byte hashes.** Every tracked record is either a pinned upstream
**git blob** (LF-normalised repo bytes — what `git show <commit>:<path>` emits) or, for the shim, the
LF-normalised bytes above. `--check` normalises a CRLF checkout before comparing, so the same commit on an
LF checkout and on a Windows `core.autocrlf=true` checkout must both pass and must generate this identical
document. Raw on-disk checkout bytes (useful when debugging a mismatch) are written to the gitignored
diagnostic log `work/tmp/vendor-provenance-diagnostics.log`; they are never part of this tracked file.

Re-verify a file and the whole document with:

```bash
git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:src/fx/holy/heal-aoe.js | sha256sum   # compare with the Files table
node work/oblique/samples/tools/sync-vendor-provenance.mjs --check           # whole tree + this document
node work/oblique/samples/tools/sync-vendor-provenance.mjs --self-test       # LF/CRLF + mutation negative cases
```
