// 像素绘制小工具：全部用整数 fillRect / 扫描线实现，避免 Canvas 路径抗锯齿破坏像素边缘。
// 样板与场景美术共用；宿主对每次 draw 做 Canvas 状态隔离（save/restore + 默认值重置）。

/** 整数像素矩形。x/y/w/h 取整，宽高至少 1。 */
export function fillRectPx(ctx, x, y, w, h, color) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.max(1, Math.round(w));
  const rh = Math.max(1, Math.round(h));
  ctx.fillStyle = color;
  ctx.fillRect(rx, ry, rw, rh);
}

/** 像素椭圆（扫描线填充，内部用 fillRect 行）。 */
export function fillEllipsePx(ctx, cx, cy, rx, ry, color) {
  const rxi = Math.max(1, Math.round(rx));
  const ryi = Math.max(1, Math.round(ry));
  const ccx = Math.round(cx);
  const ccy = Math.round(cy);
  ctx.fillStyle = color;
  for (let dy = -ryi; dy <= ryi; dy += 1) {
    const k = 1 - (dy * dy) / (ryi * ryi);
    if (k <= 0) continue;
    const half = Math.round(rxi * Math.sqrt(k));
    ctx.fillRect(ccx - half, ccy + dy, half * 2 + 1, 1);
  }
}

/** 像素多边形（偶奇规则扫描线填充）。points: [{x,y}]。 */
export function fillPolygonPx(ctx, points, color) {
  if (!Array.isArray(points) || points.length < 3) return;
  const ys = points.map((p) => Math.round(p.y));
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  ctx.fillStyle = color;
  for (let y = y0; y <= y1; y += 1) {
    const xs = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const ay = Math.round(a.y);
      const by = Math.round(b.y);
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        const t = (y - ay) / (by - ay);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.round(xs[i]);
      const xb = Math.round(xs[i + 1]);
      if (xb > xa) ctx.fillRect(xa, y, xb - xa, 1);
    }
  }
}

/**
 * 世界地面平面（z=0）上的椭圆：在世界坐标里采样椭圆点，再交给宿主 project 逐个投影。
 * 这样屏幕高度由投影的纵深压缩决定，样板不写死 depthY（不同投影下同一个世界椭圆会变形）。
 */
export function fillProjectedGroundEllipse(ctx, projectGroundFn, center, radiusX, radiusY, color, steps = 28) {
  if (typeof projectGroundFn !== "function") throw new TypeError("fillProjectedGroundEllipse: projectGroundFn 必须是函数");
  const count = Math.max(12, Math.floor(steps));
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    points.push(
      projectGroundFn({
        x: center.x + Math.cos(angle) * radiusX,
        y: center.y + Math.sin(angle) * radiusY,
      }),
    );
  }
  fillPolygonPx(ctx, points, color);
}

/** 1px 折线（Bresenham），用于地面弧线 / 指向线。 */
export function strokePolylinePx(ctx, points, color) {
  if (!Array.isArray(points) || points.length === 0) return;
  ctx.fillStyle = color;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const x0 = Math.round(points[i].x);
    const y0 = Math.round(points[i].y);
    const x1 = Math.round(points[i + 1].x);
    const y1 = Math.round(points[i + 1].y);
    plotLine(ctx, x0, y0, x1, y1);
  }
}

function plotLine(ctx, x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    ctx.fillRect(x, y, 1, 1);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** 1px 像素点集。points: [{x,y}]。 */
export function plotPixelsPx(ctx, points, color) {
  if (!Array.isArray(points) || points.length === 0) return;
  ctx.fillStyle = color;
  for (const point of points) {
    ctx.fillRect(Math.round(point.x), Math.round(point.y), 1, 1);
  }
}

/**
 * 地面圆 / 弧线采样点（返回值是已投影的设计画布坐标）。
 * projectGround: 世界坐标 z=0 的投影函数；center 是世界地面点。
 * 像素绘制时逐点 fillRect。
 */
export function projectedRingPoints(projectGround, center, radius, options = {}) {
  const steps = Math.max(8, Math.floor(options.steps ?? 48));
  const from = options.from ?? 0;
  const to = options.to ?? Math.PI * 2;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = from + ((to - from) * i) / steps;
    points.push(
      projectGround({
        x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius,
      }),
    );
  }
  return points;
}

/** 临时套一层 alpha 绘制（内部 save/restore，与外层隔离）。 */
export function withAlpha(ctx, alpha, fn) {
  ctx.save();
  try {
    ctx.globalAlpha = (ctx.globalAlpha ?? 1) * alpha;
    fn();
  } finally {
    ctx.restore();
  }
}

/** 确定性伪随机 [0,1)：seed + index，用于星火/碎石等纯函数粒子。 */
export function rand01(seed, index) {
  let h = (seed | 0) ^ Math.imul(index + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 确定性整数噪声 [-1,1]：同一 seed/index 永远同值。 */
export function randSigned(seed, index) {
  return rand01(seed, index) * 2 - 1;
}

/** 线性插值。 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}