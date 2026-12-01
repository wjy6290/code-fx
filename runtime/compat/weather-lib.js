// runtime/compat/weather-lib.js — compatibility shim for `fx/weather/cinder-drift.js`.
//
// Upstream pixelfx keeps shared weather helpers in `src/fx/weather/_lib.js`. Our repo's `fx/` tree is an
// overlay for that sandbox layout (`tools/setup.mjs` copies it into `work/pixelfx-sandbox/src/fx/`), so
// `_lib.js` itself lives only in the upstream checkout and is not copied into the repo. The runtime therefore
// serves this module in its place (see the import map in demo.html / runtime/README.md).
//
// `cinder-drift.js` imports exactly one symbol: `clip(painter, meta)`. Upstream's version returns a painter
// whose writes and glow are confined to the effect's canvas. The runtime frame is already exactly the effect's
// canvas (`frame.w/h === meta.size`), and core's `Painter.put/add/blendPx/glow` already bounds-check every
// write against that frame, so an identity `clip()` is pixel-identical for this effect — it only skips the
// upstream box fast-path that makes oversized glows cheaper. The glow falloff is otherwise the same code
// (`f = 1 - sqrt(d); f * f * k`).
//
// If a future effect imports more of `_lib.js`, copy upstream `src/fx/weather/_lib.js` (MIT, see NOTICE.md)
// into this folder instead and add its exports here.

/**
 * Return the painter unchanged. The frame already acts as the effect's clip box.
 * @param {object} painter a core Painter, already placed at the effect origin
 * @param {object} [_meta] the effect module's meta (unused; kept for upstream signature parity)
 */
export function clip(painter) {
  return painter;
}