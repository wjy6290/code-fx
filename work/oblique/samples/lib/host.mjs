// Reference host for the oblique samples: clear -> sort -> draw with Canvas state isolation.
//
// The samples only describe *what* to draw (items with a layer, a ground sort anchor and a draw(ctx, project)
// callback). This file is the minimal host contract the preview and the tests verify against:
//
//   1. clear the design-resolution frame exactly once, before any item draws;
//   2. `ground` items are painted first, sorted back-to-front by the projected y of their groundPoint;
//   3. `world` items are painted sorted by the projected y of their groundPoint, with the scene's actor sprites
//      interleaved in the same depth order;
//   4. items that carry `actor` + `relativeOrder` are pinned to that actor's depth slot:
//        relativeOrder = -1  -> drawn BEFORE the actor (behind it / the actor occludes the item)
//        relativeOrder = +1  -> drawn AFTER  the actor (in front of it / the item occludes the actor)
//      This is the same convention as a CSS z-index offset relative to the character and is called out in
//      README.md so a production scene can mirror it;
//   5. every item.draw (and the actor/background/overlay callbacks) runs inside ctx.save()/restore(), so a sample
//      cannot leak fillStyle/globalAlpha/composite state into another item.
//
// `orderFrame` / `drawFrame` are DOM-free (they only talk to a 2D context), so the Node test suite exercises the
// exact sorting and state-isolation logic used by the browser preview.

/**
 * @typedef {object} ObliqueItem
 * @property {string} [id]
 * @property {"ground"|"world"} layer
 * @property {{x:number,y:number}} groundPoint ground sort anchor
 * @property {"caster"|"target"|string} [actor] attach this item to an actor's depth slot
 * @property {-1|1} [relativeOrder] -1 = before the actor (behind), +1 = after the actor (in front)
 * @property {(ctx: CanvasRenderingContext2D, project: Function) => void} draw
 */

const depthOf = (target, project) => {
  const gp = target.groundPoint ?? { x: 0, y: 0, z: 0 };
  const p = project(gp);
  return Number.isFinite(p.y) ? p.y : 0;
};

const validate = (item) => {
  if (!item || typeof item.draw !== "function") throw new Error("orderFrame: item.draw must be a function");
  if (item.layer === "screen") {
    // batch-1 屏幕层：按数组顺序在所有 world/actor 之后绘制，不需要地面锚点。
    if (item.groundPoint !== undefined) throw new Error(`orderFrame: screen item "${item.id ?? "?"}" must not carry a groundPoint`);
    if (item.actor !== undefined) throw new Error(`orderFrame: screen item "${item.id ?? "?"}" must not be actor-attached`);
    return;
  }
  if (item.layer !== "ground" && item.layer !== "world") {
    throw new Error(`orderFrame: item "${item.id ?? "?"}" layer must be "ground", "world" or "screen" (got ${item.layer})`);
  }
  // 贴身项（actor）与角色顶替项（replaceActor）可以省略 groundPoint：前者回退到角色脚点，后者回退到所属角色
  // 的脚点（见 buildPlan）。
  const needsAnchor = item.actor === undefined && item.replaceActor === undefined;
  if (needsAnchor && (!item.groundPoint || !Number.isFinite(item.groundPoint.x) || !Number.isFinite(item.groundPoint.y))) {
    throw new Error(`orderFrame: item "${item.id ?? "?"}" is missing a finite groundPoint {x, y}`);
  }
};

/**
 * Build the per-frame draw plan. Steps are concrete draw callbacks in painting order; `order` is the same plan as
 * readable ids for tests/telemetry (actor sprites appear as "actor:caster" / "actor:target").
 */
function buildPlan(items, project, actors) {
  if (typeof project !== "function") throw new Error("orderFrame: project must be a function");
  const ground = [];
  const world = [];
  const screen = [];
  const attached = new Map();
  const actorById = new Map((actors ?? []).map((actor) => [String(actor.id), actor]));
  const replacedActors = new Set();
  for (const item of items) {
    validate(item);
    if (item.layer === "screen") {
      screen.push(item);
      continue;
    }
    if (item.layer === "ground") {
      ground.push(item);
      continue;
    }
    if (item.replaceActor !== undefined) {
      // 角色瓦解：宿主跳过该角色精灵，由这一项在世界层该角色的深度槽绘制。
      replacedActors.add(String(item.replaceActor));
      if (!item.groundPoint) {
        const owner = actorById.get(String(item.replaceActor));
        if (!owner || !owner.groundPoint) throw new Error(`orderFrame: replaceActor item "${item.id ?? "?"}" needs the actor groundPoint`);
        item = { ...item, groundPoint: { ...owner.groundPoint } };
      }
    }
    if (item.actor !== undefined) {
      if (item.relativeOrder !== -1 && item.relativeOrder !== 1) {
        throw new Error(`orderFrame: item "${item.id ?? "?"}" relativeOrder must be -1 or +1 (got ${item.relativeOrder})`);
      }
      const key = String(item.actor);
      if (!attached.has(key)) attached.set(key, { before: [], after: [] });
      attached.get(key)[item.relativeOrder === -1 ? "before" : "after"].push(item);
      continue;
    }
    world.push(item);
  }

  // Stable depth sort (Array#sort is stable): equal depth keeps authoring order.
  ground.sort((a, b) => depthOf(a, project) - depthOf(b, project));
  const entries = [
    ...world.map((item) => ({ kind: "item", item })),
    ...actors.map((actor) => ({ kind: "actor", actor })),
  ];
  entries.sort((a, b) => depthOf(a.kind === "item" ? a.item : a.actor, project) - depthOf(b.kind === "item" ? b.item : b.actor, project));

  const steps = [];
  const order = [];
  let attachedCount = 0;
  const pushItem = (item, id = item.id ?? "item") => {
    steps.push({ kind: "item", item });
    order.push(id);
  };
  for (const item of ground) pushItem(item, item.id ?? "ground");
  const usedActors = new Set();
  for (const entry of entries) {
    if (entry.kind === "item") {
      pushItem(entry.item);
      continue;
    }
    const key = String(entry.actor.id);
    usedActors.add(key);
    if (replacedActors.has(key)) continue; // 角色被 replaceActor 项顶替：不画原精灵
    const slot = attached.get(key);
    if (slot) for (const item of slot.before) (attachedCount++, pushItem(item, item.id ?? `before:${key}`));
    steps.push({ kind: "actor", actor: entry.actor });
    order.push(`actor:${key}`);
    if (slot) for (const item of slot.after) (attachedCount++, pushItem(item, item.id ?? `after:${key}`));
  }
  // Attached items whose actor sprite was not supplied still draw (at the end) rather than vanish.
  for (const [key, slot] of attached) {
    if (usedActors.has(key)) continue;
    for (const item of slot.before) (attachedCount++, pushItem(item, item.id ?? `before:${key}`));
    for (const item of slot.after) (attachedCount++, pushItem(item, item.id ?? `after:${key}`));
  }
  // screen 层：屏幕坐标内容，最后按数组顺序绘制。
  for (const item of screen) pushItem(item, item.id ?? "screen");
  return {
    steps,
    order,
    ground: ground.length,
    world: world.length,
    attached: attachedCount,
    actors: actors.length - replacedActors.size,
    screen: screen.length,
  };
}

/** Compute the draw order without touching a canvas (used by tests/telemetry). */
export function orderFrame(items = [], project, actors = []) {
  const plan = buildPlan(items, project, actors);
  return { order: plan.order, ground: plan.ground, world: plan.world, attached: plan.attached, actors: plan.actors, screen: plan.screen };
}

const isolate = (ctx, fn) => {
  if (ctx && typeof ctx.save === "function") ctx.save();
  try {
    if (ctx) {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      // Canvas paths are NOT part of the save()/restore() state stack: a leftover path from one item would be
      // reused by a later ctx.fill() (even inside its own save/restore). Start every isolated draw with an empty
      // path so items cannot inherit each other's geometry.
      if (typeof ctx.beginPath === "function") ctx.beginPath();
    }
    fn();
  } finally {
    if (ctx && typeof ctx.restore === "function") ctx.restore();
  }
};

/**
 * Clear + order + draw one frame into a design-resolution 2D context.
 *
 * @param {CanvasRenderingContext2D} ctx design-resolution context (the host upscales afterwards)
 * @param {object} frame
 * @param {ObliqueItem[]} [frame.items]
 * @param {Function} frame.project scene projection ({x,y,z}) -> {x,y}
 * @param {Array<{id:string, groundPoint:{x:number,y:number}, draw:Function}>} [frame.actors] scene actor sprites
 * @param {boolean} [frame.clear=true] clear before drawing (the host owns the clear)
 * @param {number} [frame.width] design width for the clear
 * @param {number} [frame.height] design height for the clear
 * @param {Function} [frame.background] (ctx, project) drawn first, isolated
 * @param {Function} [frame.overlay] (ctx, project) drawn last, isolated (debug markers)
 * @returns {{order: string[], ground: number, world: number, attached: number, actors: number}}
 */
export function drawFrame(ctx, frame) {
  const { items = [], project, actors = [], clear = true, width = 0, height = 0, background = null, overlay = null } = frame ?? {};
  if (clear && typeof ctx.clearRect === "function" && width > 0 && height > 0) ctx.clearRect(0, 0, width, height);
  if (background) isolate(ctx, () => background(ctx, project));
  const plan = buildPlan(items, project, actors);
  for (const step of plan.steps) {
    if (step.kind === "actor") {
      const actor = step.actor;
      if (actor && typeof actor.draw === "function") isolate(ctx, () => actor.draw(ctx, project));
    } else {
      const item = step.item;
      isolate(ctx, () => item.draw(ctx, project));
    }
  }
  if (overlay) isolate(ctx, () => overlay(ctx, project));
  return { order: plan.order, ground: plan.ground, world: plan.world, attached: plan.attached, actors: plan.actors, screen: plan.screen };
}

/**
 * Browser canvas host: owns a design-resolution offscreen canvas, draws one frame, then integer-nearest-neighbour
 * upscales it to the visible canvas. `canvas.width/height` are set to design * scale, so pixel edges stay crisp.
 * Requires a DOM (`document.createElement("canvas")`); the Node tests use drawFrame with a recording context.
 */
export function createCanvasHost({ canvas, scale = 2, width = 480, height = 270, project, background = null, overlay = null } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("createCanvasHost: canvas must be a <canvas>");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("createCanvasHost: 2d context unavailable");
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    throw new Error("createCanvasHost: requires a DOM (use drawFrame for headless tests)");
  }
  const s = Math.max(1, Math.round(scale));
  const W = Math.round(width);
  const H = Math.round(height);
  canvas.width = W * s;
  canvas.height = H * s;
  const off = document.createElement("canvas");
  off.width = W;
  off.height = H;
  const offCtx = off.getContext("2d");
  let disposed = false;
  return {
    canvas,
    design: off,
    designCtx: offCtx,
    scale: s,
    width: W,
    height: H,
    project,
    /** Design-resolution RGBA snapshot (browser canvas only): used by the preview self-checks. */
    snapshot() {
      return offCtx.getImageData(0, 0, W, H);
    },
    render(frame = {}) {
      if (disposed) return null;
      const plan = drawFrame(offCtx, {
        ...frame,
        project: frame.project ?? project,
        clear: frame.clear ?? true,
        width: W,
        height: H,
        background: frame.background ?? background,
        overlay: frame.overlay ?? overlay,
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(off, 0, 0, W, H, 0, 0, canvas.width, canvas.height);
      return plan;
    },
    dispose() {
      disposed = true;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}

/** Design-resolution shadow ellipse under a world ground point (used by preview actors/effects). */
export function groundShadow(ctx, project, groundPoint, rx, ry, color = "#000000", alpha = 0.32) {
  const p = project({ x: groundPoint.x, y: groundPoint.y, z: 0 });
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  const R = Math.ceil(ry);
  for (let dy = -R; dy <= R; dy++) {
    const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
    ctx.fillRect(Math.round(p.x - w), Math.round(p.y + dy), Math.max(0, w * 2 + 1), 1);
  }
}