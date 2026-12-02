// Recomposition study for pixelfx:moves/fireball-throw.
//
// The upstream move module is imported *unmodified* and used as-is (ORIGINAL). The adapted arrangement below is a new
// chain() built from the same child effect modules, changing exactly three things:
//   1. one child's start/end time  (charge/Spell charge: until 0.95s -> 1.35s; the fireball therefore starts later)
//   2. one child's position/trajectory (fireball: start x 28 -> 40, speed 340 -> 240, straight line -> arc)
//   3. one child replaced by another standalone effect (small-explosion -> impacts/ground-slam)
// The character act is shifted with the same time deltas, because the move's body performance is authored per move
// (see adaptedAct below) - without that shift the body would flinch at the old hit time.
//
// Everything else (child modules, chain() semantics, meta fields, seeds) is reused from upstream. Both arrangements
// are instance-compatible: createFx(module, { seed }) draws them frame by frame.

import * as fireballThrow from "../../../references/pixelfx/src/fx/moves/fireball-throw.js";
import * as charge from "../../../references/pixelfx/src/fx/arcane/spell-charge.js";
import * as fireball from "../../../references/pixelfx/src/fx/fire/fireball.js";
import * as smallExplosion from "../../../references/pixelfx/src/fx/explosions/small-explosion.js";
import * as groundSlam from "../../../references/pixelfx/src/fx/impacts/ground-slam.js";
import { chain, PAL } from "../../../references/pixelfx/src/core/index.js";

// --- upstream numbers, copied from src/fx/moves/fireball-throw.js:9 --------------------------------
export const ORIGINAL_TIMING = Object.freeze({
  THROW: 0.95, // fireball-throw.js:9
  FLY: 0.46, // fireball-throw.js:9
  HIT: 1.41, // THROW + FLY
  SPEED: 340, // fireball-throw.js:9
  TX: 190, // fireball-throw.js:9
  START_X: 28, // fireball-throw.js:51  x: (t) => 28 + (t - THROW) * SPEED
  Y: -22, // fireball-throw.js:51
  CHARGE_T: 0.08, // fireball-throw.js:48
  DURATION: 1.41 + 5.4, // fireball-throw.js:15  HIT + 5.4
});

// --- adapted numbers, this study's edits ----------------------------------------------------------
export const ADAPTED_TIMING = {
  THROW: 1.35, // +0.4s: the charge is held longer (same child module, different `until`)
  SPEED: 240,
  START_X: 40,
  TX: 190,
  Y: -22,
  ARC: 10, // px the fireball bows upward mid-flight
  DURATION_RECOVERY: 5.4, // keep upstream's recovery budget so the act tail is comparable
};

ADAPTED_TIMING.FLY = (ADAPTED_TIMING.TX - ADAPTED_TIMING.START_X) / ADAPTED_TIMING.SPEED; // 0.625
ADAPTED_TIMING.HIT = ADAPTED_TIMING.THROW + ADAPTED_TIMING.FLY; // 1.975
ADAPTED_TIMING.DURATION = ADAPTED_TIMING.HIT + ADAPTED_TIMING.DURATION_RECOVERY; // 7.375
Object.freeze(ADAPTED_TIMING);

export const SHIFT_THROW = ADAPTED_TIMING.THROW - ORIGINAL_TIMING.THROW; // +0.4
export const SHIFT_HIT = ADAPTED_TIMING.HIT - ORIGINAL_TIMING.HIT; // +0.565

// --- original: the upstream module itself ---------------------------------------------------------
export const original = fireballThrow;

// An observation mirror of the upstream chain literal (fireball-throw.js:47-51). It exists only so the
// verification harness can wrap child modules and record creation times / anchors. verify.mjs asserts that
// rendering it is frame-identical to rendering the upstream module, so the mirror's telemetry is valid
// evidence for the untouched upstream arrangement.
export const originalCues = [
  { fx: charge, t: ORIGINAL_TIMING.CHARGE_T, until: ORIGINAL_TIMING.THROW, palette: PAL.fire },
  {
    fx: fireball,
    t: ORIGINAL_TIMING.THROW,
    until: ORIGINAL_TIMING.HIT,
    x: (t) => ORIGINAL_TIMING.START_X + (t - ORIGINAL_TIMING.THROW) * ORIGINAL_TIMING.SPEED,
    y: ORIGINAL_TIMING.Y,
  },
  { fx: smallExplosion, t: ORIGINAL_TIMING.HIT, x: ORIGINAL_TIMING.TX },
];

export const originalMirror = {
  meta: fireballThrow.meta,
  act: fireballThrow.act,
  create: chain(originalCues),
};

// --- adapted: same sub-effect modules, new arrangement ---------------------------------------------
export const adaptedCues = [
  // child 1: SAME module as upstream, only `until` changes (0.95 -> 1.35). chain() maps start/end to the
  // child instance lifecycle: it is created at t=0.08 and removed the first frame t >= 1.35 (hard cut, no fade).
  { fx: charge, t: ORIGINAL_TIMING.CHARGE_T, until: ADAPTED_TIMING.THROW, palette: PAL.fire },
  // child 2: SAME module as upstream, start time + position function changed: slower, arcing flight to TX.
  {
    fx: fireball,
    t: ADAPTED_TIMING.THROW,
    until: ADAPTED_TIMING.HIT,
    x: (t) => ADAPTED_TIMING.START_X + (t - ADAPTED_TIMING.THROW) * ADAPTED_TIMING.SPEED,
    y: (t) => ADAPTED_TIMING.Y - ADAPTED_TIMING.ARC * Math.sin((Math.PI * (t - ADAPTED_TIMING.THROW)) / ADAPTED_TIMING.FLY),
  },
  // child 3: REPLACED by another independently playable effect (impacts/ground-slam instead of
  // explosions/small-explosion). It keeps the cue index (2), so chain() derives the same child seed (3).
  { fx: groundSlam, t: ADAPTED_TIMING.HIT, x: ADAPTED_TIMING.TX },
];

export const adaptedCuesForData = [
  { effect: "pixelfx:arcane/spell-charge", entry: "src/fx/arcane/spell-charge.js", t: ORIGINAL_TIMING.CHARGE_T, until: ADAPTED_TIMING.THROW, x: 0, y: 0, options: { palette: "PAL.fire" } },
  {
    effect: "pixelfx:fire/fireball",
    entry: "src/fx/fire/fireball.js",
    t: ADAPTED_TIMING.THROW,
    until: ADAPTED_TIMING.HIT,
    x: "(t) => 40 + (t - 1.35) * 240",
    y: "(t) => -22 - 10 * sin(PI * (t - 1.35) / 0.625)",
    options: {},
  },
  { effect: "pixelfx:impacts/ground-slam", entry: "src/fx/impacts/ground-slam.js", t: ADAPTED_TIMING.HIT, until: null, x: ADAPTED_TIMING.TX, y: 0, options: {} },
];

// --- act: shifted with the same deltas ------------------------------------------------------------
// A child's timing is data inside chain(); the body performance is data inside act. Changing the chain without
// shifting act would desync them: this is the act dependency the report calls out.
const shiftKeyTime = (t) => (t >= ORIGINAL_TIMING.HIT ? t + SHIFT_HIT : t >= ORIGINAL_TIMING.THROW ? t + SHIFT_THROW : t);

export const adaptedAct = {
  target: { ...fireballThrow.act.target },
  poses: fireballThrow.act.poses.map(([t, pose, how]) => [shiftKeyTime(t), pose, how]),
  hits: fireballThrow.act.hits.map((h) => ({ ...h, t: shiftKeyTime(h.t) })),
  dust: fireballThrow.act.dust.map((d) => ({ ...d, t: shiftKeyTime(d.t) })),
};

// The "naive" variant keeps the upstream act untouched while using the adapted chain: body flinches 0.565 s
// before the (replaced) blast lands. Rendered only as the counter-example for the act-dependency section.
export const adaptedNaiveAct = fireballThrow.act;

export const adapted = {
  meta: {
    ...fireballThrow.meta,
    name: "Fireball throw (recomposed)",
    desc: "Same three child effects re-arranged: a longer charge, a slower arcing fireball, and a ground-slam impact instead of the fire blast.",
    duration: ADAPTED_TIMING.DURATION,
    tags: [...fireballThrow.meta.tags, "composition-study"],
  },
  act: adaptedAct,
  create: chain(adaptedCues),
};

export const adaptedNaive = { meta: adapted.meta, act: adaptedNaiveAct, create: adapted.create };

// --- child modules, exported so verification can prove standalone playability and module identity -----
export const children = Object.freeze({
  charge,
  fireball,
  smallExplosion,
  groundSlam,
});

// Minimal arrangement data (the reusable part of this study): child id, start/end, anchor or trajectory,
// option overrides, and which chain() fields actually control each of those.
export const ARRANGEMENT_DATA = {
  source: "pixelfx:moves/fireball-throw",
  commit: "5294518ce7c72e48b6100a744596e0acf57f2826",
  seed: 1,
  fps: 30,
  canvas: { size: [356, 244], origin: [64, 198] },
  original: {
    duration: ORIGINAL_TIMING.DURATION,
    cues: [
      { child: "pixelfx:arcane/spell-charge", entry: "src/fx/arcane/spell-charge.js", t: 0.08, until: 0.95, x: 0, y: 0, options: { palette: "PAL.fire" }, controls: ["start", "end", "position"], standalone: true, loop: true },
      { child: "pixelfx:fire/fireball", entry: "src/fx/fire/fireball.js", t: 0.95, until: 1.41, x: "28 + (t-0.95)*340", y: "-22", controls: ["start", "end", "position", "lifecycle"], standalone: true, loop: true },
      { child: "pixelfx:explosions/small-explosion", entry: "src/fx/explosions/small-explosion.js", t: 1.41, until: null, x: 190, y: 0, controls: ["start", "position"], standalone: true, loop: false },
    ],
  },
  adapted: {
    duration: ADAPTED_TIMING.DURATION,
    cues: adaptedCuesForData,
    changes: [
      { kind: "timing", child: "pixelfx:arcane/spell-charge", from: { until: 0.95 }, to: { until: 1.35 }, alsoMoves: [{ child: "pixelfx:fire/fireball", from: { t: 0.95 }, to: { t: 1.35 } }] },
      { kind: "trajectory", child: "pixelfx:fire/fireball", from: { x: "28 + (t-0.95)*340", y: "-22" }, to: { x: "40 + (t-1.35)*240", y: "-22 - 10*sin(PI*(t-1.35)/0.625)" } },
      { kind: "replace", child: "pixelfx:explosions/small-explosion", with: "pixelfx:impacts/ground-slam", cueIndex: 2, note: "same cue index => same derived seed 3" },
    ],
    actShift: { THROW: "+0.4s", HIT: "+0.565s" },
  },
  controls: {
    start: "cue.t",
    end: "cue.until (hard removal; chain never calls child.stop())",
    position: "cue.x / cue.y: number or function of move time, child-local px; painted at move origin",
    anchor: "child meta.origin (fixed per module) + cue.x/y; chain adds the move origin and flip sign",
    lifecycle: "createFx(child) from its own t=0; loop children are cut by until without fade, one-shots run to done() or until",
    seed: "chain assigns seed = (moveSeed ?? 1) + cueIndex (chain.js:11)",
    palette: "cue option, resolved by child resolveOptions (fit() resamples ramps)",
  },
};