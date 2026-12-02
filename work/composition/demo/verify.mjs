// Deterministic verification + contact sheets for the fireball-throw recomposition study.
//
// What this script does, in order:
//   1. Replays ORIGINAL (the upstream module, untouched) and the MIRROR of its chain literal; asserts every frame is
//      identical, which makes the mirror's child-level telemetry valid evidence for the upstream arrangement.
//   2. Replays the ADAPTED arrangement twice and asserts determinism (same seed + same time step = same frames).
//   3. Instruments both arrangements (wrapped child modules) and records, for every child: the frame it was created,
//      every frame it was drawn, its anchor (options.x/options.y at draw time) and the painter fade it received.
//   4. Asserts the three intended changes: one child's start/end time, one child's trajectory, one child replaced.
//   5. Audits whole-move end / loop-child cut / player-level stop() fade / seek replay / act dependency.
//   6. Compares both arrangements on ONE fixed 30fps frame grid: both rows replay at the same step and are paired by
//      the real frame number frame = round(t*fps), so no sparse time lookup can land on the wrong frame; labels are
//      formatted from frame/fps, never from the grid time. Assertions prove the pairing, the frame mapping and the
//      half-frame grid alignment.
//   7. Runs the SAME check list and count with and without --no-sheets; --no-sheets only skips PNG rendering.
//   8. Writes telemetry.json only after every assertion has run, then renders the sheets.
//
// Run: node work/composition/demo/verify.mjs            (assertions + PNG sheets, exit 0 = all assertions pass)
//      node work/composition/demo/verify.mjs --no-sheets (assertions only; same check list and count)

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createFrame,
  clearFrame,
  createFx,
  composite,
  painterFor,
  drawActor,
  stockActor,
  backdrop,
  actorAlphaOf,
  actTiming,
  actBounds,
  actSpan,
  createAct,
  chain,
} from "../../../references/pixelfx/src/core/index.js";
import { canvas, upscale, edgeFade, isScreen } from "../../../references/pixelfx/tools/lib/fxlib.mjs";
import {
  original,
  originalMirror,
  originalCues,
  adapted,
  adaptedNaive,
  adaptedCues,
  children,
  ORIGINAL_TIMING,
  ADAPTED_TIMING,
  SHIFT_THROW,
  SHIFT_HIT,
  ARRANGEMENT_DATA,
} from "./arrangements.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const WT = join(HERE, "..", "..", "..");
const TMP = join(WT, "work", "tmp", "composition");
const NO_SHEETS = process.argv.includes("--no-sheets");
const FPS = 30;

// One absolute time grid for both arrangements. Every column is sampled on the same 30fps frame in both rows.
const COMPARE_GRID = [0.3, 0.8, 1.1, 1.4, 1.7, 2.0, 2.5, 3.5];

mkdirSync(TMP, { recursive: true });

// ---------------------------------------------------------------- helpers ------------------------------------------------

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

function hashFrame(f) {
  let h = 2166136261 >>> 0;
  for (const buf of [f.color, f.light]) {
    for (let i = 0; i < buf.length; i++) {
      h ^= buf[i] >>> 0;
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h >>> 0;
}

function hashText(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const countLit = (f) => {
  let n = 0;
  for (let i = 0; i < f.color.length; i++) if (f.color[i] || f.light[i]) n++;
  return n;
};

/** Effect-only replay (both draw layers, no actor/backdrop) used for hashes, determinism and end/tail analysis. */
function replay(module, { seed = 1, fps = FPS, duration } = {}) {
  const meta = module.meta;
  const [W, H] = meta.size;
  const [OX, OY] = meta.origin;
  const inst = createFx(module, { x: OX, y: OY, seed });
  const n = Math.round((duration ?? meta.duration) * fps) + (meta.loop ? 0 : 1);
  const frame = createFrame(W, H);
  const stats = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) inst.update(1 / fps);
    clearFrame(frame);
    inst.draw(frame); // no layer => drawBack + draw
    stats.push({ i, t: i / fps, hash: hashFrame(frame), lit: countLit(frame) });
  }
  return { meta, n, stats };
}

/** Replay a module instrumented at the child level; returns child records keyed by short name. */
function replayInstrumented(cues, meta, { seed = 1, fps = FPS, duration, stopAt = null } = {}) {
  const clock = { frame: 0, fps };
  const recs = Object.fromEntries([...CHILD_NAMES.values()].map((k) => [k, { creates: [], draws: [] }]));
  const wrapped = cues.map((c) => ({ ...c, fx: wrapModule(c.fx, recs[CHILD_NAMES.get(c.fx)], clock) }));
  const module = { meta, create: chainModule(wrapped) };
  const [W, H] = meta.size;
  const [OX, OY] = meta.origin;
  const inst = createFx(module, { x: OX, y: OY, seed });
  const n = Math.round((duration ?? meta.duration) * fps) + (meta.loop ? 0 : 1);
  const frame = createFrame(W, H);
  const stats = [];
  let stoppedAt = null;
  for (let i = 0; i < n; i++) {
    clock.frame = i;
    if (i > 0) inst.update(1 / fps);
    if (stopAt !== null && stoppedAt === null && i / fps >= stopAt) {
      inst.stop();
      stoppedAt = i / fps;
    }
    clearFrame(frame);
    inst.draw(frame);
    stats.push({ i, t: i / fps, hash: hashFrame(frame), lit: countLit(frame) });
    if (stoppedAt !== null && i / fps >= stoppedAt + 0.35) break;
  }
  return { recs, stats, stoppedAt, done: inst.done() };
}

const CHILD_NAMES = new Map([
  [children.charge, "charge"],
  [children.fireball, "fireball"],
  [children.smallExplosion, "smallExplosion"],
  [children.groundSlam, "groundSlam"],
]);

// same core chain() the upstream move uses, called on wrapped child modules
const chainModule = (cues) => chain(cues);

function wrapModule(mod, rec, clock) {
  const wrapped = { ...mod, meta: mod.meta };
  const logDraw = (layer) => (p, tt, opts) => {
    rec.draws.push({
      frame: clock.frame,
      t: clock.frame / clock.fps,
      layer,
      tt,
      x: opts?.x,
      y: opts?.y,
      seed: opts?.seed,
      fade: p.fade,
      lightK: p.lightK,
    });
  };
  if (typeof mod.create === "function") {
    wrapped.create = (o) => {
      rec.creates.push({ frame: clock.frame, t: clock.frame / clock.fps, x: o.x, y: o.y, seed: o.seed });
      const impl = mod.create(o);
      const out = {};
      if (impl.update) out.update = (dt, opts) => impl.update(dt, opts);
      if (impl.drawBack) out.drawBack = (p, tt, opts) => (logDraw("back")(p, tt, opts), impl.drawBack(p, tt, opts));
      out.draw = (p, tt, opts) => (logDraw("front")(p, tt, opts), impl.draw(p, tt, opts));
      return out;
    };
  } else {
    wrapped.draw = (p, tt, opts) => (logDraw("front")(p, tt, opts), mod.draw(p, tt, opts));
    if (mod.drawBack) wrapped.drawBack = (p, tt, opts) => (logDraw("back")(p, tt, opts), mod.drawBack(p, tt, opts));
  }
  return wrapped;
}

/** First/last drawn frame and create record for one child. Pure-function children are created lazily by createFx,
 *  so their creation frame equals their first draw frame (chain draws right after creating). */
function childTimeline(rec) {
  const frames = [...new Set(rec.draws.map((d) => d.frame))].sort((a, b) => a - b);
  const create = rec.creates[0] ?? null;
  const first = create ? create.frame : frames[0];
  const last = frames[frames.length - 1];
  // pure-function children never call create; their seed arrives in the draw options instead
  const seed = create ? create.seed : rec.draws.find((d) => d.seed !== undefined)?.seed;
  return { first, last, frames, create, seed, draws: rec.draws };
}

function sampledDraw(rec, frame) {
  return rec.draws.find((d) => d.frame === frame) ?? null;
}

/** Replay `module` at a fixed fps and return the frame at round(t*fps) for each requested time.
 *
 *  Both arrangements in the comparison call this with the same fps and the same time grid, and the sampled frame is
 *  the real frame number from the replay (no sparse time list, no list-index fallback). Out-of-range times and times
 *  that are not within half a frame of the grid throw immediately: an empty column can never be silently filled with
 *  a different frame. Rendering mirrors selectedRender()'s `shown` path (backdrop + stand-in actor + edge fade) so the
 *  two rows are directly comparable. */
function gridReplay(module, times, { seed = 1, fps = FPS } = {}) {
  const meta = module.meta;
  const [W, H] = meta.size;
  const [OX, OY] = meta.origin;
  const total = Math.round(meta.duration * fps) + (meta.loop ? 0 : 1);
  const frames = times.map((gridT, j) => {
    if (!Number.isFinite(gridT) || gridT < 0) throw new Error(`grid[${j}]: bad sample time ${gridT}`);
    const frame = Math.round(gridT * fps);
    if (frame < 0 || frame >= total)
      throw new Error(`grid[${j}]: frame ${frame} outside replay 0..${total - 1} (${meta.duration}s @ ${fps}fps)`);
    if (Math.abs(frame / fps - gridT) > 0.5 / fps + 1e-9)
      throw new Error(`grid[${j}]: ${gridT}s is farther than half a ${fps}fps frame from frame ${frame}`);
    return { gridT, frame, time: frame / fps };
  });
  const byFrame = new Map();
  for (const f of frames) {
    if (!byFrame.has(f.frame)) byFrame.set(f.frame, []);
    byFrame.get(f.frame).push(f);
  }
  const bg = meta.bg === "none" ? null : backdrop(meta.bg, W, H, OY);
  const fadeEdges = !isScreen(meta);
  const inst = createFx(module, { x: OX, y: OY, seed });
  const actorObj = meta.actor ? inst.options.actor ?? stockActor() : null;
  const shown = createFrame(W, H);
  const renderCount = Math.max(...frames.map((f) => f.frame)) + 1;
  for (let i = 0; i < renderCount; i++) {
    if (i > 0) inst.update(1 / fps);
    if (!byFrame.has(i)) continue;
    clearFrame(shown);
    inst.draw(shown, "back");
    const tt = meta.loop ? inst.t % meta.duration : Math.min(inst.t, meta.duration);
    if (actorObj) drawActor(painterFor(shown).place(OX, OY, false), actorObj, actorAlphaOf(module, tt, inst.options));
    inst.draw(shown, "front");
    if (fadeEdges) edgeFade(shown);
    const color = composite(shown, new Uint8ClampedArray(W * H * 4), bg);
    for (const f of byFrame.get(i)) f.color = color;
  }
  return { w: W, h: H, total, frames };
}

// ---------------------------------------------------------------- deterministic replay --------------------------------

const originalReplay = replay(original);
const mirrorReplay = replay(originalMirror);
const adaptedReplay = replay(adapted);

const sameStats = (a, b) =>
  a.n === b.n && a.stats.every((s, i) => s.hash === b.stats[i].hash && s.lit === b.stats[i].lit);

check(
  "original upstream module == observation mirror (every frame)",
  sameStats(originalReplay, mirrorReplay),
  `${originalReplay.n} frames, hash ${originalReplay.stats[0].hash}..${originalReplay.stats.at(-1).hash}`,
);

const originalAgain = replay(original);
const adaptedAgain = replay(adapted);
check("determinism: original replayed twice", sameStats(originalReplay, originalAgain), "same seed 1, 30 fps");
check("determinism: adapted replayed twice", sameStats(adaptedReplay, adaptedAgain), "same seed 1, 30 fps");

// seek replay: rebuild from 0 and fast-forward k steps == sequential playback at frame k (player.seek semantics)
function seekHash(module, k, seed = 1, fps = FPS) {
  const [W, H] = module.meta.size;
  const [OX, OY] = module.meta.origin;
  const inst = createFx(module, { x: OX, y: OY, seed });
  const frame = createFrame(W, H);
  for (let i = 0; i < k; i++) inst.update(1 / fps);
  inst.draw(frame);
  return hashFrame(frame);
}
for (const [name, module, run] of [
  ["original", original, originalReplay],
  ["adapted", adapted, adaptedReplay],
]) {
  for (const k of [50, 120]) {
    const h = seekHash(module, k);
    check(`seek/replay: ${name} frame ${k} == sequential`, h === run.stats[k].hash, `hash ${h}`);
  }
}
// player-level stop(): createFx.stop() sets the outer painter fade, but every chain child draws through its own

const originalIns = replayInstrumented(originalCues, originalMirror.meta);
const adaptedIns = replayInstrumented(adaptedCues, adapted.meta);

const origCharge = childTimeline(originalIns.recs.charge);
const origFireball = childTimeline(originalIns.recs.fireball);
const origBlast = childTimeline(originalIns.recs.smallExplosion);
const adCharge = childTimeline(adaptedIns.recs.charge);
const adFireball = childTimeline(adaptedIns.recs.fireball);
const adBlast = childTimeline(adaptedIns.recs.groundSlam);

const frameOf = (t) => Math.ceil(t * FPS - 1e-9); // first frame whose time >= t

check(
  "original child creation frames match the upstream cue times (0.08 / 0.95 / 1.41)",
  origCharge.first === frameOf(ORIGINAL_TIMING.CHARGE_T) &&
    origFireball.first === frameOf(ORIGINAL_TIMING.THROW) &&
    origBlast.first === frameOf(ORIGINAL_TIMING.HIT),
  `charge ${origCharge.first}, fireball ${origFireball.first}, blast ${origBlast.first}`,
);
check(
  "adapted child creation frames follow the new cue times (0.08 / 1.35 / 1.975)",
  adCharge.first === frameOf(ORIGINAL_TIMING.CHARGE_T) &&
    adFireball.first === frameOf(ADAPTED_TIMING.THROW) &&
    adBlast.first === frameOf(ADAPTED_TIMING.HIT),
  `charge ${adCharge.first}, fireball ${adFireball.first}, blast ${adBlast.first}`,
);
check(
  "change 1: same charge module, later start/end (+0.4 s => +12 frames)",
  originalCues[0].fx === adaptedCues[0].fx &&
    adFireball.first - origFireball.first === Math.round(SHIFT_THROW * FPS) &&
    adCharge.last - origCharge.last === Math.round(SHIFT_THROW * FPS),
  `fireball start ${origFireball.first}->${adFireball.first}, charge last draw ${origCharge.last}->${adCharge.last}`,
);
check(
  "chain cuts loop children at cue.until without a stop() fade (charge/fireball meta.loop === true)",
  children.charge.meta.loop === true &&
    children.fireball.meta.loop === true &&
    origCharge.last === frameOf(ORIGINAL_TIMING.THROW) - 1 &&
    adCharge.last === frameOf(ADAPTED_TIMING.THROW) - 1 &&
    origFireball.last === frameOf(ORIGINAL_TIMING.HIT) - 1 &&
    adFireball.last === frameOf(ADAPTED_TIMING.HIT) - 1 &&
    sampledDraw(originalIns.recs.charge, origCharge.last).fade === 1,
  `charge last ${origCharge.last}/${adCharge.last}, fireball last ${origFireball.last}/${adFireball.last}, painter fade stays 1`,
);

// child seeds: chain assigns (moveSeed ?? 1) + cueIndex, so the same three cues keep seeds 1/2/3 in both arrangements
check(
  "child seeds are cue-index derived (1/2/3) and unchanged by the adaptation",
  origCharge.seed === 1 && origFireball.seed === 2 && origBlast.seed === 3 &&
    adCharge.seed === 1 && adFireball.seed === 2 && adBlast.seed === 3,
  `original ${origCharge.seed}/${origFireball.seed}/${origBlast.seed}, adapted ${adCharge.seed}/${adFireball.seed}/${adBlast.seed}`,
);

// change 2: trajectory. Sample the fireball child's actual draw anchors at evenly spaced frames of its lifetime.
function sampleByDraws(rec, count = 5) {
  const frames = [...new Set(rec.draws.map((d) => d.frame))].sort((a, b) => a - b);
  return Array.from({ length: count }, (_, k) => {
    const frame = frames[Math.round((k * (frames.length - 1)) / (count - 1))];
    const d = rec.draws.filter((x) => x.frame === frame).at(-1);
    return { frame, t: frame / FPS, x: d.x, y: d.y };
  });
}
const origPath = sampleByDraws(originalIns.recs.fireball);
const adPath = sampleByDraws(adaptedIns.recs.fireball);
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

const origPathOk = origPath.every((p) => {
  const u = (p.t - ORIGINAL_TIMING.THROW) / ORIGINAL_TIMING.FLY;
  return near(p.x, 64 + ORIGINAL_TIMING.START_X + (p.t - ORIGINAL_TIMING.THROW) * ORIGINAL_TIMING.SPEED) &&
    p.y === 198 + ORIGINAL_TIMING.Y && u >= 0 && u <= 1;
});
const adPathOk = adPath.every((p) => {
  const u = (p.t - ADAPTED_TIMING.THROW) / ADAPTED_TIMING.FLY;
  return near(p.x, 64 + ADAPTED_TIMING.START_X + (p.t - ADAPTED_TIMING.THROW) * ADAPTED_TIMING.SPEED) &&
    near(p.y, 198 + ADAPTED_TIMING.Y - ADAPTED_TIMING.ARC * Math.sin(Math.PI * u)) && u >= 0 && u <= 1;
});
const origSpeed = (origPath.at(-1).x - origPath[0].x) / (origPath.at(-1).t - origPath[0].t);
const adSpeed = (adPath.at(-1).x - adPath[0].x) / (adPath.at(-1).t - adPath[0].t);
const adY = adPath.map((p) => p.y);
check(
  "change 2: fireball trajectory changes (straight line @340 px/s -> arc @240 px/s)",
  origPathOk && adPathOk &&
    near(origSpeed, ORIGINAL_TIMING.SPEED, 0.6) &&
    near(adSpeed, ADAPTED_TIMING.SPEED, 0.6) &&
    Math.max(...adY) - Math.min(...adY) >= 9 &&
    adPath[0].x > origPath[0].x + 8,
  `original ${origSpeed.toFixed(1)} px/s y=${origPath[0].y}; adapted ${adSpeed.toFixed(1)} px/s y ${Math.min(...adY)}..${Math.max(...adY)} (x ${adPath[0].x}..${adPath.at(-1).x})`,
);

// change 3: replacement
check(
  "change 3: cue 3 module replaced (small-explosion -> ground-slam), cue index kept",
  adaptedCues[2].fx === children.groundSlam &&
    originalCues[2].fx === children.smallExplosion &&
    adaptedCues.length === originalCues.length,
  `cue[2] module identity, seeds ${origBlast.seed}/${adBlast.seed}`,
);

// ---------------------------------------------------------------- act dependency -------------------------------------------

const origTiming = actTiming(original);
const adTiming = actTiming(adapted);
const naiveTiming = actTiming(adaptedNaive);
check(
  "act hit is shifted with the chain: 1.41 -> 1.975 s",
  Math.abs(origTiming.hits[0].t - ORIGINAL_TIMING.HIT) < 1e-9 &&
    Math.abs(adTiming.hits[0].t - ADAPTED_TIMING.HIT) < 1e-9,
  `original ${origTiming.hits[0].t}, adapted ${adTiming.hits[0].t}`,
);
check(
  "reusing the upstream act unshifted would desync the hit by 0.565 s",
  Math.abs(naiveTiming.hits[0].t - ORIGINAL_TIMING.HIT) < 1e-9 &&
    Math.abs(ADAPTED_TIMING.HIT - naiveTiming.hits[0].t - SHIFT_HIT) < 1e-9,
  `naive hit ${naiveTiming.hits[0].t} vs blast ${ADAPTED_TIMING.HIT} => mismatch ${(ADAPTED_TIMING.HIT - naiveTiming.hits[0].t).toFixed(3)} s`,
);
const adPoses = adapted.act.poses.map((p) => p[0]);
check(
  "adapted act keys are monotonic and end exactly at the new duration",
  adPoses.every((t, i) => i === 0 || t > adPoses[i - 1]) &&
    Math.abs(adPoses.at(-1) - ADAPTED_TIMING.DURATION) < 1e-9 &&
    adPoses[0] === original.act.poses[0][0],
  `keys ${adPoses[0]}..${adPoses.at(-1)}, span ${actSpan(adapted).to}`,
);

// ---------------------------------------------------------------- end / stop / tail --------------------------------------

/** Step a fresh instance at the render frame rate until done() flips. A one-shot's done() is `t >= duration`, so the
 *  first step that satisfies it necessarily lands in [duration, duration + 1/fps) — that is the real tolerance here,
 *  and the detail text below reports exactly that instead of a misleading `t <= duration`. */
function stepUntilDone(module, fps = FPS, limit = 30) {
  const inst = createFx(module, { x: module.meta.origin[0], y: module.meta.origin[1], seed: 1 });
  let t = 0;
  const dt = 1 / fps;
  while (!inst.done() && t < limit) {
    inst.update(dt);
    t += dt;
  }
  return { done: inst.done(), t, dt, firstStep: t - dt < module.meta.duration };
}
const origEnd = stepUntilDone(original);
const adEnd = stepUntilDone(adapted);
const endsWithinOneStep = (r, duration) => r.done && r.firstStep && r.t >= duration - 1e-12 && r.t <= duration + r.dt + 1e-12;
check(
  "whole move ends on the first 30fps step at/after meta.duration (6.81 / 7.375 s)",
  endsWithinOneStep(origEnd, original.meta.duration) && endsWithinOneStep(adEnd, adapted.meta.duration),
  `original done at ${origEnd.t.toFixed(3)}s (first 30fps step >= duration ${original.meta.duration.toFixed(3)}s; ` +
    `tolerance 1/${FPS}s), adapted done at ${adEnd.t.toFixed(3)}s (first 30fps step >= duration ` +
    `${adapted.meta.duration.toFixed(3)}s; tolerance 1/${FPS}s)`,
);

// player-level stop(): createFx.stop() sets the outer painter fade, but every chain child draws through its own
// createFx (fresh painter, fade = 1), so the fade is not propagated to child pixels.
const stopIns = replayInstrumented(originalCues, originalMirror.meta, { stopAt: 2.0 });
const stopRec = stopIns.recs.smallExplosion.draws.filter((d) => d.t >= 2.0 && d.t < 2.35);
check(
  "player stop() fade does not reach chain children (child painter fade stays 1)",
  stopIns.stoppedAt !== null &&
    stopRec.length > 0 &&
    stopRec.every((d) => d.fade === 1) &&
    stopIns.stats.filter((s) => s.t > 2.0 && s.lit > 0).length > 0,
  `outer fade would be <1 after stop; child draws saw fade ${[...new Set(stopRec.map((d) => d.fade))].join("/")}`,
);
check(
  "stop() ends the whole move after the 0.3 s fade window without cutting children early",
  stopIns.done,
  `stopped at ${stopIns.stoppedAt?.toFixed(2)} s, stopped-run last frame ${stopIns.stats.at(-1).t.toFixed(2)} s, lit=${stopIns.stats.at(-1).lit}`,
);

// outer light option is also not propagated: every chain child resets painter.lightK from its own options, so
// changing the move's `light` leaves child pixels unchanged (a composition boundary worth knowing).
function replayLight(module, light) {
  const [W, H] = module.meta.size;
  const [OX, OY] = module.meta.origin;
  const inst = createFx(module, { x: OX, y: OY, seed: 1, light });
  const frame = createFrame(W, H);
  const hashes = [];
  for (let i = 0; i < Math.round(module.meta.duration * FPS) + 1; i++) {
    if (i > 0) inst.update(1 / FPS);
    clearFrame(frame);
    inst.draw(frame);
    hashes.push(hashFrame(frame));
  }
  return hashes;
}
const lightOff = replayLight(original, 0);
const lightOn = replayLight(original, 1);
check(
  "move-level light option does not reach chain children (lightK reset per child)",
  lightOff.length === lightOn.length && lightOff.every((h, i) => h === lightOn[i]),
  `${lightOff.length} frames identical with light=0 vs light=1`,
);

const lastLit = (run) => run.stats.filter((s) => s.lit > 0).at(-1)?.i ?? -1;
const origLastLit = lastLit(originalReplay);
const adLastLit = lastLit(adaptedReplay);
check(
  "replacement changes the visible tail (upstream blast 5.4 s vs ground-slam 3.2 s)",
  origLastLit - adLastLit >= 20,
  `last frame with pixels: original ${origLastLit} (${(origLastLit / FPS).toFixed(2)} s), adapted ${adLastLit} (${(adLastLit / FPS).toFixed(2)} s)`,
);

// ---------------------------------------------------------------- keyframe comparison -------------------------------------

// Both rows are replayed from 0 at the same fixed 30fps step and sampled by the same frame formula. The frames are
// generated for the PNG as well, so the assertions below validate exactly what compare-keyframes.png contains.
const originalCompare = gridReplay(original, COMPARE_GRID);
const adaptedCompare = gridReplay(adapted, COMPARE_GRID);
const compareColumns = COMPARE_GRID.map((gridT, j) => ({
  gridT,
  original: originalCompare.frames[j],
  adapted: adaptedCompare.frames[j],
}));

const pairedOk = compareColumns.every(({ original: a, adapted: b }) =>
  a.frame === b.frame && Math.abs(a.time - b.time) < 1e-9 && Math.abs(a.time - a.frame / FPS) < 1e-12 && Math.abs(b.time - b.frame / FPS) < 1e-12,
);
check(
  "compare-keyframes: both rows show the same real frame and time in every column",
  pairedOk,
  `${compareColumns.length} columns, frames [${compareColumns.map((c) => c.original.frame).join(", ")}], ` +
    `times [${compareColumns.map((c) => c.original.time.toFixed(3)).join(", ")}] s`,
);

const gridMapOk = compareColumns.every(({ gridT, original: a, adapted: b }) =>
  [
    [a, originalCompare.total],
    [b, adaptedCompare.total],
  ].every(
    ([f, total]) =>
      f.frame === Math.round(gridT * FPS) &&
      Math.abs(f.frame / FPS - gridT) <= 1 / (2 * FPS) &&
      f.frame >= 0 &&
      f.frame < total,
  ),
);
const gridDrift = Math.max(
  ...compareColumns.flatMap(({ gridT, original: a, adapted: b }) => [a, b].map((f) => Math.abs(f.frame / FPS - gridT))),
);
check(
  "compare-keyframes: sampled frame numbers are round(grid_t*30fps) and within half a frame",
  gridMapOk,
  `frame = round(grid_t*${FPS}); max |frame/${FPS} - grid_t| = ${gridDrift.toExponential(2)} s <= 1/${2 * FPS}s`,
);

// ---------------------------------------------------------------- standalone children --------------------------------------

// Standalone playability is a replay-only fact, so these four checks run in both modes; only the sheet rendering below
// is skipped by --no-sheets. This keeps the check list and count identical between the two modes.
const standaloneChildren = [
  ["charge", children.charge],
  ["fireball", children.fireball],
  ["small-explosion", children.smallExplosion],
  ["ground-slam", children.groundSlam],
];
for (const [name, mod] of standaloneChildren) {
  const standalone = replay(mod);
  check(
    `standalone: ${name} renders on its own`,
    standalone.stats.some((s) => s.lit > 0),
    `${standalone.stats.filter((s) => s.lit > 0).length}/${standalone.n} frames with pixels`,
  );
}

// ---------------------------------------------------------------- contact sheets -----------------------------------------

function selectedRender(module, { seed = 1, fps = 15, times = [], actor = true } = {}) {
  const meta = module.meta;
  const [W, H] = meta.size;
  const [OX, OY] = meta.origin;
  const bg = meta.bg === "none" ? null : backdrop(meta.bg, W, H, OY);
  const fadeEdges = !isScreen(meta);
  const inst = createFx(module, { x: OX, y: OY, seed });
  const actorObj = meta.actor && actor ? inst.options.actor ?? stockActor() : null;
  const n = Math.round(meta.duration * fps) + (meta.loop ? 0 : 1);
  const wanted = new Set(times.map((t) => Math.min(n - 1, Math.round(t * fps))));
  const shown = createFrame(W, H);
  const bare = createFrame(W, H);
  const selected = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) inst.update(1 / fps);
    clearFrame(shown);
    clearFrame(bare);
    inst.draw(bare);
    inst.draw(shown, "back");
    const tt = meta.loop ? inst.t % meta.duration : Math.min(inst.t, meta.duration);
    if (actorObj) drawActor(painterFor(shown).place(OX, OY, false), actorObj, actorAlphaOf(module, tt, inst.options));
    inst.draw(shown, "front");
    if (fadeEdges) {
      edgeFade(bare);
      edgeFade(shown);
    }
    if (wanted.has(i)) selected.push({ i, t: i / fps, color: composite(shown, new Uint8ClampedArray(W * H * 4), bg) });
  }
  return { w: W, h: H, selected };
}

function sheet(title, r, { zoom = 2, cols = 6, pad = 8, label = 16, head = 24 } = {}) {
  const frames = r.selected;
  const cw = r.w * zoom;
  const ch = r.h * zoom;
  const rows = Math.ceil(frames.length / cols);
  const img = canvas(pad + cols * (cw + pad), head + rows * (ch + label + pad) + pad);
  img.text(title, pad, 8, 2);
  frames.forEach((f, j) => {
    const x = pad + (j % cols) * (cw + pad);
    const y = head + Math.floor(j / cols) * (ch + label + pad);
    img.text(`${f.t.toFixed(2)}s`, x, y, 2, [150, 144, 170]);
    img.paste(upscale(f.color, r.w, r.h, zoom), cw, ch, x, y + label);
  });
  return img.png();
}

/** The two-row keyframe comparison: TOP = upstream original, BOTTOM = adapted, same 30fps frames. Column labels are
 *  formatted from the sampled frame time (frame/fps), not from the requested grid time. */
function compareSheet(columns, { pad = 8, gutter = 104, gap = 8, labelH = 18, head = 24, cw = 356, ch = 244 } = {}) {
  const x0 = pad + gutter;
  const topLabelY = head;
  const topImgY = topLabelY + labelH;
  const botLabelY = topImgY + ch + gap;
  const botImgY = botLabelY + labelH;
  const img = canvas(x0 + columns.length * cw + (columns.length - 1) * gap + pad, botImgY + ch + pad);
  const label = (f) => `${(f.frame / FPS).toFixed(3)}s  f${f.frame}`;
  img.text("Fireball throw: one fixed 30 fps frame grid - top = upstream original, bottom = adapted", pad, 6, 2);
  img.text("ORIGINAL", pad, topLabelY + 2, 2, [200, 196, 214]);
  img.text("ADAPTED", pad, botLabelY + 2, 2, [200, 196, 214]);
  columns.forEach(({ original: a, adapted: b }, j) => {
    const x = x0 + j * (cw + gap);
    img.text(label(a), x, topLabelY, 2, [150, 144, 170]);
    img.paste(upscale(a.color, cw, ch, 1), cw, ch, x, topImgY);
    img.text(label(b), x, botLabelY, 2, [150, 144, 170]);
    img.paste(upscale(b.color, cw, ch, 1), cw, ch, x, botImgY);
  });
  return img.png();
}

function actSelected(module, { seed = 1, fps = 20, times = [], pad = 6 } = {}) {
  const b = actBounds(module);
  const w = b.x1 - b.x0 + pad * 2;
  const h = b.y1 - b.y0 + pad * 2;
  const X = pad - b.x0;
  const Y = pad - b.y0;
  const frame = createFrame(w, h);
  const meta = module.meta;
  const bg = meta.bg === "none" ? null : backdrop(meta.bg, w, h, Y);
  const act = createAct(module, { x: X, y: Y, seed });
  const span = actSpan(module);
  const n = Math.ceil((span.to - span.from) * fps);
  const wanted = new Map(times.map((t) => [Math.round((t - span.from) * fps), t]));
  const selected = [];
  for (let i = 0; i <= n && !act.done(); i++) {
    if (i > 0) act.update(1 / fps);
    clearFrame(frame);
    act.draw(frame, { body: true, target: true });
    if (wanted.has(i)) selected.push({ t: act.t, color: composite(frame, new Uint8ClampedArray(w * h * 4), bg) });
  }
  return { w, h, selected };
}

const childTimes = (d) => [0.1, 0.3, 0.6, Math.min(1.0, d - 0.1), Math.min(1.5, d - 0.1), d - 0.05];

const artifacts = {
  contactOriginal: join(TMP, "contact-original.png"),
  contactAdapted: join(TMP, "contact-adapted.png"),
  compareKeyframes: join(TMP, "compare-keyframes.png"),
  actOriginal: join(TMP, "act-original.png"),
  actAdapted: join(TMP, "act-adapted.png"),
  actNaive: join(TMP, "act-naive.png"),
  children: Object.fromEntries(standaloneChildren.map(([name]) => [name, join(TMP, `child-${name}.png`)])),
};
let sheetsRendered = false;

if (!NO_SHEETS) {
  const t0 = Date.now();
  const origEffect = selectedRender(original, { fps: 15, times: [0.2, 0.6, 0.95, 1.1, 1.3, 1.5, 2.0, 3.0, 4.5, 6.0] });
  const adEffect = selectedRender(adapted, { fps: 15, times: [0.2, 0.6, 1.35, 1.5, 1.7, 1.9, 2.0, 2.3, 3.0, 4.5] });
  writeFileSync(artifacts.contactOriginal, sheet("ORIGINAL  pixelfx:moves/fireball-throw  (upstream, untouched)", origEffect, { zoom: 2, cols: 5 }));
  writeFileSync(artifacts.contactAdapted, sheet("ADAPTED  longer charge / arcing fireball / ground-slam replacement", adEffect, { zoom: 2, cols: 5 }));

  writeFileSync(artifacts.compareKeyframes, compareSheet(compareColumns));

  // act performance sheets: original / adapted (shifted act) / adapted with the upstream act reused unchanged
  const actTimes = [0.3, 0.8, 1.2, 1.5, 1.8, 2.1, 2.6, 3.6, 5.0, 6.5];
  const actOrig = actSelected(original, { times: actTimes });
  const actAd = actSelected(adapted, { times: actTimes });
  const actNaive = actSelected(adaptedNaive, { times: actTimes });
  writeFileSync(artifacts.actOriginal, sheet("ACT original (upstream): hit at 1.41s", actOrig, { zoom: 2, cols: 5 }));
  writeFileSync(artifacts.actAdapted, sheet("ACT adapted (act keys shifted +0.4/+0.565s): hit at 1.975s", actAd, { zoom: 2, cols: 5 }));
  writeFileSync(artifacts.actNaive, sheet("ACT naive: adapted chain + upstream act (hit at 1.41s, 0.565s early)", actNaive, { zoom: 2, cols: 5 }));

  for (const [name, mod] of standaloneChildren) {
    const r = selectedRender(mod, { fps: 10, times: childTimes(mod.meta.duration), actor: true });
    writeFileSync(artifacts.children[name], sheet(`STANDALONE child: pixelfx ${name}`, r, { zoom: 3, cols: 6 }));
  }
  sheetsRendered = true;
  console.log(`[sheets] rendered in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${TMP}`);
}

// ---------------------------------------------------------------- telemetry report ----------------------------------------
// Written only after every assertion above ran, in both modes. `assertions` carries the full count and an order-stable
// hash of the check names so the sheets / --no-sheets runs can be compared line for line.

const failed = checks.filter((c) => !c.ok);
const passed = checks.length - failed.length;
const checkListHash = hashText(checks.map((c) => c.name).join("\n"));
const telemetryPath = join(TMP, "telemetry.json");

const telemetry = {
  source: ARRANGEMENT_DATA.source,
  commit: ARRANGEMENT_DATA.commit,
  fps: FPS,
  seed: 1,
  node: process.version,
  mode: NO_SHEETS ? "no-sheets" : "sheets",
  canvas: ARRANGEMENT_DATA.canvas,
  assertions: {
    total: checks.length,
    passed,
    failed: failed.length,
    checkListHash,
    // same list is required in both modes; verify.mjs builds it unconditionally, only PNG work is skipped
    modeIndependent: true,
  },
  compareKeyframes: {
    fps: FPS,
    grid: compareColumns.map(({ gridT, original: a, adapted: b }) => ({
      gridT,
      original: { frame: a.frame, time: a.time },
      adapted: { frame: b.frame, time: b.time },
    })),
  },
  artifacts: { dir: TMP, sheetsGenerated: sheetsRendered, telemetry: telemetryPath, ...artifacts },
  original: {
    duration: original.meta.duration,
    frames: originalReplay.n,
    children: {
      charge: { module: "pixelfx:arcane/spell-charge", loop: true, firstFrame: origCharge.first, lastFrame: origCharge.last, seed: origCharge.seed },
      fireball: { module: "pixelfx:fire/fireball", loop: true, firstFrame: origFireball.first, lastFrame: origFireball.last, seed: origFireball.seed, path: origPath },
      blast: { module: "pixelfx:explosions/small-explosion", loop: false, firstFrame: origBlast.first, lastFrame: origBlast.last, seed: origBlast.seed },
    },
    lastLitFrame: origLastLit,
    endAt: origEnd.t,
  },
  adapted: {
    duration: adapted.meta.duration,
    frames: adaptedReplay.n,
    children: {
      charge: { module: "pixelfx:arcane/spell-charge", loop: true, firstFrame: adCharge.first, lastFrame: adCharge.last, seed: adCharge.seed },
      fireball: { module: "pixelfx:fire/fireball", loop: true, firstFrame: adFireball.first, lastFrame: adFireball.last, seed: adFireball.seed, path: adPath },
      blast: { module: "pixelfx:impacts/ground-slam", loop: false, firstFrame: adBlast.first, lastFrame: adBlast.last, seed: adBlast.seed },
    },
    lastLitFrame: adLastLit,
    endAt: adEnd.t,
    act: { hit0: adTiming.hits[0].t, shiftHits: SHIFT_HIT, shiftThrow: SHIFT_THROW },
  },
  naiveAct: { hit0: naiveTiming.hits[0].t, mismatch: ADAPTED_TIMING.HIT - naiveTiming.hits[0].t },
  checks,
};
writeFileSync(telemetryPath, JSON.stringify(telemetry, null, 2));

// ---------------------------------------------------------------- report --------------------------------------------------

for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}  ${c.detail ? `(${c.detail})` : ""}`);
console.log(`\n${passed}/${checks.length} checks passed (mode: ${NO_SHEETS ? "no-sheets" : "sheets"}, list ${checkListHash.toString(16)})`);
console.log(`telemetry -> ${telemetryPath} (${checks.length} checks, ${compareColumns.length} compare columns)`);
if (sheetsRendered) console.log(`sheets -> ${TMP}`);
console.log(JSON.stringify({ original: telemetry.original.children, adapted: telemetry.adapted.children, tails: [origLastLit, adLastLit], naive: telemetry.naiveAct }, null, 2));
if (failed.length) {
  console.error(`\n${failed.length} FAILED check(s)`);
  process.exit(1);
}