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
 * Deterministic fallback anchor for actor ids the legacy reference scene does not know (batch-1 samples can
 * declare extra targets / prop anchors in `export const scene`; the legacy host only has caster/target).
 * Feet stay on the ground plane, hand/hit are at character height, prop base/top are plausible pillar anchors.
 */
export function fallbackAnchor(actorId, hook, time = 0) {
  let h = 2166136261 >>> 0;
  for (const ch of String(actorId)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const spread = (h % 41) - 20;
  const sway = Math.sin((Number.isFinite(time) ? time : 0) * 2 + (h % 7));
  const base = { x: spread + sway * 2, y: (h % 31) - 15 };
  if (hook === "base") return { x: base.x, y: base.y, z: 0 };
  if (hook === "top") return { x: base.x, y: base.y, z: 40 };
  if (hook === "hand") return { x: base.x + 5, y: base.y + 4, z: 16 };
  if (hook === "hit") return { x: base.x + 1, y: base.y + 1, z: 13 };
  return { x: base.x, y: base.y, z: 0 };
}

/**
 * Evaluate one sample frame and run it through the reference host.
 * @returns {{items:Array, ctx:object, plan:object, hash:number, pixels:number, fills:Array}}
 */
export function trace(sample, t, { scene = standardScene(), seed = sample.defaultSeed, facing = scene.facingAt?.(0) ?? { x: 1, y: 0 }, actors = [] } = {}) {
  const resolveAnchor = (actorId, hook, time = 0) => {
    try {
      const point = scene.resolveAnchor(actorId, hook, time);
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) return point;
    } catch {
      /* fall through to the deterministic fallback */
    }
    return fallbackAnchor(actorId, hook, time);
  };
  const items = sample.frameAt(t, { seed, facing, resolveAnchor, characterPixels: null });
  const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
  const plan = drawFrame(ctx, { items, project: scene.project, actors, width: DESIGN.width, height: DESIGN.height });
  const fills = ctx.calls.filter((call) => call.op === "fillRect");
  return { items, ctx, plan, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls), fills };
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
      const screen = item && item.layer === "screen";
      if (!item || (item.layer !== "ground" && item.layer !== "world" && !screen)) issues.push(`item ${label}: layer must be ground|world|screen`);
      if (screen) {
        if (item.groundPoint !== undefined) issues.push(`item ${label}: screen item must not carry groundPoint`);
        if (item.actor !== undefined) issues.push(`item ${label}: screen item must not be actor-attached`);
      } else if (!item || !item.groundPoint || !Number.isFinite(item.groundPoint.x) || !Number.isFinite(item.groundPoint.y)) {
        // Attached (actor + relativeOrder) and replaceActor items may omit groundPoint: the host pins them to the
        // actor's depth slot / foot anchor.
        const anchoredByActor = item && (item.actor !== undefined || item.replaceActor !== undefined);
        if (!anchoredByActor) issues.push(`item ${label}: missing finite groundPoint {x, y}`);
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