// Loop-expansion fixture (NOT a delivered sample, never registered in work/oblique/samples/index.mjs).
//
// Purpose: prove the batch-1 loop acceptance harness is data-driven — an extra loop sample injected by a future
// batch is validated by the same continuous-driving / seam checks as the ten first-batch loop samples, without
// editing any fixed first-batch list. It implements the full sample interface but has no side-view original
// reference (createReferencePlayer returns a no-op player), so only loop/engine checks consume it.

import { TAU, clamp, ease, sanitizeSeed } from "../../lib/math.mjs";
import { groundRing, projectWorld, ringPx } from "../../lib/pixel.mjs";
import { anchorOf } from "../../lib/scene.mjs";

export const id = "loop-fixture";
export const name = "循环扩容夹具";
export const referenceEffectId = "pixelfx:test/loop-fixture";
export const duration = 1.6;
export const loop = true;
export const defaultSeed = 4;
export const description = "测试夹具：围绕施法者脚点旋转的地面环 + 上升光点，用于验证循环验收对新增样板的扩展性。";
export const keyframes = Object.freeze([
  { t: 0.1, label: "环起转" },
  { t: 0.5, label: "四分之一圈" },
  { t: 0.9, label: "半圈" },
  { t: 1.3, label: "四分之三圈" },
  { t: 1.55, label: "接缝前" },
]);

function phaseOf(t) {
  return ((t % duration) + duration) % duration;
}

export function frameAt(t, options = {}) {
  const time = phaseOf(Number.isFinite(t) ? t : 0);
  const seed = sanitizeSeed(options.seed, defaultSeed);
  const facing = options.facing ?? { x: 1, y: 0 };
  const center = anchorOf(options.resolveAnchor, "caster", "feet", 0, { x: -30, y: 10, z: 0 });
  const p = time / duration;
  const angle = TAU * p;
  const items = [
    {
      id: "fixture-ring",
      layer: "ground",
      groundPoint: { x: center.x, y: center.y },
      draw(ctx, project) {
        const radius = 16 + 2 * Math.sin(TAU * 2 * p);
        groundRing(ctx, project, center, { radius, color: "#2f9a45", alpha: 0.6 + 0.3 * Math.cos(angle) });
        const x = center.x + Math.cos(angle) * radius;
        const y = center.y + Math.sin(angle) * radius;
        const q = projectWorld(project, { x, y, z: 1 + 2 * p });
        ringPx(ctx, q.x, q.y, 1, "#a0e46c", 0.9);
      },
    },
    {
      id: "fixture-mote",
      layer: "world",
      groundPoint: { x: center.x, y: center.y },
      draw(ctx, project) {
        const k = (p + seed * 0.03) % 1;
        const q = projectWorld(project, {
          x: center.x + facing.x * 10 * Math.cos(angle),
          y: center.y + facing.y * 10 * Math.cos(angle),
          z: 4 + 18 * ease.outCubic(clamp(k)),
        });
        ctx.fillStyle = "#dcffb4";
        ctx.globalAlpha = 0.9;
        ctx.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
      },
    },
  ];
  return items;
}

/** Fixture has no horizontal original; the delivery harness only requires the function to exist. */
export function createReferencePlayer() {
  return { render() {}, dispose() {} };
}

export const debug = Object.freeze({ duration, loop: true, period: duration });
