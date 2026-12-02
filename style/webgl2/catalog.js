// Gallery / host entry point for the WebGL2 realistic style line.
//
// Importing this module is side-effect free: no DOM access, no canvas, no WebGL context — the gallery build can
// import it in Node to read metadata, and the host only pays for a context when it calls `create()` for a card
// that is actually visible on screen.
//
// Contract (see API.md): each entry exposes
//   create({ canvas, seed, palette }) => { render(t), dispose(), ...debug helpers }
// and `render(t)` is a pure function of (seed, palette, canvas size, t), so the host may seek, replay and reverse
// time freely. t outside [0, duration) paints a fully transparent frame.

import { createInstance } from "./base/engine.js";
import { FxError, FX_ERROR } from "./base/errors.js";
import { LIGHTNING_DEF } from "./effects/lightning-strike.js";
import { FIREBALL_DEF } from "./effects/fireball-throw.js";

/** Build the `create` closure for one effect definition (lazy: no context until the host calls it). */
function makeCreate(def) {
  return function create({ canvas, seed, palette } = {}) {
    return createInstance(def, { canvas, seed, palette });
  };
}

function entryFrom(def, { tags, referenceEffectId }) {
  return {
    id: def.id,
    name: def.name,
    category: def.category,
    duration: def.duration,
    loop: false,
    size: [def.design[0], def.design[1]],
    origin: [def.origin[0], def.origin[1]],
    tags,
    referenceEffectId,
    create: makeCreate(def),
    // Optional host metadata (not required by the gallery contract): defaults the preview uses, and the named
    // palettes accepted by `create({ palette })`.
    defaultSeed: def.defaultSeed,
    defaultPalette: def.defaultPalette,
    palettes: def.palettes,
  };
}

export const entries = [
  entryFrom(LIGHTNING_DEF, {
    tags: ["lightning", "electric", "storm", "strike", "ground", "impact", "one-shot", "realistic", "webgl2"],
    referenceEffectId: "pixelfx:lightning/lightning-strike",
  }),
  entryFrom(FIREBALL_DEF, {
    tags: ["fire", "fireball", "projectile", "throw", "spell", "impact", "one-shot", "realistic", "webgl2"],
    referenceEffectId: "pixelfx:moves/fireball-throw",
  }),
];

/** Named palettes per entry id; hosts may pass a name or an array of #rrggbb strings to `create`. */
export const PALETTES = Object.freeze(
  Object.fromEntries(entries.map((e) => [e.id, Object.freeze({ ...e.palettes })]))
);

/** Effect definitions (internal; used by the verify harness to poke at anchors/durations without a context). */
export const definitions = Object.freeze(
  Object.fromEntries([
    [LIGHTNING_DEF.id, LIGHTNING_DEF],
    [FIREBALL_DEF.id, FIREBALL_DEF],
  ])
);

export { FxError, FX_ERROR };