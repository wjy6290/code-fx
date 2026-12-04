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

The tree currently holds **53 upstream files** (51 under `src/fx/` plus 2 upstream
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
| `src/fx/arcane/_lib.js` | `src/fx/arcane/_lib.js` | 8608 | `08615fc869f6b6a1` | 2 | round-1, batch-1 |
| `src/fx/arcane/spell-charge.js` | `src/fx/arcane/spell-charge.js` | 7036 | `cc424b77b0b989a8` | 1 | round-1 |
| `src/fx/explosions/small-explosion.js` | `src/fx/explosions/small-explosion.js` | 8733 | `86b8b0bc9ab75823` | 1 | round-1 |
| `src/fx/fire/_lib.js` | `src/fx/fire/_lib.js` | 17250 | `ffa1d5e92b65c7bb` | 2 | round-1, batch-1 |
| `src/fx/fire/fireball.js` | `src/fx/fire/fireball.js` | 6070 | `22b286d263274221` | 1 | round-1 |
| `src/fx/holy/_lib.js` | `src/fx/holy/_lib.js` | 8983 | `6768e3763ff7c5d5` | 2 | round-1, batch-1 |
| `src/fx/holy/heal-aoe.js` | `src/fx/holy/heal-aoe.js` | 8071 | `f9e9d5523abdff4a` | 1 | round-1 |
| `src/fx/moves/fireball-throw.js` | `src/fx/moves/fireball-throw.js` | 1941 | `7a8b4d21dd9fe702` | 1 | round-1 |

### Batch-1 additions

Upstream effect ids covered by this batch (21): spatial-adapt (20) — `arcane/arcane-beam`, `critters/bat`, `explosions/big-explosion`, `fire/campfire`, `holy/divine-shield`, `ice/ice-spikes`, `impacts/heavy-landing`, `lightning/chain-lightning`, `melee/uppercut`, `moves/sword-combo`, `nature/root-snare`, `pickups/loot-beam`, `projectiles/homing-missile`, `scifi/laser-grid`, `shadow/black-hole`, `spawn/disintegrate`, `status/stunned`, `ui/damage-number`, `water/waterfall`, `weather/rain`; screen-compat (1) — `transitions/iris` (consumer: `work/oblique/scene/iris-compat.mjs`).

| file | upstream path | blob bytes | SHA-256 (16) | samples | batches |
|---|---|---:|---:|---:|---|
| `src/fx/arcane/arcane-beam.js` | `src/fx/arcane/arcane-beam.js` | 5991 | `ddddbe158c663cf1` | 1 | batch-1 |
| `src/fx/critters/_lib.js` | `src/fx/critters/_lib.js` | 16187 | `168a5d6d7a9c68a6` | 3 | batch-1, GP2 |
| `src/fx/critters/bat.js` | `src/fx/critters/bat.js` | 5119 | `943d6dd606d0f512` | 1 | batch-1 |
| `src/fx/explosions/_lib.js` | `src/fx/explosions/_lib.js` | 23224 | `3571c77ac617a36b` | 1 | batch-1 |
| `src/fx/explosions/big-explosion.js` | `src/fx/explosions/big-explosion.js` | 12462 | `3f0eea9e36abfd9d` | 1 | batch-1 |
| `src/fx/fire/campfire.js` | `src/fx/fire/campfire.js` | 10240 | `9e406f69bac94a7a` | 1 | batch-1 |
| `src/fx/holy/divine-shield.js` | `src/fx/holy/divine-shield.js` | 6593 | `cacb8e765140eb39` | 1 | batch-1 |
| `src/fx/ice/_lib.js` | `src/fx/ice/_lib.js` | 16487 | `a81ae57b7f90a1e8` | 1 | batch-1 |
| `src/fx/ice/ice-spikes.js` | `src/fx/ice/ice-spikes.js` | 13387 | `7bb75052f982b28f` | 1 | batch-1 |
| `src/fx/impacts/_lib.js` | `src/fx/impacts/_lib.js` | 10310 | `0f47f85f805295ea` | 1 | batch-1 |
| `src/fx/impacts/heavy-landing.js` | `src/fx/impacts/heavy-landing.js` | 6033 | `317027b70876cdbc` | 1 | batch-1 |
| `src/fx/lightning/_lib.js` | `src/fx/lightning/_lib.js` | 10421 | `6fa0eba00e706590` | 1 | batch-1 |
| `src/fx/lightning/chain-lightning.js` | `src/fx/lightning/chain-lightning.js` | 9704 | `da2b9b377af6339a` | 1 | batch-1 |
| `src/fx/melee/_lib.js` | `src/fx/melee/_lib.js` | 11083 | `e81ce122e878fec4` | 2 | batch-1 |
| `src/fx/melee/double-slash.js` | `src/fx/melee/double-slash.js` | 5713 | `22d5e8ac55c58cc6` | 1 | batch-1 |
| `src/fx/melee/heavy-cleave.js` | `src/fx/melee/heavy-cleave.js` | 11914 | `86b8cba64882f09e` | 1 | batch-1 |
| `src/fx/melee/sword-slash.js` | `src/fx/melee/sword-slash.js` | 6587 | `3abcde4466df41bd` | 1 | batch-1 |
| `src/fx/melee/uppercut.js` | `src/fx/melee/uppercut.js` | 6130 | `349a45248305c333` | 1 | batch-1 |
| `src/fx/moves/sword-combo.js` | `src/fx/moves/sword-combo.js` | 1560 | `1342b9372a171129` | 1 | batch-1 |
| `src/fx/nature/_lib.js` | `src/fx/nature/_lib.js` | 15435 | `680109e1707dea41` | 1 | batch-1 |
| `src/fx/nature/root-snare.js` | `src/fx/nature/root-snare.js` | 10135 | `47297ec71140bd63` | 1 | batch-1 |
| `src/fx/pickups/_lib.js` | `src/fx/pickups/_lib.js` | 20925 | `85312a8df8ee5ae7` | 1 | batch-1 |
| `src/fx/pickups/loot-beam.js` | `src/fx/pickups/loot-beam.js` | 9016 | `78d196e056ae2d55` | 1 | batch-1 |
| `src/fx/projectiles/_lib.js` | `src/fx/projectiles/_lib.js` | 14155 | `d1211e9dc805ba6e` | 1 | batch-1 |
| `src/fx/projectiles/homing-missile.js` | `src/fx/projectiles/homing-missile.js` | 10221 | `64bbdee4f09f9de2` | 1 | batch-1 |
| `src/fx/scifi/_lib.js` | `src/fx/scifi/_lib.js` | 7000 | `3e2558e03980b319` | 1 | batch-1 |
| `src/fx/scifi/laser-grid.js` | `src/fx/scifi/laser-grid.js` | 7995 | `51d127848b6d6688` | 1 | batch-1 |
| `src/fx/shadow/_lib.js` | `src/fx/shadow/_lib.js` | 15394 | `ed341e0aa203e465` | 1 | batch-1 |
| `src/fx/shadow/black-hole.js` | `src/fx/shadow/black-hole.js` | 7933 | `ec0a19b590ba4bb9` | 1 | batch-1 |
| `src/fx/spawn/_lib.js` | `src/fx/spawn/_lib.js` | 1848 | `3fc1e30b3e58e714` | 1 | batch-1 |
| `src/fx/spawn/disintegrate.js` | `src/fx/spawn/disintegrate.js` | 9699 | `1e970c4983acef36` | 1 | batch-1 |
| `src/fx/status/_lib.js` | `src/fx/status/_lib.js` | 12198 | `4e6b6d0fff28f8c2` | 1 | batch-1 |
| `src/fx/status/stunned.js` | `src/fx/status/stunned.js` | 5058 | `c0287339fd48ce6a` | 1 | batch-1 |
| `src/fx/transitions/_lib.js` | `src/fx/transitions/_lib.js` | 8190 | `e5759d1ff63d0bd4` | — | batch-1 |
| `src/fx/transitions/iris.js` | `src/fx/transitions/iris.js` | 6689 | `af9b4ee367a27e50` | — | batch-1 |
| `src/fx/ui/_lib.js` | `src/fx/ui/_lib.js` | 9311 | `f87956224dfa2da6` | 1 | batch-1 |
| `src/fx/ui/damage-number.js` | `src/fx/ui/damage-number.js` | 4224 | `f5b84c09633783be` | 1 | batch-1 |
| `src/fx/water/_lib.js` | `src/fx/water/_lib.js` | 9701 | `367d4014ef7c173a` | 1 | batch-1 |
| `src/fx/water/waterfall.js` | `src/fx/water/waterfall.js` | 15511 | `b5c42cbbf32237be` | 1 | batch-1 |
| `src/fx/weather/_lib.js` | `src/fx/weather/_lib.js` | 14751 | `21ef7ecb43876b21` | 1 | batch-1 |
| `src/fx/weather/rain.js` | `src/fx/weather/rain.js` | 7142 | `af054eb7622571dc` | 1 | batch-1 |

### Growth additions

Batches delivered after batch-1, in delivery order. Each band lists the upstream files it first needs and
the upstream effect ids its samples cover (batch bands appear here automatically as matrix §3 rows get their
`delivered-g*` / `delivered-gp*` status).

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

Every one of the 53 upstream blobs above compares byte-for-byte `Buffer.compare === 0` against the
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
| `src/fx/arcane/spell-charge.js` | round-1 | 7170 | `d77e5822c48b5d98fc092885385d8e1bfd2bf43a285efddbd4faed0c158f5af3` | `cc424b77b0b989a8dfc7fae793848c2be0966bde0248a14699ad2733d1e4bec0` |
| `src/fx/critters/_lib.js` | batch-1 | 16543 | `14762cedad51a3cd93b96c775724ebb241bad077b8e59526e96585e24f5690f1` | `168a5d6d7a9c68a6b5eacec49226e81516b51da145229b0a6d03422cee090dd7` |
| `src/fx/critters/bat.js` | batch-1 | 5226 | `334aabc214716acce1a25aaeb5d81d6ccab9f321d5fba83a31cdd1bc9b4a1ccb` | `943d6dd606d0f512d950f71a2772a2171794275856825c345f9b63d1910e04dd` |
| `src/fx/critters/fish-school.js` | GP2 | 6097 | `6cdbe4dfef557391c36711605e72cad7386e16a1dc01efa5a7c0e26773a6e447` | `c9ea13a16d4801cf94b8599b96241e3c3df6a4786f87ff4ac872c9e522358afa` |
| `src/fx/critters/jellyfish.js` | GP2 | 10984 | `f3b139aaf1ae5e24e732dc0c57689626986ae92c2d0fc7f588a5d798fd897855` | `3c0b982905bc44849ec75387cea37cea8c272e2327d31d06646b391b2b101d14` |
| `src/fx/explosions/_lib.js` | batch-1 | 23678 | `c02ac27ef6168e12ffdd0a5db7b35aa25943d396de48f037365dc59edd98fb3d` | `3571c77ac617a36b6dd1c4c3b6f4c157dc317ca0033139fe460a737b004d936c` |
| `src/fx/explosions/big-explosion.js` | batch-1 | 12656 | `f261f04f404ed7998e5e7848e2e01529363170ff1d502de143df737b7d2dd15c` | `3f0eea9e36abfd9d8c1b15430fc13412c4b18abb55545f5f589e882ad50b4b0a` |
| `src/fx/explosions/small-explosion.js` | round-1 | 8883 | `c180df55752bfe549811590577babcc20461352f16ede7f1331030ad0e1433f6` | `86b8b0bc9ab758233f06cad3686f0d6037ed674d3637381b1fbebf6cbcd63d54` |
| `src/fx/fire/_lib.js` | round-1 | 17576 | `66feb3c5fdd5437ae02face106d6d7e73e377dfd17360532c9fedb7280181c09` | `ffa1d5e92b65c7bbac94baa63a0f1dff9feb249c084552ed149876bcf42191da` |
| `src/fx/fire/campfire.js` | batch-1 | 10427 | `53b8db45371cab69ead284738b17ac7b5e6fed05681796458fe7c75768033e0b` | `9e406f69bac94a7a81ebe37fb09860b909807b05be0d2fa562b65afcb213103b` |
| `src/fx/fire/fireball.js` | round-1 | 6178 | `e2cb969ab03dc20f79e20b4344164b650ac475b93739e773b025caa7cc56535a` | `22b286d2632742216940e775a931a91d3bbe3ef914bc150b70b041dbe5e02bb4` |
| `src/fx/holy/_lib.js` | round-1 | 9171 | `05fb67fb1949a9bf893755f243640ee80c595f6bf06aca0bab324bd3ba024b95` | `6768e3763ff7c5d5294308cb92137319a979ff365881dc3b101f3f2a01e6ec27` |
| `src/fx/holy/divine-shield.js` | batch-1 | 6729 | `2852deec2089497bb8875d5a8c3dce37899fc5e19dabe68e34d1663f7358b2cb` | `cacb8e765140eb39dcbbfc1d64771037d78dee60b6c4a7053e5cb6f6360ae0c5` |
| `src/fx/holy/heal-aoe.js` | round-1 | 8227 | `8db52919a670e15232fa933460d436d4812dd688e128876e433f782f202ba619` | `f9e9d5523abdff4a003d6661a2bcbca7432897018592b5c86a3c72efea8d6c3a` |
| `src/fx/ice/_lib.js` | batch-1 | 16842 | `b1a3acfe7061f14bee85365ef6415c0aa435e4d2957e78693b21543b5f6dbdc9` | `a81ae57b7f90a1e8266cf2f7f6f11dd4551a088220ddeac03d4539dfb40e5782` |
| `src/fx/ice/ice-spikes.js` | batch-1 | 13606 | `0545bb9d8b92c891ae5b848e37b710653b1f59564005f327dec7d20b59428bfb` | `7bb75052f982b28f2f93c87b0473f2075a49f3c18314ee22f798eafbc7812912` |
| `src/fx/impacts/_lib.js` | batch-1 | 10507 | `43950b54c0c6de11254084366bef58940b673e7558359f7714207b6b6ec50872` | `0f47f85f805295eac267f159e27ce88a8766bbcd4e3b31c75359c97471861d9f` |
| `src/fx/impacts/heavy-landing.js` | batch-1 | 6151 | `0999220f34a4c58fff25a3495b23747eff93a1f7e1ff1f5e226684fefab64ecf` | `317027b70876cdbc974d74c982935e698327215fdd98335ec5c98cf984aed6a7` |
| `src/fx/lightning/_lib.js` | batch-1 | 10627 | `cedf88a1d8b8970feb310c3bba9af631fa2237fe3fcc118899a99a6cce710e42` | `6fa0eba00e706590865c0cadbcb0c79b07ae934f0f40dbf72426e45b51ccf487` |
| `src/fx/lightning/chain-lightning.js` | batch-1 | 9897 | `2e5cd0818e7b7deb6592839fef34996643951b2f1f8ec5cb5dc7aa6d22292eab` | `da2b9b377af6339ac2020dee990f4fb8e1b128ac6af05456bea85655bd6c4879` |
| `src/fx/melee/_lib.js` | batch-1 | 11293 | `3f5a372c21ac442e1c3213893d9cc2b7ecc5bc751218192765b3526ef38d33f5` | `e81ce122e878fec4d510ae17e8849fa5b8e0c70aa96caa6350157bf0d87f31f9` |
| `src/fx/melee/double-slash.js` | batch-1 | 5835 | `71e385c45454bd9f1e1111403d0f723c61c1269c85144b633e0d9bf92523a0d6` | `22d5e8ac55c58cc65fb95c76ce561d964c01fe498351e3d866d9085b1b4dcf99` |
| `src/fx/melee/heavy-cleave.js` | batch-1 | 12123 | `fd3710f300de13e8facec10c511b86cf48b14f7ad05986eb4d81d68513085f25` | `86b8cba64882f09e6ce6a993d0b470e2588015d066a13bb72743557dc3919b27` |
| `src/fx/melee/sword-slash.js` | batch-1 | 6725 | `8a5b90c9003e611e1af531897d870bd3cb412277ba0c924a659c98579af4de42` | `3abcde4466df41bddd1da0c9c9824aa2450185de39c61c3b7d156272dcc9327a` |
| `src/fx/melee/uppercut.js` | batch-1 | 6247 | `9c39162d655103d16e46fd8ab038869fa32f37bdf7077115254e7495f5c07974` | `349a45248305c333ab9968de8fd678709d11b8b6a84b8e9f522dbd7a68c0bc35` |
| `src/fx/moves/fireball-throw.js` | round-1 | 1992 | `bf6b517d7cf4e849a468f839bd67de4c3287e4965d210489123ec94ad9ef85cb` | `7a8b4d21dd9fe7023f70bf5545efb0919ccfe7606056fc71ccee4b747821a2bf` |
| `src/fx/moves/sword-combo.js` | batch-1 | 1600 | `5e01f51ea8ce9982ee5befef8e955339ab8a98b50c7564051fac4f339377e597` | `1342b9372a171129c197f90ed07cb47b4b509b7126bd949bf135995eb26fefc0` |
| `src/fx/nature/_lib.js` | batch-1 | 15777 | `e4f3e9b34a838a6f05bfd99cab7e6fa2a82694e7905bd0066322468864be0dfe` | `680109e1707dea41439ee1a632dc983336227c7834a83571452c124e0b37d322` |
| `src/fx/nature/root-snare.js` | batch-1 | 10321 | `388c52e3cafec1fb67b899a0e5c27fdb1f763406b3876124dce9829db69ff28c` | `47297ec71140bd63a4effefc6057d3ae5f4b40068c6c178bee3658dd86b45a54` |
| `src/fx/pickups/_lib.js` | batch-1 | 21334 | `e3e8700dd4c82e78c41edbf78e6b91a3bd8058273a598226762985d63cc3b5cd` | `85312a8df8ee5ae76a296ebf6da73bb3ffa11db451db999013a960fc59e062de` |
| `src/fx/pickups/loot-beam.js` | batch-1 | 9201 | `6dee1b51bc6090c06416c34c9d40609e3b8b055f17d794cd1577a89b97dd9ffd` | `78d196e056ae2d55f98a23d2a1c4d6cc2fe904029f0f62334223616b70b68916` |
| `src/fx/projectiles/_lib.js` | batch-1 | 14459 | `8a4de1f310ac63d72e887a3a1170adff5ce889deee4bf8899d4ba4cee0ceda35` | `d1211e9dc805ba6e9c0d5545bb487129305fb578bb3f3d834ae021b03a91b2e6` |
| `src/fx/projectiles/homing-missile.js` | batch-1 | 10395 | `12d4e8946a1b776fe8da9470545e79c78518d5ccbf690f139094e6e441e22c38` | `64bbdee4f09f9de24f6bbc8efde1dfe9809b894984f8c4fab5d4cbb4eb214825` |
| `src/fx/scifi/_lib.js` | batch-1 | 7167 | `435c02e07414bdf17374b213f50e6b58e9ad28fc1f465876fea0eb6b0f8b9ea2` | `3e2558e03980b319826efd20d47dc01a313fd8c6da5c9a9187c6b3f161e4ae67` |
| `src/fx/scifi/laser-grid.js` | batch-1 | 8155 | `cbe6a83851590e0cca86c195aee1433682c321b6b87f2abb7067000ec0cc7601` | `51d127848b6d66887f201a5d43f71b8395cdaefc4632304a52c93eb8f2cbbcb8` |
| `src/fx/shadow/_lib.js` | batch-1 | 15745 | `16df0db78b54244c3a92c35e4e84cbac343dcf1ec6be9fd10978854f928bb7cd` | `ed341e0aa203e465fd3a7ada6faefc9aefbb161eac8bf836514bb6c12e79f7a0` |
| `src/fx/shadow/black-hole.js` | batch-1 | 8086 | `e4265f664fc61f8031ffd9ef4b61f3a3380f5cf5fb0968cfa510b49801a6c28d` | `ec0a19b590ba4bb9c5aea9d1361146afcd6caf17f1225a5349a3edee58baf2c7` |
| `src/fx/spawn/_lib.js` | batch-1 | 1882 | `70223f20e6abaf100f2eda3ac94379bb9634a3d1814ca59fa8a0d2aa4f0c1489` | `3fc1e30b3e58e714941b11f09f11dfbcfb1207ef892d484f017224475e971e19` |
| `src/fx/spawn/disintegrate.js` | batch-1 | 9904 | `f4f0179e1bf84d37c31f568141fe9438d92b41561f7ad936c866dc93550ac762` | `1e970c4983acef36dc56741f5bb12bf537e3efe31c1f26cab83c5bda8421e650` |
| `src/fx/status/_lib.js` | batch-1 | 12459 | `e791f8fd2f4e47a049ea71a87ec18505c80bed11f0efbf901d705e73e1849ec6` | `4e6b6d0fff28f8c2cfdbc0245be59284d141c5a461521a176a2e2c1bca254c90` |
| `src/fx/status/stunned.js` | batch-1 | 5166 | `c8e61d2089680fd976a7e292cb9b3515f3f85bdea654ea46a7c5d6785af75c64` | `c0287339fd48ce6aedc117707dfd0ff1038b24b11f6ca9437d42b4beea556d55` |
| `src/fx/transitions/_lib.js` | batch-1 | 8393 | `e1c5d7ae9b7b14672f92130c02ac4ace58f1343e87619e05789ff21a15615e1b` | `e5759d1ff63d0bd467277874b15ac3c5b69a1244c38be8a33006ad5bd2759b1e` |
| `src/fx/transitions/iris.js` | batch-1 | 6810 | `08b3d93dcc6b3ce480e3d71943ee87a4824498d368f2e752387fdd79809d7c22` | `af9b4ee367a27e50329cef9df29bf93591e1e206325835626b83158e136bdab6` |
| `src/fx/ui/_lib.js` | batch-1 | 9506 | `d58fb4ece2f426daadc494e1647650fa72f9369e502dae13b66d66831660f06a` | `f87956224dfa2da62ec556f73f3f1fe952b5467060d4962eb328d3649e62c5ce` |
| `src/fx/ui/damage-number.js` | batch-1 | 4313 | `7d61183eece9d8ac33d28f90ff168a38e39ef846be3089cd2bc804f85e72031b` | `f5b84c09633783bec5f01ab06663504d0d8f2a6e32a6b4335c089f6034356fe2` |
| `src/fx/water/_lib.js` | batch-1 | 9932 | `89177df0867cad3b10b816ac039fe192aa8f8d73d77a93263e67dde866946005` | `367d4014ef7c173a722cde22b9a132e61b39e5942e5cee6fa0a7737beaa4fd2a` |
| `src/fx/water/waterfall.js` | batch-1 | 15801 | `b7564a90ff0edbe7ffa34de5500a089615cd0889c2c90737aabaf9ff5dd3b7fb` | `b5c42cbbf32237be897924af19e493e602fe20e9750da37e19f9e31f98590850` |
| `src/fx/weather/_lib.js` | batch-1 | 15061 | `e40c89da8585c2190622cf1754208641ffdeaa3e9592eac53b4a2b50986bb7ee` | `21ef7ecb43876b21d64e12126db7735d879ed6cdf119a8b17ce1cc0970ce8b84` |
| `src/fx/weather/rain.js` | batch-1 | 7300 | `979f5401a0d32fedcb0d359de9dd1378f3e1c3ee26c86d0b29f4a8a6febae541` | `af054eb7622571dc63e765026c764d81bf17bd9f3d2ebdf6564d9b574ba0ee63` |

Re-verify a file and the whole document with:

```bash
git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:src/fx/holy/heal-aoe.js | sha256sum   # compare with the tables above
node work/oblique/samples/tools/sync-vendor-provenance.mjs --check           # whole tree + this document
```
