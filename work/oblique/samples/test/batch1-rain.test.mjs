// Acceptance suite for the batch-1 oblique RAIN sample (pixelfx:weather/rain, 320x180, 8 s loop, bg sky).
//
//   node work/oblique/samples/test/batch1-rain.test.mjs
//
// Drives the *real* gallery scene host (work/oblique/scene) with the recording Canvas stub, so the checks run
// exactly what the gallery plays: projection, world/depth sorting, screen-layer ordering and the actor/pillar
// occlusion. The case-specific assertions required by the batch contract are marked [case] below:
//   1. far vs near drops differ measurably in size / speed / brightness;
//   2. far world entries sort behind every actor and the pillar, and the pillar really covers a far streak;
//   3. the near sheet is drawn after all world entries, and it really paints over the actors;
//   4. every splash in the frame is at its own drop's ground landing point (projected ground Y), never at the
//      drop's mid-air position — and every splash world point equals the landing point of the fall that created
//      it (the same `landingOf` helper the falling drop uses);
//   5. landing points are genuinely 2-D: x and y are independent (not the same hash value), each (slot, fall)
//      has its own landing point, the points spread over the whole ground band and 3+ seeds each give a
//      distinct layout;
//   6. the 8 s loop is exactly periodic across at least two period boundaries and never empty.

import * as rain from "../fx/rain.mjs";
import { createHarness, nowMs } from "./harness.mjs";
import { createSceneHost, EIGHT_DIRECTIONS, nonIntegerFills, pixelAt } from "./scene-support.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";
import { createFakeCanvas, installDomStub, lastCompositedImage } from "./dom-stub.mjs";
import { PILLAR, SCENE_COLORS, pillarScreen, recordCharacterPixels } from "../../scene/index.mjs";

export const title = "batch1 rain: two depth-graded layers behind/in front of the scene + grounded splashes";

const SEED = rain.defaultSeed;
const project = (host) => host.api.project;

/** Draw only the sample's own items through the scene host's projection (no actors/pillar) -> effect-only hash. */
function effectFrame(host, t, options = {}) {
  const plan = host.plan(rain, t, options);
  const ctx = createFakeCtx({ width: host.design.width, height: host.design.height });
  const p = project(host);
  for (const entry of plan.ground) entry.draw(ctx, p);
  for (const entry of plan.entries) if (entry.kind === "world") entry.draw(ctx, p);
  for (const entry of plan.screen) entry.draw(ctx, p);
  return { plan, ctx, fills: ctx.calls.filter((c) => c.op === "fillRect"), hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
}

/** Draw one plan entry alone into a fresh stub context. */
function drawEntry(entry, p) {
  const ctx = createFakeCtx({ width: 320, height: 180 });
  entry.draw(ctx, p);
  return ctx.calls.filter((c) => c.op === "fillRect");
}

/** Bresenham rasterisation identical to lib/pixel.linePx (for finding pixels a streak really paints). */
function rasterLine(x0, y0, x1, y1) {
  let X0 = Math.round(x0);
  let Y0 = Math.round(y0);
  const X1 = Math.round(x1);
  const Y1 = Math.round(y1);
  const dx = Math.abs(X1 - X0);
  const dy = -Math.abs(Y1 - Y0);
  const sx = X0 < X1 ? 1 : -1;
  const sy = Y0 < Y1 ? 1 : -1;
  let err = dx + dy;
  const out = [];
  for (;;) {
    out.push([X0, Y0]);
    if (X0 === X1 && Y0 === Y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      X0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      Y0 += sy;
    }
  }
  return out;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** The far-streak pixels the sample draws (it splits the streak at its midpoint, tail/head colours). */
function farStreakPixels(drop) {
  const mid = { x: (drop.headScreen.x + drop.tailScreen.x) / 2, y: (drop.headScreen.y + drop.tailScreen.y) / 2 };
  return [...rasterLine(drop.tailScreen.x, drop.tailScreen.y, mid.x, mid.y), ...rasterLine(mid.x, mid.y, drop.headScreen.x, drop.headScreen.y)];
}

/** The near-streak pixels the sample draws (split at 45% of the tail->head segment, plus the head pixel). */
function nearStreakPixels(drop) {
  const mid = {
    x: drop.headScreen.x + (drop.tailScreen.x - drop.headScreen.x) * 0.45,
    y: drop.headScreen.y + (drop.tailScreen.y - drop.headScreen.y) * 0.45,
  };
  return [
    ...rasterLine(drop.tailScreen.x, drop.tailScreen.y, mid.x, mid.y),
    ...rasterLine(mid.x, mid.y, drop.headScreen.x, drop.headScreen.y),
    [Math.round(drop.headScreen.x), Math.round(drop.headScreen.y)],
  ];
}

function findPillarOcclusion(host, times) {
  const sil = pillarScreen(PILLAR);
  const left = sil.baseX - sil.halfWidth + 2;
  const right = sil.baseX + sil.halfWidth - 2;
  const top = sil.topY + 6;
  const bottom = sil.baseY - 8;
  for (const t of times) {
    const frame = host.render(rain, t, { seed: SEED });
    const drops = rain.debug.dropsAt(t, { seed: SEED, project: project(host) });
    const pillarEntry = frame.plan.entries.find((entry) => entry.kind === "pillar");
    const farEntry = frame.plan.entries.find((entry) => entry.kind === "world" && entry.label === `rain-far-1`);
    for (const drop of drops.far) {
      for (const [x, y] of farStreakPixels(drop)) {
        if (x < left || x > right || y < top || y > bottom) continue;
        const pixel = pixelAt(frame, x, y);
        if (!pixel) continue;
        return { t, x, y, pixel, drop, pillarEntry, farEntry, plan: frame.plan };
      }
    }
  }
  return null;
}

function findNearActorOverlap(host, times) {
  const casterPixels = new Map();
  for (const t of times) {
    const snapshot = recordCharacterPixels({ actorId: "caster", facing: { x: 1, y: 0 }, time: t });
    const pixels = new Map(snapshot.pixels.map((pixel) => [`${pixel.x},${pixel.y}`, pixel]));
    casterPixels.set(t, pixels);
  }
  for (const t of times) {
    const frame = host.render(rain, t, { seed: SEED });
    const drops = rain.debug.dropsAt(t, { seed: SEED, project: project(host) });
    const actorPixels = casterPixels.get(t);
    const nearStreakEntry = frame.plan.screen.find((entry) => entry.label === "rain-near-streak");
    for (const drop of drops.near) {
      for (const [x, y] of nearStreakPixels(drop)) {
        if (!actorPixels.has(`${x},${y}`)) continue;
        const pixel = pixelAt(frame, x, y);
        if (!pixel) continue;
        return { t, x, y, pixel, drop, actorPixel: actorPixels.get(`${x},${y}`), nearStreakEntry, plan: frame.plan };
      }
    }
  }
  return null;
}

function findSplashFrame(host, times) {
  for (const t of times) {
    const splashes = rain.debug.splashesAt(t, { seed: SEED, project: project(host) });
    if (splashes.far.length >= 4 && splashes.near.length >= 8) {
      const plan = host.plan(rain, t, { seed: SEED });
      return { t, splashes, plan };
    }
  }
  return null;
}

function effectPixels(image) {
  if (!image) return 0;
  const counts = new Map();
  for (let i = 0; i < image.data.length; i += 4) {
    const key = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = 0;
  for (const n of counts.values()) mode = Math.max(mode, n);
  return image.width * image.height - mode;
}

export async function run(h) {
  const host = createSceneHost();
  const timeList = [0.45, 0.9, 1.4, 1.9, 2.6, 3.2, 3.9, 4.6, 5.3, 6.1, 6.8, 7.4];
  const p = project(host);

  // ---- interface / provenance fields ------------------------------------------------------------
  h.check(rain.id === "rain", `sample id is "rain" (got ${rain.id})`);
  h.check(typeof rain.name === "string" && rain.name.length > 0, `display name present ("${rain.name}")`);
  h.check(rain.referenceEffectId === "pixelfx:weather/rain", `referenceEffectId = pixelfx:weather/rain (got ${rain.referenceEffectId})`);
  h.check(Number.isFinite(rain.duration) && rain.duration > 0, `duration is a positive number (${rain.duration}s)`);
  h.check(rain.loop === true, "loop = true (upstream weather/rain is a loop)");
  h.check(typeof rain.frameAt === "function" && typeof rain.createReferencePlayer === "function", "frameAt + createReferencePlayer are functions");
  h.check(Array.isArray(rain.keyframes) && rain.keyframes.length >= 4, `at least four documented keyframes (${rain.keyframes.length})`);
  h.check(rain.keyframes.every((key) => key.t >= 0 && key.t < rain.duration && typeof key.label === "string"), "all keyframes inside the loop period with labels");
  h.check(rain.description.length > 16, "one-line description present");
  h.check(rain.duration === 8, "the upstream 8 s loop period is kept (no time compression: depth layers were re-authored, not the timeline)");
  h.check(rain.debug.timeline.loop === true && rain.debug.layers.far.length === 2, "two far depth sheets + one near screen sheet are declared in the layer table");

  // ---- item contract + real scene host integration ----------------------------------------------
  let contractOk = true;
  let layerCountsOk = true;
  for (const t of [...timeList, 0, rain.duration - 1e-6]) {
    try {
      const plan = host.plan(rain, t, { seed: SEED });
      if (plan.counts.effectGround < 2 || plan.counts.effectWorld < 3 || plan.counts.effectScreen !== 2) layerCountsOk = false;
      if (plan.screenOrder[0] !== "rain-near-streak" || plan.screenOrder[1] !== "rain-near-splash") layerCountsOk = false;
    } catch (error) {
      contractOk = false;
      h.fail(`scene host rejected frameAt(${t}): ${error.message}`);
      break;
    }
  }
  h.check(contractOk, "frameAt output passes the real scene host's item validation at 14 times (no contract violations)");
  h.check(layerCountsOk, "every frame carries 2 ground props / 3 world entries / 2 screen entries, screen order = [near-streak, near-splash]");

  // ---- determinism + stateless jump-to-time + seed sensitivity ----------------------------------
  const a1 = effectFrame(host, 3.2, { seed: 7 });
  const a2 = effectFrame(host, 3.2, { seed: 7 });
  h.check(a1.hash === a2.hash && a1.pixels === a2.pixels, `same (t, seed) reproduces the identical effect frame (hash ${a1.hash.toString(16)}, ${a1.pixels} px)`);
  const otherSeed = effectFrame(host, 3.2, { seed: 8 });
  h.check(otherSeed.hash !== a1.hash, "a different seed produces a different rain frame");
  const jumpTimes = [2.2, 6.4, 0.35, 5.1, 7.7];
  const forward = jumpTimes.map((t) => effectFrame(host, t, { seed: SEED }).hash);
  const backward = [...jumpTimes].reverse().map((t) => effectFrame(host, t, { seed: SEED }).hash).reverse();
  h.check(forward.every((hash, i) => hash === backward[i]), `frames evaluated backwards match a forward pass (${jumpTimes.length} jumps)`);

  // ---- every facing is accepted; rain is direction-independent ---------------------------------
  let facingOk = true;
  const facingHashes = new Set();
  for (const direction of EIGHT_DIRECTIONS) {
    const frame = host.render(rain, 2.1, { seed: SEED, facing: direction.facing });
    if (!frame || frame.pixels < 100 || frame.fills.length === 0) facingOk = false;
    facingHashes.add(effectFrame(host, 2.1, { seed: SEED, facing: direction.facing }).hash);
  }
  h.check(facingOk, "all eight facings render a valid non-empty frame");
  h.check(facingHashes.size === 1, `rain is direction-independent: all eight facings share one effect layout (${facingHashes.size} distinct effect hash)`);

  // ---- crisp pixels -----------------------------------------------------------------------------
  let integerFills = true;
  for (const t of timeList) {
    const frame = host.render(rain, t, { seed: SEED });
    if (nonIntegerFills(frame).length) {
      integerFills = false;
      break;
    }
  }
  h.check(integerFills, "every fillRect lands on whole design pixels (crisp pixels, 12 frames incl. scene art)");

  // ---- loop seam across two period boundaries + never empty ------------------------------------
  const seamTimes = [0.35, 1.7, 3.1415, 5.0, 7.5];
  let seamOk = true;
  let seamBoundaries = 0;
  for (const t of seamTimes) {
    const base = effectFrame(host, t, { seed: SEED }).hash;
    if (effectFrame(host, t + rain.duration, { seed: SEED }).hash !== base) seamOk = false;
    else seamBoundaries += 1;
    if (effectFrame(host, t + 2 * rain.duration, { seed: SEED }).hash !== base) seamOk = false;
    else seamBoundaries += 1;
  }
  h.check(seamOk, `[case] loop seam is exactly periodic: hash(t) == hash(t+8) == hash(t+16) for ${seamTimes.length} phases (${seamBoundaries}/10 boundary pairs)`);
  const nonEmpty = [-0.5, 0, 1e-9, 3.3, rain.duration - 1e-6, rain.duration, rain.duration + 1.5, rain.duration * 7.25];
  let neverEmpty = true;
  for (const t of nonEmpty) {
    const frame = effectFrame(host, t, { seed: SEED });
    if (!Array.isArray(rain.frameAt(t, { seed: SEED, resolveAnchor: host.api.scene.resolveAnchor })) || effectFrame(host, t, { seed: SEED }).plan.counts.effectWorld === 0 || frame.pixels < 120) neverEmpty = false;
  }
  h.check(neverEmpty, `[case] frameAt is never empty at any time, including 0, duration-ε, duration and negative times (${nonEmpty.length} probes)`);

  // ---- [case 1] far vs near layers differ measurably in size / speed / brightness --------------
  const statsAt = 3.2;
  const drops = rain.debug.dropsAt(statsAt, { seed: SEED, project: p });
  const avg = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0) / list.length;
  const farSize = avg(drops.far, (drop) => drop.sizePx);
  const nearSize = avg(drops.near, (drop) => drop.sizePx);
  const farSpeed = avg(drops.far, (drop) => drop.fallsPerLoop);
  const nearSpeed = avg(drops.near, (drop) => drop.fallsPerLoop);
  const farBright = avg(drops.far, (drop) => drop.brightness);
  const nearBright = avg(drops.near, (drop) => drop.brightness);
  h.check(farSize > 0.5 && nearSize > 8, `far drops are short and near drops are long (far ${farSize.toFixed(2)} px vs near ${nearSize.toFixed(2)} px)`);
  h.check(nearSize >= farSize * 3, `[case] near drops are >=3x the far drops' projected streak length (${nearSize.toFixed(2)} / ${farSize.toFixed(2)} = ${(nearSize / farSize).toFixed(2)}x)`);
  h.check(nearSpeed >= farSpeed * 1.5, `[case] near drops fall measurably faster (${nearSpeed.toFixed(2)} vs ${farSpeed.toFixed(2)} falls/8 s loop = ${(nearSpeed / farSpeed).toFixed(2)}x)`);
  h.check(nearBright >= farBright + 1.5, `[case] near drops are brighter (palette body index ${nearBright.toFixed(2)} vs ${farBright.toFixed(2)})`);
  h.check(drops.far.every((drop) => drop.sizePx < 5) && drops.near.every((drop) => drop.sizePx > 8), "the size distributions do not overlap (every near streak is visibly longer than every far streak)");

  // ---- [case 2] far world entries sort behind every actor and the pillar ----------------------
  const sortPlan = host.plan(rain, 3.2, { seed: SEED });
  const sceneEntries = sortPlan.entries.filter((entry) => entry.kind === "actor" || entry.kind === "pillar");
  const farEntries = sortPlan.entries.filter((entry) => entry.kind === "world" && entry.label.startsWith("rain-far"));
  const minSceneSortY = Math.min(...sceneEntries.map((entry) => entry.sortY));
  h.check(farEntries.length === 3, `three far world entries participate in depth sorting (${farEntries.map((entry) => entry.label).join(", ")})`);
  h.check(
    farEntries.every((entry) => entry.sortY < minSceneSortY - 8),
    `[case] every far world entry sorts behind all actors/pillar: max far sortY ${Math.max(...farEntries.map((entry) => entry.sortY)).toFixed(1)} < min scene sortY ${minSceneSortY.toFixed(1)} - 8 px`,
  );
  const order = sortPlan.order;
  h.check(order.indexOf("rain-far-0") < order.indexOf("pillar") && order.indexOf("rain-far-1") < order.indexOf("pillar"), "plan.order draws both far sheets before the pillar");

  // the pillar really occludes a far streak (pixel-level evidence, not just sort order)
  const pillarHit = findPillarOcclusion(host, timeList);
  const stoneColors = new Set([SCENE_COLORS.stone, SCENE_COLORS.stoneLight, SCENE_COLORS.stoneDark, SCENE_COLORS.stoneLine, "#a9bcc4"]);
  if (!pillarHit) {
    h.fail("[case] no far streak / pillar overlap found to verify occlusion");
  } else {
    h.check(stoneColors.has(pillarHit.pixel.color), `[case] a far streak crossing the pillar is hidden by it: pixel (${pillarHit.x},${pillarHit.y}) at t=${pillarHit.t}s is pillar stone ${pillarHit.pixel.color}, not rain`);
    h.check(pillarHit.plan.order.indexOf("rain-far-1") < pillarHit.plan.order.indexOf("pillar"), "in that frame the far sheet is drawn before the pillar (scene occludes the far rain)");
  }

  // ---- [case 3] near screen layer is drawn after all world entries, in front of the actors -----
  const orderPlan = host.plan(rain, 2.6, { seed: SEED });
  const orderCtx = createFakeCtx({ width: 320, height: 180 });
  for (const entry of orderPlan.screen) {
    const original = entry.draw;
    entry.draw = (ctx, projectFn) => {
      ctx.calls.push({ op: "screen-marker", label: entry.label });
      original(ctx, projectFn);
    };
  }
  host.api.renderPlan(orderCtx, orderPlan);
  const calls = orderCtx.calls;
  const markers = calls.map((call, index) => (call.op === "screen-marker" ? { index, label: call.label } : null)).filter(Boolean);
  const firstMarker = markers.length ? markers[0].index : -1;
  const fillsAfter = calls.slice(firstMarker + 1).filter((call) => call.op === "fillRect");
  const clothFillIndex = calls.findIndex((call) => call.op === "fillRect" && call.color === "#3d7fb8"); // caster cloth
  h.check(markers.length === 2 && firstMarker > 0, `[case] both near items are screen-layer entries drawn last (markers at call index ${markers.map((m) => m.index).join("/")})`);
  h.check(clothFillIndex >= 0 && clothFillIndex < firstMarker, "the actor sprite is painted before the near rain screen layer");
  h.check(fillsAfter.length > 300, `[case] the near rain layer paints after every world entry (${fillsAfter.length} fills after the screen marker)`);

  const nearHit = findNearActorOverlap(host, timeList);
  const nearColors = new Set(rain.debug.palette.slice(3));
  if (!nearHit) {
    h.fail("[case] no near streak / actor pixel overlap found to verify the near layer is in front");
  } else {
    h.check(
      nearColors.has(nearHit.pixel.color) && nearHit.pixel.color !== nearHit.actorPixel.color,
      `[case] a near streak crossing the caster is painted over the actor: pixel (${nearHit.x},${nearHit.y}) at t=${nearHit.t}s is rain ${nearHit.pixel.color} (actor pixel was ${nearHit.actorPixel.color})`,
    );
  }

  // ---- [case] landing points are genuinely 2-D, spread out and multi-seed ----------------------
  // A four-argument `rand(seed, i, salt, axis)` call silently drops the axis (lib/math rand is 3-argument), which
  // made landX and landY read the same hash: every landing point sat on the diagonal of its band. These checks
  // measure the landing distribution itself, across THREE seeds and all three sheets (far-0 / far-1 / near).
  const landingSeeds = [1, 4, 7];
  const layerBands = [
    {
      name: "far-0",
      slots: rain.debug.layers.far[0].n,
      x: rain.debug.layers.far[0].x,
      y: rain.debug.layers.far[0].y,
      landing: (slot, fall, seed) => rain.debug.farLanding(0, slot, fall, seed),
      falls: (slot, seed) => rain.debug.farFallCount(0, slot, seed),
    },
    {
      name: "far-1",
      slots: rain.debug.layers.far[1].n,
      x: rain.debug.layers.far[1].x,
      y: rain.debug.layers.far[1].y,
      landing: (slot, fall, seed) => rain.debug.farLanding(1, slot, fall, seed),
      falls: (slot, seed) => rain.debug.farFallCount(1, slot, seed),
    },
    {
      name: "near",
      slots: rain.debug.layers.near.n,
      x: rain.debug.layers.near.x,
      y: rain.debug.layers.near.y,
      landing: (slot, fall, seed) => rain.debug.nearLanding(slot, fall, seed),
      falls: (slot, seed) => rain.debug.nearFallCount(slot, seed),
    },
  ];
  const meanOf = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  function landingStats(band, seed) {
    const points = [];
    for (let slot = 0; slot < band.slots; slot += 1) {
      const falls = band.falls(slot, seed);
      for (let fall = 0; fall < falls; fall += 1) points.push(band.landing(slot, fall, seed));
    }
    const ux = points.map((point) => (point.x - band.x[0]) / (band.x[1] - band.x[0]));
    const uy = points.map((point) => (point.y - band.y[0]) / (band.y[1] - band.y[0]));
    const mx = meanOf(ux);
    const my = meanOf(uy);
    let cov = 0;
    let vx = 0;
    let vy = 0;
    for (let i = 0; i < ux.length; i += 1) {
      cov += (ux[i] - mx) * (uy[i] - my);
      vx += (ux[i] - mx) ** 2;
      vy += (uy[i] - my) ** 2;
    }
    const quartiles = (values) => [0, 1, 2, 3].every((bandIndex) => values.some((value) => value >= bandIndex / 4 && value < (bandIndex + 1) / 4));
    return {
      points,
      correlation: cov / Math.sqrt(vx * vy),
      unique: new Set(points.map((point) => `${point.x.toFixed(6)},${point.y.toFixed(6)}`)).size,
      total: points.length,
      // share of points whose normalised x and y are (nearly) the same value — exactly 100% before the fix
      diagonal: ux.filter((value, index) => Math.abs(value - uy[index]) < 1 / 32).length / points.length,
      spanX: Math.max(...ux) - Math.min(...ux),
      spanY: Math.max(...uy) - Math.min(...uy),
      quartilesX: quartiles(ux),
      quartilesY: quartiles(uy),
    };
  }
  const landingStatsRows = [];
  for (const band of layerBands) for (const seed of landingSeeds) landingStatsRows.push({ band: band.name, seed, ...landingStats(band, seed) });
  const maxCorrelation = Math.max(...landingStatsRows.map((row) => Math.abs(row.correlation)));
  h.check(
    maxCorrelation < 0.35,
    `[case] landing x and y are independent across ${landingStatsRows.length} layer/seed tables (max |corr| ${maxCorrelation.toFixed(3)} < 0.35; the dropped 4th rand arg made it 1.000)`,
  );
  const minUniqueRatio = Math.min(...landingStatsRows.map((row) => row.unique / row.total));
  h.check(minUniqueRatio >= 0.95, `[case] every (slot, fall) has its own 2-D landing point (worst ${(minUniqueRatio * 100).toFixed(1)}% unique of ${landingStatsRows[0].total}-ish points, >= 95%)`);
  const minSpan = Math.min(...landingStatsRows.map((row) => Math.min(row.spanX, row.spanY)));
  h.check(
    minSpan >= 0.85 && landingStatsRows.every((row) => row.quartilesX && row.quartilesY),
    `[case] landing points spread over the whole ground band in both axes (min span ${(minSpan * 100).toFixed(1)}% of the band >= 85%, every quartile populated)`,
  );
  const maxDiagonal = Math.max(...landingStatsRows.map((row) => row.diagonal));
  h.check(maxDiagonal < 0.1, `[case] x and y are not the same random value (near-diagonal share ${(maxDiagonal * 100).toFixed(1)}% < 10%)`);
  const layoutKeys = new Set(
    landingSeeds.map((seed) =>
      JSON.stringify(landingStats(layerBands[1], seed).points.map((point) => [Number(point.x.toFixed(3)), Number(point.y.toFixed(3))])),
    ),
  );
  h.check(layoutKeys.size === landingSeeds.length, `[case] each of the ${landingSeeds.length} seeds gives a distinct 2-D landing layout (${layoutKeys.size} distinct)`);
  const repeatRow = landingStatsRows.find((row) => row.band === "far-1" && row.seed === landingSeeds[0]);
  h.check(
    JSON.stringify(landingStats(layerBands[1], landingSeeds[0]).points) === JSON.stringify(repeatRow.points),
    "the landing table is deterministic: re-evaluating the same (seed, slot, fall) reproduces every point",
  );

  // ---- [case 4] splashes only where drops reach the ground (projected landing point) -----------
  const splashHit = findSplashFrame(host, timeList);
  if (!splashHit) {
    h.fail("[case] no frame found with both far and near splashes");
  } else {
    const splashPlan = splashHit.plan;
    const farSplashEntry = splashPlan.entries.find((entry) => entry.kind === "world" && entry.label === "rain-far-splash");
    const nearSplashEntry = splashPlan.screen.find((entry) => entry.label === "rain-near-splash");
    h.check(!!farSplashEntry && !!nearSplashEntry, `far and near splashes have their own draw items (t=${splashHit.t}s)`);
    const farSplashFills = drawEntry(farSplashEntry, p);
    const nearSplashFills = drawEntry(nearSplashEntry, p);
    const all = [...splashHit.splashes.far, ...splashHit.splashes.near];
    h.check(splashHit.splashes.far.length > 0 && splashHit.splashes.near.length > 0, `splashes exist in both layers at t=${splashHit.t}s (far ${splashHit.splashes.far.length}, near ${splashHit.splashes.near.length})`);

    // every splash's anchor is exactly the projection of its world landing point
    let anchorsOk = true;
    for (const splash of all) {
      const expected = p({ x: splash.world.x, y: splash.world.y, z: 0 });
      if (dist(splash.groundScreen, expected) > 1e-9) anchorsOk = false;
      if (!(splash.age >= 0 && splash.age < splash.life)) anchorsOk = false;
    }
    h.check(anchorsOk, `[case] every splash anchor is project(landing world point) = projected ground Y (${all.length} splashes)`);

    // every splash world point is the landing point of the fall that created it — the same `landingOf` helper as
    // the falling drop — and never the landing point of the drop that is still in the air for that slot.
    let splashLandingOk = true;
    let splashOwnFallOk = true;
    for (const splash of all) {
      const expected =
        splash.layer === "far"
          ? rain.debug.farLanding(splash.sheetIndex ?? 1, splash.slot, splash.fallIndex, SEED)
          : rain.debug.nearLanding(splash.slot, splash.fallIndex, SEED);
      const current =
        splash.layer === "far"
          ? rain.debug.farLanding(splash.sheetIndex ?? 1, splash.slot, splash.currentFallIndex, SEED)
          : rain.debug.nearLanding(splash.slot, splash.currentFallIndex, SEED);
      if (dist(splash.world, expected) > 1e-9) splashLandingOk = false;
      if (dist(splash.world, current) < 1e-6) splashOwnFallOk = false;
    }
    h.check(splashLandingOk, `[case] every splash is anchored on the 2-D landing point of the fall that created it (${all.length} splashes)`);
    h.check(splashOwnFallOk, `[case] no splash re-uses the still-falling drop's landing point (each fall lands on its own x/y)`);

    // every splash has visible ink at its own projected ground point
    const fillNear = (fills, point, radius) => fills.some((fill) => Math.hypot(fill.x + (fill.w - 1) / 2 - point.x, fill.y + (fill.h - 1) / 2 - point.y) <= radius);
    let presentOk = true;
    for (const splash of splashHit.splashes.far) if (!fillNear(farSplashFills, splash.groundScreen, 3 + 6 * splash.size)) presentOk = false;
    for (const splash of splashHit.splashes.near) if (!fillNear(nearSplashFills, splash.groundScreen, 3 + 6 * splash.size)) presentOk = false;
    h.check(presentOk, "[case] every splash present in the frame paints ink at its own ground landing point (radius scales with the splash size)");

    // no splash ink lives at a mid-air drop position
    const groundedOk = (fills, anchors, radius) =>
      fills.every((fill) => {
        const point = { x: fill.x + (fill.w - 1) / 2, y: fill.y + (fill.h - 1) / 2 };
        return anchors.some((anchor) => dist(point, anchor) <= radius);
      });
    h.check(groundedOk(farSplashFills, splashHit.splashes.far.map((s) => s.groundScreen), 16), `all ${farSplashFills.length} far splash fills stay in a landing-point cluster (<=16 px)`);
    h.check(groundedOk(nearSplashFills, splashHit.splashes.near.map((s) => s.groundScreen), 20), `all ${nearSplashFills.length} near splash fills stay in a landing-point cluster (<=20 px)`);
    const midAir = all.filter((splash) => splash.midAir && splash.groundScreen.y - splash.headScreen.y > 40);
    h.check(midAir.length > 0, `splashes occur while their drop's current fall is still mid-air (${midAir.length} such splashes)`);
    const splashFills = new Map([
      ["far", farSplashFills],
      ["near", nearSplashFills],
    ]);
    let notAtHead = true;
    for (const splash of midAir) {
      const nearHead = splashFills
        .get(splash.layer)
        .filter((fill) => Math.hypot(fill.x + (fill.w - 1) / 2 - splash.headScreen.x, fill.y + (fill.h - 1) / 2 - splash.headScreen.y) <= 18);
      if (nearHead.length) notAtHead = false;
    }
    h.check(notAtHead, `[case] no splash ink is painted at a mid-air drop position (checked ${midAir.length} splashes whose current drop is >40 px above the floor)`);

    // splash age is time since the drop's landing, never before it
    const nearDropsAtSplash = new Map(rain.debug.dropsAt(splashHit.t, { seed: SEED, project: p }).near.map((drop) => [drop.slot, drop]));
    let timingOk = true;
    for (const splash of splashHit.splashes.near) {
      const drop = nearDropsAtSplash.get(splash.slot);
      if (!drop) {
        timingOk = false;
        continue;
      }
      const fallSeconds = rain.duration / drop.fallsPerLoop;
      const expectedAge = drop.u * fallSeconds + (splash.back - 1) * fallSeconds;
      if (Math.abs(expectedAge - splash.age) > 1e-9) timingOk = false;
      if (splash.age < 0) timingOk = false;
    }
    h.check(timingOk, "[case] every near splash starts only after its drop has landed (age = time since the ground contact)");
  }

  // ---- rain-mist loop-boundary continuity (mist-only evidence) -----------------------------------
  // The mist drifts horizontally across the 320-world wrap window; its drift must advance an exact integer
  // number of wraps per 8 s loop, otherwise the whole mist layer jumps by the residue at the loop boundary
  // (pre-fix: drift 300/loop left a 20-world-unit residue => mist-only pixel set changed 100% at 8s/16s while
  // ordinary 4 ms frames change ~46-58%).  Metric: colour-aware pixel-set Jaccard distance, mist item only.
  const mistEntryOf = (t, seed) => {
    const plan = host.plan(rain, t, { seed });
    const entry = plan.ground.find((item) => item.label === "rain-mist");
    if (!entry) throw new Error("rain-mist ground entry missing");
    return entry;
  };
  const mistPixelSet = (t, seed) => {
    const ctx = createFakeCtx({ width: 320, height: 180 });
    mistEntryOf(t, seed).draw(ctx, project(host));
    return ctx.calls
      .filter((call) => call.op === "fillRect")
      .map((call) => `${call.x},${call.y}|${call.color}|${Math.round(call.alpha * 1000)}`);
  };
  const jaccardDist = (a, b) => {
    const A = new Set(a);
    const B = new Set(b);
    let inter = 0;
    for (const key of A) if (B.has(key)) inter += 1;
    const union = A.size + B.size - inter;
    return union ? 1 - inter / union : 0;
  };
  const mistDist = (t0, t1, seed) => jaccardDist(mistPixelSet(t0, seed), mistPixelSet(t1, seed));
  const medianOf = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  let mistBoundaryOk = true;
  let mistSeamOk = true;
  const mistEvidence = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const baselines = [0.5, 0.9, 1.35, 1.8, 2.25, 2.7, 3.15, 3.6, 4.05, 4.5, 4.95, 5.4, 5.85, 6.3, 6.75, 7.2];
    const ordinary4 = baselines.map((t) => mistDist(t, t + 0.004, seed));
    const ordinary4Median = medianOf(ordinary4);
    const ordinary4Max = Math.max(...ordinary4);
    const boundary8 = mistDist(7.998, 8.002, seed);
    const boundary16 = mistDist(15.998, 16.002, seed);
    // Accept the boundary change as long as it is on the same order as ordinary adjacent-frame motion.
    const limit = Math.max(ordinary4Median * 1.5, ordinary4Max * 1.2);
    if (boundary8 > limit || boundary16 > limit) mistBoundaryOk = false;
    const seam8 = mistPixelSet(3.3, seed);
    const seam8b = mistPixelSet(3.3 + 8, seed);
    const seam8c = mistPixelSet(3.3 + 16, seed);
    if (JSON.stringify(seam8) !== JSON.stringify(seam8b) || JSON.stringify(seam8) !== JSON.stringify(seam8c)) mistSeamOk = false;
    mistEvidence.push({ seed, ordinary4Median, ordinary4Max, boundary8, boundary16, limit });
  }
  const worstBoundary = Math.max(...mistEvidence.map((row) => Math.max(row.boundary8, row.boundary16)));
  const worstLimit = Math.min(...mistEvidence.map((row) => row.limit));
  const medianOrdinary = medianOf(mistEvidence.map((row) => row.ordinary4Median));
  h.check(mistBoundaryOk, `[case] rain-mist 8s/16s 边界帧与普通相邻帧变化同量级（8 seeds；最差边界距离 ${worstBoundary.toFixed(3)}，最小上限 ${worstLimit.toFixed(3)}，普通 4ms 中位 ${medianOrdinary.toFixed(3)}；修复前边界 1.000 vs 普通 0.483）`);
  h.check(mistSeamOk, "[case] rain-mist 同相位 (t, t+8, t+16) 像素集逐位一致（8 seeds）");

  // ---- reference player: the real side-view original through runtime/player.js ------------------
  const dom = installDomStub();
  try {
    const canvas = createFakeCanvas();
    const ref = rain.createReferencePlayer({ canvas, seed: SEED, scale: 1 });
    await ref.ready;
    h.check(!!ref.player, "createReferencePlayer() created the runtime player for the vendored original");
    h.check(ref.meta && ref.meta.name === "Rain" && ref.meta.duration === 8 && ref.meta.loop === true, `original weather/rain loaded (${ref.meta?.name}, ${ref.meta?.duration}s, loop ${ref.meta?.loop}, bg ${ref.meta?.bg})`);
    h.check(canvas.width === 320 && canvas.height === 180, `original renders at 320x180 (canvas ${canvas.width}x${canvas.height})`);
    ref.render(2.4);
    const image = lastCompositedImage(canvas);
    h.check(!!image && image.width === 320 && image.height === 180, "original composited a full 320x180 frame");
    const pixels = effectPixels(image);
    h.check(pixels > 100, `original frame has visible rain pixels (${pixels} px differ from the sky backdrop)`);
    ref.render(2.4);
    const again = lastCompositedImage(canvas);
    h.check(effectPixels(again) === pixels && again.data[1337] === image.data[1337], "original seek is deterministic for the same t/seed");
    ref.dispose();
    h.check(ref.player === null, "original player disposes cleanly");
  } finally {
    dom.restore();
  }

  // ---- performance ------------------------------------------------------------------------------
  for (let i = 0; i < 5; i += 1) host.render(rain, 2.0, { seed: SEED }); // warm up
  const startedAt = nowMs();
  const perfFrame = host.render(rain, 3.2, { seed: SEED });
  const ms = nowMs() - startedAt;
  h.check(ms < 40, `frameAt + full scene host render at 320x180 takes ${ms.toFixed(2)} ms (< 40 ms budget; ${perfFrame.fills.length} fills, ${perfFrame.pixels} px)`);
}

// ------------------------------------------------------------------------------------------------
// Standalone runner: `node work/oblique/samples/test/batch1-rain.test.mjs`
// (Also exports title/run so the batch suite could import it later.)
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