// runtime/effects.js — the effect registry the runtime hands to games.
//
// This module only re-exports the effect modules from `fx/` (no copies: the single source of truth stays in
// `fx/`), so a repo change can never drift from the gallery/sandbox build. Effect ids follow the repo
// convention `<category>/<name>` and are the same ids the gallery, `check.mjs` and `sprite-sheets.mjs` use.
//
// Resolution note: the `fx/*.js` files import core as `../../core/index.js` because they are authored for the
// pixelfx sandbox layout (`src/fx/<cat>/<name>.js` -> `src/core/`). Browsers (and runtime/test.mjs in Node)
// map that URL onto `runtime/core/` with the import map documented in runtime/README.md; without it the static
// imports below fail to resolve. This is the only layout quirk of the runtime.

import * as thousandSwords from "../fx/moves/thousand-swords.js";
import * as splinterBurst from "../fx/impacts/splinter-burst.js";
import * as cinderDrift from "../fx/weather/cinder-drift.js";
import { PAL } from "./core/index.js";

/** Every effect shipped with this repo, keyed by its stable id. */
export const EFFECTS = Object.freeze({
  "moves/thousand-swords": thousandSwords,
  "weather/cinder-drift": cinderDrift,
  "impacts/splinter-burst": splinterBurst,
});

/**
 * Build a fresh `Map<id, effectModule>` for `player.registerAll()`.
 * @param {Record<string, object>} [modules] override for tests / games that add their own effects
 * @returns {Map<string, object>}
 */
export function createRegistry(modules = EFFECTS) {
  const registry = new Map();
  for (const [id, mod] of Object.entries(modules)) {
    if (!mod || typeof mod !== "object" || !mod.meta) throw new Error(`createRegistry: "${id}" is not a pixelfx effect module (missing meta)`);
    if (!mod.meta.size || mod.meta.size.length !== 2) throw new Error(`createRegistry: "${id}".meta.size must be [w, h]`);
    registry.set(id, mod);
  }
  return registry;
}

/**
 * The palette ramps built into core (`fire`, `ice`, `poison`, `gold`, `candy`, ...), for palette pickers.
 * Pass any of these (or your own array of hex strings) to `player.play(..., { palette })` / `setPalette()`.
 * `createFx` resamples a ramp to the length the effect declares, so a 7-step ramp is safe for an 8-step effect.
 */
export const PALETTES = Object.freeze(Object.fromEntries(Object.entries(PAL).map(([name, ramp]) => [name, Object.freeze([...ramp])])));

/** Ids of the effects in `EFFECTS`, in a stable order. */
export const EFFECT_IDS = Object.freeze(Object.keys(EFFECTS));