// Sample 1 acceptance: the heal circle is a ground-space AoE; equidistant points in every ground direction are
// swept by the ring at the same moment, and the plus signs sprout from the positions the ring has passed.
import * as healSample from "../fx/heal-aoe.mjs";
import { FACING_8, PALETTES, fitPalette } from "../lib/math.mjs";
import { standardScene, trace } from "./support.mjs";

const { frameAt, debug, defaultSeed } = healSample;
const RING_RAMP = fitPalette(PALETTES.green, 8);
const projectPoint = (project, wp) => project({ x: wp.x, y: wp.y, z: wp.z ?? 0 });

export const title = "heal-aoe: equidistant ring timing + ring-born plus signs";

export async function run(h) {
  const scene = standardScene();
  const center = debug.centerOf(scene.resolveAnchor);
  const timeline = debug.timeline;

  h.check(timeline.reach > 0 && timeline.roll > 0, `timeline: reach=${timeline.reach} roll=${timeline.roll}s seed=${timeline.seedT}s`);
  h.check(debug.frontRadius(0) === 0, "frontRadius(0) = 0 before the seed lets go");
  h.check(debug.frontRadius(timeline.seedT) < 1e-9, "frontRadius at release is still 0");
  h.check(h.approx(debug.frontRadius(timeline.seedT + timeline.roll), timeline.reach, 1e-9), "front reaches REACH at seedT+roll");
  h.check(debug.frontRadius(timeline.seedT + timeline.roll + 0.4) === timeline.reach, "front is clamped at REACH after the roll");

  // arrivalTime is the analytic inverse of the outCubic front
  let inverseOk = true;
  let monotonic = true;
  let prev = -1;
  for (const d of [0, 4, 12.5, 32, 55.5, 80, 95.9]) {
    if (!h.approx(debug.frontRadius(debug.arrivalTime(d)), d, 1e-9)) inverseOk = false;
    const t = debug.arrivalTime(d);
    if (t < prev) monotonic = false;
    prev = t;
  }
  h.check(inverseOk, "frontRadius(arrivalTime(d)) === d for sampled distances (analytic inverse)");
  h.check(monotonic, "arrivalTime(distance) is monotonic");

  // ---- the acceptance claim: same distance => same sweep moment in every direction --------------
  const D = 60;
  const tSweep = debug.arrivalTime(D);
  const arrivals = FACING_8.map((dir) => {
    const wx = center.x + dir.x * D;
    const wy = center.y + dir.y * D;
    const distance = Math.hypot(wx - center.x, wy - center.y);
    return debug.arrivalTime(distance);
  });
  const spread = Math.max(...arrivals) - Math.min(...arrivals);
  h.check(spread <= 1e-12, `eight equidistant ground directions share one sweep time (spread ${spread.toExponential(2)}s)`);
  h.check(h.approx(debug.frontRadius(tSweep), D, 1e-9), `ring front passes the equidistant points at t=${tSweep.toFixed(4)}s`);

  // the ring really is between the points just before and just after that time
  const before = debug.frontRadius(tSweep - 0.02);
  const after = debug.frontRadius(tSweep + 0.02);
  h.check(before < D && after > D, `ring front crosses the ${D}-unit circle: ${before.toFixed(2)} < ${D} < ${after.toFixed(2)}`);

  // every direction sees the same thing in the emitted frame: the ring item is present and centred at the feet
  let ringFramesOk = true;
  for (const dir of FACING_8) {
    const items = frameAt(tSweep, { seed: defaultSeed, facing: dir, resolveAnchor: scene.resolveAnchor });
    const ring = items.find((item) => item.id === "heal-ring");
    if (!ring || ring.layer !== "ground" || !h.approx(ring.groundPoint.x, center.x) || !h.approx(ring.groundPoint.y, center.y)) ringFramesOk = false;
  }
  h.check(ringFramesOk, "all eight facings emit the same floor-centred heal-ring item at the shared sweep time");

  // the emitted ring really paints the eight equidistant world points at that time: look for bright ring pixels
  // (ramp[5..7]) within 3 design px of each projected point. This checks the drawn geometry, not just arrivalTime.
  const ringFrame = trace(healSample, tSweep, { scene });
  const brightRing = new Set([RING_RAMP[5], RING_RAMP[6], RING_RAMP[7]]);
  const paintedNear = FACING_8.map((dir) => {
    const projected = scene.project({ x: center.x + dir.x * D, y: center.y + dir.y * D, z: 0 });
    return ringFrame.fills.some(
      (fill) => brightRing.has(fill.color) && Math.abs(fill.x + (fill.w - 1) / 2 - projected.x) <= 3 && Math.abs(fill.y + (fill.h - 1) / 2 - projected.y) <= 3,
    );
  });
  h.check(paintedNear.every(Boolean), `the drawn ring covers the eight equidistant world points (${paintedNear.filter(Boolean).length}/8)`);

  // ---- plus signs sprout from ring positions, with an independent z rise ------------------------
  const { sites } = debug.sitesOf(scene.resolveAnchor, defaultSeed);
  h.check(sites.length === 26, `26 plus-sign sites are planted (got ${sites.length})`);
  let sitesOk = true;
  for (const site of sites) {
    const d = Math.hypot(site.x - center.x, site.y - center.y);
    // the birth time is the ring arrival for that radial distance (+ a 0..0.06s jitter), so the plus rises where
    // the ring has just passed; the ground position never depends on rise (z)
    if (!h.approx(d, site.distance, 1e-9)) sitesOk = false;
    if (!h.approx(site.arrival, debug.arrivalTime(d), 1e-9)) sitesOk = false;
    if (!(site.t0 >= site.arrival - 1e-9 && site.t0 <= site.arrival + 0.06 + 1e-9)) sitesOk = false;
    if (!(site.rise > 0)) sitesOk = false;
  }
  h.check(sitesOk, "every plus sign is born on the ring front at its own ground distance (t0 = arrival(d)+jitter, rise>0)");

  // frame-level presence: a site's plus item appears exactly when its birth time is reached
  const sampleSite = sites[3];
  const noPlusBefore = !frameAt(sampleSite.t0 - 1e-4, { seed: defaultSeed, resolveAnchor: scene.resolveAnchor }).some((item) => item.id === `heal-plus-${sampleSite.i}`);
  const plusAtBirth = frameAt(sampleSite.t0, { seed: defaultSeed, resolveAnchor: scene.resolveAnchor }).some((item) => item.id === `heal-plus-${sampleSite.i}`);
  h.check(noPlusBefore && plusAtBirth, `plus sign ${sampleSite.i} appears exactly at its ring-arrival birth time (${sampleSite.t0.toFixed(3)}s)`);
  h.check(debug.frontRadius(sampleSite.t0) >= sampleSite.distance - 1e-9, "the ring has reached a plus sign's ground radius when it sprouts");

  // the plus sign is a world item anchored at its ground point (z is animated inside draw, not the anchor)
  const plusItems = frameAt(1.0, { seed: defaultSeed, resolveAnchor: scene.resolveAnchor }).filter((item) => item.id.startsWith("heal-plus-"));
  h.check(plusItems.length > 0 && plusItems.every((item) => item.layer === "world"), `plus signs rise as world-layer items (${plusItems.length} active at t=1.0s)`);

  // ---- the light thread from the floor to a rising plus sign ------------------------------------
  // Regression: the old code derived its step count from the screen-space Y delta (p.y - ground.y), which is negative
  // for a rising plus, so the thread loop never ran. Verify a projected thread is actually painted while u < 0.5.
  const threadTime = 1.25;
  const threadTrace = trace(healSample, threadTime, { scene });
  let threadSite = null;
  const threadAge = (site) => threadTime - site.t0;
  const threadU = (site) => threadAge(site) / site.life;
  for (const site of sites) {
    const age = threadAge(site);
    if (age <= 0 || threadU(site) >= 0.45) continue;
    const u = threadU(site);
    const z = site.rise * (1 - Math.pow(1 - u, 3)) + 1;
    if (z > 6) {
      threadSite = site;
      break;
    }
  }
  if (!threadSite) {
    h.fail("no rising plus sign available for the thread regression frame");
  } else {
    const age = threadAge(threadSite);
    const u = threadU(threadSite);
    const z = threadSite.rise * (1 - Math.pow(1 - u, 3)) + 1;
    const sway = Math.sin(age * 4 + threadSite.sway) * 1.5 * u;
    const plusWorld = { x: threadSite.x + sway, y: threadSite.y, z };
    const ground = projectPoint(scene.project, { x: threadSite.x, y: threadSite.y, z: 0 });
    const plusPx = projectPoint(scene.project, plusWorld);
    let hits = 0;
    for (const q of [0.25, 0.5, 0.75]) {
      const wp = { x: threadSite.x + (plusWorld.x - threadSite.x) * q, y: threadSite.y + (plusWorld.y - threadSite.y) * q, z: plusWorld.z * q };
      const expected = projectPoint(scene.project, wp);
      const hit = threadTrace.fills.some((fill) => Math.abs(fill.x + (fill.w - 1) / 2 - expected.x) <= 1.5 && Math.abs(fill.y + (fill.h - 1) / 2 - expected.y) <= 1.5);
      if (hit) hits++;
    }
    h.check(hits >= 2, `a rising plus sign paints its projected light thread back to the floor (${hits}/3 sampled points, screen distance ${Math.hypot(plusPx.x - ground.x, plusPx.y - ground.y).toFixed(1)} px)`);
  }

  // seed changes the site scatter (hash-derived), same seed reproduces it
  const sitesA = debug.sitesOf(scene.resolveAnchor, 6).sites;
  const sitesB = debug.sitesOf(scene.resolveAnchor, 7).sites;
  h.check(sitesA.some((s, i) => s.x !== sitesB[i].x || s.y !== sitesB[i].y), "a different seed re-scatters the plus signs");
  const again = debug.sitesOf(scene.resolveAnchor, 6).sites;
  h.check(sitesA.every((s, i) => s.x === again[i].x && s.y === again[i].y), "same seed reproduces the exact site scatter");

  // ---- frame contract around the ring ----------------------------------------------------------
  const mid = trace(healSample, 0.66, { scene });
  h.check(mid.pixels > 120, `heal frame at t=0.66 draws a real wash/ring (${mid.pixels} px)`);
  const ground = mid.items.filter((item) => item.layer === "ground").map((item) => item.id);
  h.check(ground.includes("heal-wash") && ground.includes("heal-ring"), "wash + rolling ring are ground-layer items");

  // end contract (also covered by the shared suite, asserted here for the heal timeline)
  h.check(frameAt(timeline.duration, { resolveAnchor: scene.resolveAnchor }).length === 0, "heal returns [] at its duration");
}