// Reference-rig evidence: the effects' hand/hit hooks and the painted pixels must agree in all eight directions.
//
// The reference pawn draws its blade grip exactly on project(anchor("hand")) and its chest marker exactly on
// project(anchor("hit")); the fireball charge and the afterimage gather/burst must show up on the same projected
// hand point. These checks run the real samples + reference host through the recording context.
import * as fireballSample from "../fx/fireball-throw.mjs";
import * as afterimageSample from "../fx/afterimage-recall.mjs";
import { ACTOR_PALETTES, actorEntries } from "../lib/actors.mjs";
import { FACING_8, PALETTES, fitPalette } from "../lib/math.mjs";
import { createMockScene } from "../lib/scene.mjs";
import { trace } from "./support.mjs";

export const title = "reference rig: hand/hit hooks align with painted pixels (8 directions)";

const hexInt = (hex) => {
  const n = Number.parseInt(String(hex).replace("#", ""), 16);
  return ((n >> 16) & 255) << 16 | ((n >> 8) & 255) << 8 | n & 255;
};
const rampColors = (palette, from = 4) => new Set(fitPalette(palette, 8).slice(from).map(hexInt));
const FIRE_COLORS = rampColors(PALETTES.fire, 4);
const VOID_COLORS = rampColors(PALETTES.void, 4);
const GRIP = hexInt(ACTOR_PALETTES.caster.grip);
const CHEST = hexInt(ACTOR_PALETTES.target.chest);

const fillColor = (fill) => hexInt(fill.color);
const center = (fill) => ({ x: fill.x + (fill.w - 1) / 2, y: fill.y + (fill.h - 1) / 2 });

function countColorNear(fills, color, px, py, radius) {
  let count = 0;
  for (const fill of fills) {
    if (fillColor(fill) !== color) continue;
    const c = center(fill);
    if (Math.hypot(c.x - px, c.y - py) <= radius) count++;
  }
  return count;
}

function clusterNear(fills, colors, px, py, radius) {
  let count = 0;
  let sx = 0;
  let sy = 0;
  for (const fill of fills) {
    if (!colors.has(fillColor(fill))) continue;
    const c = center(fill);
    const dx = c.x - px;
    const dy = c.y - py;
    if (Math.hypot(dx, dy) > radius) continue;
    count++;
    sx += dx;
    sy += dy;
  }
  return { count, offset: count ? Math.hypot(sx / count, sy / count) : Infinity };
}

function sceneFor(facing, distance = 118) {
  return createMockScene({
    caster: { x: -40, y: -20, facing },
    target: { x: -40 + facing.x * distance, y: -20 + facing.y * distance, facing: { x: -facing.x, y: -facing.y } },
  });
}

export async function run(h) {
  let weaponOk = true;
  let chestOk = true;
  let chargeCount = 0;
  let chargeMaxOffset = 0;
  let burstCount = 0;
  let burstMaxOffset = 0;
  let recallCount = 0;
  let recallMaxOffset = 0;
  const notes = [];

  for (let i = 0; i < 8; i++) {
    const facing = FACING_8[i];
    const scene = sceneFor(facing);
    // cleared afterimage frame (1.55s): only the two actors are painted, so the grip/chest colours are unambiguous
    const actors = actorEntries(scene, 1.55, { facing });
    const cleared = trace(afterimageSample, 1.55, { scene, facing, actors });
    const handPx = scene.project(scene.resolveAnchor("caster", "hand", 1.55));
    const hitPx = scene.project(scene.resolveAnchor("target", "hit", 1.55));
    const grip = countColorNear(cleared.fills, GRIP, handPx.x, handPx.y, 2.5);
    const chest = countColorNear(cleared.fills, CHEST, hitPx.x, hitPx.y, 2.5);
    if (grip < 1) weaponOk = false;
    if (chest < 1) chestOk = false;

    // fireball charge (0.75s) gathers around the current hand anchor
    const chargeScene = sceneFor(facing);
    const charge = trace(fireballSample, 0.75, { scene: chargeScene, seed: fireballSample.defaultSeed, facing });
    const chargeHand = chargeScene.project(chargeScene.resolveAnchor("caster", "hand", 0.75));
    const chargeCluster = clusterNear(charge.fills, FIRE_COLORS, chargeHand.x, chargeHand.y, 14);
    if (chargeCluster.count < 6 || chargeCluster.offset > 4) chargeCount++;
    chargeMaxOffset = Math.max(chargeMaxOffset, Number.isFinite(chargeCluster.offset) ? chargeCluster.offset : 99);

    // afterimage burst (1.25s) closes on the current grip; the last bead arrival (1.19s) is drawn on the same point
    const burstScene = sceneFor(facing);
    const burst = trace(afterimageSample, 1.25, { scene: burstScene, seed: afterimageSample.defaultSeed, facing });
    const burstHand = burstScene.project(burstScene.resolveAnchor("caster", "hand", 1.25));
    const burstCluster = clusterNear(burst.fills, VOID_COLORS, burstHand.x, burstHand.y, 14);
    if (burstCluster.count < 6 || burstCluster.offset > 4.5) burstCount++;
    burstMaxOffset = Math.max(burstMaxOffset, Number.isFinite(burstCluster.offset) ? burstCluster.offset : 99);

    const recallScene = sceneFor(facing);
    const recall = trace(afterimageSample, 1.19, { scene: recallScene, seed: afterimageSample.defaultSeed, facing });
    const recallHand = recallScene.project(recallScene.resolveAnchor("caster", "hand", 1.19));
    const recallCluster = clusterNear(recall.fills, VOID_COLORS, recallHand.x, recallHand.y, 12);
    const recallHead = countColorNear(recall.fills, 0xffffff, recallHand.x, recallHand.y, 3);
    if (recallCluster.count < 2 || recallHead < 1) recallCount++;
    recallMaxOffset = Math.max(recallMaxOffset, Number.isFinite(recallCluster.offset) ? recallCluster.offset : 99);

    notes.push(`dir${i} grip=${grip} chest=${chest} charge=${chargeCluster.count}@${chargeCluster.offset.toFixed(2)} burst=${burstCluster.count}@${burstCluster.offset.toFixed(2)} recall=${recallCluster.count}+head${recallHead}@${recallCluster.offset.toFixed(2)}`);
  }

  h.check(weaponOk, "8 directions: a weapon-grip pixel is painted exactly on project(caster.hand) for every facing");
  h.check(chestOk, "8 directions: the target chest marker is painted exactly on project(target.hit) for every facing");
  h.check(chargeCount === 0, `8 directions: fireball charge pixels cluster on the current hand anchor (max centroid offset ${chargeMaxOffset.toFixed(2)} px)`);
  h.check(burstCount === 0, `8 directions: the afterimage closing burst is painted on the current grip (max centroid offset ${burstMaxOffset.toFixed(2)} px)`);
  h.check(recallCount === 0, `8 directions: recall light returns to the current grip (max centroid offset ${recallMaxOffset.toFixed(2)} px)`);
  h.note(notes.join("\n   "));
}