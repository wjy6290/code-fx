// Shared helpers for the sample acceptance suites: mock scenes, frame tracing, hashing.
import { createMockScene, createProjection } from "../lib/scene.mjs";
import { drawFrame } from "../lib/host.mjs";
import { FACING_8 } from "../lib/math.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";

export const DESIGN = { width: 480, height: 270 };

export { FACING_8 };

/** A neutral two-actor scene: caster on the left facing screen-right, target on the right facing back. */
export function standardScene(overrides = {}) {
  return createMockScene({
    caster: { x: -40, y: -20, facing: { x: 1, y: 0 }, ...(overrides.caster ?? {}) },
    target: { x: 80, y: 10, facing: { x: -1, y: 0 }, ...(overrides.target ?? {}) },
    projection: overrides.projection ?? createProjection(),
  });
}

/** Eight scenes: the caster faces direction i, the target sits on that same ground ray 130 units away. */
export function eightDirectionScenes(distance = 130) {
  return FACING_8.map((facing) => ({
    facing,
    scene: createMockScene({
      caster: { x: 0, y: 0, facing },
      target: { x: facing.x * distance, y: facing.y * distance, facing: { x: -facing.x, y: -facing.y } },
    }),
  }));
}

/**
 * Evaluate one sample frame and run it through the reference host.
 * @returns {{items:Array, ctx:object, plan:object, hash:number, pixels:number, fills:Array}}
 */
export function trace(sample, t, { scene = standardScene(), seed = sample.defaultSeed, facing = scene.facingAt?.(0) ?? { x: 1, y: 0 }, keepCtx = false } = {}) {
  const items = sample.frameAt(t, { seed, facing, resolveAnchor: scene.resolveAnchor });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  const plan = drawFrame(ctx, { items, project: scene.project, width: DESIGN.width, height: DESIGN.height });
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { items, ctx, plan, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls), fills, keepCtx };
}

/** Consecutive keyframe times plus the sample's own keyframe labels (used for jump/replay checks). */
export function keyTimes(sample, extra = []) {
  const base = [0.05, 0.2, 0.45, 0.7, 0.95, 1.2, sample.duration * 0.55].filter((t) => t < sample.duration);
  return [...new Set([...base, ...sample.keyframes.map((k) => k.t).filter((t) => t < sample.duration), ...extra])].sort((a, b) => a - b);
}

/** Validate the frameAt item contract for one sample frame; returns {ok, issues}. */
export function validateItems(sample, items) {
  const issues = [];
  const ids = new Set();
  if (!Array.isArray(items)) issues.push("frameAt did not return an array");
  else {
    for (const item of items) {
      const label = item && item.id !== undefined ? item.id : "?";
      if (!item || (item.layer !== "ground" && item.layer !== "world")) issues.push(`item ${label}: layer must be ground|world`);
      if (!item || !item.groundPoint || !Number.isFinite(item.groundPoint.x) || !Number.isFinite(item.groundPoint.y)) {
        issues.push(`item ${label}: missing finite groundPoint {x, y}`);
      }
      if (!item || typeof item.draw !== "function") issues.push(`item ${label}: missing draw(ctx, project)`);
      if (item && item.actor !== undefined) {
        if (item.relativeOrder !== -1 && item.relativeOrder !== 1) issues.push(`item ${label}: relativeOrder must be -1|+1`);
        if (typeof item.actor !== "string" && typeof item.actor !== "object") issues.push(`item ${label}: actor must be a string id`);
      }
      if (item && item.id !== undefined) {
        if (ids.has(item.id)) issues.push(`duplicate item id ${item.id}`);
        ids.add(item.id);
      }
    }
  }
  return { ok: issues.length === 0, issues, count: Array.isArray(items) ? items.length : 0 };
}