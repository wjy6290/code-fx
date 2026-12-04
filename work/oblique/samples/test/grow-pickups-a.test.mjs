// Acceptance suite for line-E G7 / slice S1 — pickups-a: collect-burst / crystal-shard / gem-spin / heart-pickup.
//
//   node work/oblique/samples/test/grow-pickups-a.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub, so every check
// exercises exactly what the gallery plays: the 320x180 projection, ground/world depth sorting, the fixed world
// anchor plumbing and the scene actors. The suite is standalone (createHarness + title/run export, exitCode=1 on
// failure) and does not touch any shared platform file.
//
// What is covered (common contract):
//   * interface + upstream metadata (id/referenceEffectId/duration/loop/defaultSeed/keyframes/description/debug),
//   * real-host buildPlan at 14 times per sample with exact ground/world layer shapes and one fixed world anchor,
//   * determinism, different-seed variation, out-of-order jumps, eight facings (direction independent),
//   * whole design pixels, exact loop seams (t, t+D, t+2D), any-phase non-emptiness, boundary-frame continuity,
//   * one-shot lifecycle for collect-burst (duration-ε lit, duration/duration+1 empty, negative time clamps),
//   * the horizontal side-view originals through runtime/player.js + the DOM stub (meta/render/repeat/dispose),
//   * a < 40 ms per frame performance budget on the full scene render.
//
// Case-specific assertions are marked [case] — they are the ones that catch a wrong adaptation (e.g. drawing the
// side-view original's screen coordinates as screen content instead of rebuilding it at a real world point):
//   collect-burst : white flash -> light cross -> thin ring ahead of the soft ring (radius grows), star sparks
//     thrown wide on curving paths that brake/hang/wink out, rising motes as real world-z points, light pool /
//     ground flash / floor rings pinned to one fixed world point (cross-checked through the real project()).
//   crystal-shard : shadow pinned to the fixed world point while the billboard's projected Y follows the world-z
//     bob; rising => smaller/fainter shadow; two crack pulses a loop with a break flare at the sheared top; the
//     breathing floor ring; the orbiting splinters' closed phase and front/back alternation; sheared top.
//   gem-spin      : same world-anchor/height proof; facets catch the light in turn (8 facet indices rotate through
//     the specular/lit maximum), the crown flash stripe position is measured against sin(spin+0.8), the star flare
//     fires twice a loop, the refracted floor spots orbit the fixed ground point and are closed.
//   heart-pickup  : lub-dub (two beats a loop, the echo smaller) squash/stretch measured on the rendered heart;
//     rendered glow + projected floor ring swell on the big beat; tiny hearts drift up as real world points; same
//     shadow/height proof.
//
// Run standalone (exitCode 1 on any FAIL). The last line is `ok 1 suite, N checks, 0 failures (Xs)`.

import * as collectBurst from "../fx/collect-burst.mjs";
import * as crystalShard from "../fx/crystal-shard.mjs";
import * as gemSpin from "../fx/gem-spin.mjs";
import * as heartPickup from "../fx/heart-pickup.mjs";

// Upstream vendored originals: read-only references for the metadata cross-checks and the palette colours.
import * as vendorCollect from "../vendor/pixelfx/src/fx/pickups/collect-burst.js";
import * as vendorCrystal from "../vendor/pixelfx/src/fx/pickups/crystal-shard.js";
import * as vendorGem from "../vendor/pixelfx/src/fx/pickups/gem-spin.js";
import * as vendorHeart from "../vendor/pixelfx/src/fx/pickups/heart-pickup.js";

import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage, hashBuffer, litPixels } from "./dom-stub.mjs";

export const title =
  "line-E S1 pickups-a: collect-burst / crystal-shard / gem-spin / heart-pickup rebuilt at fixed oblique world points";

const DESIGN = { width: 320, height: 180 };

// ------------------------------------------------------------------------------------------------
// sample table: upstream vendored module + expected upstream metadata + expected oblique layer shape
// ------------------------------------------------------------------------------------------------
const CASES = [
  {
    sample: collectBurst,
    vendor: vendorCollect,
    file: "collect-burst",
    name: "采集爆发",
    duration: 1.35,
    loop: false,
    seed: 3,
    mode: "one-shot",
    groundOrder: ["collect-floor", "collect-rings"],
    worldOrder: ["collect-flash", "collect-stars", "collect-motes", "collect-light"],
    shadowLabel: "collect-floor",
  },
  {
    sample: crystalShard,
    vendor: vendorCrystal,
    file: "crystal-shard",
    name: "破碎晶片",
    duration: 3.2,
    loop: true,
    seed: 8,
    mode: "loop",
    groundOrder: ["crystal-shadow", "crystal-floor"],
    worldOrder: ["crystal-splinters-back", "crystal-body", "crystal-embers", "crystal-splinters-front", "crystal-light"],
    shadowLabel: "crystal-shadow",
    bodyLabel: "crystal-body",
  },
  {
    sample: gemSpin,
    vendor: vendorGem,
    file: "gem-spin",
    name: "旋转宝石",
    duration: 2.4,
    loop: true,
    seed: 6,
    mode: "loop",
    groundOrder: ["gem-shadow", "gem-refraction"],
    worldOrder: ["gem-body", "gem-sparkles", "gem-light"],
    shadowLabel: "gem-shadow",
    bodyLabel: "gem-body",
  },
  {
    sample: heartPickup,
    vendor: vendorHeart,
    file: "heart-pickup",
    name: "爱心拾取",
    duration: 1.2,
    loop: true,
    seed: 4,
    mode: "loop",
    groundOrder: ["heart-shadow", "heart-floor"],
    worldOrder: ["heart-body", "heart-minis", "heart-light"],
    shadowLabel: "heart-shadow",
    bodyLabel: "heart-body",
  },
];

// ------------------------------------------------------------------------------------------------
// generic helpers
// ------------------------------------------------------------------------------------------------

/** Draw only the sample's own items through the scene host's projection (no actors/pillar) -> effect-only frame. */
function effectFrame(host, sample, t, options = {}) {
  const seed = Number.isFinite(options.seed) ? options.seed : sample.defaultSeed;
  const plan = host.plan(sample, t, { seed, ...options });
  const project = host.api.project;
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const entry of plan.ground) entry.draw(ctx, project);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, project);
  for (const entry of plan.screen) entry.draw(ctx, project);
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { plan, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** Draw the same sample items but via a raw `frameAt` array (used with a custom resolveAnchor). */
function rawDraw(items, project) {
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  for (const item of items) if (item.layer === "ground") item.draw(ctx, project);
  for (const item of items) if (item.layer === "world") item.draw(ctx, project);
  for (const item of items) if (item.layer === "screen") item.draw(ctx, project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Bounding box of a fillRect list (design pixels, inclusive). */
function bbox(fills) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const call of fills) {
    minX = Math.min(minX, call.x);
    maxX = Math.max(maxX, call.x + call.w - 1);
    minY = Math.min(minY, call.y);
    maxY = Math.max(maxY, call.y + call.h - 1);
  }
  if (!Number.isFinite(minX)) return null;
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/** Colour-aware pixel-set identity for continuity checks. */
const pixelSet = (fills) =>
  new Set(fills.map((call) => `${call.x},${call.y}|${call.color}|${Math.round(call.alpha * 1000)}`));
function jaccard(a, b) {
  let inter = 0;
  for (const key of a) if (b.has(key)) inter += 1;
  const union = a.size + b.size - inter;
  return union ? 1 - inter / union : 0;
}
const medianOf = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const worldEntries = (plan) => plan.entries.filter((entry) => entry.kind === "world");
const labelsOf = (entries) => entries.map((entry) => entry.label);

/** The plan entry (ground or world) with an id/label inside one rendered plan. */
function planEntry(host, sample, t, label, options = {}) {
  const plan = host.plan(sample, t, { seed: Number.isFinite(options.seed) ? options.seed : sample.defaultSeed, ...options });
  return [...plan.ground, ...plan.entries, ...plan.screen].find((entry) => entry.label === label || entry.id === label) ?? null;
}

/** Fill list of one entry drawn alone (whole design pixels, through the real projection). */
function entryFills(host, sample, t, label, options = {}) {
  const entry = planEntry(host, sample, t, label, options);
  if (!entry) return null;
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  entry.draw(ctx, host.api.project);
  return ctx.calls.filter((call) => call.op === "fillRect");
}

/** Fixed world ground point of a sample (captured from the real scene host's target feet at t=0). */
const siteOf = (host, sample) => sample.debug.siteOf(host.api.scene.resolveAnchor);
const screenOf = (host, site) => host.api.project({ x: site.x, y: site.y, z: 0 });
const bodyScreenOf = (host, site, z) => host.api.project({ x: site.x, y: site.y, z });

/** Pixels of one entry matching one of the given colours. */
const byColor = (fills, colors) => fills.filter((call) => colors.includes(call.color));

/**
 * The [case] world-anchor audit shared by all four pickups. It is the assertion that catches "the side-view
 * screen coordinates were just pasted onto the screen": the pickup site must move with the real anchor world
 * point, the drawn ground content must land exactly at project(site) through the host projection, and the anchor
 * may only ever be queried at t=0 (a moving actor cannot drag the effect).
 */
function anchorCase(h, host, sample, tag, shadowLabel) {
  const project = host.api.project;
  const tMid = sample.loop ? 0.41 * sample.duration : 0.62;
  const A = { x: 20, y: 55 };
  const B = { x: -40, y: -70 };
  const calls = [];
  const anchorAt = (point) => (actor, hook, time) => {
    calls.push({ actor, hook, time });
    return { x: point.x, y: point.y, z: 0 };
  };
  const anchorA = anchorAt(A);
  const anchorB = anchorAt(B);
  const siteA = sample.debug.siteOf(anchorA);
  const siteB = sample.debug.siteOf(anchorB);
  const itemsA = sample.frameAt(tMid, { seed: sample.defaultSeed, resolveAnchor: anchorA });
  const itemsB = sample.frameAt(tMid, { seed: sample.defaultSeed, resolveAnchor: anchorB });
  const groundPointsA = itemsA.map((item) => item.groundPoint).filter(Boolean);
  const allSameA = groundPointsA.length > 0 && groundPointsA.every((point) => point.x === siteA.x && point.y === siteA.y);
  h.check(
    allSameA && calls.length > 0 && calls.every((call) => call.time === 0 && call.actor === "target" && call.hook === "feet"),
    `[case] ${tag}: the pickup site is the target-feet anchor at t=0 only (${calls.length} queries, all t=0) and every item shares that world point (${JSON.stringify(groundPointsA[0])})`,
  );
  // the drawn floor shadow/light pool must land on project(site), not on a pasted screen coordinate
  const shadowItem = (items) => items.find((item) => item.id === shadowLabel) ?? null;
  const shadowA = bbox(rawDraw([shadowItem(itemsA)].filter(Boolean), project));
  const shadowB = bbox(rawDraw([shadowItem(itemsB)].filter(Boolean), project));
  const expectedA = screenOf(host, siteA);
  const expectedB = screenOf(host, siteB);
  h.check(
    shadowA && Math.abs(shadowA.cx - expectedA.x) <= 2.5 && Math.abs(shadowA.cy - expectedA.y) <= 2.5,
    `[case] ${tag}: the drawn floor shadow/light pool is centred on project(site) of the real anchor (${shadowA ? `${shadowA.cx.toFixed(1)},${shadowA.cy.toFixed(1)}` : "none"} vs ${expectedA.x.toFixed(1)},${expectedA.y.toFixed(1)})`,
  );
  h.check(
    shadowB &&
      Math.abs(shadowB.cx - expectedB.x) <= 2.5 &&
      Math.abs(shadowB.cy - expectedB.y) <= 2.5 &&
      Math.abs(shadowB.cx - shadowA.cx) >= 10,
    `[case] ${tag}: moving the anchor world point moves the floor content with it (${shadowA ? shadowA.cx.toFixed(0) : "-"} → ${shadowB ? shadowB.cx.toFixed(0) : "-"} px, project ${expectedA.x.toFixed(0)} → ${expectedB.x.toFixed(0)})`,
  );
  // a moving actor at later times must not drag the pickup: only t=0 is ever queried
  const driftingCalls = [];
  const drifting = (actor, hook, time) => {
    driftingCalls.push(time);
    return { x: A.x + time * 40, y: A.y - time * 25, z: 0 };
  };
  const early = sample.frameAt(0, { seed: sample.defaultSeed, resolveAnchor: drifting })[0].groundPoint;
  const late = sample.frameAt(sample.loop ? 0.9 * sample.duration : 1.1, { seed: sample.defaultSeed, resolveAnchor: drifting })[0].groundPoint;
  h.check(
    early.x === late.x && early.y === late.y && driftingCalls.every((time) => time === 0),
    `[case] ${tag}: a moving target cannot drag the pickup — the world point is captured once at t=0 (${JSON.stringify(early)})`,
  );
}

/**
 * The [case] height proof shared by the three bobbing pickups: the billboard's on-screen Y follows the real
 * world-z bob through the host projection while its ground shadow stays on the fixed world (x, y); the shadow
 * shrinks and fades as the object rises.
 */
function heightCase(h, host, sample, tag, config) {
  const project = host.api.project;
  const site = siteOf(host, sample);
  const groundScreen = screenOf(host, site);
  const phases = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95];
  const rows = phases.map((phase) => {
    const t = phase * sample.duration;
    const pose = sample.debug.poseAt(phase);
    const bodyBox = bbox(entryFills(host, sample, t, config.bodyLabel));
    const shadowBox = bbox(entryFills(host, sample, t, config.shadowLabel));
    const expected = bodyScreenOf(host, site, pose.z);
    const shadow = sample.debug.shadowAt(phase);
    return { phase, z: pose.z, bodyBox, shadowBox, expected, shadow };
  });
  const offsets = rows.map((row) => row.bodyBox.cy - row.expected.y);
  const offsetSpread = Math.max(...offsets) - Math.min(...offsets);
  const expectedRange = Math.max(...rows.map((row) => row.expected.y)) - Math.min(...rows.map((row) => row.expected.y));
  const drawnRange = Math.max(...rows.map((row) => row.bodyBox.cy)) - Math.min(...rows.map((row) => row.bodyBox.cy));
  const shadowDrift = Math.max(
    ...rows.map((row) => Math.hypot(row.shadowBox.cx - groundScreen.x, row.shadowBox.cy - groundScreen.y)),
  );
  h.check(
    offsetSpread <= 1.5 && expectedRange >= 1.8 && drawnRange >= 1 && shadowDrift <= 1.5,
    `[case] ${tag}: the body's projected Y follows the world-z bob (drawn Y range ${drawnRange.toFixed(1)} px, project Y range ${expectedRange.toFixed(1)} px, offset spread ${offsetSpread.toFixed(2)} px) while the floor shadow stays on the fixed world point (drift ${shadowDrift.toFixed(2)} px)`,
  );
  // highest vs lowest hover phase: shadow must shrink AND fade when the object rises
  const high = rows.reduce((a, b) => (b.z > a.z ? b : a));
  const low = rows.reduce((a, b) => (b.z < a.z ? b : a));
  h.check(
    high.shadow.radius < low.shadow.radius &&
      high.shadow.alpha < low.shadow.alpha &&
      high.shadowBox.width < low.shadowBox.width &&
      high.shadowBox.height <= low.shadowBox.height,
    `[case] ${tag}: rising makes the floor shadow smaller and fainter (radius ${high.shadow.radius.toFixed(2)} vs ${low.shadow.radius.toFixed(2)}, alpha ${high.shadow.alpha.toFixed(2)} vs ${low.shadow.alpha.toFixed(2)}, drawn ${high.shadowBox.width}x${high.shadowBox.height} vs ${low.shadowBox.width}x${low.shadowBox.height} px at z ${high.z.toFixed(1)} vs ${low.z.toFixed(1)})`,
  );
}

// ------------------------------------------------------------------------------------------------
// suite body
// ------------------------------------------------------------------------------------------------
export async function run(h) {
  const host = createSceneHost();

  // ===============================================================================================
  // shared: interface + upstream provenance
  // ===============================================================================================
  h.section("S1: interface contract + upstream provenance (4 samples)");
  for (const config of CASES) {
    const { sample, vendor } = config;
    const tag = config.file;
    h.check(sample.id === tag, `${tag}: id is "${tag}" (got ${sample.id})`);
    h.check(sample.name === config.name, `${tag}: Chinese display name kept ("${sample.name}")`);
    h.check(
      sample.referenceEffectId === `pixelfx:pickups/${tag}`,
      `${tag}: referenceEffectId = pixelfx:pickups/${tag} (got ${sample.referenceEffectId})`,
    );
    h.check(
      vendor.meta.name.length > 0 && vendor.meta.duration === config.duration && vendor.meta.loop === config.loop && vendor.meta.bg === "ground",
      `${tag}: vendored original metadata matches (${vendor.meta.name}, ${vendor.meta.duration}s, loop ${vendor.meta.loop}, bg ${vendor.meta.bg})`,
    );
    h.check(
      sample.duration === vendor.meta.duration && sample.duration === config.duration && sample.loop === vendor.meta.loop,
      `${tag}: upstream duration/loop kept exactly (${sample.duration}s, loop ${sample.loop})`,
    );
    h.check(sample.loop === config.loop, `${tag}: loop flag is ${config.loop} as upstream declares (${sample.loop})`);
    h.check(
      sample.defaultSeed === vendor.meta.options.seed,
      `${tag}: defaultSeed follows the upstream option (${sample.defaultSeed})`,
    );
    h.check(
      typeof sample.frameAt === "function" && typeof sample.createReferencePlayer === "function",
      `${tag}: frameAt + createReferencePlayer are functions`,
    );
    h.check(
      typeof sample.description === "string" && sample.description.length > 16,
      `${tag}: description documents the kept beats + oblique rebuild (${sample.description.length} chars)`,
    );
    h.check(
      Array.isArray(sample.keyframes) && sample.keyframes.length >= 4 && sample.keyframes.length <= 7,
      `${tag}: 4-7 documented keyframes (${sample.keyframes.length})`,
    );
    h.check(
      sample.keyframes.every(
        (key) => Number.isFinite(key.t) && key.t >= 0 && key.t < sample.duration && typeof key.label === "string" && key.label.length > 0,
      ),
      `${tag}: every keyframe sits inside [0, duration) with a label (${sample.keyframes.map((key) => key.t).join(", ")}s)`,
    );
    h.check(
      sample.keyframes.every((key, index) => index === 0 || key.t > sample.keyframes[index - 1].t),
      `${tag}: keyframes are ordered in time`,
    );
    h.check(
      sample.debug && sample.debug.timeline && sample.debug.timeline.duration === sample.duration && sample.debug.timeline.loop === sample.loop,
      `${tag}: debug timeline hook matches the module contract (duration ${sample.debug?.timeline?.duration}s, loop ${sample.debug?.timeline?.loop})`,
    );
  }

  // ===============================================================================================
  // shared: real scene host integration across the lifecycle
  // ===============================================================================================
  h.section("S1: real scene host buildPlan over the lifecycle (14 probes per sample)");
  for (const config of CASES) {
    const { sample } = config;
    const tag = config.file;
    const times = Array.from({ length: 14 }, (_, index) => ((index + 0.5) / 14) * sample.duration);
    const site = siteOf(host, sample);
    let hostOk = true;
    let shapesOk = true;
    let anchorsOk = true;
    let orderOk = true;
    const countRows = [];
    for (const t of times) {
      try {
        const plan = host.plan(sample, t, { seed: sample.defaultSeed });
        countRows.push(`${t.toFixed(2)}:${plan.counts.effectGround}g/${plan.counts.effectWorld}w`);
        if (plan.counts.effectScreen !== 0) shapesOk = false;
        if (plan.counts.effectGround !== config.groundOrder.length || plan.counts.effectWorld !== config.worldOrder.length) shapesOk = false;
        if (plan.screen.length !== 0) shapesOk = false;
        if (plan.items.all.length !== config.groundOrder.length + config.worldOrder.length) shapesOk = false;
        if (JSON.stringify(labelsOf(plan.ground)) !== JSON.stringify(config.groundOrder)) shapesOk = false;
        if (JSON.stringify(labelsOf(worldEntries(plan))) !== JSON.stringify(config.worldOrder)) shapesOk = false;
        for (const entry of [...plan.ground, ...worldEntries(plan)]) {
          if (!entry.groundPoint || entry.groundPoint.x !== site.x || entry.groundPoint.y !== site.y) anchorsOk = false;
        }
        const sorted = plan.entries.every(
          (entry, index) => index === 0 || entry.sortY >= plan.entries[index - 1].sortY,
        );
        if (!sorted) orderOk = false;
        for (const entry of plan.ground) {
          const expectedSortY = host.api.project({ x: entry.groundPoint.x, y: entry.groundPoint.y, z: 0 }).y;
          if (Math.abs(entry.sortY - expectedSortY) > 1e-9) orderOk = false;
        }
      } catch (error) {
        hostOk = false;
        h.fail(`${tag}: real scene host rejected frameAt(${t.toFixed(3)}): ${error.message}`);
        break;
      }
    }
    h.check(hostOk, `${tag}: frameAt output passes the real host's item validation at ${times.length} lifecycle times`);
    h.check(
      shapesOk,
      `${tag}: layer shape is stable every frame — ${config.groundOrder.length} ground + ${config.worldOrder.length} world + 0 screen, in the designed order (${countRows[7]})`,
    );
    h.check(
      anchorsOk,
      `${tag}: every ground/world item is authored at the same fixed world point (${JSON.stringify(site)})`,
    );
    h.check(
      orderOk,
      `${tag}: the world layer is depth-sorted on the projected ground Y and the ground layer projects to the same point`,
    );
    if (config.mode === "one-shot") {
      const planAtEnd = host.plan(sample, sample.duration, { seed: sample.defaultSeed });
      const planAfter = host.plan(sample, sample.duration + 1, { seed: sample.defaultSeed });
      h.check(
        planAtEnd.counts.effectGround === 0 &&
          planAtEnd.counts.effectWorld === 0 &&
          planAtEnd.items.all.length === 0 &&
          planAfter.items.all.length === 0,
        `${tag}: after the one-shot the host plan carries no effect item (duration ${planAtEnd.items.all.length}, duration+1 ${planAfter.items.all.length})`,
      );
    }
    h.check(
      planEntry(host, sample, times[5], config.groundOrder[0]) !== null &&
        planEntry(host, sample, times[5], config.worldOrder[0]) !== null,
      `${tag}: named entries resolve through the host plan (ground "${config.groundOrder[0]}", world "${config.worldOrder[0]}")`,
    );
  }

  // ===============================================================================================
  // shared: determinism / jump-to-time / seed sensitivity
  // ===============================================================================================
  h.section("S1: determinism, out-of-order jumps and seed sensitivity");
  for (const config of CASES) {
    const { sample } = config;
    const tag = config.file;
    const tDet = config.mode === "loop" ? 0.37 * sample.duration : 0.62;
    const first = effectFrame(host, sample, tDet, { seed: 7 });
    const second = effectFrame(host, sample, tDet, { seed: 7 });
    h.check(
      first.hash === second.hash && first.pixels === second.pixels,
      `${tag}: same (t, seed) reproduces the identical effect frame (hash ${first.hash.toString(16)}, ${first.pixels} px)`,
    );
    const otherSeed = effectFrame(host, sample, tDet, { seed: 8 });
    h.check(otherSeed.hash !== first.hash, `${tag}: a different seed changes the effect frame (seed 7 vs 8)`);
    const jumpTimes = config.mode === "loop" ? [0.62, 0.1, 0.81, 0.37].map((phase) => phase * sample.duration) : [0.05, 0.9, 0.2, 0.5];
    const forward = jumpTimes.map((t) => effectFrame(host, sample, t, { seed: 7 }).hash);
    const backward = [...jumpTimes].reverse().map((t) => effectFrame(host, sample, t, { seed: 7 }).hash).reverse();
    h.check(
      forward.every((hash, index) => hash === backward[index]),
      `${tag}: out-of-order jumps (${jumpTimes.map((t) => t.toFixed(2)).join(", ")}) match a forward pass`,
    );
  }

  // ===============================================================================================
  // shared: eight directions + integer pixels
  // ===============================================================================================
  h.section("S1: eight facings render non-empty and are direction independent; whole-pixel output");
  for (const config of CASES) {
    const { sample } = config;
    const tag = config.file;
    const tFacing = config.mode === "loop" ? 0.43 * sample.duration : 0.62;
    const facingFrames = EIGHT_DIRECTIONS.map((direction) =>
      effectFrame(host, sample, tFacing, { seed: sample.defaultSeed, facing: direction.facing }),
    );
    h.check(
      facingFrames.every((frame) => frame.pixels > 100 && frame.fills.length > 20),
      `${tag}: all eight facings render a non-empty effect frame (min ${Math.min(...facingFrames.map((frame) => frame.pixels))} painted px)`,
    );
    h.check(
      new Set(facingFrames.map((frame) => frame.hash)).size === 1,
      `${tag}: the effect is direction independent — all eight facings share one effect-only hash`,
    );
    const integerTimes = Array.from({ length: 10 }, (_, index) => ((index + 0.5) / 10) * sample.duration);
    const integerBad = integerTimes.filter((t) => nonIntegerFills(host.render(sample, t, { seed: sample.defaultSeed })).length);
    h.check(integerBad.length === 0, `${tag}: every fillRect lands on whole design pixels (${integerTimes.length} full scene frames)`);
  }

  // ===============================================================================================
  // shared: exact loop / any-phase non-empty / boundary continuity (loop samples)
  // ===============================================================================================
  h.section("S1: exact loop seam, any-phase non-empty and boundary-frame continuity");
  for (const config of CASES.filter((entry) => entry.mode === "loop")) {
    const { sample } = config;
    const tag = config.file;
    const D = sample.duration;
    const seamPhases = [0.07, 0.31, 0.53, 0.71, 0.97];
    let seamOk = true;
    let seamPairs = 0;
    for (const phase of seamPhases) {
      const t = Math.round(phase * D * 1000) / 1000;
      const base = effectFrame(host, sample, t, { seed: config.seed }).hash;
      for (const k of [1, 2]) {
        if (effectFrame(host, sample, t + k * D, { seed: config.seed }).hash === base) seamPairs += 1;
        else seamOk = false;
      }
    }
    h.check(
      seamOk,
      `[case] ${tag}: loop seam is bit-exactly periodic — hash(t) == hash(t+D) == hash(t+2D) at ${seamPhases.length} phases (${seamPairs}/10 pairs)`,
    );
    const probes = [-0.5, -0.31, 0, 1e-9, D - 1e-6, D, D + 1.5, D * 7.25];
    h.check(
      probes.every((t) => effectFrame(host, sample, t, { seed: config.seed }).pixels > 100),
      `[case] ${tag}: frameAt never returns an empty frame, including 0, duration-ε, duration, negative and 7.25x cycle time (${probes.length} probes)`,
    );
    h.check(
      effectFrame(host, sample, -0.31, { seed: config.seed }).hash ===
        effectFrame(host, sample, D - 0.31, { seed: config.seed }).hash,
      `[case] ${tag}: negative time maps onto the same loop phase as t + duration (no jump at t<0)`,
    );
    const ordinary = [0.15, 0.4, 0.6, 0.85].map((phase) =>
      jaccard(
        pixelSet(effectFrame(host, sample, phase * D, { seed: config.seed }).fills),
        pixelSet(effectFrame(host, sample, phase * D + 0.004, { seed: config.seed }).fills),
      ),
    );
    const boundaryA = jaccard(
      pixelSet(effectFrame(host, sample, D - 0.002, { seed: config.seed }).fills),
      pixelSet(effectFrame(host, sample, D + 0.002, { seed: config.seed }).fills),
    );
    const boundaryB = jaccard(
      pixelSet(effectFrame(host, sample, 2 * D - 0.002, { seed: config.seed }).fills),
      pixelSet(effectFrame(host, sample, 2 * D + 0.002, { seed: config.seed }).fills),
    );
    const limit = Math.max(medianOf(ordinary) * 1.6, Math.max(...ordinary) * 1.25);
    h.check(
      boundaryA <= limit && boundaryB <= limit,
      `[case] ${tag}: the loop boundary does not jump — boundary jaccard ${boundaryA.toFixed(3)}/${boundaryB.toFixed(3)} <= limit ${limit.toFixed(3)} (ordinary median ${medianOf(ordinary).toFixed(3)})`,
    );
  }

  // ===============================================================================================
  // shared: one-shot lifecycle (collect-burst)
  // ===============================================================================================
  h.section("S1: one-shot lifecycle (collect-burst)");
  {
    const config = CASES[0];
    const { sample } = config;
    const D = sample.duration;
    const last = effectFrame(host, sample, D - 1e-6, { seed: config.seed });
    h.check(
      sample.frameAt(D - 1e-6, { seed: config.seed }).length > 0 && last.pixels > 40,
      `[case] collect-burst: duration-ε still paints the tail (${last.fills.length} fills, ${last.pixels} px)`,
    );
    h.check(
      sample.frameAt(D, { seed: config.seed }).length === 0 && sample.frameAt(D + 1, { seed: config.seed }).length === 0,
      "[case] collect-burst: frameAt returns [] at duration and duration+1 (strict one-shot cleanup)",
    );
    h.check(
      effectFrame(host, sample, -1, { seed: config.seed }).hash === effectFrame(host, sample, 0, { seed: config.seed }).hash,
      "[case] collect-burst: negative time clamps to t=0 (same first frame, no crash)",
    );
    const stageFrames = sample.keyframes.map((keyframe) => effectFrame(host, sample, keyframe.t, { seed: config.seed }));
    h.check(
      stageFrames.every((frame) => frame.pixels > 40 && frame.fills.length > 10),
      `[case] collect-burst: all ${sample.keyframes.length} documented keyframes are non-empty stages (min ${Math.min(...stageFrames.map((frame) => frame.pixels))} px)`,
    );
  }

  // ===============================================================================================
  // [case] collect-burst: staged beats, rings, star paths
  // ===============================================================================================
  h.section("collect-burst: [case] staged pickup beats");
  {
    const sample = collectBurst;
    const tag = "collect-burst";
    // white flash -> light cross -> gone
    const flashWhite = (t) => byColor(entryFills(host, sample, t, "collect-flash"), ["#ffffff"]).length;
    const stage = sample.debug.flashAt(0.02);
    const stageMid = sample.debug.flashAt(0.1);
    const stageEnd = sample.debug.flashAt(0.16);
    h.check(
      stage.flash.active &&
        stage.cross.active &&
        flashWhite(0.02) > 80 &&
        !stageMid.flash.active &&
        stageMid.cross.active &&
        flashWhite(0.1) > 0 &&
        flashWhite(0.1) < flashWhite(0.02) / 4 &&
        !stageEnd.cross.active &&
        entryFills(host, sample, 0.16, "collect-flash").length === 0,
      `[case] ${tag}: white flash (${flashWhite(0.02)} white px) -> light cross (${flashWhite(0.1)} white px) -> gone by 0.16s, exactly the upstream order`,
    );
    // thin ring snaps out ahead of the soft trailing ring, both radii grow with time
    const ringsAt = (t) => sample.debug.ringsAt(t);
    const radiusSeries = (index) =>
      [0.02, 0.06, 0.1, 0.16, 0.22, 0.28, 0.34, 0.4, 0.46].map((t) => {
        const ring = ringsAt(t)[index];
        return ring.active ? ring.radius : null;
      });
    const ring0 = radiusSeries(0).filter((radius) => radius !== null);
    const ring1 = radiusSeries(1).filter((radius) => radius !== null);
    const monotonic = (values) => values.every((value, index) => index === 0 || value > values[index - 1]);
    h.check(
      monotonic(ring0) && monotonic(ring1) && ringsAt(0.05)[0].radius > ringsAt(0.05)[1].radius,
      `[case] ${tag}: the thin ring snaps out first and both ring radii grow monotonically (thin ${ring0[0]?.toFixed(1)}→${ring0.at(-1)?.toFixed(1)}, soft ${ring1[0]?.toFixed(1)}→${ring1.at(-1)?.toFixed(1)} world units)`,
    );
    const ringBox = (t) => bbox(entryFills(host, sample, t, "collect-rings"));
    const ringBoxes = [0.02, 0.05, 0.1, 0.2].map(ringBox);
    h.check(
      ringBoxes.every((box, index) => index === 0 || box.width > ringBoxes[index - 1].width),
      `[case] ${tag}: the rendered floor rings expand on screen (bbox widths ${ringBoxes.map((box) => box.width).join("→")} px)`,
    );
    // the pickup floor pool keeps breathing after the rings are gone, and stays non-empty for the whole tail
    h.check(
      entryFills(host, sample, 0.02, "collect-floor").length > 0 &&
        entryFills(host, sample, 1.3, "collect-floor").length > 20,
      `[case] ${tag}: the floor light pool persists through the tail (${entryFills(host, sample, 1.3, "collect-floor").length} fills at 1.3s)`,
    );
    // star sparks: curving path, braking, hovering, winking out
    const stars = sample.debug.starsOf(sample.defaultSeed);
    const star = stars.reduce((a, b) => (b.life > a.life ? b : a));
    const s01 = sample.debug.starAt(star, 0.1);
    const s03 = sample.debug.starAt(star, 0.3);
    const lateAge = Math.min(star.life - 1e-6, 1.0);
    const sLate = sample.debug.starAt(star, lateAge);
    const latePrev = sample.debug.starAt(star, lateAge - 0.1);
    const speedDecay = s01 && sLate ? s01.speed / Math.max(1e-9, sLate.speed) : 0;
    const lateTravel = sLate && latePrev ? Math.hypot(sLate.x - latePrev.x, sLate.y - latePrev.y) : Infinity;
    const headingTurn = s01 && s03 ? Math.abs(s03.heading - s01.heading) : 0;
    let floorClamped = true;
    let winkSeen = false;
    for (const candidate of stars) {
      for (let i = 1; i < 120; i += 1) {
        const age = (i / 120) * candidate.life;
        const state = sample.debug.starAt(candidate, age);
        if (!state) continue;
        if (state.y > sample.debug.timeline.bodyFloor + 1e-9) floorClamped = false;
        if (state.k < 0.3 && state.arm === 0) winkSeen = true;
      }
    }
    h.check(
      speedDecay > 20 &&
        lateTravel < 2 &&
        headingTurn > 0.3 &&
        floorClamped &&
        winkSeen &&
        stars.every((candidate) => sample.debug.starAt(candidate, candidate.life) === null) &&
        entryFills(host, sample, 0.62, "collect-stars").length > 60 &&
        entryFills(host, sample, 1.2, "collect-stars").length === 0,
      `[case] ${tag}: star sparks follow curving paths (heading Δ ${headingTurn.toFixed(2)} rad), brake (speed /${speedDecay.toFixed(0)}), hover (<${lateTravel.toFixed(2)} units per 0.1s), stay on the spark floor, wink out and all die before 1.2s`,
    );
  }

  // ===============================================================================================
  // [case] collect-burst: rising motes are real world-z points; anchor proof
  // ===============================================================================================
  h.section("collect-burst: [case] world-anchored floor + real world-z motes");
  {
    const sample = collectBurst;
    const tag = "collect-burst";
    const site = siteOf(host, sample);
    const groundScreen = screenOf(host, site);
    const floorBoxes = [0.02, 0.2, 0.6, 1.2].map((t) => bbox(entryFills(host, sample, t, "collect-floor")));
    h.check(
      floorBoxes.every((box) => Math.abs(box.cx - groundScreen.x) <= 1.5 && Math.abs(box.cy - groundScreen.y) <= 1.5),
      `[case] ${tag}: the light pool / ground flash never leaves the fixed world ground point (${floorBoxes.map((box) => `${box.cx.toFixed(0)},${box.cy.toFixed(0)}`).join(" ")} vs ${groundScreen.x.toFixed(0)},${groundScreen.y.toFixed(0)})`,
    );
    const motes = sample.debug.motesOf(sample.defaultSeed);
    const mote = motes[0];
    const earlyMote = sample.debug.moteAt(site, mote, mote.delay + 0.1);
    const lateMote = sample.debug.moteAt(site, mote, mote.delay + mote.life * 0.8);
    const earlyScreen = earlyMote ? bodyScreenOf(host, site, earlyMote.world.z) : null;
    const lateScreen = lateMote ? bodyScreenOf(host, site, lateMote.world.z) : null;
    h.check(
      !!earlyMote &&
        !!lateMote &&
        lateMote.world.z > earlyMote.world.z + 5 &&
        lateScreen.y < earlyScreen.y - 3 &&
        entryFills(host, sample, mote.delay + mote.life * 0.8, "collect-motes").length > 0,
      `[case] ${tag}: the rising motes are real world points — world z only grows (${earlyMote?.world.z.toFixed(1)}→${lateMote?.world.z.toFixed(1)}) and their projected Y climbs (${earlyScreen?.y.toFixed(1)}→${lateScreen?.y.toFixed(1)})`,
    );
    anchorCase(h, host, sample, tag, "collect-floor");
  }

  // ===============================================================================================
  // [case] crystal-shard: crack pulses, break flare, breathing floor ring, splinter orbit, sheared top
  // ===============================================================================================
  h.section("crystal-shard: [case] crack pulse + break flare + floor ring + splinter orbit");
  {
    const sample = crystalShard;
    const tag = "crystal-shard";
    const D = sample.duration;
    const palette = vendorCrystal.meta.options.palette;
    const site = siteOf(host, sample);
    const groundScreen = screenOf(host, site);
    // the light climbs through the cracks twice a loop: s0 goes bottom -> top twice
    const pulse0 = sample.debug.pulseAt(0);
    const pulseQ = sample.debug.pulseAt(0.25);
    const pulseH = sample.debug.pulseAt(0.5);
    const pulseTQ = sample.debug.pulseAt(0.75);
    let s0Maxima = 0;
    for (let i = 1; i < 200; i += 1) {
      const phase = i / 200;
      const value = sample.debug.pulseAt(phase).s0;
      if (value > sample.debug.pulseAt(phase - 0.005).s0 && value > sample.debug.pulseAt(phase + 0.005).s0) s0Maxima += 1;
    }
    h.check(
      Math.abs(pulse0.s0 + 0.25) < 0.02 &&
        Math.abs(pulseQ.s0 - 1.35) < 0.02 &&
        Math.abs(pulseH.s0 + 0.25) < 0.02 &&
        Math.abs(pulseTQ.s0 - 1.35) < 0.02 &&
        s0Maxima === 2,
      `[case] ${tag}: the crack light climbs from below the shard to past its top exactly twice a loop (s0 ${pulse0.s0.toFixed(2)} → ${pulseQ.s0.toFixed(2)} → ${pulseH.s0.toFixed(2)} → ${pulseTQ.s0.toFixed(2)}, ${s0Maxima} maxima)`,
    );
    // the break flare peaks once per climb (two a loop) and the rendered glow around the break confirms it
    const flarePhases = [0.1787, 0.6787];
    const quietPhases = [0.1, 0.15, 0.25, 0.4, 0.5, 0.65, 0.75, 0.9];
    let flareWindows = 0;
    let inFlare = false;
    for (let i = 0; i < 400; i += 1) {
      const active = sample.debug.pulseAt(i / 400).breakFlare > 0.5;
      if (active && !inFlare) flareWindows += 1;
      inFlare = active;
    }
    const breakFills = (phase) => {
      const fills = entryFills(host, sample, phase * D, "crystal-body") ?? [];
      const breakScreen = host.api.project(sample.debug.breakWorldOf(site, phase));
      return fills.filter((call) => Math.hypot(call.x - breakScreen.x, call.y - breakScreen.y) <= 4).length;
    };
    const flareCounts = flarePhases.map(breakFills);
    const quietCounts = quietPhases.filter((phase) => sample.debug.pulseAt(phase).breakFlare === 0).map(breakFills);
    h.check(
      flareWindows === 2 && flareCounts.every((count) => count > Math.max(...quietCounts) + 8),
      `[case] ${tag}: light flares out of the sheared break twice a loop (${flareCounts.join("/")} body px near the break vs quiet max ${Math.max(...quietCounts)})`,
    );
    // the thin floor ring breathes with the crack pulse and is a projected world ellipse on the fixed site
    const ringFills = (phase) => byColor(entryFills(host, sample, phase * D, "crystal-floor") ?? [], [palette[6]]);
    const brightRing = ringFills(0.1);
    const ringBox = bbox(brightRing);
    const ringRadiusX = ringBox ? ringBox.width / 2 : 0;
    h.check(
      ringBox !== null &&
        ringBox.width >= 15 &&
        ringBox.width <= 21 &&
        Math.abs(ringBox.cx - groundScreen.x) <= 1.5 &&
        Math.abs(ringBox.cy - groundScreen.y) <= 1.5 &&
        ringFills(0).length === 0 &&
        ringFills(0.25).length === 0 &&
        sample.debug.pulseAt(0.1).inside > 0.6 &&
        sample.debug.pulseAt(0.25).inside < 0.1,
      `[case] ${tag}: the breathing floor ring is a real projected world ellipse pinned to the ground point (visible while inside>0.6: ${brightRing.length} px, x-radius ${ringRadiusX.toFixed(1)} at ${ringBox?.cx.toFixed(1) ?? "-"},${ringBox?.cy.toFixed(1) ?? "-"} vs ground ${groundScreen.x.toFixed(1)},${groundScreen.y.toFixed(1)})`,
    );
    // splinters orbit on a closed tilted world ring; each one alternates behind/in front of the body
    const splinterPhases = [0, 0.25, 0.5, 0.75];
    const closedSplinters = splinterPhases.every((phase) => {
      const a = sample.debug.splintersAt(site, phase);
      const b = sample.debug.splintersAt(site, phase + 1);
      return a.every((item, index) => Math.abs(item.world.x - b[index].world.x) < 1e-9 && Math.abs(item.world.z - b[index].world.z) < 1e-9 && item.front === b[index].front);
    });
    const frontSeen = splinterPhases.map((phase) => sample.debug.splintersAt(site, phase).filter((item) => item.front).length);
    const backSeen = splinterPhases.map((phase) => sample.debug.splintersAt(site, phase).filter((item) => !item.front).length);
    const backRendered = [0.25, 0.5, 0.75].map((phase) => entryFills(host, sample, phase * D, "crystal-splinters-back").length);
    const frontRendered = [0.25, 0.5, 0.75].map((phase) => entryFills(host, sample, phase * D, "crystal-splinters-front").length);
    h.check(
      closedSplinters &&
        frontSeen.every((count, index) => count + backSeen[index] === 3) &&
        frontSeen.some((count) => count > 0) &&
        backRendered.every((count) => count > 0) &&
        frontRendered.every((count) => count > 0),
      `[case] ${tag}: the three splinters ride a closed world orbit — positions repeat after one cycle, front/back alternates and both depth halves paint (front ${frontSeen.join("/")}, back ${backSeen.join("/")})`,
    );
    // the sheared-off top: the top pixel row is much narrower than the widest row (not a flat cap)
    const shardRows = (phase) => {
      const fills = entryFills(host, sample, phase * D, "crystal-body") ?? [];
      const box = bbox(fills);
      const rowCols = new Map();
      for (const call of fills) {
        const columns = rowCols.get(call.y) ?? new Set();
        for (let dx = 0; dx < call.w; dx += 1) columns.add(call.x + dx);
        rowCols.set(call.y, columns);
      }
      const topRow = Math.min(...rowCols.keys());
      return { box, topWidth: rowCols.get(topRow).size, widest: Math.max(...[...rowCols.values()].map((columns) => columns.size)) };
    };
    const sheared = [0.25, 0.5].map(shardRows);
    h.check(
      sheared.every((row) => row.box && row.box.width >= 14 && row.topWidth <= row.box.width * 0.5 && row.widest >= 10),
      `[case] ${tag}: the sheared break leaves a narrow cut top, not a flat cap (top row ${sheared.map((row) => row.topWidth).join("/")} px vs widest ${sheared.map((row) => row.widest).join("/")} px, body ${sheared.map((row) => row.box?.width ?? "-").join("/")} px wide)`,
    );
    heightCase(h, host, sample, tag, { bodyLabel: "crystal-body", shadowLabel: "crystal-shadow" });
    anchorCase(h, host, sample, tag, "crystal-shadow");
  }

  // ===============================================================================================
  // [case] gem-spin: facet rotation, rolling crown flash, twice-a-loop star, floor refraction
  // ===============================================================================================
  h.section("gem-spin: [case] facet rotation + crown flash + star flare + refraction");
  {
    const sample = gemSpin;
    const tag = "gem-spin";
    const D = sample.duration;
    const site = siteOf(host, sample);
    const palette = vendorGem.meta.options.palette;
    // each of the eight crown facets takes its turn at the light: the specular/lit maximum rotates through all 8
    const probePhases = Array.from({ length: 16 }, (_, index) => index / 16);
    const specWinners = [];
    const litWinners = [];
    const facetBestLit = new Array(8).fill(0);
    const visibleCounts = new Set();
    for (const phase of probePhases) {
      const gem = sample.debug.gemAt(phase);
      const visible = gem.facets.filter((facet) => facet.visible);
      visibleCounts.add(visible.length);
      const spec = [...visible].sort((a, b) => b.spec - a.spec)[0];
      const lit = [...visible].sort((a, b) => b.lit - a.lit)[0];
      specWinners.push(spec.k);
      litWinners.push(lit.k);
      for (const facet of gem.facets) facetBestLit[facet.k] = Math.max(facetBestLit[facet.k], facet.lit);
    }
    h.check(
      new Set(specWinners).size === 8 &&
        new Set(litWinners).size === 8 &&
        facetBestLit.every((lit) => lit > 0.84) &&
        visibleCounts.has(3) &&
        visibleCounts.has(4),
      `[case] ${tag}: the eight crown facets catch the light in turn — the specular and lit maxima each rotate through all 8 facet indices, every facet reaches lit>0.84, and 3/4 facets are visible as it turns`,
    );
    // the rolling crown flash is measurable: the white stripe on the table tracks sin(spin+0.8)
    const tableStripe = (phase) => {
      const pose = sample.debug.poseAt(phase);
      const gem = sample.debug.gemAt(phase);
      const center = bodyScreenOf(host, site, pose.z);
      const cy = Math.round(center.y);
      const fills = entryFills(host, sample, phase * D, "gem-body") ?? [];
      const table = fills.filter((call) => call.y >= cy - 7 && call.y <= cy - 6 && call.color === "#ffffff");
      const cx = table.length ? table.reduce((sum, call) => sum + call.x + (call.w - 1) / 2, 0) / table.length : null;
      return { cx, expected: center.x + gem.tableFlash * 4.2 };
    };
    const stripes = [0, 0.0625, 0.25, 0.375, 0.5, 0.75, 0.875].map(tableStripe);
    const measured = stripes.filter((row) => row.cx !== null);
    const stripeError = Math.max(...measured.map((row) => Math.abs(row.cx - row.expected)));
    const stripeTravel = Math.max(...measured.map((row) => row.cx)) - Math.min(...measured.map((row) => row.cx));
    h.check(
      measured.length >= 5 && stripeError <= 1.6 && stripeTravel >= 4,
      `[case] ${tag}: the crown flash rolls across the table — the rendered white stripe centre follows bodyX + 4.2*sin(spin+0.8) (max error ${stripeError.toFixed(2)} px, travel ${stripeTravel.toFixed(1)} px over the loop)`,
    );
    // the star flare fires twice a loop where a facet swings square to the light
    let flareWindows = 0;
    let inFlare = false;
    for (let i = 0; i < 400; i += 1) {
      const active = sample.debug.gemAt(i / 400).flare > 0.5;
      if (active && !inFlare) flareWindows += 1;
      inFlare = active;
    }
    const coreLit = (phase) => {
      const pose = sample.debug.poseAt(phase);
      const center = bodyScreenOf(host, site, pose.z);
      const X = Math.round(center.x) - 3;
      const Y = Math.round(center.y) - 3;
      const fills = entryFills(host, sample, phase * D, "gem-body") ?? [];
      return fills.some((call) => call.color === "#ffffff" && call.x <= X && X <= call.x + call.w - 1 && call.y <= Y && Y <= call.y + call.h - 1);
    };
    h.check(
      flareWindows === 2 && coreLit(0.25) && coreLit(0.75) && !coreLit(0.5),
      `[case] ${tag}: the white star flares exactly twice a loop at the facet-on-light beat and not between (${flareWindows} windows, core lit at 0.25/0.75)`,
    );
    // refracted floor spots orbit the fixed ground point on a closed world ellipse
    const spots0 = sample.debug.floorSpotsAt(site, 0);
    const spotsQuarter = sample.debug.floorSpotsAt(site, 0.0625);
    const spotsClosed = sample.debug.floorSpotsAt(site, 1);
    const onEllipse = (spot) => {
      const u = (spot.world.x - site.x) / 9;
      const v = (spot.world.y - site.y) / 5.4;
      return Math.abs(u * u + v * v - 1) < 1e-9;
    };
    const brightSpots = (phase) => sample.debug.floorSpotsAt(site, phase).filter((spot) => spot.bright >= 0.15);
    const refractionHot = [0, 0.0625, 0.375, 0.5].map((phase) => {
      const fills = byColor(entryFills(host, sample, phase * D, "gem-refraction") ?? [], ["#ffffff", palette[6]]);
      return fills.length ? fills.reduce((sum, call) => sum + call.x, 0) / fills.length : null;
    });
    const hotValues = refractionHot.filter((value) => value !== null);
    const hotRange = Math.max(...hotValues) - Math.min(...hotValues);
    h.check(
      spots0.length === 3 &&
        spots0.every(onEllipse) &&
        spotsClosed.every((spot, index) => Math.abs(spot.world.x - spots0[index].world.x) < 1e-9 && Math.abs(spot.world.y - spots0[index].world.y) < 1e-9) &&
        spotsQuarter.some((spot, index) => Math.abs(spot.world.x - spots0[index].world.x) > 1) &&
        brightSpots(0).length + brightSpots(0.25).length > 0 &&
        hotRange >= 3,
      `[case] ${tag}: three refracted floor glints orbit the fixed world point on a closed ellipse (hot centroid sweeps ${hotRange.toFixed(1)} px, positions repeat after one cycle)`,
    );
    heightCase(h, host, sample, tag, { bodyLabel: "gem-body", shadowLabel: "gem-shadow" });
    anchorCase(h, host, sample, tag, "gem-shadow");
  }

  // ===============================================================================================
  // [case] heart-pickup: lub-dub squash/stretch, glow/ring pulse, drifting tiny hearts
  // ===============================================================================================
  h.section("heart-pickup: [case] lub-dub beats, pulse ring, drifting tiny hearts");
  {
    const sample = heartPickup;
    const tag = "heart-pickup";
    const D = sample.duration;
    // exactly two beats a loop (lub + a smaller dub echo)
    const peakSamples = [];
    for (let i = 1; i < 400; i += 1) {
      const phase = i / 400;
      const value = sample.debug.pulseAt(phase);
      if (value > 0.1 && value > sample.debug.pulseAt(phase - 0.0025) && value > sample.debug.pulseAt(phase + 0.0025)) {
        peakSamples.push({ phase, value });
      }
    }
    const beatA = peakSamples[0];
    const beatB = peakSamples[1];
    const lub = sample.debug.timeline.lub;
    const dub = sample.debug.timeline.dub;
    h.check(
      peakSamples.length === 2 &&
        Math.abs(beatA.phase - lub) < 0.02 &&
        Math.abs(beatB.phase - dub) < 0.02 &&
        beatA.value > beatB.value * 1.5,
      `[case] ${tag}: exactly two lub-dub beats a loop and the echo is smaller (${beatA?.value.toFixed(2)} at ${beatA?.phase.toFixed(2)}, ${beatB?.value.toFixed(2)} at ${beatB?.phase.toFixed(2)})`,
    );
    // squash wide on both beats, then spring back through a stretch
    const squash = [sample.debug.poseAt(lub), sample.debug.poseAt(dub)];
    const rebound = sample.debug.poseAt(0.12);
    h.check(
      squash.every((pose) => pose.scaleX > 1.08 && pose.scaleY < 0.93) &&
        rebound.scaleY > 1.01 &&
        rebound.scaleX < 0.99,
      `[case] ${tag}: both beats squash wide then spring back through a stretch (beats scaleX ${squash.map((pose) => pose.scaleX.toFixed(3)).join("/")} scaleY ${squash.map((pose) => pose.scaleY.toFixed(3)).join("/")}; rebound ${rebound.scaleX.toFixed(3)}x${rebound.scaleY.toFixed(3)})`,
    );
    // the rendered heart silhouette really does squash/stretch: wider+shorter on the beat than at rest
    const inkBox = (phase) => bbox(byColor(entryFills(host, sample, phase * D, "heart-body") ?? [], ["#12060c"]));
    const rest = inkBox(0);
    const beat1 = inkBox(lub);
    const beat2 = inkBox(dub);
    const reboundBox = inkBox(0.12);
    h.check(
      beat1.width > rest.width &&
        beat1.height < rest.height &&
        beat2.width > rest.width &&
        beat2.width < beat1.width + 1 &&
        reboundBox.height > beat1.height,
      `[case] ${tag}: the drawn heart squashes on the beat and stretches on the rebound (rest ${rest.width}x${rest.height}, beat1 ${beat1.width}x${beat1.height}, beat2 ${beat2.width}x${beat2.height}, rebound ${reboundBox.width}x${reboundBox.height} px)`,
    );
    // light swells on both beats; the thin ring is a projected floor ring pulsing outward and fading
    const lightFills = (phase) => entryFills(host, sample, phase * D, "heart-light").length;
    const floorFills = (phase) => entryFills(host, sample, phase * D, "heart-floor").length;
    const ringEarly = sample.debug.ringAt(lub + 0.005);
    const ringLate = sample.debug.ringAt(lub + 0.2);
    h.check(
      lightFills(lub) > lightFills(0) * 2.5 &&
        lightFills(dub) > lightFills(0) * 1.5 &&
        floorFills(lub) > floorFills(0) * 2.5 &&
        ringEarly.radius < ringLate.radius &&
        ringEarly.alpha > ringLate.alpha &&
        sample.debug.ringAt(0.5).active === false,
      `[case] ${tag}: the glow and the thin floor ring pulse out on the beats (light fills ${lightFills(0)} → ${lightFills(lub)}/${lightFills(dub)}, floor fills ${floorFills(0)} → ${floorFills(lub)}, ring radius ${ringEarly.radius.toFixed(1)}→${ringLate.radius.toFixed(1)} then inactive)`,
    );
    // tiny hearts drift off as real world-z points, each once a loop, fading before the seam
    const site = siteOf(host, sample);
    const minis = sample.debug.minisOf(sample.defaultSeed);
    const miniRows = minis.map((mini) => {
      const earlyMini = sample.debug.miniAt(site, mini, mini.spawn + 0.1 / D);
      const lateMini = sample.debug.miniAt(site, mini, mini.spawn + 0.55);
      return {
        early: earlyMini,
        late: lateMini,
        afterLife: sample.debug.miniAt(site, mini, (mini.spawn + sample.debug.timeline.miniLife / D + 0.01) % 1),
      };
    });
    h.check(
      minis.length === 4 &&
        miniRows.every(
          (row) =>
            row.early &&
            row.late &&
            row.late.world.z > row.early.world.z + 4 &&
            Math.abs(row.late.world.y - site.y) < 1e-9 &&
            row.afterLife === null,
        ) &&
        entryFills(host, sample, 0.3, "heart-minis").length > 20,
      `[case] ${tag}: four tiny hearts drift up off the pickup as real world-z points (z rise per mini ${miniRows.map((row) => (row.late && row.early ? (row.late.world.z - row.early.world.z).toFixed(1) : "-")).join("/")}), then vanish before the seam`,
    );
    heightCase(h, host, sample, tag, { bodyLabel: "heart-body", shadowLabel: "heart-shadow" });
    anchorCase(h, host, sample, tag, "heart-shadow");
  }

  // ===============================================================================================
  // original side-view reference players (real runtime/player.js via the DOM stub)
  // ===============================================================================================
  h.section("reference players: the playable horizontal originals");
  const dom = installDomStub();
  try {
    for (const config of CASES) {
      const { sample, vendor } = config;
      const tag = config.file;
      const canvas = createFakeCanvas();
      const ref = sample.createReferencePlayer({ canvas, seed: config.seed, scale: 1 });
      await ref.ready;
      h.check(!!ref.player, `${tag}: createReferencePlayer() built the runtime player for the vendored original`);
      const size = vendor.meta.size;
      h.check(
        ref.meta &&
          ref.meta.name === vendor.meta.name &&
          ref.meta.duration === vendor.meta.duration &&
          ref.meta.loop === vendor.meta.loop &&
          ref.meta.bg === vendor.meta.bg,
        `${tag}: original player metadata matches the vendored module (${ref.meta?.name}, ${ref.meta?.duration}s, loop ${ref.meta?.loop}, bg ${ref.meta?.bg})`,
      );
      ref.render(sample.duration * 0.4);
      const image = lastCompositedImage(canvas);
      const lit = litPixels(image);
      h.check(
        !!image && image.width === size[0] && image.height === size[1] && lit > 40,
        `${tag}: original renders a non-empty ${size[0]}x${size[1]} frame (${lit} lit px)`,
      );
      const firstHash = image ? hashBuffer(image.data) : 0;
      ref.render(sample.duration * 0.75);
      const animatedImage = lastCompositedImage(canvas);
      const otherHash = animatedImage ? hashBuffer(animatedImage.data) : 0;
      ref.render(sample.duration * 0.4);
      const repeatImage = lastCompositedImage(canvas);
      const repeatHash = repeatImage ? hashBuffer(repeatImage.data) : 0;
      h.check(
        firstHash !== 0 && firstHash === repeatHash && firstHash !== otherHash,
        `${tag}: original seek is deterministic for a fixed t/seed and animates between times`,
      );
      ref.dispose();
      h.check(ref.player === null, `${tag}: original player disposes cleanly (player null)`);
    }
  } finally {
    dom.restore();
  }

  // ===============================================================================================
  // performance: < 40 ms per frame on the real scene render
  // ===============================================================================================
  h.section("performance: full scene render under the 40 ms budget");
  for (const config of CASES) {
    const { sample } = config;
    const tag = config.file;
    const busyTimes = config.mode === "loop" ? [0.35 * sample.duration, 0.7 * sample.duration] : [0.05, 0.62];
    for (let i = 0; i < 5; i += 1) host.render(sample, busyTimes[0], { seed: sample.defaultSeed });
    let worstMs = 0;
    let worstFills = 0;
    let worstPixels = 0;
    for (const t of busyTimes) {
      const startedAt = nowMs();
      const frame = host.render(sample, t, { seed: sample.defaultSeed });
      const elapsed = nowMs() - startedAt;
      if (elapsed > worstMs) {
        worstMs = elapsed;
        worstFills = frame.fills.length;
        worstPixels = frame.pixels;
      }
    }
    h.check(
      worstMs < 40,
      `${tag}: full scene frameAt + host render at 320x180 takes ${worstMs.toFixed(2)} ms (< 40 ms budget; ${worstFills} fills, ${worstPixels} px)`,
    );
  }
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/grow-pickups-a.test.mjs`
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