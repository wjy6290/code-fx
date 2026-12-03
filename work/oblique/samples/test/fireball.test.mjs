// Sample 2 acceptance: charge follows the hand, the throw captures the hand at 0.95s, flight uses a ground path
// plus an independent height, eight directions hit cleanly, moving the caster after the throw does not bend the
// ball, and the blast lands on the hit anchor while the scorch/aftermath sits on the target's feet.
import * as fireballSample from "../fx/fireball-throw.mjs";
import { eightDirectionScenes, standardScene, trace } from "./support.mjs";

const { frameAt, debug } = fireballSample;
const { timeline } = debug;

export const title = "fireball-throw: hand charge, 8 directions, moving caster, hit alignment";

export async function run(h) {
  h.check(timeline.chargeStart < timeline.throwT && timeline.throwT < timeline.hitT, `timeline: charge ${timeline.chargeStart}s -> throw ${timeline.throwT}s -> hit ${timeline.hitT}s`);
  h.check(h.approx(timeline.throwT + timeline.fly, timeline.hitT, 1e-12), "hitT = throwT + flight time");

  // ---- charge follows the live hand -------------------------------------------------------------
  const scene = standardScene();
  let chargeOk = true;
  for (const t of [0.3, 0.6, 0.9]) {
    const hand = scene.resolveAnchor("caster", "hand", t);
    const state = debug.stateAt({ resolveAnchor: scene.resolveAnchor, t, facing: { x: 1, y: 0 } });
    if (!h.approx(state.hand.x, hand.x) || !h.approx(state.hand.y, hand.y) || !h.approx(state.hand.z, hand.z)) chargeOk = false;
    const items = frameAt(t, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
    const charge = items.find((item) => item.id === "fireball-charge");
    if (!charge || charge.actor !== "caster" || charge.relativeOrder !== 1) chargeOk = false;
    if (!charge || !h.approx(charge.groundPoint.x, hand.x) || !h.approx(charge.groundPoint.y, hand.y)) chargeOk = false;
  }
  h.check(chargeOk, "charge is anchored to resolveAnchor('caster','hand',t) every frame and pinned in front of the caster");

  // ---- the throw captures the hand at the fixed throw time -------------------------------------
  const anchors = debug.castAnchors(scene.resolveAnchor, { x: 1, y: 0 });
  const handAtThrow = scene.resolveAnchor("caster", "hand", timeline.throwT);
  h.check(h.approx(anchors.launch.x, handAtThrow.x) && h.approx(anchors.launch.y, handAtThrow.y) && h.approx(anchors.launch.z, handAtThrow.z), "launch = hand anchor queried at the fixed throw time (0.95s)");

  // ---- flight: ground path + independent height -------------------------------------------------
  const flight = (t) => debug.flightAt(anchors, t);
  let groundPathOk = true;
  let heightOk = true;
  for (const t of [timeline.throwT + 0.05, 1.18, 1.32]) {
    const f = flight(t);
    const p = (t - timeline.throwT) / timeline.fly;
    const gx = anchors.launch.x + (anchors.hit.x - anchors.launch.x) * p;
    const gy = anchors.launch.y + (anchors.hit.y - anchors.launch.y) * p;
    if (!h.approx(f.ground.x, gx, 1e-9) || !h.approx(f.ground.y, gy, 1e-9)) groundPathOk = false;
    // z is not the ground lerp: it keeps its own arc above the launch->hit height line
    const zLine = anchors.launch.z + (anchors.hit.z - anchors.launch.z) * p;
    if (!(f.world.z > zLine + 0.5)) heightOk = false;
  }
  h.check(groundPathOk, "ball ground position is a straight ground-space path launch -> hit");
  h.check(heightOk, "ball height has an independent arc above the launch->hit height line");
  h.check(h.approx(flight(timeline.hitT).world.z, anchors.hit.z, 1e-9), "at hit time the ball's height equals the hit anchor height");

  // ---- eight directions: ball and blast coincide at the hit anchor ------------------------------
  const eight = eightDirectionScenes(130);
  let dirOk = true;
  let frameOk = true;
  const details = [];
  for (const { facing, scene: s } of eight) {
    const a = debug.castAnchors(s.resolveAnchor, facing);
    const state = debug.stateAt({ resolveAnchor: s.resolveAnchor, t: timeline.hitT, facing });
    const err = Math.hypot(state.fireball.world.x - a.hit.x, state.fireball.world.y - a.hit.y, state.fireball.world.z - a.hit.z);
    const feet = s.resolveAnchor("target", "feet", timeline.hitT);
    if (err > 1e-9) dirOk = false;
    if (!state.blast || !h.approx(state.blast.world.x, a.hit.x) || !h.approx(state.blast.world.z, a.hit.z)) dirOk = false;
    if (!h.approx(state.blast.groundPoint.x, feet.x) || !h.approx(state.blast.groundPoint.y, feet.y)) dirOk = false;
    if (!h.approx(state.scorchGroundPoint.x, feet.x) || !h.approx(state.scorchGroundPoint.y, feet.y)) dirOk = false;
    details.push(err.toExponential(1));
    // frame-level: the blast is pinned in front of the target (actor target +1), the ground layers sit on the feet
    const items = frameAt(timeline.hitT, { seed: 1, facing, resolveAnchor: s.resolveAnchor });
    const blast = items.find((item) => item.id === "blast-flame");
    const scorch = items.find((item) => item.id === "blast-scorch");
    const shock = items.find((item) => item.id === "blast-shock");
    if (!blast || blast.actor !== "target" || blast.relativeOrder !== 1) frameOk = false;
    if (!scorch || scorch.layer !== "ground" || !h.approx(scorch.groundPoint.x, feet.x) || !h.approx(scorch.groundPoint.y, feet.y)) frameOk = false;
    if (!shock || shock.layer !== "ground" || !h.approx(shock.groundPoint.x, feet.x) || !h.approx(shock.groundPoint.y, feet.y)) frameOk = false;
    // the ball is gone at the impact frame, the blast is not
    if (items.some((item) => item.id === "fireball")) frameOk = false;
    if (items.some((item) => item.id === "throw-flick")) frameOk = false;
  }
  h.check(dirOk, `all eight directions: ball reaches the hit anchor exactly at 1.41s (max err ${details.sort().at(-1)})`);
  h.check(frameOk, "all eight directions: blast pinned in front of the target, scorch+shock ground layers on the target feet");

  // one step before impact the ball still exists and there is no blast yet
  const before = frameAt(timeline.hitT - 0.001, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
  h.check(before.some((item) => item.id === "fireball") && !before.some((item) => item.id.startsWith("blast-")), "one frame before impact: ball present, blast not yet spawned");

  // ---- moving the caster after the throw must not bend the flight ------------------------------
  const moving = standardScene({
    caster: {
      x: -40,
      y: -20,
      facing: { x: 1, y: 0 },
      moveAt: (t) => ({ x: -40 + (t > timeline.throwT ? 70 * Math.min(1, t - timeline.throwT) : 0), y: -20 }),
    },
  });
  const movingAnchors = debug.castAnchors(moving.resolveAnchor, { x: 1, y: 0 });
  let unchanged = true;
  for (const t of [1.0, 1.18, 1.32, 1.4]) {
    const a = debug.flightAt(anchors, t).world;
    const b = debug.flightAt(movingAnchors, t).world;
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1e-12) unchanged = false;
    const staticHand = scene.resolveAnchor("caster", "hand", t);
    const movedHand = moving.resolveAnchor("caster", "hand", t);
    if (Math.hypot(staticHand.x - movedHand.x, staticHand.y - movedHand.y) < 1) unchanged = false; // prove the scene moved
  }
  h.check(unchanged, "caster moving after the throw changes the hand anchor but not the captured flight path");
  const staticTrace = trace(fireballSample, 1.2, { scene, seed: 3 });
  const movingTrace = trace(fireballSample, 1.2, { scene: moving, seed: 3 });
  h.check(staticTrace.hash === movingTrace.hash, "the in-flight frame is identical whether or not the caster has moved");

  // ---- the core is oriented along the projected flight direction -------------------------------
  // screenHeading samples t and t+0.02; compare against the same screen-space velocity interval
  const heading = debug.screenHeading(scene.project, anchors, 1.18);
  const p0 = scene.project(debug.flightAt(anchors, 1.18).world);
  const p1 = scene.project(debug.flightAt(anchors, 1.2).world);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const d = Math.hypot(dx, dy) || 1;
  const expectedHeading = Math.atan2(dy, dx);
  const dot = Math.cos(heading - expectedHeading);
  h.check(Number.isFinite(heading) && dot > 0.9999, `fireball is rotated to the projected flight heading (cos=${dot.toFixed(6)})`);

  // ---- launch frame -----------------------------------------------------------------------------
  const atThrow = frameAt(timeline.throwT, { seed: 1, facing: { x: 1, y: 0 }, resolveAnchor: scene.resolveAnchor });
  const flick = atThrow.find((item) => item.id === "throw-flick");
  h.check(!!flick && h.approx(flick.groundPoint.x, anchors.launch.x) && h.approx(flick.groundPoint.y, anchors.launch.y), "the release flick is pinned to the captured launch hand");
  h.check(atThrow.some((item) => item.id === "fireball"), "the ball exists on the throw frame");

  // ---- representative frame + end ---------------------------------------------------------------
  const mid = trace(fireballSample, 1.18, { scene });
  h.check(mid.pixels > 60, `in-flight frame draws a real ball + shadow + trail (${mid.pixels} px)`);
  const blastFrame = trace(fireballSample, 1.62, { scene });
  h.check(blastFrame.pixels > 400, `blast frame draws real fire (${blastFrame.pixels} px)`);
  h.check(frameAt(timeline.duration, { resolveAnchor: scene.resolveAnchor }).length === 0, "fireball sample returns [] at its duration");
}