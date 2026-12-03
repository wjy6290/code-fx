// Shared test support for the batch-1 oblique samples: drive the *real* gallery scene host
// (work/oblique/scene) with the recording Canvas stub, so the acceptance suites test exactly what the
// gallery plays — projection, depth sorting, actor-relative layers, screen layer, replaceActor and the
// characterPixels capability included.
//
// Usage in a suite file:
//   import { createSceneHost, hashAt, paintMap, pixelAt } from "./scene-support.mjs";
//   const host = createSceneHost();
//   const frame = host.render(sample, 1.23, { seed: 1 });
//   frame.plan.order / frame.hash / frame.pixels / frame.ctx.calls ...

import { createObliqueScene, DESIGN, PROJECTION } from "../../scene/index.mjs";
import { createFakeCtx, hashCalls, paintedPixels } from "./fake-ctx.mjs";

export { DESIGN, PROJECTION };
export { createFakeCtx, hashCalls, paintedPixels };

export const DEFAULT_FACING = Object.freeze({ x: 1, y: 0 });

/** One shared scene host per test process (the scene is stateless per buildPlan call except `facing`). */
export function createSceneHost() {
  const api = createObliqueScene();
  return {
    api,
    design: { ...DESIGN },
    projection: PROJECTION,
    directions: api.directions,
    setFacing(facing) {
      api.setFacing(facing);
      return api.facing;
    },
    /** Build + render one frame through the real scene host; returns the trace with a frame hash. */
    render(sample, t, options = {}) {
      const seed = Number.isFinite(options.seed) ? options.seed : 1;
      if (options.facing) api.setFacing(options.facing);
      const debug = options.debug === true;
      const plan = api.buildPlan(sample, t, { seed, debug });
      const ctx = createFakeCtx({ width: DESIGN.width, height: DESIGN.height });
      api.renderPlan(ctx, plan, { debug });
      const fills = ctx.calls.filter((call) => call.op === "fillRect");
      return { plan, ctx, fills, hash: hashCalls(ctx.calls), pixels: paintedPixels(ctx.calls) };
    },
    /** Plan-only (no draw): useful to assert sorting / anchors without the render cost. */
    plan(sample, t, options = {}) {
      const seed = Number.isFinite(options.seed) ? options.seed : 1;
      if (options.facing) api.setFacing(options.facing);
      return api.buildPlan(sample, t, { seed, debug: options.debug === true });
    },
  };
}

/** Frame hash of `sample` at time `t` through the real scene host. */
export function hashAt(host, sample, t, options = {}) {
  return host.render(sample, t, options).hash;
}

/** Map design pixel (x,y) -> colour of the last fillRect covering it (what the frame actually shows). */
export function paintMap(fills) {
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

/** Colour at one design pixel of a rendered frame (from the frame's own fills). */
export function pixelAt(frame, x, y) {
  if (!frame._paintMap) frame._paintMap = paintMap(frame.fills);
  return frame._paintMap.get(`${Math.round(x)},${Math.round(y)}`) ?? null;
}

/** Labels in draw order (world layer), e.g. ["target", "pillar", "caster"]. */
export function orderOf(plan) {
  return plan.order.slice();
}

/** The plan entry (world layer) whose label/id matches. */
export function entryOf(plan, idOrLabel) {
  return (
    plan.entries.find((entry) => entry.label === idOrLabel) ??
    plan.entries.find((entry) => entry.id === idOrLabel) ??
    null
  );
}

/** Number of unique painted design pixels in a frame. */
export function uniquePixels(frame) {
  return paintMap(frame.fills).size;
}

/** Assert every fillRect lands on integer design coordinates (crisp pixels). */
export function nonIntegerFills(frame) {
  return frame.fills.filter(
    (call) =>
      !Number.isInteger(call.x) || !Number.isInteger(call.y) || !Number.isInteger(call.w) || !Number.isInteger(call.h),
  );
}

/** Convenience: the eight ground directions as {id, facing}. */
export const EIGHT_DIRECTIONS = Object.freeze([
  { id: "e", facing: { x: 1, y: 0 } },
  { id: "se", facing: { x: Math.SQRT1_2, y: Math.SQRT1_2 } },
  { id: "s", facing: { x: 0, y: 1 } },
  { id: "sw", facing: { x: -Math.SQRT1_2, y: Math.SQRT1_2 } },
  { id: "w", facing: { x: -1, y: 0 } },
  { id: "nw", facing: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } },
  { id: "n", facing: { x: 0, y: -1 } },
  { id: "ne", facing: { x: Math.SQRT1_2, y: -Math.SQRT1_2 } },
]);

/** Time samples inside [0, duration): start, early, middle, late, just before the end. */
export function sampleTimes(duration, count = 5) {
  const times = [];
  for (let i = 0; i < count; i += 1) times.push((duration * (i + 0.5)) / count);
  return times;
}