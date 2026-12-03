# Vendored pixelfx reference sources (provenance)

This directory contains the **side-view original** effect sources used by the horizontal reference
players (`/work/oblique/samples/index.mjs` → `createReferencePlayer`). They are unmodified copies of
[`patch-gg/pixelfx`](https://github.com/patch-gg/pixelfx) at the pinned commit used by this repository:

| field | value |
|---|---|
| upstream | `patch-gg/pixelfx` |
| commit | `5294518ce7c72e48b6100a744596e0acf57f2826` |
| license | MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez |
| local checkout of record | `references/pixelfx/` (gitignored, recreated by `node tools/setup.mjs`) |

## Files

Sizes/hashes below are of the **git blob content** (LF-normalised repo bytes, what `git show <commit>:<path>`
emits), not of the Windows working-tree checkout (`core.autocrlf=true` adds CRLF on checkout but the committed
bytes are identical). Verify `match=true` between the upstream commit and this directory's blobs with:

```bash
git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:src/fx/holy/heal-aoe.js | sha256sum
```

| file | upstream path | blob bytes | SHA-256 (16) |
|---|---|---:|---|
| `src/fx/holy/heal-aoe.js` | `src/fx/holy/heal-aoe.js` | 8071 | `f9e9d5523abdff4a` |
| `src/fx/holy/_lib.js` | `src/fx/holy/_lib.js` | 8983 | `6768e3763ff7c5d5` |
| `src/fx/moves/fireball-throw.js` | `src/fx/moves/fireball-throw.js` | 1941 | `7a8b4d21dd9fe702` |
| `src/fx/arcane/spell-charge.js` | `src/fx/arcane/spell-charge.js` | 7036 | `cc424b77b0b989a8` |
| `src/fx/arcane/_lib.js` | `src/fx/arcane/_lib.js` | 8608 | `08615fc869f6b6a1` |
| `src/fx/fire/fireball.js` | `src/fx/fire/fireball.js` | 6070 | `22b286d263274221` |
| `src/fx/fire/_lib.js` | `src/fx/fire/_lib.js` | 17250 | `ffa1d5e92b65c7bb` |
| `src/fx/explosions/small-explosion.js` | `src/fx/explosions/small-explosion.js` | 8733 | `86b8b0bc9ab75823` |
| `LICENSE` | `LICENSE` | 1093 | `0a77565a50c34628` |
| `NOTICE.md` | `NOTICE.md` | 620 | `d12932473f98b1a3` |

All ten blobs compare byte-for-byte (`Buffer.compare === 0`) against the pinned upstream commit.

`src/core/index.js` is **not** an upstream file — it is a small local shim (`export * from
"../../../../../../../runtime/core/index.js"`) that maps upstream's `../../core/index.js` import to the
repository runtime core. `runtime/core` is the repo's copy of the same upstream core (`docs/08-html-runtime.md`
§3.1/§3.3); it is byte-identical to upstream **except the documented 3-line `Painter.line(NaN)` finite-number
guard** (`patches/painter.js`, docs/08 §3.1), which the sandbox carries too. The vendored *effect* files above
are byte-identical to upstream, so the reference players run the exact upstream effect code on the same core
plus that one documented guard.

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

Re-verify a file with:

```bash
git -C references/pixelfx show 5294518ce7c72e48b6100a744596e0acf57f2826:src/fx/holy/heal-aoe.js \
  | sha256sum   # compare with the table above
```