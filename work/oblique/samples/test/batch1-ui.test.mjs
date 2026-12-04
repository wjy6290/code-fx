// Batch-1 acceptance suite — character-pixel / screen-text group.
//
//   node "<worktree>\work\oblique\samples\test\batch1-ui.test.mjs"
//
// Covers the two batch-1 oblique samples that need the new host capabilities end to end, through the *real* gallery
// scene host (`work/oblique/scene/index.mjs` via ./scene-support.mjs):
//
//   disintegrate (pixelfx:spawn/disintegrate)
//     * the caster body is taken over by a single `replaceActor:"caster"` item: the host frame equals the recorded
//       takeover plan pixel-for-pixel and never paints the original actor sprite (proven against a no-effect probe
//       frame that does draw the sprite);
//     * every flying mote spawns from an exact character pixel of the host's `characterPixels("caster", ...)`
//       snapshot, and its spawn time is exactly the moment that pixel leaves the surviving set (top-down peel);
//     * surviving count is monotonically non-increasing, the top edge moves down and the bottom edge never grows
//       (the body is eaten from the crown down), then everything is gone before the tail;
//     * the legacy-host degradation (no characterPixels) is a pure particle dissolve, no actor takeover.
//
//   damage-number (pixelfx:ui/damage-number)
//     * the glyph item is `layer:"screen"`, drawn with lib/pixel.mjs pixelText: every glyph fill is an integer
//       scale×scale axis-aligned cell and the normalized glyph pattern is identical at all 8 facings (upright);
//     * the number pops from the projected `resolveAnchor("target","hit",hitTime)` point (≤1px), then rises, lands,
//       hops and fades; glyph pixel count is > 0 on mid frames and 0 after the one-shot duration;
//     * the hit spark / ring / number are screen UI drawn after the world pass.
//
// Plus the shared contract checks (interface, determinism, jump-to-time, 8 facings, integer pixels, one-shot tail,
// side-view original reference player through runtime/player.js under the DOM stub).

import { pathToFileURL } from "node:url";
import * as disintegrate from "../fx/disintegrate.mjs";
import * as damageNumber from "../fx/damage-number.mjs";
import * as upstreamDisintegrate from "../vendor/pixelfx/src/fx/spawn/disintegrate.js";
import * as upstreamDamageNumber from "../vendor/pixelfx/src/fx/ui/damage-number.js";
import { createHarness, nowMs } from "./harness.mjs";
import {
  DEFAULT_FACING,
  EIGHT_DIRECTIONS,
  createSceneHost,
  hashAt,
  nonIntegerFills,
  pixelAt,
} from "./scene-support.mjs";
import { createFakeCtx } from "./fake-ctx.mjs";
import { createActorRegistry, recordCharacterPixels } from "../../scene/index.mjs";
import { createFakeCanvas, hashBuffer, installDomStub, lastCompositedImage } from "./dom-stub.mjs";

export const title = "batch-1 character-pixel/text (disintegrate + damage-number)";

const SAMPLES = Object.freeze([disintegrate, damageNumber]);
const host = createSceneHost();
const registry = createActorRegistry({});
const PROJECT = host.api.project;
const SNAP_T = disintegrate.debug.snapshotTime;

/** The same `characterPixels(actor, time)` capability the scene host injects, wired for an explicit facing. */
function capability(facing) {
  return (actorId, time) => recordCharacterPixels({ actorId, facing, time, registry });
}

function disOptions(facing = DEFAULT_FACING, seed = disintegrate.defaultSeed) {
  return { seed, facing, resolveAnchor: host.api.resolveAnchor, characterPixels: capability(facing) };
}

function dmgOptions(facing = DEFAULT_FACING, seed = damageNumber.defaultSeed, extra = {}) {
  return { seed, facing, resolveAnchor: host.api.resolveAnchor, ...extra };
}

const fillsOf = (calls) => calls.filter((call) => call.op === "fillRect");

/** The last paint per design pixel from a recorded fill list. */
function lastPaintMap(fills) {
  const map = new Map();
  for (const call of fills) {
    const w = Math.max(1, Math.round(call.w));
    const h = Math.max(1, Math.round(call.h));
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        map.set(`${Math.round(call.x) + dx},${Math.round(call.y) + dy}`, { color: call.color, alpha: call.alpha });
      }
    }
  }
  return map;
}

/** Draw one plan item onto a recording context (exact fills the host will paint for it). */
function drawItem(item, project = PROJECT) {
  const probe = createFakeCtx({ width: 320, height: 180 });
  item.draw(probe, project);
  return fillsOf(probe.calls);
}

const screenItem = (plan, id) => plan.screen.find((entry) => entry.id === id) ?? null;

/** Count pixels of a frame whose last paint differs from the backdrop-only (no-effect) frame. */
const effectPixels = (image) => {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const count of counts.values()) mode = Math.max(mode, count);
  return image.width * image.height - mode;
};

export async function run(h) {
  // =============================================================================================
  // 1. shared interface + determinism + one-shot contract
  // =============================================================================================
  h.section("shared contract: interface / determinism / jump-to-time / integer pixels / tail");

  for (const sample of SAMPLES) {
    const label = sample.id;
    h.check(typeof sample.id === "string" && sample.id.length > 0, `[${label}] id is a non-empty string`);
    h.check(typeof sample.name === "string" && sample.name.length >= 2, `[${label}] Chinese name is present (${sample.name})`);
    h.check(/^pixelfx:.+/.test(sample.referenceEffectId), `[${label}] referenceEffectId points at the upstream pixelfx original (${sample.referenceEffectId})`);
    h.check(Number.isFinite(sample.duration) && sample.duration > 0, `[${label}] duration is a positive finite number (${sample.duration}s)`);
    h.check(sample.loop === false, `[${label}] is a one-shot (loop === false)`);
    h.check(typeof sample.frameAt === "function", `[${label}] exports frameAt(t, ctx)`);
    h.check(typeof sample.createReferencePlayer === "function", `[${label}] exports createReferencePlayer()`);
    h.check(Number.isFinite(sample.defaultSeed), `[${label}] exports an integer defaultSeed`);
    h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `[${label}] 4–7 keyframes (${sample.keyframes.length})`);
    h.check(sample.keyframes[0].t >= 0 && sample.keyframes.at(-1).t <= sample.duration, `[${label}] keyframes are inside [0, duration]`);
    h.check(typeof sample.debug === "object" && sample.debug !== null, `[${label}] exports debug telemetry hooks`);
  }

  for (const sample of SAMPLES) {
    const label = sample.id;
    const mid = sample === disintegrate ? 0.8 : 0.6;
    const once = hashAt(host, sample, mid, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    const twice = hashAt(host, sample, mid, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    h.check(once === twice, `[${label}] same (t, seed, facing) renders an identical frame hash (${once.toString(16)})`);

    // out-of-order evaluation (jump to a beat after visiting other beats) equals a direct jump
    for (const t of [0.15, 0.62, 0.33, 1.4]) hashAt(host, sample, t, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    const jump = hashAt(host, sample, 0.33, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    const direct = hashAt(host, sample, 0.33, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    h.check(jump === direct, `[${label}] jumping to 0.33s after visiting other beats equals the direct frame`);

    const negativeItems = sample.frameAt(-1, dmgOptionsFor(sample));
    const zeroItems = sample.frameAt(0, dmgOptionsFor(sample));
    h.check(negativeItems.length === zeroItems.length && negativeItems.every((item, i) => item.id === zeroItems[i].id) && drawItem(negativeItems[0]).length === drawItem(zeroItems[0]).length, `[${label}] t < 0 clamps to the first frame`);
  }

  // 8 facings: every direction renders, and the direction-sensitive sample really changes with facing
  for (const sample of SAMPLES) {
    const label = sample.id;
    const t = sample === disintegrate ? 0.7 : 0.5;
    const hashes = [];
    let nonEmpty = 0;
    for (const direction of EIGHT_DIRECTIONS) {
      const frame = host.render(sample, t, { seed: sample.defaultSeed, facing: direction.facing, debug: false });
      hashes.push(frame.hash);
      if (frame.fills.length > 0) nonEmpty += 1;
    }
    h.check(nonEmpty === 8, `[${label}] renders a non-empty frame at all 8 facings (${nonEmpty}/8)`);
    if (sample === disintegrate) {
      h.check(new Set(hashes).size >= 6, `[${label}] facing changes the committed body pose (${new Set(hashes).size}/8 distinct frame hashes)`);
    }
  }

  // integer pixel fills at representative times
  for (const sample of SAMPLES) {
    const label = sample.id;
    const times = sample === disintegrate ? [0, 0.2, 0.45, 0.8, 1.3, 2.4] : [0, 0.02, 0.1, 0.4, 0.9];
    let fractional = 0;
    for (const t of times) fractional += nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed, facing: DEFAULT_FACING })).length;
    h.check(fractional === 0, `[${label}] every fillRect lands on whole design pixels at ${times.length} sample times`);
  }

  // one-shot tail: content just before the end, empty at/after the duration
  for (const sample of SAMPLES) {
    const label = sample.id;
    const epsilon = sample === disintegrate ? 0.0001 : 0.000001;
    const tail = sample.frameAt(sample.duration - epsilon, dmgOptionsFor(sample));
    h.check(Array.isArray(tail) && tail.length > 0, `[${label}] duration-ε still returns items (${tail.length})`);
    h.check(sample.frameAt(sample.duration, dmgOptionsFor(sample)).length === 0, `[${label}] returns [] at 1× duration`);
    h.check(sample.frameAt(sample.duration + 1, dmgOptionsFor(sample)).length === 0, `[${label}] returns [] after the one-shot ends`);
  }

  // performance: frameAt + scene render stay comfortably under the ~40ms Node budget
  for (const sample of SAMPLES) {
    const started = nowMs();
    const n = 12;
    for (let i = 0; i < n; i += 1) host.render(sample, (i / n) * sample.duration, { seed: sample.defaultSeed, facing: DEFAULT_FACING });
    const avg = (nowMs() - started) / n;
    h.check(avg < 40, `[${sample.id}] frameAt + host render averages ${avg.toFixed(2)}ms (< 40ms)`);
  }

  // =============================================================================================
  // 2. disintegrate — character-pixel takeover
  // =============================================================================================
  h.section("disintegrate: characterPixels snapshot / replaceActor takeover / exact spawn pixels / top-down peel");

  const facing = DEFAULT_FACING;
  const disOpts = disOptions(facing);
  const snapshot = disintegrate.debug.snapshotOf(disOpts);
  const recorded = recordCharacterPixels({ actorId: "caster", facing, time: SNAP_T, registry });
  const recordedByCoord = new Map(recorded.pixels.map((point) => [`${point.x},${point.y}`, point.color]));

  h.check(snapshot.source === "characterPixels", "disintegrate: the body takeover reads the host capability ctx.characterPixels(\"caster\", snapshotTime)");
  h.check(snapshot.pixels.length > 100 && snapshot.bounds && snapshot.bounds.height >= 20, `disintegrate: the recorded caster body has real pixel mass (${snapshot.pixels.length} px, ${snapshot.bounds.width}x${snapshot.bounds.height})`);
  let snapshotExact = snapshot.pixels.length === recorded.pixels.length;
  for (const point of snapshot.pixels) {
    if (recordedByCoord.get(`${point.x},${point.y}`) !== point.color) snapshotExact = false;
  }
  h.check(snapshotExact, "disintegrate: debug snapshot is pixel/colour identical to the host's own recordCharacterPixels output");
  h.check(Object.isFrozen(disintegrate.debug.timeline) && disintegrate.debug.timeline.snapshotTime === SNAP_T, "disintegrate: the body pose is committed at a fixed snapshot time (no per-frame breathing jitter)");

  // legacy-host degradation: no characterPixels capability -> pure particle dissolve, no takeover
  const fallbackItems = disintegrate.frameAt(0.6, { seed: disintegrate.defaultSeed, facing, resolveAnchor: host.api.resolveAnchor });
  h.check(fallbackItems.length > 0, "disintegrate: without the capability the sample still draws (fallback frame is non-empty)");
  h.check(fallbackItems.every((item) => item.replaceActor === undefined), "disintegrate: the legacy-host fallback does NOT replace the actor sprite (pure particle dissolve)");
  h.check(disintegrate.debug.snapshotOf({ seed: disintegrate.defaultSeed, facing, resolveAnchor: host.api.resolveAnchor }).source === "fallback", "disintegrate: debug reports source=\"fallback\" when the capability is absent");
  const throwing = () => {
    throw new Error("legacy host");
  };
  h.check(disintegrate.frameAt(0.6, { seed: disintegrate.defaultSeed, facing, resolveAnchor: host.api.resolveAnchor, characterPixels: throwing }).length > 0, "disintegrate: a throwing capability is caught and degrades to the fallback");

  // takeover structure in the real plan: exactly one replacement item, caster slot marked replaced
  const bodyEntryTimes = [0.1, 0.5, 1.2, 2.4];
  let takeoverOk = true;
  let casterSuppressed = true;
  for (const t of bodyEntryTimes) {
    const plan = host.render(disintegrate, t, { seed: disintegrate.defaultSeed, facing }).plan;
    const casterEntry = plan.entries.find((entry) => entry.actorId === "caster");
    const replaceItems = plan.items.all.filter((item) => item.replaceActor !== undefined);
    if (!casterEntry || casterEntry.replaced !== true) casterSuppressed = false;
    if (replaceItems.length !== 1 || replaceItems[0].replaceActor !== "caster") takeoverOk = false;
    const targetEntry = plan.entries.find((entry) => entry.actorId === "target");
    if (!targetEntry || targetEntry.replaced !== false) casterSuppressed = false;
    if (plan.order.filter((label) => label === "caster").length !== 1) casterSuppressed = false;
  }
  h.check(takeoverOk, "disintegrate: exactly one world item declares replaceActor:\"caster\" at every beat");
  h.check(casterSuppressed, "disintegrate: the caster's depth slot is marked replaced===true (and the target slot is untouched)");

  // the host frame equals the takeover plan pixel-for-pixel (no hidden/split rendering of the body)
  let parityCoords = 0;
  let parityMismatch = 0;
  for (const t of [0, 0.2, 0.45, 0.5, 0.8, 1.2]) {
    const frame = host.render(disintegrate, t, { seed: disintegrate.defaultSeed, facing });
    const expected = lastPaintMap(disintegrate.debug.paintAt(t, disOpts, PROJECT));
    parityCoords += expected.size;
    for (const [key, want] of expected) {
      const got = pixelAt(frame, ...key.split(",").map(Number));
      if (!got || got.color !== want.color || Math.abs(got.alpha - want.alpha) > 1e-9) parityMismatch += 1;
    }
  }
  h.check(parityMismatch === 0, `disintegrate: the rendered host frame equals the recorded takeover plan pixel-for-pixel (${parityCoords} painted coords, 0 mismatches)`);

  // at the charge beat every recorded body pixel is painted by the takeover (the body is really taken over)
  const chargePlan = lastPaintMap(disintegrate.debug.paintAt(0.2, disOpts, PROJECT));
  let chargeCovered = 0;
  for (const [key] of recordedByCoord) if (chargePlan.has(key)) chargeCovered += 1;
  h.check(chargeCovered === recordedByCoord.size, `disintegrate: at 0.2s the takeover paints all ${recordedByCoord.size} recorded caster pixels`);
  const chargeAlive = disintegrate.debug.survivalAt(0.2, disOpts).count;
  h.check(chargeAlive === recordedByCoord.size, "disintegrate: at 0.2s no body pixel has been peeled yet");

  // the original sprite must really be suppressed: compare against a no-effect probe that lets the host draw it
  const noEffectProbe = {
    id: "reference-actor-probe",
    name: "actor probe",
    referenceEffectId: "pixelfx:spawn/disintegrate",
    duration: disintegrate.duration,
    loop: false,
    frameAt: () => [],
    createReferencePlayer: () => ({ render() {}, dispose() {} }),
  };
  for (const t of [0.45, 1.6]) {
    const frame = host.render(disintegrate, t, { seed: disintegrate.defaultSeed, facing });
    let originalPixelsPainted = 0;
    for (const [key, color] of recordedByCoord) {
      const got = pixelAt(frame, ...key.split(",").map(Number));
      if (got && got.color === color) originalPixelsPainted += 1;
    }
    const probeFrame = host.render(noEffectProbe, t, { seed: disintegrate.defaultSeed, facing });
    let probePixelsPainted = 0;
    for (const [key, color] of recordedByCoord) {
      const got = pixelAt(probeFrame, ...key.split(",").map(Number));
      if (got && got.color === color) probePixelsPainted += 1;
    }
    h.check(probePixelsPainted > 100, `disintegrate: no-effect probe frame at ${t}s does draw the caster sprite (${probePixelsPainted} recorded pixels) — the suppression check is meaningful`);
    h.check(originalPixelsPainted === 0, `disintegrate: at ${t}s the host draws 0 original caster sprite pixels (replaceActor suppresses the sprite, not drawn twice)`);
  }

  // every mote spawns from an exact recorded character pixel, at the instant that pixel is peeled off
  const model = disintegrate.debug.buildBody(disOpts);
  const spawns = disintegrate.debug.spawns(disOpts);
  h.check(spawns.length === recordedByCoord.size, `disintegrate: one mote per recorded character pixel (${spawns.length})`);
  let spawnOnPixel = true;
  let spawnAtRemoval = true;
  for (const mote of spawns) {
    const key = `${mote.spawnX},${mote.spawnY}`;
    if (!recordedByCoord.has(key)) spawnOnPixel = false;
    if (recordedByCoord.get(key) !== mote.color) spawnOnPixel = false;
    // the pixel is still on the body just before the mote's spawn time, and gone just after it
    const before = disintegrate.debug.survivalAt(mote.spawnT - 1e-6, disOpts).pixels.some((p) => p.x === mote.spawnX && p.y === mote.spawnY);
    const after = disintegrate.debug.survivalAt(mote.spawnT + 1e-6, disOpts).pixels.some((p) => p.x === mote.spawnX && p.y === mote.spawnY);
    if (!before || after) spawnAtRemoval = false;
  }
  h.check(spawnOnPixel, "disintegrate: every flying mote's spawn position is an exact pixel of the recorded characterPixels body (position + colour)");
  h.check(spawnAtRemoval, "disintegrate: every mote spawn time is exactly the moment its own body pixel leaves the surviving set");
  const spawnTimes = spawns.map((mote) => mote.spawnT);
  h.check(Math.min(...spawnTimes) >= disintegrate.debug.timeline.peelStart, "disintegrate: no mote spawns before the peel starts");
  h.check(Math.max(...spawnTimes) <= disintegrate.debug.timeline.peelStart + disintegrate.debug.timeline.peel + 1e-9, "disintegrate: the whole body lets go within the 1.2s peel window");
  const releasedByFront = spawns.every((mote) => disintegrate.debug.frontAt(mote.spawnT) >= mote.key - 1e-9);
  h.check(releasedByFront, "disintegrate: every spawn time matches the peel front reaching that pixel's key (analytic front)");

  // "for several t": the particles already in the air all still point at a recorded character pixel
  let flyingContained = true;
  let flyingChecked = 0;
  for (const t of [0.7, 1.0, 1.3, 1.6]) {
    for (const mote of model.pixels) {
      const age = t - mote.spawnT;
      if (age < 0 || age > mote.life) continue;
      flyingChecked += 1;
      if (!recordedByCoord.has(`${mote.x},${mote.y}`)) flyingContained = false;
    }
  }
  h.check(flyingContained && flyingChecked > 200, `disintegrate: all ${flyingChecked} mote-frames across 4 mid times spawn from recorded character pixels`);

  // flying-core paint style: a released mote is a light point with its own cooled colour and fade alpha. The old
  // code called pixel(ctx, x, y) bare, so every core inherited the fillStyle/globalAlpha left by the previous
  // mote's trail or glow (the dissolve collapsed onto one shared, washed-out style). moteCoresAt records the actual
  // fillRect style per core — it must equal the intended moteAt colour/alpha.
  const coreTimes = [0.7, 1.0, 1.3, 1.6];
  const coreTraces = coreTimes.map((t) => disintegrate.debug.moteCoresAt(t, disOpts, PROJECT));
  let coresChecked = 0;
  let coresInherited = 0;
  let coreExample = "";
  for (const cores of coreTraces) {
    for (const core of cores) {
      coresChecked += 1;
      const ownsStyle = core.color === core.intendedColor && Math.abs(core.alpha - core.intendedAlpha) <= 1e-9;
      if (!ownsStyle) {
        coresInherited += 1;
        if (!coreExample) coreExample = `#${core.index} recorded ${core.color}@${core.alpha.toFixed(2)} vs intended ${core.intendedColor}@${core.intendedAlpha.toFixed(2)}`;
      }
    }
  }
  h.check(
    coresChecked > 200 && coresInherited === 0,
    `disintegrate: every airborne core paints its own cooled colour + fade alpha (${coresChecked} core fills across ${coreTimes.length} times, ${coresInherited} inherited${coreExample ? `, first ${coreExample}` : ""})`,
  );
  // adjacent cores with different intended colours/alphas must not collapse onto one inherited recorded style
  const coreTrace10 = coreTraces[1];
  let adjacentPairs = 0;
  let adjacentInherited = 0;
  for (let i = 1; i < coreTrace10.length; i += 1) {
    const previous = coreTrace10[i - 1];
    const current = coreTrace10[i];
    const intendedDiffers =
      previous.intendedColor !== current.intendedColor || Math.abs(previous.intendedAlpha - current.intendedAlpha) > 1e-9;
    if (!intendedDiffers) continue;
    adjacentPairs += 1;
    const currentOwns = current.color === current.intendedColor && Math.abs(current.alpha - current.intendedAlpha) <= 1e-9;
    const collapsed = previous.color === current.color && Math.abs(previous.alpha - current.alpha) <= 1e-9;
    if (!currentOwns || collapsed) adjacentInherited += 1;
  }
  h.check(
    adjacentPairs > 30 && adjacentInherited === 0,
    `disintegrate: ${adjacentPairs} adjacent cores with different colours/alphas each record their own fill style (${adjacentInherited} inherited/collapsed at t=1.0s)`,
  );
  // end-to-end: every intended core colour/alpha really reaches the host frame (the recorded fill is the intended
  // one, so this is the same evidence at the rendered-frame level — the old build only happened to match the
  // handful of cores whose inherited style coincided with their own)
  let hostCoreFills = 0;
  let hostCoresOk = 0;
  for (const t of [0.8, 1.1, 1.5]) {
    const frame = host.render(disintegrate, t, { seed: disintegrate.defaultSeed, facing });
    const recordedFills = new Set(frame.fills.map((call) => `${Math.round(call.x)},${Math.round(call.y)},${call.color},${Math.round(call.alpha * 1e9)}`));
    for (const core of disintegrate.debug.moteCoresAt(t, disOpts, PROJECT)) {
      hostCoreFills += 1;
      if (recordedFills.has(`${core.x},${core.y},${core.intendedColor},${Math.round(core.intendedAlpha * 1e9)}`)) hostCoresOk += 1;
    }
  }
  h.check(
    hostCoreFills > 200 && hostCoresOk === hostCoreFills,
    `disintegrate: the real host frame paints every core with its intended colour/alpha (${hostCoresOk}/${hostCoreFills} core fills across 3 frames)`,
  );
  // the converging charge streaks' flying heads are their own hot particles too (no inherited streak colour)
  const chargeCorePlan = disintegrate.debug.paintAt(0.2, disOpts, PROJECT);
  const chargeWhiteHeads = chargeCorePlan.filter((call) => call.color === "#ffffff" && call.alpha >= 0.85).length;
  h.check(chargeWhiteHeads >= 4, `disintegrate: the charge streak heads set their own white-hot style (${chargeWhiteHeads} white head fills at 0.2s, not the streak body colour)`);

  // top-down peel: count never grows, the top edge moves down, the bottom edge never grows, all gone by 1.7s
  const survivalTimes = Array.from({ length: 61 }, (_, i) => 0.45 + i * (1.3 / 60));
  let previous = null;
  let countMonotone = true;
  let topMovesDown = true;
  let bottomNeverGrows = true;
  let removedGrows = true;
  let removedSet = new Set();
  let strictlyDecreased = 0;
  let heightStrictlyDecreased = 0;
  let previousHeight = null;
  let firstCount = null;
  for (const t of survivalTimes) {
    const state = disintegrate.debug.survivalAt(t, disOpts);
    if (firstCount === null) firstCount = state.count;
    const alive = new Set(state.pixels.map((point) => `${point.x},${point.y}`));
    for (const key of alive) if (removedSet.has(key)) topMovesDown = false; // no resurrection
    const removedNow = new Set(model.pixels.map((point) => `${point.x},${point.y}`).filter((key) => !alive.has(key)));
    if (removedNow.size < removedSet.size) removedGrows = false;
    removedSet = removedNow;
    const height = state.count ? state.maxY - state.minY + 1 : 0;
    if (previousHeight !== null && height < previousHeight) heightStrictlyDecreased += 1;
    previousHeight = height;
    if (previous) {
      if (state.count > previous.count) countMonotone = false;
      if (state.count < previous.count) strictlyDecreased += 1;
      if (previous.minY !== null && state.minY !== null && state.minY < previous.minY) topMovesDown = false;
      if (previous.maxY !== null && state.maxY !== null && state.maxY > previous.maxY) bottomNeverGrows = false;
    }
    previous = state;
  }
  h.check(firstCount === recordedByCoord.size, `disintegrate: the whole body is intact when the peel starts (${firstCount} px)`);
  h.check(countMonotone && strictlyDecreased > 20, `disintegrate: surviving pixel count is monotonically non-increasing and shrinks at ${strictlyDecreased}/60 sampled steps`);
  h.check(topMovesDown && removedGrows, "disintegrate: the peel shrinks the body from the top (top edge only moves down, removed pixels are never resurrected)");
  h.check(heightStrictlyDecreased > 20, `disintegrate: the surviving body's vertical extent decreases over time (${heightStrictlyDecreased}/60 sampled steps, peeled from the crown down)`);
  h.check(bottomNeverGrows, "disintegrate: the bottom edge / max surviving design-Y is non-increasing (feet row is the last to go; design Y grows downward)");
  h.check(disintegrate.debug.survivalAt(1.7, disOpts).count === 0 && disintegrate.debug.survivalAt(3.3, disOpts).count === 0, "disintegrate: the body is fully gone after the peel (0 surviving pixels from 1.7s on)");
  h.check(disintegrate.debug.frontAt(disintegrate.debug.timeline.peelStart + disintegrate.debug.timeline.peel) > 1.05, "disintegrate: the peel front reaches past the feet by the end of the peel window");

  // representative beats: motes in the air after the body is gone, floor ring on the ground layer
  const lateFrame = host.render(disintegrate, 2.2, { seed: disintegrate.defaultSeed, facing });
  const lateTakeover = lastPaintMap(disintegrate.debug.paintAt(2.2, disOpts, PROJECT));
  h.check(lateTakeover.size > 0, `disintegrate: after the body is gone the takeover still draws the cooling motes (${lateTakeover.size} coords at 2.2s)`);
  let bodyCoordsRepainted = 0;
  for (const key of recordedByCoord.keys()) if (lateTakeover.has(key)) bodyCoordsRepainted += 1;
  h.check(bodyCoordsRepainted < recordedByCoord.size * 0.2, `disintegrate: at 2.2s only stray mote overlaps remain on recorded body coords (${bodyCoordsRepainted})`);
  const floorPlan = host.render(disintegrate, 0.62, { seed: disintegrate.defaultSeed, facing }).plan;
  const floorItem = floorPlan.ground.find((entry) => entry.id === "disintegrate-floor");
  h.check(Boolean(floorItem), "disintegrate: the flash floor ring / cold pool is a ground-layer item (sorted by the host)");
  if (floorItem) {
    const floorFills = drawItem(floorItem.item);
    h.check(floorFills.length > 40, `disintegrate: the floor ring draws real ground pixels at the flash beat (${floorFills.length} fills)`);
  }
  const lateFloor = host.render(disintegrate, 3.3, { seed: disintegrate.defaultSeed, facing }).plan;
  const lateFloorItem = lateFloor.ground.find((entry) => entry.id === "disintegrate-floor");
  h.check(Boolean(lateFloorItem) && drawItem(lateFloorItem.item).length === 0, "disintegrate: the ground ring/pool has cleaned up by 3.3s (0 ground fills)");
  h.check(hashAt(host, disintegrate, 2.2, { seed: 9, facing }) !== hashAt(host, disintegrate, 2.2, { seed: 5, facing }), "disintegrate: a different seed changes the mote/charge randomness");

  // =============================================================================================
  // 3. damage-number — screen-space upright text
  // =============================================================================================
  h.section("damage-number: projected hit anchor / upright 3x5 glyphs / pop-rise-land-hop-fade");

  const glyphTimes = [0, 0.02, 0.1, 0.39, 0.62, 0.9, 1.0];
  const hitWorld = damageNumber.debug.hitWorldOf(dmgOptions(facing));
  const hostHit = host.api.resolveAnchor("target", "hit", damageNumber.debug.hitTime);
  h.check(
    Math.hypot(hitWorld.x - hostHit.x, hitWorld.y - hostHit.y, hitWorld.z - hostHit.z) < 1e-12,
    "damage-number: the hit point is resolveAnchor(\"target\",\"hit\",hitTime) at the fixed hit time (0s)",
  );
  h.check(damageNumber.debug.hitTime === 0, "damage-number: hitTime is the effect-local hit instant (0s)");
  const hitScreen = PROJECT(hitWorld);
  h.check(Number.isFinite(hitScreen.x) && Number.isFinite(hitScreen.y), "damage-number: the hit point projects into the design canvas");

  // screen-layer structure: glyphs are UI drawn after the world pass
  const structurePlan = host.render(damageNumber, 0.62, { seed: damageNumber.defaultSeed, facing }).plan;
  h.check(structurePlan.screenOrder.join(">") === "damage-number-hit>damage-number-glow>damage-number-glyph", `damage-number: screen pass order is hit > glow > glyph (${structurePlan.screenOrder.join(">")})`);
  h.check(structurePlan.counts.effectWorld === 0 && structurePlan.counts.effectGround === 0, "damage-number: the whole effect is screen UI (no world/ground items)");
  const glyphEntries = damageNumber.frameAt(0.62, dmgOptions(facing));
  h.check(glyphEntries.every((item) => item.layer === "screen"), "damage-number: every returned item uses layer:\"screen\" (upright at any facing)");
  h.check(glyphEntries.some((item) => item.id === "damage-number-glyph"), "damage-number: the glyph item is damage-number-glyph");

  // pop origin == projected hit anchor within 1px at the hit time
  const state0 = damageNumber.debug.stateAt(0);
  const glyphPlan0 = damageNumber.debug.paintGlyphAt(0, dmgOptions(facing), PROJECT);
  h.check(state0.dx === 0 && state0.dy === 0, "damage-number: at the hit time the number's motion offset is exactly zero");
  h.check(glyphPlan0.box.width > 0 && glyphPlan0.box.height > 0 && glyphPlan0.calls.length > 0, `damage-number: the glyph box is non-empty at t=0 (${glyphPlan0.box.width}x${glyphPlan0.box.height}, ${glyphPlan0.calls.length} cells)`);
  const popOrigin = { x: glyphPlan0.box.x + Math.floor(glyphPlan0.box.width / 2), y: glyphPlan0.box.y + glyphPlan0.box.height };
  const originError = Math.hypot(popOrigin.x - Math.round(hitScreen.x), popOrigin.y - Math.round(hitScreen.y));
  h.check(originError <= 1, `damage-number: the number's pop origin equals the projected target hit anchor at hit time (error ${originError.toFixed(2)}px ≤ 1px)`);
  h.check(glyphPlan0.state.scale === 3, "damage-number: the number punches out at integer scale 3 on the hit frame");

  // the rendered host frame contains the glyph item's fills exactly (glyph item draw == debug plan)
  const glyphItem0 = screenItem(structurePlan, "damage-number-glyph");
  const firstGlyphPlan = damageNumber.debug.paintGlyphAt(0.62, dmgOptions(facing), PROJECT);
  const itemFills = glyphItem0 ? drawItem(glyphItem0.item) : [];
  const sameFills =
    itemFills.length === firstGlyphPlan.calls.length &&
    itemFills.every((call, i) => {
      const want = firstGlyphPlan.calls[i];
      return call.x === want.x && call.y === want.y && call.w === want.w && call.h === want.h && call.color === want.color;
    });
  h.check(sameFills, "damage-number: debug.paintGlyphAt reproduces the glyph item's exact integer fills");

  // upright at all 8 facings: unit integer cells + identical normalized glyph pattern
  let axisAligned = true;
  let uniformCell = true;
  let bodyColourPresent = true;
  let signaturesEqual = true;
  const signatures = [];
  for (const direction of EIGHT_DIRECTIONS) {
    const t = 0.62;
    const plan = host.render(damageNumber, t, { seed: damageNumber.defaultSeed, facing: direction.facing }).plan;
    const entry = screenItem(plan, "damage-number-glyph");
    const fills = entry ? drawItem(entry.item) : [];
    const state = damageNumber.debug.stateAt(t);
    if (!fills.length) axisAligned = false;
    let minX = Infinity;
    let minY = Infinity;
    for (const call of fills) {
      if (!Number.isInteger(call.x) || !Number.isInteger(call.y) || !Number.isInteger(call.w) || !Number.isInteger(call.h)) axisAligned = false;
      if (call.w !== state.scale || call.h !== state.scale) uniformCell = false;
      minX = Math.min(minX, call.x);
      minY = Math.min(minY, call.y);
    }
    if (!fills.some((call) => call.color === damageNumber.debug.palette[4])) bodyColourPresent = false;
    const signature = fills
      .map((call) => `${call.x - minX},${call.y - minY},${call.color}`)
      .sort()
      .join("|");
    signatures.push(signature);
  }
  h.check(axisAligned, "damage-number: every glyph fill is an integer, axis-aligned design-pixel cell at all 8 facings");
  h.check(uniformCell, "damage-number: every glyph cell is exactly scale×scale (integer scale bitmap font, no rotation/AA)");
  h.check(bodyColourPresent, "damage-number: the red number body is painted in the glyph item at the settled beat");
  for (const signature of signatures) if (signature !== signatures[0]) signaturesEqual = false;
  h.check(signaturesEqual, "damage-number: the normalized glyph pattern is identical at all 8 facings (stays upright, never turns with the camera)");

  // a moved hit anchor really moves the number with it (and keeps the same upright pattern)
  const movingResolver = (actorId, hook, time) => {
    const point = host.api.resolveAnchor(actorId, hook, time);
    if (actorId !== "target" || hook !== "hit") return point;
    return { x: point.x + hatOffset.x, y: point.y + hatOffset.y, z: point.z };
  };
  let hatOffset = { x: 0, y: 0 };
  const hatMoves = [];
  const moveState = damageNumber.debug.stateAt(0.62);
  for (const direction of EIGHT_DIRECTIONS) {
    hatOffset = { x: direction.facing.x * 24, y: direction.facing.y * 24 };
    const items = damageNumber.frameAt(0.62, { seed: damageNumber.defaultSeed, facing, resolveAnchor: movingResolver });
    const glyph = items.find((item) => item.id === "damage-number-glyph");
    const fills = drawItem(glyph, PROJECT);
    const base = PROJECT({ x: hitWorld.x + hatOffset.x, y: hitWorld.y + hatOffset.y, z: hitWorld.z });
    const expectedHit = { x: base.x + moveState.dx, y: base.y + moveState.dy };
    const box = damageNumber.debug.paintGlyphAt(0.62, { seed: damageNumber.defaultSeed, facing, resolveAnchor: movingResolver }, PROJECT).box;
    const centre = { x: box.x + Math.floor(box.width / 2), y: box.y + box.height };
    hatMoves.push(Math.hypot(centre.x - Math.round(expectedHit.x), centre.y - Math.round(expectedHit.y)));
    if (!fills.length) hatMoves.push(99);
  }
  h.check(hatMoves.every((error) => error <= 1), `damage-number: the number tracks a moved hit anchor within 1px at all 8 facings (max ${Math.max(...hatMoves).toFixed(2)}px)`);

  // rise / land / hop / fade motion, integer scales, fading alpha
  const riseState = damageNumber.debug.stateAt(0.15);
  h.check(riseState.dy < -8, `damage-number: the number rises off the hit point (dy ${riseState.dy.toFixed(2)}px at 0.15s)`);
  h.check(damageNumber.debug.stateAt(damageNumber.debug.timeline.landT + 0.07).dy < -1.5 && Math.abs(damageNumber.debug.stateAt(damageNumber.debug.timeline.hopT).dy) <= 1, "damage-number: the landing beat is followed by one small hop before the number settles");
  h.check(Math.abs(damageNumber.debug.stateAt(0.62).dy) <= 1, "damage-number: the number settles back at the hit point after the landing hop");
  const fadeState = damageNumber.debug.stateAt(0.98);
  h.check(fadeState.dy < -2 && fadeState.alpha < 0.35, `damage-number: during the fade the number lifts and becomes translucent (dy ${fadeState.dy.toFixed(2)}px, alpha ${fadeState.alpha.toFixed(2)})`);
  const alphaSeries = [0.7, 0.85, 0.95, 1.02].map((t) => damageNumber.debug.stateAt(t).alpha);
  h.check(alphaSeries.every((alpha, i) => i === 0 || alpha <= alphaSeries[i - 1] + 1e-12), `damage-number: alpha is non-increasing through the fade (${alphaSeries.map((a) => a.toFixed(2)).join(" → ")})`);
  const scales = glyphTimes.filter((t) => t < 0.7).map((t) => damageNumber.debug.stateAt(t).scale);
  h.check(scales.every((scale) => Number.isInteger(scale) && scale >= 2 && scale <= 3), `damage-number: the pop uses integer glyph scales only (${[...new Set(scales)].join("/")})`);
  h.check(damageNumber.debug.stateAt(0).scale === 3 && damageNumber.debug.stateAt(0.1).scale === 2, "damage-number: scale punches 3 → 2 during the first frames");

  // glyph pixel count > 0 on mid frames, 0 after the one-shot duration
  let midGlyphs = 0;
  for (const t of [0.1, 0.3, 0.62, 0.9]) {
    const items = damageNumber.frameAt(t, dmgOptions(facing));
    const glyph = items.find((item) => item.id === "damage-number-glyph");
    if (glyph && drawItem(glyph).length > 0) midGlyphs += 1;
  }
  h.check(midGlyphs === 4, `damage-number: glyph pixels are painted on all 4 mid frames (${midGlyphs}/4)`);
  const afterItems = damageNumber.frameAt(damageNumber.duration, dmgOptions(facing));
  h.check(afterItems.length === 0, "damage-number: the glyph pixel count is 0 after the duration (frameAt returns [])");
  const nearEnd = damageNumber.frameAt(damageNumber.duration - 1e-6, dmgOptions(facing));
  h.check(nearEnd.length > 0, "damage-number: a frame still exists at duration-ε (the number is almost fully transparent)");

  // hit spark + landing cue
  const hitPlan = damageNumber.debug.paintHitAt(0.02, dmgOptions(facing), PROJECT);
  h.check(hitPlan.calls.length > 60, `damage-number: the hit frame paints the spiky white-hot star (${hitPlan.calls.length} fills)`);
  const hitPlanLate = damageNumber.debug.paintHitAt(0.12, dmgOptions(facing), PROJECT);
  h.check(hitPlanLate.calls.length > 0, "damage-number: the glint / expanding hit ring survives the next frames");
  const landingPlan = damageNumber.debug.paintHitAt(damageNumber.debug.timeline.landT + 0.02, dmgOptions(facing), PROJECT);
  h.check(landingPlan.calls.length > 0, "damage-number: the landing beat has an integer-safe impact ring cue");
  const hitItemEntry = screenItem(host.render(damageNumber, 0.02, { seed: damageNumber.defaultSeed, facing }).plan, "damage-number-hit");
  h.check(Boolean(hitItemEntry) && drawItem(hitItemEntry.item).length > 0, "damage-number: the hit spark really draws through the screen layer");

  // upstream identity: the default text is the upstream option text
  h.check(upstreamDamageNumber.meta.options.text === damageNumber.debug.textOf({}), `damage-number: default text keeps the upstream "-27" (${damageNumber.debug.textOf({})})`);
  const textItems = damageNumber.frameAt(0.62, dmgOptions(facing, damageNumber.defaultSeed, { text: "12345" }));
  const textGlyph = textItems.find((item) => item.id === "damage-number-glyph");
  const numberOfFills = damageNumber.debug.paintGlyphAt(0.62, dmgOptions(facing, damageNumber.defaultSeed, { text: "12345" }), PROJECT);
  h.check(drawItem(textGlyph).length > 0 && numberOfFills.box.width > damageNumber.debug.paintGlyphAt(0.62, dmgOptions(facing), PROJECT).box.width, "damage-number: the upstream text option is honoured (wider \"12345\" box)");
  h.check(damageNumber.debug.stateAt(0.02).dx > 0, "damage-number: the number is thrown slightly to the right like the upstream text body");

  // =============================================================================================
  // 4. upstream metadata identity
  // =============================================================================================
  h.section("upstream identity (vendored pixelfx originals)");
  h.check(upstreamDisintegrate.meta.duration === disintegrate.duration, `disintegrate: duration matches upstream (${disintegrate.duration}s)`);
  h.check(upstreamDisintegrate.meta.size.join("x") === "176x100", "disintegrate: upstream meta size is 176x100");
  h.check(upstreamDisintegrate.meta.loop === false && disintegrate.loop === false, "disintegrate: one-shot in both upstream and the oblique sample");
  h.check(typeof upstreamDisintegrate.actorAlpha === "function", "disintegrate: the upstream actorAlpha export is present in the vendored copy");
  h.check(upstreamDamageNumber.meta.duration === damageNumber.duration, `damage-number: duration matches upstream (${damageNumber.duration}s)`);
  h.check(upstreamDamageNumber.meta.size.join("x") === "76x68", "damage-number: upstream meta size is 76x68");
  h.check(upstreamDamageNumber.meta.bg === "dark" && upstreamDamageNumber.meta.loop === false, "damage-number: upstream background/one-shot metadata preserved");

  // =============================================================================================
  // 5. side-view originals through runtime/player.js (DOM stub)
  // =============================================================================================
  h.section("side-view original reference players (runtime/player.js under a DOM stub)");
  const dom = installDomStub();
  try {
    const cases = [
      { sample: disintegrate, t: 1.0 },
      { sample: damageNumber, t: 0.2 },
    ];
    for (const { sample, t } of cases) {
      const label = sample.id;
      const canvas = createFakeCanvas();
      const reference = sample.createReferencePlayer({ canvas, seed: sample.defaultSeed, scale: 1 });
      await reference.ready;
      h.check(Boolean(reference.player), `[${label}] createReferencePlayer creates the runtime player`);
      h.check(reference.meta && reference.meta.duration === sample.duration, `[${label}] side-view original is the same length as the sample (${reference.meta.duration}s)`);
      h.check(canvas.width === reference.meta.size[0] && canvas.height === reference.meta.size[1], `[${label}] canvas backing store matches the original ${reference.meta.size.join("x")} size`);
      reference.render(t);
      const image = lastCompositedImage(canvas);
      h.check(Boolean(image) && image.width === reference.meta.size[0] && image.height === reference.meta.size[1], `[${label}] render(${t}s) composites a full original-size frame`);
      const painted = effectPixels(image);
      h.check(painted > 50, `[${label}] original frame at ${t}s has visible effect pixels (${painted} px differ from the backdrop)`);
      const hash = hashBuffer(image.data);
      reference.render(t);
      h.check(hash === hashBuffer(lastCompositedImage(canvas).data), `[${label}] seeking the original twice is deterministic`);

      // same seed reproduces the original frame; another seed changes it (upstream effects are seeded)
      const sameCanvas = createFakeCanvas();
      const sameSeed = sample.createReferencePlayer({ canvas: sameCanvas, seed: sample.defaultSeed, scale: 1 });
      await sameSeed.ready;
      sameSeed.render(t);
      h.check(hash === hashBuffer(lastCompositedImage(sameCanvas).data), `[${label}] the side-view original is reproducible with the same seed`);
      sameSeed.dispose();
      const otherCanvas = createFakeCanvas();
      const otherSeed = sample.createReferencePlayer({ canvas: otherCanvas, seed: sample.defaultSeed + 7, scale: 1 });
      await otherSeed.ready;
      otherSeed.render(t);
      h.check(hash !== hashBuffer(lastCompositedImage(otherCanvas).data), `[${label}] a different seed changes the side-view original`);
      otherSeed.dispose();

      reference.dispose();
      h.check(reference.player === null, `[${label}] dispose() releases the runtime player`);
    }
  } finally {
    dom.restore();
  }

  // =============================================================================================
  // done — the caller prints the harness lines / summary
  // =============================================================================================
}

/** Options for direct frameAt calls: the accepted subset differs per sample (text is damage-number only). */
function dmgOptionsFor(sample) {
  return sample === disintegrate ? disOptions() : dmgOptions();
}

// ---------------------------------------------------------------------------------------------
// standalone entry point: `node work/oblique/samples/test/batch1-ui.test.mjs`
// ---------------------------------------------------------------------------------------------
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const startedAt = nowMs();
  const h = createHarness();
  try {
    await run(h);
  } catch (error) {
    h.fail(`batch1-ui suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite (batch1-ui: disintegrate + damage-number), ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}