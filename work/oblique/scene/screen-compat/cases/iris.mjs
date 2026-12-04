// iris-regression — the batch-1 screen-compat precedent, now driven by the generalized G10 harness.
// This does not replace `test/iris-compat.test.mjs` (57 deep checks on the iris-specific page helpers); it
// proves the generalized placement/composite/keep-UID contract also holds for the case that established it.
import * as iris from "../../../samples/vendor/pixelfx/src/fx/transitions/iris.js";
import { defineCase, phaseTable } from "../define.mjs";

const D = iris.meta.duration; // 2.2 s

export const cases = [
  defineCase({
    uid: "pixelfx:transitions/iris",
    group: "iris-regression",
    module: iris,
    vendorPath: "work/oblique/samples/vendor/pixelfx/src/fx/transitions/iris.js",
    referencePath: "references/pixelfx/src/fx/transitions/iris.js",
    seed: 1,
    keyTimes: [
      { t: 0, label: "start: hole open wide, no ink" },
      { t: 0.62, label: "close: hole reaches held radius RS=24" },
      { t: 0.99, label: "shut: fully inked screen" },
      { t: 1.2, label: "pop: flash pops the hole open" },
      { t: 1.75, label: "open: hole covers the screen again" },
      { t: 2.19, label: "end: overlay cleared" },
    ],
    timings: Object.freeze({ duration: D, close: 0.62, snap: 0.9, shut: 0.99, pop: 1.2, open: 1.75, rimRadius: 24, rimWidth: 5, glow: 16, focus: [...iris.meta.options.focus] }),
    sourceConstants: [
      { key: "CLOSE", value: 0.62 },
      { key: "SNAP", value: 0.9 },
      { key: "SHUT", value: 0.99 },
      { key: "POP", value: 1.2 },
      { key: "OPEN", value: 1.75 },
      { key: "RS", value: 24 },
      { key: "RW", value: 5 },
      { key: "GLO", value: 16 },
    ],
    phases: phaseTable(D, [
      ["closing", 0.62],
      ["holding", 0.99],
      ["shut", 1.2],
      ["reopening", 1.75],
    ]),
    record: {
      category: "transitions",
      tags: ["transition", "screen", "iris"],
      provenance: "iris-compat.mjs generalized as the G10 harness regression case",
      derivation: "closing ends CLOSE=0.62s; held/snapping until SHUT=0.99s; SHUT..POP=0.99..1.2s fully inked; reopening POP..OPEN=1.2..1.75s; overlay clear at duration 2.2s",
    },
    expectations: [
      { t: 0, label: "start: overlay fully transparent (hole open wide)", coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0.01] }, probes: [{ x: 160, y: 100, alpha: [0, 0] }, { x: 8, y: 8, alpha: [0, 0] }], composite: { sceneVisibleRatio: [0.98, 1] } },
      {
        t: 0.5,
        label: "closing: ink outside the hole, spotlight inside",
        coverage: { opaqueRatio: [0.85, 1] },
        probes: [
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 160, y: 100, alpha: [1, 199] },
        ],
        composite: { hiddenRatio: [0.85, 1] },
      },
      {
        t: 1.05,
        label: "shut window: the whole screen is opaque ink",
        coverage: { opaqueRatio: [1, 1] },
        probes: [
          { x: 160, y: 100, alpha: [250, 255] },
          { x: 8, y: 8, alpha: [250, 255] },
          { x: 311, y: 171, alpha: [250, 255] },
        ],
        composite: { hiddenRatio: [1, 1] },
      },
      {
        t: 1.5,
        label: "reopening: the hole races out, the scene shows again",
        coverage: { opaqueRatio: [0, 0.1] },
        probes: [{ x: 160, y: 100, alpha: [0, 32] }],
        composite: { sceneVisibleRatio: [0.85, 1] },
      },
      { t: 1.9, label: "finished: overlay cleared, scene untouched", coverage: { opaqueRatio: [0, 0], translucentRatio: [0, 0] }, composite: { exactSceneRatio: [0.99, 1] } },
    ],
  }),
];