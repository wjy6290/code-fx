// Crisp pixel drawing primitives used by every oblique sample.
//
// The host draws at the design resolution (480x270 in the reference preview) and upscales by an integer factor
// with imageSmoothingEnabled = false, so everything here snaps to whole design pixels: coordinates are rounded,
// arcs become staircases, and soft gradients are dithered with a 4x4 Bayer matrix instead of being alpha-blurred.
// World-anchored shapes go through the scene's `project({x, y, z})`; screen-facing primitives (fireball core,
// sparks, crescent ribbons) may be drawn directly at the projected position — the samples only ever call these
// helpers, never raw ctx state, and the host wraps each item.draw in save()/restore().
//
// Canvas state note: helpers set fillStyle / globalAlpha / globalCompositeOperation themselves; the host is still
// responsible for isolating the canvas state around each item (save/restore), as documented in the interface.

import { clamp, mixHex } from "./math.mjs";

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Ordered-dither threshold in [0, 1) for design pixel (x, y). */
export const bayer = (x, y) => (BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;

/** Set the current fill style and alpha (rounded alpha; 0..1). */
export function style(ctx, color, alpha = 1) {
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = color;
  ctx.globalCompositeOperation = "source-over";
}

/** Fill one design pixel. Coordinates are rounded; this is the only pixel-writing primitive. */
export function pixel(ctx, x, y) {
  ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

/** One design pixel with its own style. */
export function px(ctx, x, y, color, alpha = 1) {
  if (alpha <= 0) return;
  style(ctx, color, alpha);
  pixel(ctx, x, y);
}

/** Solid rectangle of design pixels (integer aligned). */
export function rect(ctx, x, y, w, h, color, alpha = 1) {
  if (alpha <= 0 || w <= 0 || h <= 0) return;
  style(ctx, color, alpha);
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Bresenham 1-px line on the design grid. */
export function linePx(ctx, x0, y0, x1, y1, color, alpha = 1) {
  if (alpha <= 0) return;
  let X0 = Math.round(x0);
  let Y0 = Math.round(y0);
  const X1 = Math.round(x1);
  const Y1 = Math.round(y1);
  style(ctx, color, alpha);
  const dx = Math.abs(X1 - X0);
  const dy = -Math.abs(Y1 - Y0);
  const sx = X0 < X1 ? 1 : -1;
  const sy = Y0 < Y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    ctx.fillRect(X0, Y0, 1, 1);
    if (X0 === X1 && Y0 === Y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      X0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      Y0 += sy;
    }
  }
}

/** Filled pixel disc (scanline rows, staircase edge — no antialiasing). */
export function disc(ctx, cx, cy, r, color, alpha = 1) {
  if (alpha <= 0 || r <= 0) return;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const R = Math.max(0, Math.round(r));
  style(ctx, color, alpha);
  if (R === 0) {
    ctx.fillRect(X, Y, 1, 1);
    return;
  }
  for (let dy = -R; dy <= R; dy++) {
    const w = Math.floor(Math.sqrt(R * R - dy * dy));
    ctx.fillRect(X - w, Y + dy, w * 2 + 1, 1);
  }
}

/** One-pixel ring of radius r (staircase circle). */
export function ringPx(ctx, cx, cy, r, color, alpha = 1, thickness = 1) {
  if (alpha <= 0 || r <= 0) return;
  style(ctx, color, alpha);
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const W = Math.max(1, Math.round(thickness));
  const n = Math.max(12, Math.ceil(r * 6.3));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.round(X + Math.cos(a) * r);
    const y = Math.round(Y + Math.sin(a) * r);
    ctx.fillRect(x, y, W, 1);
  }
}

/** Soft-ish pixel glow: a dithered disc with a bright core and a cross glint. */
export function glowPx(ctx, cx, cy, radius, color, alpha = 1) {
  if (alpha <= 0 || radius <= 0) return;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const R = Math.ceil(radius);
  style(ctx, color, 1);
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const d = Math.hypot(dx, dy) / radius;
      if (d > 1) continue;
      const a = alpha * (1 - d) * (1 - d) * 0.85;
      if (a <= 0.02) continue;
      if (a >= 0.97 || bayer(X + dx, Y + dy) < a) ctx.fillRect(X + dx, Y + dy, 1, 1);
    }
  }
}

/** Short bright sparkle: diamond core + horizontal/vertical tips. */
export function sparkle(ctx, x, y, size, core, tip = core, alpha = 1) {
  if (alpha <= 0) return;
  const X = Math.round(x);
  const Y = Math.round(y);
  const S = Math.max(0, Math.round(size));
  style(ctx, tip, alpha);
  if (S >= 1) {
    ctx.fillRect(X - S, Y, 1, 1);
    ctx.fillRect(X + S, Y, 1, 1);
    ctx.fillRect(X, Y - S, 1, 1);
    ctx.fillRect(X, Y + S, 1, 1);
  }
  style(ctx, core, alpha);
  ctx.fillRect(X, Y, 1, 1);
  if (S >= 2) {
    style(ctx, tip, alpha * 0.6);
    ctx.fillRect(X - 1, Y - 1, 1, 1);
    ctx.fillRect(X + 1, Y - 1, 1, 1);
    ctx.fillRect(X - 1, Y + 1, 1, 1);
    ctx.fillRect(X + 1, Y + 1, 1, 1);
  }
}

/** Plus sign of light (adapted from pixelfx holy/_lib `plus`, simpler body). Returns the design-space bbox. */
export function plusSign(ctx, x, y, arm, thickness, ramp, alpha = 1, glint = false) {
  if (alpha <= 0 || arm < 1) return;
  const n = ramp.length;
  const X = Math.round(x);
  const Y = Math.round(y);
  const L = Math.round(arm);
  const w = thickness > 1 ? 1 : 0;
  const inside = (i, j) => (Math.abs(i) <= w && Math.abs(j) <= L) || (Math.abs(j) <= w && Math.abs(i) <= L);
  for (let j = -L - 1; j <= L + 1; j++) {
    for (let i = -L - 1; i <= L + 1; i++) {
      if (!inside(i, j)) {
        if (w && (inside(i - 1, j) || inside(i + 1, j) || inside(i, j - 1) || inside(i, j + 1))) {
          px(ctx, X + i, Y + j, ramp[Math.max(0, n - 6)], alpha * 0.9);
        }
        continue;
      }
      let c;
      if (!w) c = i === 0 && j === 0 ? ramp[n - 1] : Math.abs(i) + Math.abs(j) >= L ? ramp[n - 3] : ramp[n - 2];
      else if (i === 0 && j === 0) c = ramp[n - 1];
      else if (i === 0 || j === 0) c = Math.abs(i) + Math.abs(j) < L ? ramp[n - 2] : ramp[n - 3];
      else c = i < 0 || j < 0 ? ramp[n - 3] : ramp[n - 5];
      if (glint && ((i === 0 && j === -L) || (i === -L && j === 0))) c = ramp[n - 1];
      px(ctx, X + i, Y + j, c, alpha);
    }
  }
}

// ---- world-space helpers ------------------------------------------------------------------------

/** Project a world point ({x, y, z}) through the host projection. */
export const projectWorld = (project, wp) => project({ x: wp.x, y: wp.y, z: wp.z ?? 0 });

/** One world-anchored pixel. */
export function worldPx(ctx, project, wp, color, alpha = 1) {
  if (alpha <= 0) return;
  const p = projectWorld(project, wp);
  px(ctx, p.x, p.y, color, alpha);
}

/** Continuous world-space line (e.g. a vertical beam): samples in world space, strokes screen segments. */
export function worldLine(ctx, project, a, b, color, alpha = 1, step = 0.75) {
  if (alpha <= 0) return;
  const len = Math.hypot(b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0));
  const n = Math.max(1, Math.ceil(len / step));
  let prev = projectWorld(project, a);
  for (let i = 1; i <= n; i++) {
    const q = projectWorld(project, {
      x: a.x + (b.x - a.x) * (i / n),
      y: a.y + (b.y - a.y) * (i / n),
      z: (a.z ?? 0) + ((b.z ?? 0) - (a.z ?? 0)) * (i / n),
    });
    linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha);
    prev = q;
  }
}

/**
 * A ring that lives on (or above) the ground plane, drawn as a projected polyline.
 * center: {x, y} ground centre; opts: { z, radius, thickness, color, alpha, segments, squashY }.
 */
export function groundRing(ctx, project, center, opts = {}) {
  const { radius = 10, z = 0, thickness = 1, color = "#fff", alpha = 1, segments = null } = opts;
  if (alpha <= 0 || radius < 0.5) return;
  const n = segments ?? Math.max(24, Math.ceil(radius * 1.6));
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const q = projectWorld(project, { x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius, z });
    if (prev) {
      if (thickness <= 1) linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha);
      else linePx(ctx, prev.x, prev.y, q.x, q.y, color, alpha);
    }
    prev = q;
  }
  if (thickness > 1) {
    for (let k = 1; k < thickness; k++) {
      const rr = radius - k;
      if (rr < 1) break;
      groundRing(ctx, project, center, { ...opts, radius: rr, thickness: 1 });
    }
  }
}

/**
 * Dithered fill of a ground disc: samples a world-space grid, projects every cell and alpha-tests it with a
 * Bayer pattern, so the result is solid pixel colours (no antialiased edges) at any radius.
 * opts: { step, z, alphaAt(distanceRatio, wx, wy), colorAt(distanceRatio, wx, wy), maxAlpha }
 */
export function groundDisc(ctx, project, center, radius, opts = {}) {
  const { step = 2, z = 0, alphaAt = () => 1, colorAt = () => "#fff", globalAlpha = 1 } = opts;
  if (radius < 0.5) return;
  let iy = 0;
  for (let wy = -radius; wy <= radius; wy += step, iy++) {
    let ix = 0;
    for (let wx = -radius; wx <= radius; wx += step, ix++) {
      const d = Math.hypot(wx, wy);
      if (d > radius) continue;
      const u = d / radius;
      const a = clamp(alphaAt(u, wx, wy) * globalAlpha, 0, 1);
      if (a <= 0.02) continue;
      const q = projectWorld(project, { x: center.x + wx, y: center.y + wy, z });
      const X = Math.round(q.x);
      const Y = Math.round(q.y);
      // Dither on the world-grid cell, not the screen pixel: with step >= 2 a projected column can keep one
      // Bayer column index, which would starve low alphas. Cell indices always spread over the matrix.
      if (a < 0.97 && bayer(ix, iy) >= a) continue;
      style(ctx, colorAt(u, wx, wy), 1);
      ctx.fillRect(X, Y, 1, 1);
    }
  }
}

/** Filled ellipse directly in design space (for screen-facing blasts / rings). */
export function ellipseFill(ctx, cx, cy, rx, ry, color, alpha = 1) {
  if (alpha <= 0 || rx <= 0 || ry <= 0) return;
  const X = Math.round(cx);
  const Y = Math.round(cy);
  style(ctx, color, alpha);
  const R = Math.ceil(ry);
  for (let dy = -R; dy <= R; dy++) {
    const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
    ctx.fillRect(X - w, Y + dy, w * 2 + 1, 1);
  }
}

/** One-pixel ellipse outline in design space. */
export function ellipseRing(ctx, cx, cy, rx, ry, color, alpha = 1) {
  if (alpha <= 0) return;
  style(ctx, color, alpha);
  const X = Math.round(cx);
  const Y = Math.round(cy);
  const n = Math.max(16, Math.ceil(Math.max(rx, ry) * 6.3));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.fillRect(Math.round(X + Math.cos(a) * rx), Math.round(Y + Math.sin(a) * ry), 1, 1);
  }
}

/**
 * Draw a local-space sprite rotated into the design canvas: `pixels` is a list of [lx, ly, color, alpha?] where
 * local +x is the sprite's heading. Used for the fireball core / crescent ribbons / shards (screen-facing).
 */
export function orientedSprite(ctx, ox, oy, angle, pixels, alphaMul = 1) {
  if (alphaMul <= 0) return;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (const [lx, ly, color, a = 1] of pixels) {
    const rx = lx * cos - ly * sin;
    const ry = lx * sin + ly * cos;
    px(ctx, ox + rx, oy + ry, color, a * alphaMul);
  }
}

/** A short thick line in design space (used by the oriented flame body / crescent rim). */
export function beamPx(ctx, x0, y0, x1, y1, width, color, alpha = 1) {
  linePx(ctx, x0, y0, x1, y1, color, alpha);
  const w = Math.max(0, Math.round(width) - 1);
  if (!w) return;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * 0.9;
  const ny = (dx / len) * 0.9;
  for (let k = 1; k <= w; k++) {
    const ox = nx * k;
    const oy = ny * k;
    linePx(ctx, x0 + ox, y0 + oy, x1 + ox, y1 + oy, color, alpha * (1 - k / (w + 1)));
    linePx(ctx, x0 - ox, y0 - oy, x1 - ox, y1 - oy, color, alpha * (1 - k / (w + 1)));
  }
}

/** Blend a ramp colour towards white by `k` (0..1). */
export const whiten = (ramp, index, k) => mixHex(ramp[clamp(index, 0, ramp.length - 1)], "#ffffff", clamp(k));