// Reference scene art for the preview: an oblique tile floor and two tiny pixel actors.
//
// This is *not* part of the sample interface — the scene team's own actors will replace it. It exists so the
// preview can be played without a game, and so the samples' depth sorting / actor-relative layers can be seen:
// the floor is drawn by the host background hook, the actors are handed to the host as depth-sorted sprites.

import { normalizeFacing, rand } from "./math.mjs";
import { ellipseFill, linePx, pixel, rect, style, worldLine, worldPx } from "./pixel.mjs";

/** Oblique floor: a dark plane with world-aligned grid lines and dithered speckles (drawn in design pixels). */
export function drawFloor(ctx, project, { width = 480, height = 270 } = {}) {
  rect(ctx, 0, 0, width, height, "#151220", 1);
  // a subtle checker of large tiles
  for (let gy = -192; gy < 192; gy += 64) {
    for (let gx = -256; gx < 256; gx += 64) {
      if ((((gx + 256) / 64) | 0) % 2 === ((gy + 192) / 64) % 2) continue;
      const a = project({ x: gx, y: gy, z: 0 });
      const b = project({ x: gx + 64, y: gy + 64, z: 0 });
      rect(ctx, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y), "#191527", 0.7);
    }
  }
  // world grid
  for (let gx = -256; gx <= 256; gx += 32) {
    worldLine(ctx, project, { x: gx, y: -200, z: 0 }, { x: gx, y: 200, z: 0 }, gx % 128 === 0 ? "#2d2544" : "#211b31", gx % 128 === 0 ? 0.9 : 0.6);
  }
  for (let gy = -192; gy <= 192; gy += 32) {
    worldLine(ctx, project, { x: -260, y: gy, z: 0 }, { x: 260, y: gy, z: 0 }, gy % 128 === 0 ? "#2d2544" : "#211b31", gy % 128 === 0 ? 0.9 : 0.6);
  }
  // speckle texture
  for (let i = 0; i < 260; i++) {
    const wx = (rand(7, i, 1) - 0.5) * 500;
    const wy = (rand(7, i, 2) - 0.5) * 360;
    worldPx(ctx, project, { x: wx, y: wy, z: 0 }, rand(7, i, 3) > 0.5 ? "#221c33" : "#1b1628", 0.8);
  }
}

const CASTER_PALETTE = {
  cloth: "#3f6fb5",
  clothDark: "#294c7c",
  trim: "#cfe3ff",
  skin: "#f0c9a0",
  hair: "#12101a",
  accent: "#9fd0ff",
};
const TARGET_PALETTE = {
  cloth: "#a8543f",
  clothDark: "#70382c",
  trim: "#e8c08a",
  skin: "#c9a27a",
  hair: "#241a12",
  accent: "#ffcf6b",
};

/**
 * One tiny pixel actor standing on a world ground point. Body pixels are screen-facing (vertical body), the feet
 * shadow and facing arrow lie on the ground plane and are projected through `project`.
 */
export function drawActorPawn(ctx, project, actor, time, { variant = "caster", facing } = {}) {
  const feet = actor.anchor("feet", time);
  const p = project(feet);
  const f = normalizeFacing(facing ?? actor.facingNow(time));
  const pal = variant === "target" ? TARGET_PALETTE : CASTER_PALETTE;
  // ground shadow
  ellipseFill(ctx, p.x, p.y, variant === "target" ? 5.5 : 4.5, 2.2, "#07060b", 0.55);
  // facing arrow on the floor
  const tip = project({ x: feet.x + f.x * 13, y: feet.y + f.y * 13, z: 0 });
  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    style(ctx, pal.accent, 0.25 + 0.12 * i);
    pixel(ctx, p.x + ((tip.x - p.x) * i) / steps, p.y + ((tip.y - p.y) * i) / steps);
  }
  const dx = tip.x - p.x;
  const dy = tip.y - p.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  style(ctx, pal.accent, 0.55);
  pixel(ctx, tip.x, tip.y);
  pixel(ctx, tip.x - dx / d + nx * 0.8, tip.y - dy / d + ny * 0.8);
  pixel(ctx, tip.x - dx / d - nx * 0.8, tip.y - dy / d - ny * 0.8);

  const bob = Math.round(Math.sin(time * 2.6 + (variant === "target" ? 1.7 : 0)) * 0.5);
  const baseY = Math.round(p.y) - 1 + bob;
  const X = Math.round(p.x);
  // legs
  rect(ctx, X - 3, baseY - 6, 2, 6, pal.clothDark, 1);
  rect(ctx, X + 1, baseY - 6, 2, 6, pal.clothDark, 1);
  rect(ctx, X - 3, baseY - 1, 2, 1, pal.hair, 1);
  rect(ctx, X + 1, baseY - 1, 2, 1, pal.hair, 1);
  // torso
  rect(ctx, X - 4, baseY - 15, 8, 9, pal.cloth, 1);
  rect(ctx, X - 4, baseY - 15, 8, 1, pal.trim, 1);
  rect(ctx, X - 4, baseY - 7, 8, 1, pal.clothDark, 1);
  // arm hint on the facing side
  if (f.x >= 0) rect(ctx, X + 3, baseY - 13, 2, 4, pal.clothDark, 1);
  else rect(ctx, X - 5, baseY - 13, 2, 4, pal.clothDark, 1);
  // head + hair + eye towards the facing
  rect(ctx, X - 2, baseY - 21, 5, 5, pal.skin, 1);
  rect(ctx, X - 2, baseY - 21, 5, 1, pal.hair, 1);
  rect(ctx, X - 2, baseY - 20, 1, 2, pal.hair, 1);
  const eyeRight = f.x >= 0;
  pixel(ctx, eyeRight ? X + 1 : X - 1, baseY - 18, pal.hair);
  if (variant === "target") {
    // a straw training dummy: crossed straps on the chest
    style(ctx, pal.trim, 0.9);
    pixel(ctx, X - 2, baseY - 13);
    pixel(ctx, X + 1, baseY - 12);
    pixel(ctx, X - 1, baseY - 11);
    pixel(ctx, X + 2, baseY - 10);
  } else {
    // a little blade held on the facing side
    style(ctx, pal.trim, 1);
    rect(ctx, eyeRight ? X + 5 : X - 6, baseY - 14, 1, 5, pal.trim, 1);
    pixel(ctx, eyeRight ? X + 5 : X - 6, baseY - 15, "#ffffff");
  }
}

/** Build the host's actor entries (depth-sorted against the sample items). */
export function actorEntries(scene, time, { facing } = {}) {
  const entries = [];
  for (const id of ["caster", "target"]) {
    const actor = scene.actor(id);
    if (!actor) continue;
    const pos = actor.posAt(time);
    entries.push({
      id,
      groundPoint: { x: pos.x, y: pos.y },
      draw(ctx, project) {
        drawActorPawn(ctx, project, actor, time, { variant: id, facing: id === "caster" ? facing : actor.facingNow(time) });
      },
    });
  }
  return entries;
}

/** Debug overlay: feet / hand / hit anchors + the caster facing (drawn after the frame, isolated by the host). */
export function drawAnchorOverlay(ctx, project, scene, time) {
  const mark = (wp, color) => {
    const p = project(wp);
    const X = Math.round(p.x);
    const Y = Math.round(p.y);
    style(ctx, color, 0.9);
    ctx.fillRect(X - 2, Y, 5, 1);
    ctx.fillRect(X, Y - 2, 1, 5);
    ctx.fillRect(X - 1, Y - 1, 3, 3);
  };
  const label = (wp, color) => {
    const p = project(wp);
    ellipseFill(ctx, p.x, p.y - 1, 3, 1.5, color, 0.55);
  };
  const casterFeet = scene.resolveAnchor("caster", "feet", time);
  const hand = scene.resolveAnchor("caster", "hand", time);
  const hit = scene.resolveAnchor("target", "hit", time);
  const targetFeet = scene.resolveAnchor("target", "feet", time);
  label(casterFeet, "#59c7ff");
  label(targetFeet, "#ffb35c");
  mark(hand, "#7fe0ff");
  mark(hit, "#ff7d5c");
  const f = scene.facingAt(0);
  const tip = project({ x: casterFeet.x + f.x * 28, y: casterFeet.y + f.y * 28, z: 0 });
  linePx(ctx, project(casterFeet).x, project(casterFeet).y, tip.x, tip.y, "#59c7ff", 0.5);
}