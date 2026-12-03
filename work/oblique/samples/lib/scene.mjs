// Reference oblique scene: fixed-camera 2D oblique top-down projection + a tiny actor/anchor model.
//
// This is the scene side of the samples contract (see ../README.md):
//   * world points are { x, y, z }: x/y are ground coordinates, z is height above the floor (up is positive);
//   * the scene owns `project({x, y, z}) -> {x, y}` design-canvas coordinates. Depth compression and the height
//     scale live in the projection, never in the sample;
//   * first round uses a plain fixed oblique top-down: ground +x goes screen right, ground +y goes screen down
//     (compressed by `depth`), +z goes screen up (scaled by `height`);
//   * the scene resolves anchors by time so the samples can ask for the throw hand at t=0.95 or the target hit
//     point at t=1.41 while rendering any other frame — that is what makes jump-to-time deterministic.
//
// A production host replaces this file with its own projection/actors; the samples only use the two functions
// documented in README.md (`project`, `resolveAnchor`) plus the `facing` argument.

import { normalizeFacing } from "./math.mjs";

export const DESIGN = Object.freeze({ width: 480, height: 270 });

export const DEFAULT_PROJECTION = Object.freeze({
  originX: 240, // design x of world (0, 0)
  originY: 152, // design y of world (0, 0)
  xScale: 1, // ground x -> screen x
  depth: 0.62, // ground y -> screen y (depth compression)
  height: 1.15, // z -> screen -y (height scale)
});

/**
 * Build the fixed oblique projection. `project` receives {x, y, z} and returns design-canvas {x, y}.
 * Everything is affine: screenX = originX + x*xScale; screenY = originY + y*depth - z*height.
 */
export function createProjection(overrides = {}) {
  const o = { ...DEFAULT_PROJECTION, ...overrides };
  const project = ({ x = 0, y = 0, z = 0 } = {}) => ({
    x: o.originX + x * o.xScale,
    y: o.originY + y * o.depth - z * o.height,
  });
  project.options = Object.freeze({ ...o });
  return project;
}

/**
 * An actor with time-addressable anchors.
 *
 * @param {object} spec
 * @param {string} spec.id                 "caster" | "target" (or any host id)
 * @param {number} [spec.x]                ground position at t=0
 * @param {number} [spec.y]
 * @param {number} [spec.z]                ground height (normally 0)
 * @param {{x:number,y:number}} [spec.facing]  ground facing unit vector
 * @param {(t:number)=>{x:number,y:number,z?:number}} [spec.moveAt]  body position over time
 * @param {(t:number)=>{x:number,y:number}} [spec.facingAt]          facing over time
 * @param {number} [spec.handZ]           height of the hand/weapon-grip hook above the body origin (default 10)
 * @param {number} [spec.hitZ]            height of the chest/hit hook (default 10)
 * @param {number} [spec.handOffset]      ground offset of the hand along facing (default 6)
 * @param {number} [spec.hitOffset]       ground offset of the chest point along facing (default 3)
 *
 * The reference pawn in `lib/actors.mjs` draws its blade grip and chest marker at exactly these hooks (through the
 * same projection), so the effects' hand/hit anchors and the visible pixels agree for every facing.
 */
export function createActor(spec = {}) {
  const id = spec.id ?? "actor";
  const base = { x: spec.x ?? 0, y: spec.y ?? 0, z: spec.z ?? 0 };
  const facing = normalizeFacing(spec.facing);
  const handZ = spec.handZ ?? 10;
  const hitZ = spec.hitZ ?? 10;
  const handOffset = spec.handOffset ?? 6;
  const hitOffset = spec.hitOffset ?? 3;
  const posAt = (t) => {
    if (typeof spec.moveAt !== "function") return { ...base };
    const p = spec.moveAt(t) ?? base;
    return { x: p.x ?? base.x, y: p.y ?? base.y, z: p.z ?? base.z };
  };
  const facingNow = (t) => (typeof spec.facingAt === "function" ? normalizeFacing(spec.facingAt(t)) : facing);
  return {
    id,
    base,
    posAt,
    facingNow,
    /** feet: on the floor below the body; hand: the cast/release hand; hit: torso impact point. */
    anchor(hook, time = 0) {
      const p = posAt(time);
      const f = facingNow(time);
      switch (hook) {
        case "feet":
          return { x: p.x, y: p.y, z: p.z };
        case "hand":
          return { x: p.x + f.x * handOffset, y: p.y + f.y * handOffset, z: p.z + handZ };
        case "hit":
          return { x: p.x + f.x * hitOffset, y: p.y + f.y * hitOffset, z: p.z + hitZ };
        default:
          throw new Error(`createActor: unknown hook "${hook}" (expected feet|hand|hit)`);
      }
    },
  };
}

/**
 * Build a scene facade: { project, actors, resolveAnchor(actor, hook, time), facingAt(time) }.
 * `actor` is "caster"/"target" (or an actor object); `hook` is feet|hand|hit; `time` is seconds since the cast began.
 */
export function createScene({ actors = {}, project = createProjection() } = {}) {
  const registry = { ...actors };
  const resolveActor = (actor) => (typeof actor === "string" ? registry[actor] : actor);
  return {
    project,
    actors: registry,
    resolveAnchor(actor, hook, time = 0) {
      const a = resolveActor(actor);
      if (!a || typeof a.anchor !== "function") throw new Error(`resolveAnchor: no actor "${actor}"`);
      return a.anchor(hook, time);
    },
    facingAt(time = 0) {
      const caster = registry.caster;
      return caster && typeof caster.facingNow === "function" ? caster.facingNow(time) : { x: 1, y: 0 };
    },
    actor(id) {
      return resolveActor(id);
    },
  };
}

/**
 * Convenience scene for the preview and the tests: a caster and a target with optional movement over time.
 * Both are actor specs (see createActor); a common use is caster: { x, y, facing, moveAt }.
 */
export function createMockScene({ caster = {}, target = {}, projection = createProjection() } = {}) {
  return createScene({
    project: projection,
    actors: {
      caster: createActor({ id: "caster", ...caster }),
      target: createActor({ id: "target", ...target }),
    },
  });
}

const FALLBACK = Object.freeze({
  feet: Object.freeze({ x: 0, y: 0, z: 0 }),
  hand: Object.freeze({ x: 0, y: 0, z: 10 }),
  hit: Object.freeze({ x: 0, y: 0, z: 10 }),
});

/**
 * Tolerant anchor lookup used by the samples: validates the returned world point and falls back to a neutral
 * point if the host has no resolver for that hook. The fallback keeps a frame drawable in isolation (tests,
 * preview boot, a host that only implements feet), but a real host should resolve all three hooks.
 */
export function anchorOf(resolveAnchor, actor, hook, time, fallback) {
  let p = null;
  try {
    p = typeof resolveAnchor === "function" ? resolveAnchor(actor, hook, time) : null;
  } catch {
    p = null;
  }
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
    return { x: p.x, y: p.y, z: Number.isFinite(p.z) ? p.z : 0 };
  }
  const f = fallback ?? FALLBACK[hook] ?? FALLBACK.feet;
  return { x: f.x ?? 0, y: f.y ?? 0, z: f.z ?? 0 };
}

/** Ground point ({x, y}) for sorting / shadows from a world point. */
export const groundOf = (wp) => ({ x: wp.x, y: wp.y });