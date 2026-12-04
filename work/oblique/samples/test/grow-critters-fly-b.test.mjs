// Acceptance suite for the Line-E "critters-fly-b" slice: pixelfx critters/ghost + wisp + flying-skull,
// rebuilt for the fixed-camera oblique pixel prototype (320x180 design canvas, real world height z, ground
// shadows, real scene depth sorting).
//
//   node work/oblique/samples/test/grow-critters-fly-b.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) through the recording Canvas stub, exactly like the
// gallery plays it: projection (screenX = 160 + x, screenY = 112 + y*0.55 - z*0.85), ground/world depth sorting
// against the two actors + the stone pillar, and the item contract. Every check that catches a case-specific
// "adapted wrong" mistake is marked [case]:
//
//   ghost      — floats LOW (hem z 8.8..13.2 world units), the sheet's crown/hem rows are rasterised exactly
//                TOP/4 px from project(hemWorld) (world-anchored, not a pasted screen sprite), the scalloped hem
//                is sheared behind the drift (lagX is the projected path delta 90 ms in the past + pixel means),
//                the four lobes ripple along the bottom contour, hem motes are closed-form born on the historical
//                hem path and sink in real z, and the floor shadow shrinks/fades as the ghost climbs;
//   wisp       — the figure-eight is a closed world Lissajous 1:2 loop (crossing itself at its centre), the
//                soul-flame tails / flame puffs / sparks / smoke are phase-closed closed-form particles shed
//                BEHIND the flight, the head is painted at project(headWorld), and the floor shadow + cold light
//                pool stay pinned on the wisp's current world (x, y) (brighter as it dips);
//   flying-skull — hovers at z 24.5..29.5 above one shared world (x, y) (projected body vs projected shadow),
//                the `floor: true` warm light pool is provably centred on its current (x, y) projection, the jaw
//                keeps the upstream 22-chatter-beat + gape rhythm with an exactly periodic phase, the crown fire /
//                embers / smoke / licks / gout / floor sparks repeat bit-identically across the loop, floor sparks
//                really come to rest on z = 0, and the moving depth slot really re-sorts against the stone pillar
//                (plan.order flip cross-checked against project({x,y,0}).y).
//
// Every sample also takes the COMMON.md section 4 generic set: interface/provenance fields, real-host buildPlan at
// >= 10 times with a fixed layer shape, determinism + shuffled jump-to-time + seed sensitivity, eight facings
// (direction-independent effect layout), integer pixels, the exact loop seam across two period boundaries,
// never-empty probes, boundary-adjacent continuity (Jaccard vs ordinary consecutive frames), the vendored
// side-view original through runtime/player.js under the DOM stub, and a < 40 ms frame budget.

import * as ghost from "../fx/ghost.mjs";
import * as wisp from "../fx/wisp.mjs";
import * as flyingSkull from "../fx/flying-skull.mjs";
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, entryOf, nonIntegerFills, paintMap } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";

export const title = "grow critters-fly-b: ghost + wisp + flying-skull in the real oblique scene (height z, ground shadows, 8 s loop seams)";

const SEED = 1;
const SEAM_PHASES = 6;

// ---- generic helpers ----------------------------------------------------------------------------

const projectOf = (host) => host.api.project;
const round2 = (value) => Math.round(value * 100) / 100;
const meanOf = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const jsonEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, eps = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= eps;
const nearPoint2 = (a, b, eps = 1e-9) => !!a && !!b && near(a.x, b.x, eps) && near(a.y, b.y, eps);
const nearPoint3 = (a, b, eps = 1e-9) => !!a && !!b && nearPoint2(a, b, eps) && near(a.z ?? 0, b.z ?? 0, eps);
const sortedSet = (list) => [...new Set(list)].sort();
const mod1 = (value) => ((value % 1) + 1) % 1;

function medianOf(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Colour-aware pixel-set Jaccard distance (0 = identical appearance, 1 = nothing in common). */
function jaccardDist(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  let shared = 0;
  for (const key of A) if (B.has(key)) shared += 1;
  const union = A.size + B.size - shared;
  return union ? 1 - shared / union : 0;
}

/** Draw only the sample's own items through the real host projection (no actors/pillar) -> effect-only trace. */
function effectFrame(host, sample, t, options = {}) {
  const plan = host.plan(sample, t, options);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const project = projectOf(host);
  for (const entry of plan.ground) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, project);
  for (const entry of plan.screen) entry.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return {
    plan,
    fills,
    hash: hashCalls(ctx.calls),
    pixels: paintedPixels(ctx.calls),
    pixelSet: fills.map((fill) => `${fill.x},${fill.y},${fill.w},${fill.h}|${fill.color}|${Math.round(fill.alpha * 1000)}`),
  };
}

/** Draw one plan entry alone into a fresh stub context; returns its fillRect calls + paint map. */
function itemTrace(entry, project) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  entry.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { fills, map: paintMap(fills) };
}

function bbox(fills) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const fill of fills) {
    minX = Math.min(minX, fill.x);
    maxX = Math.max(maxX, fill.x + fill.w - 1);
    minY = Math.min(minY, fill.y);
    maxY = Math.max(maxY, fill.y + fill.h - 1);
  }
  return { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** Count non-background pixels of a side-view original frame (mode colour = background). */
function effectPixels(image) {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const count of counts.values()) mode = Math.max(mode, count);
  return image.width * image.height - mode;
}

/** 0..1 brightness of a "#rrggbb" colour (used for the burning-eye pixels). */
function channel(color, start) {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? parseInt(color.slice(start, start + 2), 16) : -1;
}

/** Count local maxima of a sampled contour (the scalloped-hem lobe dips). */
function countDips(profile) {
  let dips = 0;
  for (let i = 1; i < profile.length - 1; i += 1) if (profile[i] > profile[i - 1] && profile[i] >= profile[i + 1]) dips += 1;
  return dips;
}

// ---- sample configurations ----------------------------------------------------------------------

const CONFIGS = [
  {
    id: "ghost",
    sample: ghost,
    referenceEffectId: "pixelfx:critters/ghost",
    duration: 2.4,
    groundIds: ["ghost-ground"],
    worldIds: ["ghost-body", "ghost-motes"],
    ref: { name: "Ghost", bg: "ground" },
    children: { body: "ghost-body", ground: "ghost-ground" },
  },
  {
    id: "wisp",
    sample: wisp,
    referenceEffectId: "pixelfx:critters/wisp",
    duration: 3.2,
    groundIds: ["wisp-ground"],
    worldIds: ["wisp-tail", "wisp-shed", "wisp-body"],
    ref: { name: "Wisp", bg: "ground" },
    children: { body: "wisp-body", tail: "wisp-tail", ground: "wisp-ground" },
  },
  {
    id: "flying-skull",
    sample: flyingSkull,
    referenceEffectId: "pixelfx:critters/flying-skull",
    duration: 2.4,
    groundIds: ["flying-skull-warm-light", "flying-skull-shadow"],
    worldIds: ["flying-skull-fire-back", "flying-skull-body", "flying-skull-fire-front"],
    ref: { name: "Flying skull", bg: "ground" },
    children: { body: "flying-skull-body", ground: "flying-skull-warm-light", shadow: "flying-skull-shadow" },
  },
];

const worldLabels = (plan) => plan.entries.filter((entry) => entry.kind === "world").map((entry) => entry.label);
const groundEntryOf = (plan, id) => plan.ground.find((entry) => entry.label === id) ?? null;

// ---- generic COMMON.md section 4 checks for one sample -------------------------------------------

function genericChecks(h, host, config) {
  const { sample } = config;
  const id = config.id;
  const tag = `[${id}]`;
  const D = config.duration;

  // ---- interface / provenance ------------------------------------------------------------------
  h.check(sample.id === id, `${tag} exported id is "${id}" (file name must equal id) (got ${sample.id})`);
  h.check(typeof sample.name === "string" && sample.name.length > 0, `${tag} display name present ("${sample.name}")`);
  h.check(sample.referenceEffectId === config.referenceEffectId, `${tag} referenceEffectId = ${config.referenceEffectId} (got ${sample.referenceEffectId})`);
  h.check(sample.duration === D, `${tag} upstream loop period kept: duration = ${D}s (got ${sample.duration})`);
  h.check(sample.loop === true, `${tag} loop = true (upstream critter is a loop)`);
  h.check(sample.defaultSeed === SEED, `${tag} default seed = ${SEED} (got ${sample.defaultSeed})`);
  h.check(typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function", `${tag} frameAt + createReferencePlayer are functions`);
  h.check(Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7, `${tag} 4-7 documented keyframes (${sample.keyframes.length})`);
  h.check(
    sample.keyframes.every(
      (key, index) =>
        Number.isFinite(key.t) &&
        key.t >= 0 &&
        key.t < D &&
        (index === 0 || key.t > sample.keyframes[index - 1].t) &&
        typeof key.label === "string" &&
        key.label.length > 0,
    ),
    `${tag} keyframes are ascending, inside [0, duration) and labelled (${sample.keyframes.map((key) => `${key.t}s`).join(", ")})`,
  );
  h.check(typeof sample.description === "string" && sample.description.length > 24, `${tag} description states the kept beats + the oblique rebuild`);
  h.check(typeof sample.debug === "object" && sample.debug !== null && sample.debug.timeline?.duration === D, `${tag} debug telemetry exposes the timeline`);

  // ---- real scene host integration at >= 10 times ----------------------------------------------
  const timeList = Array.from({ length: 11 }, (_, index) => (index / 11) * D);
  timeList.push(D - 1e-6);
  let hostOk = true;
  let layerOk = true;
  for (const t of timeList) {
    try {
      const plan = host.plan(sample, t, { seed: SEED });
      if (
        plan.counts.effectGround !== config.groundIds.length ||
        plan.counts.effectWorld !== config.worldIds.length ||
        plan.counts.effectScreen !== 0
      ) {
        layerOk = false;
      }
      if (plan.screen.length !== 0 || plan.screenOrder.length !== 0) layerOk = false;
      if (jsonEq(plan.ground.map((entry) => entry.label), config.groundIds)) {
        // expected order for every frame
      } else {
        layerOk = false;
      }
      if (jsonEq(worldLabels(plan), config.worldIds)) {
        // expected order for every frame (they share one ground point -> stable seq tie-break)
      } else {
        layerOk = false;
      }
      for (const entry of [...plan.ground, ...plan.entries]) {
        if (!entry.groundPoint || !Number.isFinite(entry.groundPoint.x) || !Number.isFinite(entry.groundPoint.y)) {
          if (entry.kind === "world" || entry.kind === "ground") layerOk = false;
        }
      }
    } catch (error) {
      hostOk = false;
      h.fail(`${tag} scene host rejected a frame: ${error.message}`);
      break;
    }
  }
  h.check(hostOk, `${tag} real scene host builds+validates frames at ${timeList.length} times (0 and duration-ε included)`);
  h.check(
    layerOk,
    `${tag} layer contract: ${config.groundIds.length} ground / ${config.worldIds.length} world / 0 screen items every frame (${config.groundIds.join("+")} | ${config.worldIds.join("+")}), all with finite ground points`,
  );

  // ---- determinism, seed sensitivity, shuffled jump-to-time -------------------------------------
  const base = effectFrame(host, sample, D * 0.37, { seed: SEED });
  const again = effectFrame(host, sample, D * 0.37, { seed: SEED });
  h.check(again.hash === base.hash && again.pixels === base.pixels, `${tag} same (t, seed) reproduces the identical effect trace (hash ${base.hash.toString(16)}, ${base.pixels} px)`);
  h.check(effectFrame(host, sample, D * 0.37, { seed: SEED + 13 }).hash !== base.hash, `${tag} a different seed changes the randomised details`);
  const jumpTimes = [0.71, 0.19, D * 0.82, 0.05, D * 0.55];
  const forward = jumpTimes.map((t) => effectFrame(host, sample, t, { seed: SEED }).hash);
  const backward = [...jumpTimes].reverse().map((t) => effectFrame(host, sample, t, { seed: SEED }).hash).reverse();
  h.check(forward.every((hash, index) => hash === backward[index]), `${tag} frames evaluated backwards match a forward pass (${jumpTimes.length} shuffled jumps)`);

  // ---- eight facings: accepted, non-empty, direction-independent -------------------------------
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    try {
      const frame = host.render(sample, D * 0.4, { seed: SEED, facing: direction.facing });
      if (!frame || frame.pixels < 100 || frame.fills.length === 0) facingOk = false;
    } catch (error) {
      facingOk = false;
      h.fail(`${tag} facing ${direction.id} threw: ${error.message}`);
    }
    facingHashes.add(effectFrame(host, sample, D * 0.4, { seed: SEED, facing: direction.facing }).hash);
  }
  host.setFacing({ x: 1, y: 0 });
  h.check(facingOk, `${tag} all eight facings render a valid non-empty frame`);
  h.check(facingHashes.size === 1, `${tag} direction-independent critter: all eight facings share one effect layout (${facingHashes.size} distinct effect hash) — it has no facing-dependent content`);

  // ---- crisp integer pixels --------------------------------------------------------------------
  let integerFills = true;
  for (const t of timeList) {
    if (nonIntegerFills(host.render(sample, t, { seed: SEED })).length) {
      integerFills = false;
      break;
    }
  }
  h.check(integerFills, `${tag} every fillRect lands on whole design pixels (${timeList.length} frames incl. scene art)`);

  // ---- exact loop seam across two boundaries + never empty -------------------------------------
  const seamTimes = [0.17, 0.63, 1.41, 2.05, D * 0.91, D - 1e-6];
  let seamOk = true;
  const seamRows = [];
  for (const t of seamTimes) {
    const at = effectFrame(host, sample, t, { seed: SEED });
    const d1 = effectFrame(host, sample, t + D, { seed: SEED });
    const d2 = effectFrame(host, sample, t + 2 * D, { seed: SEED });
    if (at.hash !== d1.hash || at.hash !== d2.hash) seamOk = false;
    const atSet = sortedSet(at.pixelSet);
    if (!jsonEq(atSet, sortedSet(d1.pixelSet)) || !jsonEq(atSet, sortedSet(d2.pixelSet))) seamOk = false;
    seamRows.push(t);
  }
  h.check(seamOk, `[case] ${tag} exact loop seam: hash(t) == hash(t+D) == hash(t+2D) and the effect pixel set is bit-identical across ${seamRows.length} phases (2 boundaries)`);

  const probes = [-0.5, 0, 1e-9, D / 2, D - 1e-6, D, D + 1.5, D * 7.25];
  let neverEmpty = true;
  for (const t of probes) {
    const frame = effectFrame(host, sample, t, { seed: SEED });
    const direct = sample.frameAt(t, { seed: SEED, facing: { x: 1, y: 0 } });
    if (!Array.isArray(direct) || direct.length === 0) neverEmpty = false;
    if (frame.plan.counts.effectGround + frame.plan.counts.effectWorld === 0 || frame.pixels < 120) neverEmpty = false;
  }
  h.check(neverEmpty, `[case] ${tag} frameAt is never empty at any phase, including 0, duration-ε, duration, negative and 7.25× period (${probes.length} probes)`);

  // ---- boundary-adjacent continuity, measured on a 1-frame (1/120 s) step ----------------------
  // The 2.4/3.2 s loops are quantised on a 120 Hz grid, so the true seam is the frame 287 -> frame 0
  // step; measuring it with a ±1e-6 pair would compare a frame with itself and prove nothing.
  const pixelSetAt = (t) => effectFrame(host, sample, t, { seed: SEED }).pixelSet;
  const frameStep = 1 / 120;
  const ordinary = [];
  for (let i = 0; i < 12; i += 1) {
    const t = ((i + 0.5) / 12) * D;
    ordinary.push(jaccardDist(pixelSetAt(t), pixelSetAt(t + frameStep)));
  }
  const boundaryA = jaccardDist(pixelSetAt(D - frameStep - 1e-4), pixelSetAt(D + 1e-4));
  const boundaryB = jaccardDist(pixelSetAt(2 * D - frameStep - 1e-4), pixelSetAt(2 * D + 1e-4));
  const limit = Math.max(medianOf(ordinary) * 1.6, Math.max(...ordinary) * 1.25);
  h.check(
    boundaryA <= limit && boundaryB <= limit,
    `[case] ${tag} loop boundary frame changes like an ordinary adjacent frame (seam jaccard ${boundaryA.toFixed(3)}/${boundaryB.toFixed(3)} <= limit ${limit.toFixed(3)}; ordinary 1/120 s median ${medianOf(ordinary).toFixed(3)})`,
  );
}

// ---- ghost: low flight, trailing scalloped hem, hem motes, shrinking shadow ----------------------

function ghostCaseChecks(h, host) {
  const project = projectOf(host);
  const tag = "[ghost]";
  const D = ghost.duration;
  const times = [0.01, 0.2, 0.4, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.35];
  const planAt = (t) => host.plan(ghost, t, { seed: SEED });

  // [case 1] LOW flight at a real height, one shared world (x, y) for body + ground shadow
  const rows = times.map((t) => {
    const st = ghost.debug.ghostAt(t);
    const plan = planAt(t);
    const body = entryOf(plan, "ghost-body");
    const ground = groundEntryOf(plan, "ghost-ground");
    const hemScreen = project(st.hemWorld);
    const shadowScreen = project(st.shadowWorld);
    return { t, st, body, ground, hemScreen, shadowScreen, lift: shadowScreen.y - hemScreen.y };
  });
  const zs = rows.map((row) => row.st.z);
  const lifts = rows.map((row) => row.lift);
  h.check(
    rows.every((row) => row.st.z >= 8.8 - 1e-9 && row.st.z <= 13.2 + 1e-9),
    `[case] ghost floats LOW over the floor: real flight height z stays inside the 8.8..13.2 world-unit band (sampled z ${round2(Math.min(...zs))}..${round2(Math.max(...zs))}, vs the wisp 20.6..25.4)`,
  );
  h.check(
    rows.every((row) => near(row.lift, row.st.z * 0.85, 1e-9) && row.lift >= 7),
    `[case] the height is real: the projected gap shadow->hem is exactly z*0.85 = ${round2(Math.min(...lifts))}..${round2(Math.max(...lifts))} px on the 320x180 canvas`,
  );
  h.check(
    rows.every((row) => near(row.hemScreen.x, row.shadowScreen.x, 1e-9) && row.st.shadowWorld.z === 0),
    `[case] body and its ground shadow share one world (x, y) every frame while only z lifts the body (shadow z = 0, no screen-space offset)`,
  );
  h.check(
    rows.every(
      (row) =>
        nearPoint2(row.body.groundPoint, row.st.ground) &&
        nearPoint2(row.ground.groundPoint, row.st.ground) &&
        nearPoint3(row.body.item.hemWorld, row.st.hemWorld) &&
        near(row.body.sortY, row.shadowScreen.y, 1e-9),
    ),
    `[case] depth sorting uses the ground contact point (sortY == project(shadow).y) and the body item carries the projected z hemWorld (debug hooks == plan items)`,
  );
  const shadowBoxes = rows.slice(0, 6).map((row) => ({ box: bbox(itemTrace(row.ground, project).fills), shadowScreen: row.shadowScreen }));
  h.check(
    shadowBoxes.every(({ box, shadowScreen }) => Math.abs(box.cx - shadowScreen.x) <= 2 && Math.abs(box.cy - shadowScreen.y) <= 2),
    `[case] the floor shadow + cold light pool is painted centred on project({x,y,0}) (${shadowBoxes.map(({ box }) => `${round2(box.cx)},${round2(box.cy)}`).join(" ")} vs projected shadow point, 6 phases)`,
  );

  // [case 2] the sheet is rasterised at project(hemWorld), not pasted on screen
  const TOP = ghost.debug.sheet.top;
  const anchorRows = times.map((t) => {
    const st = ghost.debug.ghostAt(t);
    const body = entryOf(planAt(t), "ghost-body");
    const { fills, map } = itemTrace(body, project);
    const anchor = project(st.hemWorld);
    const X = Math.round(anchor.x);
    const Y = Math.round(anchor.y);
    let maxY = -Infinity;
    for (const fill of fills) maxY = Math.max(maxY, fill.y + fill.h - 1);
    return { t, X, Y, crown: map.has(`${X},${Y - TOP}`), bottom: maxY, ok: map.has(`${X},${Y - TOP}`) && maxY === Y + 4 };
  });
  h.check(
    anchorRows.every((row) => row.ok),
    `[case] world-anchored sheet: the crown row is drawn exactly TOP=${TOP}px above project(hemWorld) and the hem bottom exactly 4 px below it at ${times.length} phases (debug hook + host.api.project cross-check, not a fixed screen pattern)`,
  );
  const projectedHemYs = anchorRows.map((row) => row.Y);
  h.check(
    new Set(projectedHemYs).size >= 5 && Math.max(...projectedHemYs) - Math.min(...projectedHemYs) >= 15,
    `[case] and the sheet really tracks the projection: projected hem Y sweeps ${Math.min(...projectedHemYs)}..${Math.max(...projectedHemYs)} px (${new Set(projectedHemYs).size} distinct rows) across those ${times.length} phases — a real world path, not a screen-space bob`,
  );

  // [case 3] the scalloped hem is sheared BEHIND the drift (debug lag + pixel means)
  const trailRows = times.map((t) => {
    const st = ghost.debug.ghostAt(t);
    const hem = ghost.debug.hemTrailAt(t);
    const body = entryOf(planAt(t), "ghost-body");
    const { fills } = itemTrace(body, project);
    const anchor = project(st.hemWorld);
    const X = Math.round(anchor.x);
    const Y = Math.round(anchor.y);
    const hemRows = fills.filter((fill) => fill.y >= Y + 1 && fill.y <= Y + 4);
    const hemMean = meanOf(hemRows.map((fill) => fill.x));
    return { t, st, hem, X, offset: hemMean - X };
  });
  const fast = trailRows.filter((row) => Math.abs(row.st.vx) >= 30 && Math.abs(row.hem.lagX) >= 2);
  h.check(
    fast.length >= 4 && fast.every((row) => row.hem.trailing > 0 && row.hem.lagX * row.st.vx < 0),
    `[case] the hem lags the drift in real world space: lagX = pathAt(t-90ms).x - pathAt(t).x has the opposite sign of vx at every fast phase (${fast.length} phases)`,
  );
  h.check(
    fast.every((row) => Math.abs(row.hem.lagX + row.st.vx * 0.09) <= 1.5),
    `[case] the lag is the projected path delta 90 ms in the past (|lagX + vx*0.09| <= 1.5 world units at ${fast.length} phases; world x maps 1:1 to screen x)`,
  );
  h.check(
    fast.every((row) => Math.sign(row.offset) === Math.sign(row.hem.lagX) && Math.abs(row.offset) >= 1.5),
    `[case] pixel evidence: the drawn hem-row mean x is shifted ${round2(Math.min(...fast.map((row) => Math.abs(row.offset))))}..${round2(Math.max(...fast.map((row) => Math.abs(row.offset))))} px to the trailing side of the body axis at ${fast.length} fast phases`,
  );

  // [case 4] the scalloped hem ripples lobe by lobe
  const lobeRows = [0.01, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1].map((t) => {
    const st = ghost.debug.ghostAt(t);
    const Y = Math.round(project(st.hemWorld).y);
    const { fills } = itemTrace(entryOf(planAt(t), "ghost-body"), project);
    const band = fills.filter((fill) => fill.y >= Y && fill.y <= Y + 5);
    const bottomByX = new Map();
    for (const fill of band) bottomByX.set(fill.x, Math.max(bottomByX.get(fill.x) ?? -Infinity, fill.y + fill.h - 1));
    const profile = [...bottomByX.keys()].sort((a, b) => a - b).map((x) => bottomByX.get(x));
    return { t, dips: countDips(profile), depth: Math.max(...profile) - Math.min(...profile), profile: profile.join(""), lobes: ghost.debug.sheet.lobes };
  });
  h.check(
    lobeRows.every((row) => row.lobes === 4 && row.dips >= 2 && row.depth >= 2),
    `[case] scalloped hem: the bottom contour shows >= 2 lobe dips 2+ px deep at every phase (upstream ${lobeRows[0].lobes} lobes; dips ${lobeRows.map((row) => row.dips).join("/")})`,
  );
  h.check(
    new Set(lobeRows.map((row) => row.profile)).size >= 5,
    `[case] and the lobes ripple (not a static fringe): ${new Set(lobeRows.map((row) => row.profile)).size} distinct hem contours over 8 phases`,
  );

  // [case 5] hem motes: closed-form, born on the historical hem path, sinking, drawn at the projection
  const moteTimes = [0.01, 0.3, 0.9, 1.5, 2.1];
  let spawnOk = true;
  let sinkOk = true;
  let behindOk = true;
  let drawnOk = true;
  let moteSamples = 0;
  for (const t of moteTimes) {
    const st = ghost.debug.ghostAt(t);
    const motes = ghost.debug.motesAt(t, { seed: SEED });
    moteSamples += motes.length;
    if (motes.length === 0) spawnOk = false;
    const moteTick = itemTrace(entryOf(planAt(t), "ghost-motes"), project);
    for (const mote of motes) {
      const expectedPhase = mod1(st.phase - mote.age / D);
      const spawn = ghost.debug.pathAt(expectedPhase);
      if (Math.abs(mod1(mote.spawnPhase - expectedPhase)) > 1e-9) spawnOk = false;
      if (!nearPoint2(mote.spawn, spawn, 1e-9)) spawnOk = false;
      if (mote.world.z > mote.spawn.z + 1e-9 || mote.world.z < 0.3 - 1e-9) sinkOk = false;
      if (mote.age <= 0.5 && Math.abs(st.vx) >= 20 && (st.x - mote.spawn.x) * st.vx <= 0) behindOk = false;
      if (mote.alpha > 0.05) {
        const screen = project(mote.world);
        if (!moteTick.map.has(`${Math.round(screen.x)},${Math.round(screen.y)}`)) drawnOk = false;
      }
    }
  }
  h.check(
    spawnOk,
    `[case] hem motes are closed-form and born on the historical hem path: spawnPhase == phase - age/D and spawn == pathAt(spawnPhase) for all ${moteSamples} mote samples`,
  );
  h.check(sinkOk, "[case] every mote sinks in real world z below the hem it was shed from (z <= spawn.z, never below the floor) — the dust is a world particle, not a screen glitter layer");
  h.check(
    behindOk,
    "[case] young motes are shed BEHIND the drift: the spawn point is on the opposite side of the drift direction at fast phases (world-space trail direction)",
  );
  h.check(drawnOk, "[case] each mote pixel is exactly round(project(mote.world)) (debug hook + host.api.project cross-check, world-anchored)");

  // [case 6] the floor shadow shrinks and fades as the ghost climbs
  let minZ = { z: Infinity, t: 0 };
  let maxZ = { z: -Infinity, t: 0 };
  for (let i = 0; i < 120; i += 1) {
    const t = (i / 120) * D;
    const st = ghost.debug.ghostAt(t);
    if (st.z < minZ.z) minZ = { z: st.z, t };
    if (st.z > maxZ.z) maxZ = { z: st.z, t };
  }
  const shadowShape = (t) => {
    const { fills } = itemTrace(groundEntryOf(planAt(t), "ghost-ground"), project);
    const rowsOfFill = fills.filter((fill) => fill.w >= 5 && fill.h === 1).sort((a, b) => b.w - a.w);
    return { width: rowsOfFill[0].w, alpha: rowsOfFill[0].alpha };
  };
  const lowShadow = shadowShape(minZ.t);
  const highShadow = shadowShape(maxZ.t);
  h.check(
    lowShadow.width > highShadow.width && lowShadow.alpha > highShadow.alpha,
    `[case] the floor shadow shrinks and fades as the ghost climbs (outer ellipse ${lowShadow.width}px @ alpha ${round2(lowShadow.alpha)} at z=${round2(minZ.z)} -> ${highShadow.width}px @ alpha ${round2(highShadow.alpha)} at z=${round2(maxZ.z)})`,
  );
}

// ---- wisp: closed figure-eight, phase-closed soul-flame trail, pinned ground shadow --------------

function wispCaseChecks(h, host) {
  const project = projectOf(host);
  const tag = "[wisp]";
  const D = wisp.duration;
  const planAt = (t) => host.plan(wisp, t, { seed: SEED });

  // [case 1] the figure-eight is a closed world Lissajous 1:2 loop
  const p0 = wisp.debug.pathAt(0);
  const pHalf = wisp.debug.pathAt(0.5);
  const p1 = wisp.debug.pathAt(1);
  const closure = Math.max(Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y), Math.abs(p1.z - p0.z));
  h.check(closure < 1e-9, `[case] the figure-eight is a closed world loop: pathAt(0) == pathAt(1) (residual ${closure.toExponential(2)})`);
  h.check(
    Math.abs(p0.x - pHalf.x) < 1e-9 && Math.abs(p0.y - pHalf.y) < 1e-9,
    `[case] the 8 crosses itself at its centre: pathAt(0) and pathAt(0.5) are the same world point (${round2(p0.x)}, ${round2(p0.y)})`,
  );
  const xs = [];
  const ys = [];
  for (let i = 0; i <= 360; i += 1) {
    const point = wisp.debug.pathAt(i / 360);
    xs.push(point.x);
    ys.push(point.y);
  }
  const extrema = (values) => {
    let maxima = 0;
    let minima = 0;
    for (let i = 1; i < values.length - 1; i += 1) {
      if (values[i] > values[i - 1] && values[i] >= values[i + 1]) maxima += 1;
      if (values[i] < values[i - 1] && values[i] <= values[i + 1]) minima += 1;
    }
    return { maxima, minima };
  };
  const xTurns = extrema(xs);
  const yTurns = extrema(ys);
  h.check(
    xTurns.maxima === 1 && xTurns.minima === 1 && yTurns.maxima === 2 && yTurns.minima === 2,
    `[case] the route really is a figure-eight, not an ellipse: x turns once per loop (${xTurns.maxima} max/${xTurns.minima} min) while y turns twice (${yTurns.maxima}/${yTurns.minima})`,
  );
  const cycleTimes = [0.11, 0.63, 1.47, 2.35, 3.09];
  h.check(
    cycleTimes.every((t) => jsonEq(wisp.debug.wispAt(t), wisp.debug.wispAt(t + D))),
    `[case] the flight state is exactly periodic: wispAt(t) == wispAt(t+D) (world x/y/z + velocities) at ${cycleTimes.length} phases`,
  );

  // [case 2] soul-flame tail / puffs / sparks / smoke are phase-closed
  const tables = { puffs: "puffsAt", sparks: "sparksAt", smoke: "smokeAt", shed: "shedAt" };
  let closedOk = true;
  for (const t of cycleTimes) {
    for (const fn of Object.values(tables)) {
      if (!jsonEq(wisp.debug[fn](t, { seed: SEED }), wisp.debug[fn](t + D, { seed: SEED }))) closedOk = false;
    }
    if (!jsonEq(wisp.debug.tailAt(t), wisp.debug.tailAt(t + D))) closedOk = false;
  }
  const shedCounts = [0.11, 0.63, 1.47, 2.35, 3.09].map((t) => wisp.debug.shedAt(t, { seed: SEED }).length);
  h.check(
    closedOk,
    `[case] the soul-flame tail + flame puffs + wandering sparks + smoke puffs are closed-form and phase-closed: every table repeats exactly at t+D (${cycleTimes.length} phases)`,
  );
  h.check(
    Math.min(...shedCounts) >= 1 && Math.max(...shedCounts) > Math.min(...shedCounts) && !jsonEq(wisp.debug.shedAt(0.63, { seed: SEED }), wisp.debug.shedAt(0.63, { seed: SEED + 5 })),
    `[case] the shed particle layer is alive every sampled phase (${Math.min(...shedCounts)}..${Math.max(...shedCounts)} particles) and its layout is seed-driven`,
  );

  // [case 3] the flame tail streams BEHIND the flight (debug lean + pixel bands + world anchor)
  const tailTimes = [0.02, 0.4, 0.8, 1.6, 2.4, 2.8, 3.0];
  const tailRows = tailTimes.map((t) => {
    const st = wisp.debug.wispAt(t);
    const lean = wisp.debug.tailAt(t).lean;
    const { fills } = itemTrace(entryOf(planAt(t), "wisp-tail"), project);
    const box = bbox(fills);
    const top = fills.filter((fill) => fill.y <= box.minY + box.height * 0.35);
    const bottom = fills.filter((fill) => fill.y >= box.maxY - box.height * 0.2);
    return {
      t,
      st,
      lean,
      baseY: box.maxY,
      projectedHeadY: Math.round(project(st.headWorld).y),
      skew: meanOf(bottom.map((fill) => fill.x)) - meanOf(top.map((fill) => fill.x)),
    };
  });
  const fastTail = tailRows.filter((row) => Math.abs(row.st.vx) >= 45);
  h.check(
    fastTail.length >= 3 && fastTail.every((row) => Math.sign(row.lean) === -Math.sign(row.st.vx)),
    `[case] the three tail tongues lean opposite the flight (lean = clamp(-vx/80) has the opposite sign of vx at ${fastTail.length} fast phases)`,
  );
  h.check(
    fastTail.every((row) => Math.sign(row.skew) === Math.sign(row.st.vx) && Math.abs(row.skew) >= 3),
    `[case] pixel evidence: the upper tail rows are drawn ${round2(Math.min(...fastTail.map((row) => Math.abs(row.skew))))}..${round2(Math.max(...fastTail.map((row) => Math.abs(row.skew))))} px behind the root band (streaming backwards)`,
  );
  h.check(
    tailRows.every((row) => row.baseY === row.projectedHeadY - 2),
    `[case] the tail root is anchored at project(headWorld).y - 2 (world z projection), not at a fixed screen row — ${tailRows.length} phases match exactly`,
  );
  const behindRatio = [0.02, 1.6, 2.4].map((t) => {
    const st = wisp.debug.wispAt(t);
    const parts = wisp.debug.shedAt(t, { seed: SEED }).filter((part) => part.age >= 0.15);
    if (!parts.length) return 1;
    const nearSpawn = parts.filter((part) => {
      const spawn = wisp.debug.pathAt(mod1(st.phase - part.age / D));
      return Math.hypot(part.world.x - spawn.x, part.world.y - spawn.y) < Math.hypot(part.world.x - st.x, part.world.y - st.y);
    }).length;
    return nearSpawn / parts.length;
  });
  h.check(
    behindRatio.every((ratio) => ratio >= 0.9),
    `[case] flame puffs/sparks/smoke are born on the past path point (closer to pathAt(phase-age/D) than to the wisp now): ${behindRatio.map((ratio) => `${Math.round(ratio * 100)}%`).join("/")} — the trail is shed behind the flight`,
  );
  h.check(
    (() => {
      let covered = 0;
      let total = 0;
      for (const t of [0.02, 0.8, 2.0]) {
        const tick = itemTrace(entryOf(planAt(t), "wisp-shed"), project);
        for (const part of wisp.debug.shedAt(t, { seed: SEED })) {
          total += 1;
          const screen = project(part.world);
          if (tick.map.has(`${Math.round(screen.x)},${Math.round(screen.y)}`)) covered += 1;
        }
      }
      return covered === total;
    })(),
    "[case] every shed particle pixel is exactly round(project(world particle)) (debug hook + host.api.project cross-check, no screen-space trail)",
  );

  // [case 4] the ground shadow stays pinned on the wisp's current world (x, y)
  const groundTimes = [0.02, 0.4, 1.2, 1.6, 2.4, 3.0];
  const groundRows = groundTimes.map((t) => {
    const st = wisp.debug.wispAt(t);
    const plan = planAt(t);
    const ground = groundEntryOf(plan, "wisp-ground");
    const { fills } = itemTrace(ground, project);
    const dots = fills.filter((fill) => fill.w === 1 && fill.h === 1);
    const screen = project(st.ground);
    return {
      t,
      st,
      ground,
      point: ground.groundPoint,
      sortY: ground.sortY,
      screen,
      dotMean: { x: meanOf(dots.map((fill) => fill.x)), y: meanOf(dots.map((fill) => fill.y)) },
      dots: dots.length,
    };
  });
  h.check(
    groundRows.every((row) => nearPoint2(row.point, row.st.ground) && near(row.sortY, row.screen.y, 1e-9)),
    `[case] the floor shadow/light item is pinned on the wisp's current world (x, y) every frame (groundPoint == wispAt(t).ground, sortY == project({x,y,0}).y; ${groundRows.length} phases)`,
  );
  h.check(
    groundRows.every((row) => Math.abs(row.dotMean.x - row.screen.x) <= 1.2 && Math.abs(row.dotMean.y - row.screen.y) <= 1.2),
    `[case] its dithered light dots average exactly on project({x,y,0}) (${groundRows.map((row) => `${round2(row.dotMean.x)},${round2(row.dotMean.y)}`).join(" ")} vs ${groundRows.map((row) => `${round2(row.screen.x)},${round2(row.screen.y)}`).join(" ")})`,
  );
  const groundSpan = Math.max(...groundRows.map((row) => row.screen.x)) - Math.min(...groundRows.map((row) => row.screen.x));
  h.check(
    groundSpan >= 30,
    `[case] and it really travels with the figure-eight (projected ground x spans ${round2(groundSpan)} px over the loop) instead of sitting at one fixed screen spot`,
  );

  // [case 5] the cold light pool brightens as the wisp dips
  let minZ = { z: Infinity, t: 0 };
  let maxZ = { z: -Infinity, t: 0 };
  for (let i = 0; i < 120; i += 1) {
    const t = (i / 120) * D;
    const st = wisp.debug.wispAt(t);
    if (st.z < minZ.z) minZ = { z: st.z, t };
    if (st.z > maxZ.z) maxZ = { z: st.z, t };
  }
  const dotCount = (t) => itemTrace(groundEntryOf(planAt(t), "wisp-ground"), project).fills.filter((fill) => fill.w === 1 && fill.h === 1).length;
  const lowDots = dotCount(minZ.t);
  const highDots = dotCount(maxZ.t);
  h.check(
    lowDots > highDots,
    `[case] the cold floor light brightens as the wisp dips (${lowDots} lit cells at z=${round2(minZ.z)} vs ${highDots} at z=${round2(maxZ.z)}; the upstream near factor rises as it dips)`,
  );

  // [case 6] the head is painted at project(headWorld), not at a screen-fixed spot
  const headRows = [0.02, 0.4, 0.8, 1.6, 2.4, 3.0].map((t) => {
    const st = wisp.debug.wispAt(t);
    const anchor = project(st.headWorld);
    const X = Math.round(anchor.x);
    const Y = Math.round(anchor.y);
    const { map } = itemTrace(entryOf(planAt(t), "wisp-body"), project);
    return { t, X, Y, center: map.get(`${X},${Y}`)?.color ?? null, up: map.get(`${X},${Y - 2}`)?.color ?? null };
  });
  h.check(
    headRows.every((row) => row.center === "#ffffff" && row.up === "#ffffff"),
    `[case] the soul-flame head is painted at project(headWorld): the white-hot core covers that projected pixel at ${headRows.length} phases (debug hook + host.api.project cross-check)`,
  );
}

// ---- flying-skull: z vs shadow, floor warm pool, jaw/flame loop, live depth slot -----------------

function skullCaseChecks(h, host) {
  const project = projectOf(host);
  const tag = "[flying-skull]";
  const D = flyingSkull.duration;
  const planAt = (t) => host.plan(flyingSkull, t, { seed: SEED });
  const times = [0.02, 0.2, 0.4, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.34];

  // [case 1] real hover height above one shared world (x, y)
  const rows = times.map((t) => {
    const st = flyingSkull.debug.skullAt(t);
    const plan = planAt(t);
    const body = entryOf(plan, "flying-skull-body");
    const warm = groundEntryOf(plan, "flying-skull-warm-light");
    const shadow = groundEntryOf(plan, "flying-skull-shadow");
    const bodyScreen = project(st.bodyWorld);
    const shadowScreen = project(st.shadowWorld);
    return { t, st, body, warm, shadow, bodyScreen, shadowScreen, lift: shadowScreen.y - bodyScreen.y };
  });
  const zs = rows.map((row) => row.st.z);
  const lifts = rows.map((row) => row.lift);
  h.check(
    rows.every((row) => row.st.z >= 24.5 - 1e-9 && row.st.z <= 29.5 + 1e-9),
    `[case] the skull hovers at a real flight height: z stays inside the 24.5..29.5 world-unit band (sampled ${round2(Math.min(...zs))}..${round2(Math.max(...zs))})`,
  );
  h.check(
    rows.every((row) => near(row.lift, row.st.z * 0.85, 1e-9) && row.lift >= 20),
    `[case] z and the ground shadow are separated: screen gap shadow->body is exactly z*0.85 = ${round2(Math.min(...lifts))}..${round2(Math.max(...lifts))} px (never drawn into its own shadow)`,
  );
  h.check(
    rows.every(
      (row) =>
        nearPoint2(row.body.groundPoint, row.st.ground) &&
        nearPoint2(row.warm.groundPoint, row.st.ground) &&
        nearPoint2(row.shadow.groundPoint, row.st.ground) &&
        nearPoint3(row.body.item.bodyWorld, row.st.bodyWorld) &&
        near(row.body.sortY, row.shadowScreen.y, 1e-9),
    ),
    `[case] body, warm light pool and shadow share one world (x, y); the body sorts on the ground contact (sortY == project(shadow).y) while it is drawn at z (debug hooks == plan items)`,
  );

  // [case 2] the `floor: true` warm light pool is centred on the current (x, y) projection
  const poolTimes = [0.02, 0.3, 0.6, 0.9, 1.2, 1.5];
  const poolRows = poolTimes.map((t) => {
    const st = flyingSkull.debug.skullAt(t);
    const { fills } = itemTrace(groundEntryOf(planAt(t), "flying-skull-warm-light"), project);
    return { t, st, fills, meanX: meanOf(fills.map((fill) => fill.x)), meanY: meanOf(fills.map((fill) => fill.y)), screen: project(st.shadowWorld) };
  });
  h.check(
    poolRows.every((row) => row.fills.length > 0 && Math.abs(row.meanX - row.screen.x) <= 1.5 && Math.abs(row.meanY - row.screen.y) <= 1.5),
    `[case] the floor warm-light pool is centred on the skull's current (x, y) projection (mean offset <= 1.5 px at ${poolRows.length} phases: ${poolRows.map((row) => `${round2(row.meanX - row.screen.x)}/${round2(row.meanY - row.screen.y)}`).join(" ")})`,
  );
  const poolDrift = Math.max(
    ...poolRows.slice(1).map((row) =>
      Math.max(
        Math.abs(row.meanX - poolRows[0].meanX - (row.screen.x - poolRows[0].screen.x)),
        Math.abs(row.meanY - poolRows[0].meanY - (row.screen.y - poolRows[0].screen.y)),
      ),
    ),
  );
  h.check(
    poolDrift <= 1,
    `[case] the warm pool really travels WITH the hovering skull (relative pool motion matches the projected (x,y) motion within ${round2(poolDrift)} px over the loop) — it is world-anchored, not a pasted floor decal`,
  );
  h.check(
    (() => {
      const plan = planAt(0.6);
      const groundIndex = plan.ground.findIndex((entry) => entry.label === "flying-skull-warm-light");
      const firstWorldIndex = plan.entries.findIndex((entry) => entry.kind === "world");
      return groundIndex === 0 && firstWorldIndex >= 0 && plan.ground[0].label === "flying-skull-warm-light";
    })(),
    "[case] the warm pool is a ground-layer item drawn before every world item (floor: true is rebuilt on the floor, not as a screen glow behind the skull)",
  );

  // [case 3] the upstream jaw rhythm: two chatter bursts + one wide gape per loop, exactly periodic
  const jawClosed = [0.17, 0.63, 1.41, 2.05, D - 1e-6].every((t) => flyingSkull.debug.jawAt(t) === flyingSkull.debug.jawAt(t + D));
  const jawWindow = (from, to) => {
    const values = [];
    let rising = 0;
    let previous = 0;
    for (let i = Math.round(from * 1000); i <= Math.round(to * 1000); i += 1) {
      const jaw = flyingSkull.debug.jawAt(i / 1000);
      if (jaw > previous) rising += 1;
      previous = jaw;
      values.push(jaw);
    }
    return { max: Math.max(...values), rising };
  };
  const burst1 = jawWindow(0.15, 0.75);
  const burst2 = jawWindow(1.3, 1.95);
  const quiet = jawWindow(0.85, 1.25);
  const gape = jawWindow(1.95, 2.3);
  let chatterBeats = 0;
  let previousJaw = 0;
  for (let i = 0; i < 2400; i += 1) {
    const jaw = flyingSkull.debug.jawAt(i / 1000);
    if (jaw > previousJaw) chatterBeats += 1;
    previousJaw = jaw;
  }
  h.check(jawClosed, "[case] the jaw phase function is exactly periodic: jawAt(t) == jawAt(t+D) at 5 phases");
  h.check(
    burst1.max >= 2 && burst2.max >= 2 && burst1.rising >= 4 && burst2.rising >= 4 && quiet.max === 0 && gape.max >= 3,
    `[case] the upstream rhythm is kept: two chatter bursts (max ${burst1.max}/${burst2.max}, ${burst1.rising}/${burst2.rising} beats) with a closed jaw between them (quiet max ${quiet.max}) and one wide gape (max ${gape.max}) per loop`,
  );
  h.check(
    chatterBeats === 22,
    `[case] the chatter is an integer loop frequency: exactly ${chatterBeats} jaw opening beats per loop (upstream 22 × TAU/D, no drift across the seam)`,
  );

  // [case 4] the crown fire / embers / smoke / licks / gout / floor sparks are phase-closed world particles
  const particleTimes = [0.11, 0.63, 1.47, 2.05];
  const particleFns = ["puffsAt", "embersAt", "smokeAt", "licksAt", "goutAt", "floorSparksAt", "particlesAt"];
  let particlesClosed = true;
  for (const t of particleTimes) for (const fn of particleFns) if (!jsonEq(flyingSkull.debug[fn](t, { seed: SEED }), flyingSkull.debug[fn](t + D, { seed: SEED }))) particlesClosed = false;
  h.check(
    particlesClosed,
    `[case] the crown fire, embers, smoke, torn-off licks, the gout of flame and the floor sparks are all phase-closed closed-form particles: every table repeats exactly at t+D (${particleTimes.length} phases)`,
  );
  h.check(
    !jsonEq(flyingSkull.debug.particlesAt(0.63, { seed: SEED }), flyingSkull.debug.particlesAt(0.63, { seed: SEED + 5 })) &&
      flyingSkull.debug.particlesAt(0.63, { seed: SEED }).length >= 20,
    `[case] the fire particle layout is seed-driven and alive (${flyingSkull.debug.particlesAt(0.63, { seed: SEED }).length} particles at t=0.63)`,
  );
  h.check(
    (() => {
      let covered = 0;
      let total = 0;
      for (const t of [0.3, 1.0, 2.1]) {
        const plan = planAt(t);
        const back = itemTrace(entryOf(plan, "flying-skull-fire-back"), project).map;
        const front = itemTrace(entryOf(plan, "flying-skull-fire-front"), project).map;
        for (const part of flyingSkull.debug.particlesAt(t, { seed: SEED })) {
          total += 1;
          const screen = project(part.world);
          const key = `${Math.round(screen.x)},${Math.round(screen.y)}`;
          if (back.has(key) || front.has(key)) covered += 1;
        }
      }
      return total > 0 && covered === total;
    })(),
    "[case] every fire particle pixel is exactly round(project(world)) for both the back and the front fire items (debug hook + host.api.project cross-check, no screen-space flames)",
  );

  // [case 5] the moving depth slot really re-sorts against the stone pillar
  const sortRows = [];
  for (let i = 0; i < 60; i += 1) {
    const t = (i / 60) * D;
    const st = flyingSkull.debug.skullAt(t);
    const plan = planAt(t);
    const pillar = plan.entries.find((entry) => entry.kind === "pillar");
    const bodyIndex = plan.order.indexOf("flying-skull-body");
    const pillarIndex = plan.order.indexOf("pillar");
    sortRows.push({
      t,
      expected: project(st.ground).y > pillar.sortY,
      actual: bodyIndex > pillarIndex,
      sortY: entryOf(plan, "flying-skull-body").sortY,
      pillarY: pillar.sortY,
    });
  }
  const agree = sortRows.filter((row) => row.expected === row.actual).length;
  const beforePillar = sortRows.filter((row) => !row.actual).length;
  const afterPillar = sortRows.filter((row) => row.actual).length;
  h.check(
    agree === sortRows.length && beforePillar > 0 && afterPillar > 0,
    `[case] the flight route crosses the pillar's depth plane: plan.order puts the skull before AND after the stone pillar (${beforePillar}/${afterPillar} of ${sortRows.length} phases), and the order flip is exactly predicted by project({x,y,0}).y vs the pillar sortY every time`,
  );
  h.check(
    new Set(sortRows.map((row) => `${row.sortY < row.pillarY ? "behind" : "front"}`)).size === 2,
    `[case] two distinct depth layouts over the loop (body sortY ${round2(Math.min(...sortRows.map((row) => row.sortY)))}..${round2(Math.max(...sortRows.map((row) => row.sortY)))} vs pillar ${round2(sortRows[0].pillarY)}) — the skull really flies through the scene`,
  );

  // [case 6] the skull sprite (burning eye pixels) is painted at project(bodyWorld)
  const eyeRows = [0.02, 0.3, 0.6, 0.9, 1.2, 2.1].map((t) => {
    const st = flyingSkull.debug.skullAt(t);
    const anchor = project(st.bodyWorld);
    const X = Math.round(anchor.x);
    const Y = Math.round(anchor.y);
    const { map } = itemTrace(entryOf(planAt(t), "flying-skull-body"), project);
    const left = map.get(`${X - 6},${Y - 2}`)?.color ?? null;
    const right = map.get(`${X + 5},${Y - 2}`)?.color ?? null;
    const bright = (color) => channel(color, 1) >= 240 && channel(color, 3) >= 200;
    return { t, X, Y, left, right, ok: bright(left) && bright(right) };
  });
  h.check(
    eyeRows.every((row) => row.ok),
    `[case] the burning-eye pixels sit exactly at project(bodyWorld) + (5,-2)/(-6,-2) at ${eyeRows.length} phases (debug hook + host.api.project cross-check: the skull sprite is drawn at the lifted projection, not pasted on screen)`,
  );

  // [case 7] `floor: true`: sparks pop out of the fire and skip along the floor
  let resting = 0;
  let belowFloor = 0;
  let airborne = 0;
  for (let i = 0; i < 240; i += 1) {
    for (const spark of flyingSkull.debug.floorSparksAt(i / 100, { seed: SEED })) {
      if (spark.world.z < -1e-9) belowFloor += 1;
      if (spark.world.z <= 1e-6) resting += 1;
      else airborne += 1;
    }
  }
  h.check(
    resting >= 100 && belowFloor === 0,
    `[case] floor sparks really reach the floor plane z = 0 and never sink below it (${resting} resting / ${airborne} airborne samples, ${belowFloor} below the floor)`,
  );
}

// ---- side-view original reference players (dom-stub smoke) ---------------------------------------

async function referencePlayerChecks(h) {
  const dom = installDomStub();
  try {
    for (const config of CONFIGS) {
      const tag = `[${config.id}]`;
      const canvas = createFakeCanvas();
      const ref = config.sample.createReferencePlayer({ canvas, seed: SEED, scale: 1 });
      await ref.ready;
      h.check(!!ref.player, `${tag} createReferencePlayer() created the runtime player for the vendored original`);
      h.check(
        ref.meta?.name === config.ref.name && ref.meta?.duration === config.duration && ref.meta?.loop === true && ref.meta?.bg === config.ref.bg,
        `${tag} original ${config.referenceEffectId} loaded (${ref.meta?.name}, ${ref.meta?.duration}s, loop ${ref.meta?.loop}, bg ${ref.meta?.bg})`,
      );
      const size = ref.meta.size;
      h.check(canvas.width === size[0] && canvas.height === size[1], `${tag} original renders at its own ${size[0]}x${size[1]} design size (canvas ${canvas.width}x${canvas.height})`);
      ref.render(config.duration * 0.4);
      const image = lastCompositedImage(canvas);
      h.check(!!image && image.width === size[0] && image.height === size[1], `${tag} original composited a full ${size[0]}x${size[1]} frame`);
      const painted = effectPixels(image);
      h.check(painted > 100, `${tag} original frame has visible effect pixels (${painted} px differ from the backdrop)`);
      ref.render(config.duration * 0.4);
      const again = lastCompositedImage(canvas);
      h.check(effectPixels(again) === painted && again.data[1337] === image.data[1337], `${tag} original seek is deterministic for the same t/seed`);
      ref.dispose();
      h.check(ref.player === null, `${tag} original player disposes cleanly`);
    }
  } finally {
    dom.restore();
  }
}

// ---- performance ---------------------------------------------------------------------------------

function performanceChecks(h, host) {
  for (const config of CONFIGS) {
    const tag = `[${config.id}]`;
    for (let i = 0; i < 5; i += 1) host.render(config.sample, 1.0, { seed: SEED }); // warm up
    const startedAt = nowMs();
    const frame = host.render(config.sample, 1.0, { seed: SEED });
    const ms = nowMs() - startedAt;
    h.check(ms < 40, `${tag} frameAt + full scene host render at 320x180 takes ${ms.toFixed(2)} ms (< 40 ms budget; ${frame.fills.length} fills, ${frame.pixels} px)`);
  }
}

// ---- run -----------------------------------------------------------------------------------------

export async function run(h) {
  const host = createSceneHost();

  h.section("generic COMMON.md §4 checks (interface / host / determinism / facings / pixels / loop seam / continuity)");
  for (const config of CONFIGS) genericChecks(h, host, config);

  h.section("ghost: low flight, trailing scalloped hem, hem motes, shrinking shadow");
  ghostCaseChecks(h, host);

  h.section("wisp: closed figure-eight, phase-closed soul-flame trail, pinned ground shadow");
  wispCaseChecks(h, host);

  h.section("flying-skull: z vs shadow, floor warm pool, jaw/flame loop, live depth slot");
  skullCaseChecks(h, host);

  h.section("side-view original reference players (vendored pixelfx + runtime/player.js under the DOM stub)");
  await referencePlayerChecks(h);

  h.section("performance budget");
  performanceChecks(h, host);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-critters-fly-b.test.mjs`
// (exports title/run so the batch suite could import it later.)
// ------------------------------------------------------------------------------------------------
import { pathToFileURL } from "node:url";

async function main() {
  const h = createHarness();
  const startedAt = nowMs();
  try {
    await run(h);
  } catch (error) {
    h.fail(`suite threw: ${error && error.stack ? error.stack : error}`);
  }
  console.log(h.lines.join("\n"));
  const okCount = h.lines.filter((line) => line.startsWith("ok ")).length;
  const elapsed = ((nowMs() - startedAt) / 1000).toFixed(2);
  if (h.failures.length) {
    console.log(`\nFAILED ${h.failures.length} check(s) in ${elapsed}s`);
    process.exitCode = 1;
  } else {
    console.log(`\nok 1 suite, ${okCount} checks, 0 failures (${elapsed}s)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}