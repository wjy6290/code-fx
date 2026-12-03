// Reference host contract: clear once, ground-first painter's sort, actor interleaving, relativeOrder around the
// actor, Canvas state isolation, and validation of malformed sample items.
import { drawFrame, orderFrame } from "../lib/host.mjs";
import { createProjection } from "../lib/scene.mjs";
import { createFakeCtx } from "./fake-ctx.mjs";

export const title = "reference host: sorting, actor-relative layers, state isolation";

const project = createProjection();

const makeItem = (id, layer, groundY, events, extra = {}) => ({
  id,
  layer,
  groundPoint: { x: 0, y: groundY },
  draw(ctx) {
    events.push(`item:${id}`);
    // deliberately dirty the canvas state to prove the host isolates every item
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = "#ff0000";
    ctx.globalCompositeOperation = "lighter";
    ctx.fillRect(1, 1, 1, 1);
  },
  ...extra,
});

const makeActor = (id, groundY, events, extra = {}) => ({
  id,
  groundPoint: { x: 0, y: groundY },
  draw() {
    events.push(`actor:${id}`);
  },
  ...extra,
});

export async function run(h) {
  // ---- depth order + actor interleave + relativeOrder --------------------------------------------
  const events = [];
  const items = [
    makeItem("ground-far", "ground", -10, events),
    makeItem("ground-near", "ground", 10, events),
    makeItem("world-mid", "world", 0, events),
    makeItem("world-near", "world", 5, events),
    makeItem("behind-caster", "world", 0, events, { actor: "caster", relativeOrder: -1 }),
    makeItem("in-front-of-caster", "world", 0, events, { actor: "caster", relativeOrder: 1 }),
  ];
  const actors = [makeActor("caster", -5, events), makeActor("target", 10, events)];
  const ctx = createFakeCtx();
  events.length = 0;
  const plan = drawFrame(ctx, { items, project, actors, width: 480, height: 270 });

  h.check(events[0] === "item:ground-far" && events[1] === "item:ground-near", "ground layer is drawn first, sorted by projected ground y (far -> near)");
  const at = events.indexOf("actor:caster");
  h.check(at > 0 && events[at - 1] === "item:behind-caster", "relativeOrder -1 draws before the actor sprite (behind it)");
  h.check(at + 1 < events.length && events[at + 1] === "item:in-front-of-caster", "relativeOrder +1 draws after the actor sprite (in front of it)");
  h.check(events.indexOf("item:world-mid") > at && events.indexOf("item:world-near") < events.indexOf("actor:target"), "free world items are interleaved with actor sprites in one depth order");
  h.check(plan.order.includes("actor:caster") && plan.order.includes("actor:target"), "the plan exposes actor sprite slots (actor:caster / actor:target)");
  h.check(plan.ground === 2 && plan.attached === 2 && plan.actors === 2, `plan counts: ground=${plan.ground} attached=${plan.attached} actors=${plan.actors}`);

  // ---- orderFrame is DOM-free and does not draw --------------------------------------------------
  let drew = false;
  const probe = [{ id: "p", layer: "world", groundPoint: { x: 0, y: 0 }, draw: () => (drew = true) }];
  const order = orderFrame(probe, project, []);
  h.check(!drew && order.order.join() === "p", "orderFrame computes the plan without calling item.draw");

  // ---- Canvas state isolation -------------------------------------------------------------------
  const stateCtx = createFakeCtx();
  stateCtx.globalAlpha = 0.5; // a hostile pre-existing state
  stateCtx.fillStyle = "#123456";
  const seenAlpha = [];
  const isolatedItems = [
    {
      id: "dirty",
      layer: "world",
      groundPoint: { x: 0, y: 0 },
      draw(c) {
        c.globalAlpha = 0.25;
        c.fillStyle = "#ff0000";
        c.globalCompositeOperation = "lighter";
        c.fillRect(0, 0, 1, 1);
      },
    },
    {
      id: "clean",
      layer: "world",
      groundPoint: { x: 0, y: 1 },
      draw(c) {
        seenAlpha.push(c.globalAlpha);
        c.fillRect(0, 1, 1, 1);
      },
    },
  ];
  drawFrame(stateCtx, { items: isolatedItems, project, width: 480, height: 270 });
  h.check(seenAlpha[0] === 1, "a later item starts from a clean globalAlpha (save/restore per item)");
  h.check(stateCtx.globalAlpha === 0.5 && stateCtx.fillStyle === "#123456", "the host restores the caller's Canvas state after the frame");
  h.check(stateCtx.calls.filter((call) => call.op === "clearRect").length === 1, "the host clears the design frame exactly once");
  h.check(stateCtx.calls.filter((call) => call.op === "save").length === stateCtx.calls.filter((call) => call.op === "restore").length, "every save() has a matching restore()");

  // ---- background / overlay ordering ------------------------------------------------------------
  const seq = [];
  drawFrame(createFakeCtx(), {
    items: [makeItem("i", "world", 0, seq)],
    project,
    width: 480,
    height: 270,
    background: () => seq.push("background"),
    overlay: () => seq.push("overlay"),
    actors: [makeActor("a", 1, seq)],
  });
  h.check(seq[0] === "background" && seq.at(-1) === "overlay", "background draws first and overlay last, both isolated");

  // ---- Canvas path isolation: a leftover path must not leak into the next item ------------------
  // save()/restore() does NOT cover the current path in Canvas2D, so the host must beginPath() before every item.
  const pathCtx = createFakeCtx({ width: 32, height: 32 });
  const pathItems = [
    {
      id: "path-a",
      layer: "world",
      groundPoint: { x: 0, y: 0 },
      draw(c) {
        c.beginPath();
        c.rect(2, 2, 8, 8);
        c.fillStyle = "#ffffff";
        c.fill();
      },
    },
    {
      id: "path-b",
      layer: "world",
      groundPoint: { x: 0, y: 1 },
      draw(c) {
        // deliberately no beginPath(): a stale path would be re-filled here
        c.fillStyle = "#ff0000";
        c.fill();
      },
    },
  ];
  drawFrame(pathCtx, { items: pathItems, project, width: 32, height: 32 });
  const pathFills = pathCtx.calls.filter((call) => call.op === "fillRect");
  const areaOf = (color) => pathFills.filter((fill) => fill.color === color).reduce((sum, fill) => sum + Math.max(1, fill.w) * Math.max(1, fill.h), 0);
  const whitePixels = areaOf("#ffffff");
  const redPixels = areaOf("#ff0000");
  h.check(whitePixels === 64, `first item's path fill painted its 8x8 rect (${whitePixels} px)`);
  h.check(redPixels === 0, "a later item.fill() cannot reuse an earlier item's path (host resets it with beginPath)");

  // ---- malformed item validation ----------------------------------------------------------------
  const throws = (fn) => {
    try {
      fn();
      return false;
    } catch {
      return true;
    }
  };
  h.check(throws(() => orderFrame([{ id: "x", layer: "world", draw() {} }], project)), "missing groundPoint is rejected");
  h.check(throws(() => orderFrame([{ id: "x", layer: "sky", groundPoint: { x: 0, y: 0 }, draw() {} }], project)), "invalid layer is rejected");
  h.check(throws(() => orderFrame([{ id: "x", layer: "world", groundPoint: { x: 0, y: 0 }, actor: "caster", draw() {} }], project)), "actor item without relativeOrder is rejected");
  h.check(throws(() => orderFrame([{ id: "x", layer: "world", groundPoint: { x: 0, y: 0 }, actor: "caster", relativeOrder: 2, draw() {} }], project)), "relativeOrder outside {-1, +1} is rejected");

  // ---- real samples: integer-pixel fills and a single clear -------------------------------------
  const { samples } = await import("../index.mjs");
  const { trace, standardScene } = await import("./support.mjs");
  const scene = standardScene();
  let crisp = true;
  for (const sample of samples) {
    for (const t of [0.33, sample.duration * 0.5]) {
      const { fills } = trace(sample, t, { scene });
      for (const fill of fills) if (![fill.x, fill.y, fill.w, fill.h].every((v) => Number.isInteger(v))) crisp = false;
    }
  }
  h.check(crisp, "all three samples paint only whole design pixels through the reference host");
}