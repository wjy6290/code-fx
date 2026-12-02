// gallery/fixtures/style/canvas2d.catalog.mjs
// ---------------------------------------------------------------------------
// 契约夹具 · Canvas2D 卡通风格（CONTRACT.md §1）。
// 真实 Canvas2D 风格会话交付 `style/canvas2d/catalog.js` 后，gallery/build.mjs 会优先使用真实
// catalog.js；本文件只在真实 catalog 缺失时作为构建/预览输入，字段与真实条目完全一致。
//
// 本实现是自包含的（不 import 任何仓库内模块，保证 Node 可直接 import 做契约校验，也避免
// 跨目录 .js 在「无根 package.json」仓库里的 ESM/CJS 解析歧义）。画法参考
// style/canvas2d/renderer.js 的确定性工具思路（自研/MIT），但代码为本夹具独立实现。
//
// 条目：
//   canvas2d:lightning-strike  → referenceEffectId "pixelfx:lightning/lightning-strike"（3.0s）
//   canvas2d:fireball-throw    → referenceEffectId "pixelfx:moves/fireball-throw"（2.5s）
// 关键时点与上游对齐：雷击首闪 0.76s、复闪 1.04/1.26s；火球蓄力 0.08s、发射 0.95s、命中 1.41s。
// 一次性（loop=false），t>=duration 时清空画布、不再绘制；相同 seed + t 输出稳定；支持 palette 换色。
// ---------------------------------------------------------------------------

/** 构建期标注：这些条目是契约夹具，不是最终风格资产。 */
export const fixture = true;

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, t0, t1) => clamp((t - t0) / (t1 - t0));
const smooth = (e0, e1, x) => {
  const t = seg(x, e0, e1);
  return t * t * (3 - 2 * t);
};
const easeInCubic = (t) => clamp(t) ** 3;
const easeOutCubic = (t) => 1 - (1 - clamp(t)) ** 3;

// ---------- 确定性随机（同 seed 同序列；绘制期只读预生成表，不用随机） ----------
function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rndRange = (rnd, a, b) => a + (b - a) * rnd();

// ---------- 颜色 / 调色板 ----------
const RGB_CACHE = new Map();
function hexRgb(input) {
  const s = String(input).trim();
  const key = s.toLowerCase();
  const hit = RGB_CACHE.get(key);
  if (hit) return hit;
  const body = key.replace("#", "");
  let out;
  if (/^[0-9a-f]{3}$/.test(body)) {
    out = [parseInt(body[0] + body[0], 16), parseInt(body[1] + body[1], 16), parseInt(body[2] + body[2], 16)];
  } else if (/^[0-9a-f]{6}$/.test(body)) {
    out = [parseInt(body.slice(0, 2), 16), parseInt(body.slice(2, 4), 16), parseInt(body.slice(4, 6), 16)];
  } else {
    return null;
  }
  RGB_CACHE.set(key, out);
  return out;
}
function rgba(input, alpha = 1) {
  const c = hexRgb(input) || [255, 255, 255];
  const a = clamp(alpha);
  if (a >= 1) return `rgb(${c[0]},${c[1]},${c[2]})`;
  return `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
}
/** 沿 hex ramp 取色（ramp 长度任意 ≥2）。 */
function rampColor(ramp, u) {
  const n = ramp.length;
  if (n === 0) return "#ffffff";
  if (n === 1) return ramp[0];
  const x = clamp(u) * (n - 1);
  const i = Math.min(n - 2, Math.floor(x));
  const k = x - i;
  const a = hexRgb(ramp[i]) || [255, 255, 255];
  const b = hexRgb(ramp[i + 1]) || [255, 255, 255];
  const c = (j) => Math.round(a[j] + (b[j] - a[j]) * k).toString(16).padStart(2, "0");
  return `#${c(0)}${c(1)}${c(2)}`;
}
function normalizePalette(palette, fallback) {
  if (!Array.isArray(palette)) return fallback.slice();
  const clean = palette.filter((c) => typeof c === "string" && hexRgb(c));
  return clean.length >= 2 ? clean.slice(0, 8) : fallback.slice();
}

const DEFAULT_LIGHTNING_PALETTE = ["#0b1430", "#16306a", "#1f5aa8", "#2f8fd8", "#5ac0f0", "#9fe2ff", "#dff6ff", "#ffffff"];
const DEFAULT_FIRE_PALETTE = ["#2a0d08", "#5a180c", "#a52a0e", "#e8541a", "#ff8a24", "#ffc44a", "#fff0b0", "#ffffff"];

// ---------- Canvas2D 基础图元（自研简化版：渐变贴图光晕 + 路径描边 + 填充） ----------
const GLOW_CACHE = new Map();
/**
 * 径向渐变光晕贴图（64×64，按颜色缓存）。颜色量化到 5bit/通道：卡通段色本来就少，
 * 量化后每套 palette 只产生有限几种贴图，避免「逐粒子连续取色」把缓存冲爆后每帧重建贴图。
 * 新建贴图后立刻 getImageData flush，避免离屏画布在同任务首次 drawImage 时出现光栅差异。
 */
function glowSprite(color) {
  const rgb = hexRgb(color) || [255, 255, 255];
  const qr = rgb[0] & 0xf8;
  const qg = rgb[1] & 0xf8;
  const qb = rgb[2] & 0xf8;
  const key = (qr << 16) | (qg << 8) | qb;
  let c = GLOW_CACHE.get(key);
  if (c) return c;
  if (GLOW_CACHE.size >= 256) GLOW_CACHE.delete(GLOW_CACHE.keys().next().value);
  c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const m = 32;
  const stop = (a) => `rgba(${qr},${qg},${qb},${a})`;
  const rg = g.createRadialGradient(m, m, 0, m, m, m);
  rg.addColorStop(0, stop(1));
  rg.addColorStop(0.22, stop(0.86));
  rg.addColorStop(0.55, stop(0.24));
  rg.addColorStop(1, stop(0));
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  try {
    g.getImageData(0, 0, 1, 1);
  } catch {
    /* 某些环境不允许读回，忽略 */
  }
  GLOW_CACHE.set(key, c);
  return c;
}
function clearCanvas(ctx, w, h) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);
}
function drawGlow(ctx, x, y, radius, color, alpha, blend = "lighter") {
  if (!(alpha > 0.004) || !(radius > 0.4)) return;
  ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = clamp(alpha);
  const d = radius * 2;
  ctx.drawImage(glowSprite(color), x - radius, y - radius, d, d);
}
function strokePath(ctx, points, o) {
  const alpha = o.alpha == null ? 1 : o.alpha;
  if (!(alpha > 0.003) || points.length < 2) return;
  ctx.globalCompositeOperation = o.blend || "lighter";
  ctx.globalAlpha = clamp(alpha);
  ctx.strokeStyle = o.color;
  ctx.lineWidth = Math.max(0.1, o.width || 1);
  ctx.lineCap = o.cap || "round";
  ctx.lineJoin = "round";
  if (o.blur) {
    ctx.shadowColor = rgba(o.color, 0.85);
    ctx.shadowBlur = o.blur;
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.stroke();
  ctx.shadowBlur = 0;
}
/** 多层加色描边 = 卡通发光通道。不用 shadowBlur（Skia 对长路径的模糊是慢路径），改用宽→窄叠色 + 沿路光晕贴图。 */
function glowStroke(ctx, points, o) {
  if (!(o.alpha > 0.003)) return;
  const w = o.width || 6;
  strokePath(ctx, points, { width: w * 3.4, color: o.color, alpha: o.alpha * 0.1 });
  strokePath(ctx, points, { width: w * 1.9, color: o.color, alpha: o.alpha * 0.26 });
  strokePath(ctx, points, { width: w * 1.05, color: o.color, alpha: o.alpha * 0.7 });
  if (o.core) strokePath(ctx, points, { width: w * 0.36, color: o.core, alpha: o.alpha });
  // 沿路补光晕，模拟 bloom（比 shadowBlur 便宜一个量级）
  const step = Math.max(1, Math.floor(points.length / 7));
  for (let i = 0; i < points.length; i += step) {
    drawGlow(ctx, points[i][0], points[i][1], w * 3.4, o.color, o.alpha * 0.2);
  }
}
function fillCircle(ctx, x, y, r, color, alpha, blend = "source-over") {
  if (!(alpha > 0.003) || !(r > 0.2)) return;
  ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = clamp(alpha);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}
function fillEllipse(ctx, x, y, rx, ry, color, alpha, blend = "source-over", rot = 0) {
  if (!(alpha > 0.003) || !(rx > 0.2) || !(ry > 0.2)) return;
  ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = clamp(alpha);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fill();
}
function fillPolygon(ctx, pts, color, alpha, blend = "source-over") {
  if (!(alpha > 0.003) || pts.length < 3) return;
  ctx.globalCompositeOperation = blend;
  ctx.globalAlpha = clamp(alpha);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}

// ===========================================================================
// 条目 1：canvas2d:lightning-strike（卡通雷击，3.0s）
// ===========================================================================
const LIGHTNING = {
  width: 960,
  height: 540,
  duration: 3,
  firstStrike: 0.76,
  reflicks: [1.04, 1.26],
};
const LIGHTNING_ORIGIN = [480, 458]; // 地面落点/扩散中心
const LIGHTNING_FLICKER = [1, 0.72, 0.3, 0.95, 0.5, 0.8, 0.22];
function flickLevel(a) {
  if (!(a >= 0)) return 0;
  const i = Math.floor(a * 30 + 1e-4);
  return i >= 0 && i < LIGHTNING_FLICKER.length ? LIGHTNING_FLICKER[i] : 0;
}
function strikeStrength(t) {
  let s = 0;
  const at = [[LIGHTNING.firstStrike, 1], [LIGHTNING.reflicks[0], 0.82], [LIGHTNING.reflicks[1], 0.58]];
  for (const [time, gain] of at) {
    const a = t - time;
    if (a < 0 || a > 0.5) continue;
    s = Math.max(s, gain * flickLevel(a) * (1 - smooth(0.2, 0.5, a)));
  }
  return s;
}
function lineJitter(rnd, x0, y0, x1, y1, steps, amp, converge) {
  const pts = [[x0, y0]];
  let off = 0;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    off = off * 0.55 + (rnd() * 2 - 1) * amp * (1 - k * (converge ? 1 : 0.3));
    const x = lerp(x0, x1, k) + off;
    const y = lerp(y0, y1, k);
    pts.push([x, y]);
  }
  // 末端收敛到落点，避免最后一跳
  const end = pts[pts.length - 1];
  const dx = x1 - end[0];
  for (let i = 1; i < pts.length; i++) pts[i][0] += (dx * i) / (pts.length - 1);
  return pts;
}
function buildLightning(rnd, origin) {
  const [ox, oy] = origin;
  const topY = -30;
  const main = lineJitter(rnd, ox, topY, ox, oy, 24, 62, true);
  const branches = [];
  for (let b = 0; b < 4; b++) {
    const start = 4 + Math.floor(rnd() * 13);
    const from = main[start];
    const dir = rnd() < 0.5 ? -1 : 1;
    const len = rndRange(rnd, 90, 210);
    const end = [from[0] + dir * len, from[1] + rndRange(rnd, 70, 170)];
    branches.push(lineJitter(rnd, from[0], from[1], end[0], end[1], 9, 26, false));
  }
  // 复闪用的第二条通道（比主通道晚出现，形态略有差异）
  const secondary = lineJitter(rnd, ox + rndRange(rnd, -40, 40), topY, ox, oy, 18, 44, true);
  // 地面电弧 / 裂纹
  const groundArcs = [];
  for (let i = 0; i < 7; i++) {
    const a = rnd() * TAU;
    const len = rndRange(rnd, 110, 260);
    const end = [ox + Math.cos(a) * len, oy + Math.sin(a) * len * 0.14];
    groundArcs.push(lineJitter(rnd, ox, oy, end[0], end[1], 8, 16, false));
  }
  // 蓄能汇聚的尘埃
  const motes = [];
  for (let i = 0; i < 44; i++) {
    const a = rnd() * TAU;
    const r = rndRange(rnd, 160, 430);
    motes.push({ a, r, spin: rndRange(rnd, 0.7, 2.1) * (rnd() < 0.5 ? -1 : 1), ph: rnd(), size: rndRange(rnd, 1.2, 3.6) });
  }
  // 命中火星
  const sparks = [];
  for (let i = 0; i < 96; i++) {
    const a = -Math.PI / 2 + rndRange(rnd, -2.1, 2.1);
    const speed = rndRange(rnd, 120, 620);
    sparks.push({
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      g: rndRange(rnd, 620, 1100),
      life: rndRange(rnd, 0.32, 1.0),
      delay: rndRange(rnd, 0, 0.16),
      size: rndRange(rnd, 1.1, 4.4),
      reflick: rnd() < 0.3,
      tint: rnd(),
    });
  }
  // 焦痕烟雾
  const smoke = [];
  for (let i = 0; i < 22; i++) {
    smoke.push({
      x: ox + rndRange(rnd, -70, 70),
      drift: rndRange(rnd, -26, 26),
      rise: rndRange(rnd, 60, 150),
      r0: rndRange(rnd, 16, 42),
      grow: rndRange(rnd, 30, 80),
      life: rndRange(rnd, 1.0, 1.9),
      delay: rndRange(rnd, 0, 0.3),
      shade: rndRange(rnd, 0.25, 0.6),
    });
  }
  return { main, secondary, branches, groundArcs, motes, sparks, smoke, origin: [ox, oy] };
}
function drawLightningCharge(ctx, t, geo, colors) {
  const [ox, oy] = geo.origin;
  const c = clamp(t / LIGHTNING.firstStrike);
  const intro = smooth(0, 0.22, t);
  // 云层蓄能辉光
  drawGlow(ctx, ox, 46, 250 * (0.5 + 0.5 * c), colors[2], 0.16 * c * intro);
  drawGlow(ctx, ox, 120, 150, colors[3], 0.1 * c * intro);
  // 地面法印（卡通：虚线环 + 内环 + 十字刻度）
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(1, 0.24);
  const R = lerp(64, 112, c);
  const spin = t * 1.1;
  ctx.globalCompositeOperation = "lighter";
  const dashAlpha = 0.25 + 0.65 * c;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU + spin;
    ctx.globalAlpha = clamp(dashAlpha * (0.45 + 0.55 * Math.sin(a * 3 + t * 6) ** 2));
    ctx.strokeStyle = i % 3 === 0 ? colors[5] : colors[3];
    ctx.lineWidth = i % 3 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, R, a, a + 0.17);
    ctx.stroke();
  }
  ctx.globalAlpha = clamp(0.3 + 0.5 * c);
  ctx.strokeStyle = colors[4];
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.58, spin * 1.6, spin * 1.6 + TAU);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + spin * 0.7;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * R * 0.72, Math.sin(a) * R * 0.72);
    ctx.lineTo(Math.cos(a) * R * 1.16, Math.sin(a) * R * 1.16);
    ctx.stroke();
  }
  ctx.restore();
  // 汇聚光尘：从外圈旋入落点
  ctx.globalCompositeOperation = "lighter";
  for (const m of geo.motes) {
    const u = clamp((t - 0.04) / LIGHTNING.firstStrike);
    const k = easeInCubic(clamp(u * (0.55 + 0.45 * m.ph)));
    const a = m.a + u * m.spin * 2.2;
    const r = m.r * (1 - k);
    const x = ox + Math.cos(a) * r;
    const y = oy + Math.sin(a) * r * 0.72;
    drawGlow(ctx, x, y, m.size * (2.2 - k), colors[4 + (m.ph > 0.5 ? 1 : 0)], (0.22 + 0.7 * u) * (0.5 + 0.5 * Math.sin(m.ph * 40 + t * 9)));
  }
}
function drawLightningBolt(ctx, t, geo, colors) {
  const s = strikeStrength(t);
  if (!(s > 0.003)) return;
  const energy = clamp(s * 1.15);
  // 主通道：外发光 → 中色 → 白热芯
  glowStroke(ctx, geo.main, { width: 11, color: colors[4], alpha: 0.95 * energy, core: colors[7], blur: 34 });
  // 副通道在复闪时更明显
  const sec = clamp((t - LIGHTNING.reflicks[0]) / 0.12);
  if (sec > 0) glowStroke(ctx, geo.secondary, { width: 6.5, color: colors[5], alpha: 0.7 * energy * sec, blur: 22 });
  for (let i = 0; i < geo.branches.length; i++) {
    glowStroke(ctx, geo.branches[i], { width: 3.4, color: colors[5], alpha: 0.62 * energy * (i % 2 ? 0.7 : 1), blur: 16 });
  }
  // 落点强光 + 地面电弧
  const [ox, oy] = geo.origin;
  drawGlow(ctx, ox, oy, 230 * (0.55 + 0.45 * energy), colors[6], 0.85 * energy);
  drawGlow(ctx, ox, oy, 90, colors[7], 0.7 * energy);
  const arcK = clamp((t - LIGHTNING.firstStrike) / 0.2);
  if (arcK > 0) {
    for (let i = 0; i < geo.groundArcs.length; i++) {
      glowStroke(ctx, geo.groundArcs[i], {
        width: 2.6,
        color: colors[i % 2 ? 5 : 4],
        alpha: 0.65 * energy * arcK * (0.7 + 0.3 * Math.sin(t * 37 + i)),
        blur: 10,
      });
    }
  }
}
function drawLightningImpact(ctx, t, geo, colors) {
  const [ox, oy] = geo.origin;
  const times = [LIGHTNING.firstStrike, LIGHTNING.reflicks[0], LIGHTNING.reflicks[1]];
  for (let i = 0; i < times.length; i++) {
    const a = t - times[i];
    if (a < 0 || a > 0.62) continue;
    const u = clamp(a / 0.62);
    const fade = 1 - u;
    const strength = [1, 0.72, 0.5][i];
    // 冲击环（地面压扁）
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(1, 0.26);
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < 2; k++) {
      const r = 26 + (u + k * 0.1) * 470;
      ctx.globalAlpha = clamp(0.7 * fade * strength * (1 - k * 0.4));
      ctx.strokeStyle = k ? colors[5] : colors[7];
      ctx.lineWidth = (7 - k * 3) * (0.5 + fade);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    // 命中白闪
    if (i === 0) drawGlow(ctx, ox, oy, 210 * (0.6 + 0.4 * fade), colors[6], 0.9 * fade);
    else drawGlow(ctx, ox, oy, 130 * fade, colors[5], 0.55 * fade * strength);
  }
  // 焦痕（暗椭圆，命中后逐渐铺开）
  const burn = smooth(LIGHTNING.firstStrike, LIGHTNING.firstStrike + 0.14, t) * (1 - smooth(2.5, 3, t));
  fillEllipse(ctx, ox, oy, 96 * (0.4 + 0.6 * burn), 26 * (0.4 + 0.6 * burn), colors[0], 0.82 * burn, "source-over");
  fillEllipse(ctx, ox, oy, 66 * (0.4 + 0.6 * burn), 17 * (0.4 + 0.6 * burn), colors[1], 0.75 * burn, "source-over");
  // 火星
  ctx.globalCompositeOperation = "lighter";
  for (const sp of geo.sparks) {
    const born = LIGHTNING.firstStrike + (sp.reflick ? 0.28 : 0) + sp.delay;
    const age = t - born;
    if (age <= 0 || age >= sp.life) continue;
    const u = age / sp.life;
    const x = ox + sp.vx * age;
    const y = oy + sp.vy * age + 0.5 * sp.g * age * age;
    const a = (1 - u) ** 1.3;
    const size = sp.size * (1 - 0.55 * u);
    if (sp.size > 2.6) {
      strokePath(ctx, [[x - sp.vx * 0.012, y - sp.vy * 0.012], [x, y]], { width: size * 0.7, color: rampColor(colors, 0.72 + 0.25 * sp.tint), alpha: a * 0.6 });
    }
    drawGlow(ctx, x, y, size * 2.4, rampColor(colors, 0.6 + 0.35 * sp.tint), a * 0.85);
  }
  // 焦烟
  ctx.globalCompositeOperation = "source-over";
  for (const sm of geo.smoke) {
    const born = LIGHTNING.firstStrike + sm.delay;
    const age = t - born;
    if (age <= 0 || age >= sm.life) continue;
    const u = age / sm.life;
    const x = sm.x + sm.drift * u;
    const y = oy - sm.rise * easeOutCubic(u) - sm.r0 * 0.4;
    const r = sm.r0 + sm.grow * easeOutCubic(u);
    fillCircle(ctx, x, y, r, rampColor(colors, sm.shade * 0.55), 0.16 * (1 - u) * (0.6 + 0.4 * Math.sin(u * 9 + sm.drift)), "source-over");
  }
}
function createLightningStrike({ canvas, seed = 5, palette } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("canvas2d fixture lightning: create() 需要 { canvas }");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas2d fixture lightning: 无法获取 Canvas2D context");
  const colors = normalizePalette(palette, DEFAULT_LIGHTNING_PALETTE);
  const geo = buildLightning(mulberry32(seed), LIGHTNING_ORIGIN);
  let disposed = false;
  return {
    render(t) {
      if (disposed) return;
      const w = canvas.width || LIGHTNING.width;
      const h = canvas.height || LIGHTNING.height;
      clearCanvas(ctx, w, h);
      if (!Number.isFinite(t) || t < 0 || t >= LIGHTNING.duration) return; // 一次性：结束后透明空帧
      ctx.setTransform(w / LIGHTNING.width, 0, 0, h / LIGHTNING.height, 0, 0);
      ctx.globalAlpha = 1;
      drawLightningCharge(ctx, t, geo, colors);
      drawLightningBolt(ctx, t, geo, colors);
      if (t >= LIGHTNING.firstStrike) drawLightningImpact(ctx, t, geo, colors);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    },
    dispose() {
      disposed = true;
    },
  };
}

// ===========================================================================
// 条目 2：canvas2d:fireball-throw（卡通火球，2.5s）
// ===========================================================================
const FIREBALL = {
  width: 960,
  height: 540,
  duration: 2.5,
  chargeStart: 0.08,
  throwAt: 0.95,
  hitAt: 1.41,
};
const FIREBALL_HAND = [248, 336]; // 施法手位（origin）
const FIREBALL_TARGET = [742, 392]; // 命中点
const FIREBALL_CTRL = [500, 210]; // 抛物线控制点
function bezierPoint(s) {
  const u = 1 - s;
  const x = u * u * FIREBALL_HAND[0] + 2 * u * s * FIREBALL_CTRL[0] + s * s * FIREBALL_TARGET[0];
  const y = u * u * FIREBALL_HAND[1] + 2 * u * s * FIREBALL_CTRL[1] + s * s * FIREBALL_TARGET[1];
  return [x, y];
}
function buildFireball(rnd) {
  const lobes = [];
  for (let i = 0; i < 9; i++) lobes.push({ a: (i / 9) * TAU, wob: rndRange(rnd, 0.1, 0.3), speed: rndRange(rnd, 1.4, 3.2), len: rndRange(rnd, 0.55, 1) });
  // 蓄力吸入的火星
  const chargeMotes = [];
  for (let i = 0; i < 40; i++) {
    const a = rnd() * TAU;
    chargeMotes.push({ a, r: rndRange(rnd, 55, 190), spin: rndRange(rnd, 1.2, 3.6) * (rnd() < 0.5 ? -1 : 1), ph: rnd(), size: rndRange(rnd, 1.2, 3.4) });
  }
  // 飞行尾迹火星（按弹道进度 u 发射）
  const trailSparks = [];
  for (let i = 0; i < 58; i++) {
    const a = rnd() * TAU;
    const speed = rndRange(rnd, 20, 150);
    trailSparks.push({
      u: rnd(),
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 40,
      life: rndRange(rnd, 0.18, 0.5),
      size: rndRange(rnd, 1.0, 3.2),
      tint: rnd(),
    });
  }
  // 命中爆发火星
  const burstSparks = [];
  for (let i = 0; i < 88; i++) {
    const a = rnd() * TAU;
    const speed = rndRange(rnd, 110, 560);
    burstSparks.push({
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - 90,
      g: rndRange(rnd, 480, 980),
      life: rndRange(rnd, 0.3, 0.95),
      delay: rndRange(rnd, 0, 0.12),
      size: rndRange(rnd, 1.2, 4.6),
      tint: rnd(),
    });
  }
  // 命中烟雾
  const smoke = [];
  for (let i = 0; i < 20; i++) {
    smoke.push({
      x: FIREBALL_TARGET[0] + rndRange(rnd, -46, 46),
      drift: rndRange(rnd, -50, 50),
      rise: rndRange(rnd, 50, 130),
      r0: rndRange(rnd, 14, 34),
      grow: rndRange(rnd, 26, 70),
      life: rndRange(rnd, 0.7, 1.1),
      delay: rndRange(rnd, 0, 0.18),
      shade: rndRange(rnd, 0.2, 0.55),
    });
  }
  return { lobes, chargeMotes, trailSparks, burstSparks, smoke, spin: rnd() * TAU };
}
function drawFireballCharge(ctx, t, model, colors) {
  const [hx, hy] = FIREBALL_HAND;
  const c = clamp(seg(t, FIREBALL.chargeStart, FIREBALL.throwAt));
  const intro = smooth(0, 0.16, t);
  if (t < FIREBALL.chargeStart) return;
  const r = lerp(7, 33, easeOutCubic(c));
  drawGlow(ctx, hx, hy, r * 4.2, colors[3], 0.22 * c * intro);
  drawGlow(ctx, hx, hy, r * 2.1, colors[5], 0.5 * c * intro);
  // 旋转火舌（卡通：带描边的火焰瓣）
  const spin = t * 7 + model.spin;
  for (const lobe of model.lobes) {
    const a = lobe.a + spin * lobe.speed * 0.16;
    const len = r * (1.15 + lobe.len * 0.75 + 0.18 * Math.sin(t * 9 + lobe.a * 3));
    const tip = [hx + Math.cos(a) * len, hy + Math.sin(a) * len * 0.9];
    const side = [hx + Math.cos(a + 0.5) * r * 0.8, hy + Math.sin(a + 0.5) * r * 0.8];
    fillPolygon(ctx, [[hx, hy], side, tip], rampColor(colors, 0.55 + 0.25 * (0.5 + 0.5 * Math.sin(a * 2))), 0.5 * c, "lighter");
  }
  fillCircle(ctx, hx, hy, r * 0.92, colors[2], 0.95 * c, "source-over");
  fillCircle(ctx, hx, hy, r * 0.64, colors[4], 0.95 * c, "source-over");
  fillCircle(ctx, hx - r * 0.12, hy - r * 0.14, r * 0.34, colors[6], 0.95 * c, "source-over");
  // 吸入火星
  ctx.globalCompositeOperation = "lighter";
  for (const m of model.chargeMotes) {
    const u = clamp((t - FIREBALL.chargeStart) / (FIREBALL.throwAt - FIREBALL.chargeStart));
    const k = easeInCubic(clamp(u * (0.5 + 0.5 * m.ph)));
    const a = m.a + u * m.spin * 1.4;
    const rr = m.r * (1 - k);
    const x = hx + Math.cos(a) * rr;
    const y = hy + Math.sin(a) * rr * 0.85;
    drawGlow(ctx, x, y, m.size * (1.8 - k), rampColor(colors, 0.6 + 0.3 * m.ph), (0.25 + 0.65 * u) * (0.55 + 0.45 * Math.sin(m.ph * 30 + t * 11)));
  }
}
function drawFireballFlight(ctx, t, model, colors) {
  if (t < FIREBALL.throwAt) return;
  const fly = (t - FIREBALL.throwAt) / (FIREBALL.hitAt - FIREBALL.throwAt);
  if (fly > 1.35) return;
  const s = clamp(fly);
  const [x, y] = bezierPoint(s);
  const r = lerp(15, 24, easeOutCubic(s));
  // 尾迹：沿弹道回看若干采样点
  for (let k = 8; k >= 1; k--) {
    const sk = s - k * 0.028;
    if (sk < 0) continue;
    const [tx, ty] = bezierPoint(sk);
    const f = 1 - k / 9;
    drawGlow(ctx, tx, ty, r * (0.5 + 0.9 * f), rampColor(colors, 0.45 + 0.25 * f), 0.5 * f * (1 - smooth(0.94, 1.3, fly)));
  }
  // 弹道火星
  ctx.globalCompositeOperation = "lighter";
  for (const sp of model.trailSparks) {
    if (sp.u > s) continue;
    const age = (s - sp.u) * (FIREBALL.hitAt - FIREBALL.throwAt);
    if (age > sp.life) continue;
    const u = age / sp.life;
    const [bx, by] = bezierPoint(sp.u);
    const px = bx + sp.vx * age;
    const py = by + sp.vy * age + 90 * age * age;
    drawGlow(ctx, px, py, sp.size * 2.2 * (1 - u * 0.6), rampColor(colors, 0.55 + 0.35 * sp.tint), (1 - u) * 0.7);
  }
  // 火球本体（卡通描边 + 分层火色 + 白热芯）
  const spin = t * 11 + model.spin;
  const pts = [];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU;
    const rr = r * (1 + 0.12 * Math.sin(a * 3 + spin) + 0.06 * Math.sin(a * 7 - spin * 1.7));
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  fillPolygon(ctx, pts, colors[1], 1, "source-over");
  fillCircle(ctx, x, y, r * 0.82, colors[3], 1, "source-over");
  fillCircle(ctx, x - r * 0.1, y - r * 0.12, r * 0.58, colors[5], 1, "source-over");
  fillCircle(ctx, x - r * 0.18, y - r * 0.2, r * 0.3, colors[7], 1, "source-over");
  strokePath(
    ctx,
    pts.concat([pts[0]]),
    { width: 2.4, color: colors[0], alpha: 0.85, blend: "source-over" }
  );
  drawGlow(ctx, x, y, r * 3.6, colors[4], 0.5);
  // 火焰拖尾（向后喷的火舌多边形）
  const back = bezierPoint(Math.max(0, s - 0.02));
  const dx = back[0] - x;
  const dy = back[1] - y;
  const l = Math.hypot(dx, dy) || 1;
  const nx = dx / l;
  const ny = dy / l;
  for (let i = 0; i < 5; i++) {
    const a = -0.5 + i * 0.25;
    const len = r * (2.2 + 0.8 * Math.sin(spin + i * 1.7));
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = x + (nx * ca - ny * sa) * len;
    const py = y + (nx * sa + ny * ca) * len;
    fillPolygon(ctx, [[x, y - r * 0.4], [x, y + r * 0.4], [px, py]], rampColor(colors, 0.4 + 0.25 * (i % 2)), 0.55, "lighter");
  }
}
function drawFireballImpact(ctx, t, model, colors) {
  const a = t - FIREBALL.hitAt;
  if (a < 0) return;
  const [tx, ty] = FIREBALL_TARGET;
  if (a <= 0.75) {
    const u = clamp(a / 0.75);
    const fade = 1 - u;
    // 卡通爆炸星（交替长短半径）
    const radius = 34 + u * 150;
    const starPts = [];
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * TAU + model.spin * 0.4;
      const rr = radius * (i % 2 ? 0.62 : 1) * (0.85 + 0.15 * Math.sin(ang * 3 + a * 20));
      starPts.push([tx + Math.cos(ang) * rr, ty + Math.sin(ang) * rr * 0.92]);
    }
    fillPolygon(ctx, starPts, rampColor(colors, 0.35 + 0.2 * fade), 0.5 * fade, "lighter");
    drawGlow(ctx, tx, ty, 200 * (0.6 + 0.4 * fade), colors[5], 0.8 * fade);
    drawGlow(ctx, tx, ty, 80 * (0.6 + 0.4 * fade), colors[7], 0.9 * fade);
    // 冲击环
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < 2; k++) {
      const rr = 30 + (u + k * 0.12) * 330;
      ctx.globalAlpha = clamp(0.7 * fade * (1 - k * 0.45));
      ctx.strokeStyle = k ? colors[4] : colors[6];
      ctx.lineWidth = 7 * (1 - u) + 1.5;
      ctx.beginPath();
      ctx.ellipse(tx, ty, rr, rr * 0.72, 0, 0, TAU);
      ctx.stroke();
    }
    fillEllipse(ctx, tx, FIREBALL_TARGET[1] + 66, 110 * (0.4 + 0.6 * fade), 24 * (0.4 + 0.6 * fade), colors[1], 0.6 * fade, "source-over");
  }
  // 爆发火星
  ctx.globalCompositeOperation = "lighter";
  for (const sp of model.burstSparks) {
    const age = a - sp.delay;
    if (age <= 0 || age >= sp.life) continue;
    const u = age / sp.life;
    const x = tx + sp.vx * age;
    const y = ty + sp.vy * age + 0.5 * sp.g * age * age;
    const size = sp.size * (1 - 0.5 * u);
    strokePath(ctx, [[x - sp.vx * 0.014, y - sp.vy * 0.014], [x, y]], { width: size * 0.8, color: rampColor(colors, 0.7 + 0.25 * sp.tint), alpha: (1 - u) * 0.7 });
    drawGlow(ctx, x, y, size * 2.5, rampColor(colors, 0.55 + 0.4 * sp.tint), (1 - u) * 0.85);
  }
  // 烟雾
  ctx.globalCompositeOperation = "source-over";
  for (const sm of model.smoke) {
    const age = a - sm.delay;
    if (age <= 0 || age >= sm.life) continue;
    const u = age / sm.life;
    const x = sm.x + sm.drift * u;
    const y = ty - sm.rise * easeOutCubic(u) - sm.r0 * 0.35;
    const r = sm.r0 + sm.grow * easeOutCubic(u);
    fillCircle(ctx, x, y, r, rampColor(colors, sm.shade * 0.5), 0.2 * (1 - u), "source-over");
  }
}
function createFireballThrow({ canvas, seed = 1, palette } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") throw new Error("canvas2d fixture fireball: create() 需要 { canvas }");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas2d fixture fireball: 无法获取 Canvas2D context");
  const colors = normalizePalette(palette, DEFAULT_FIRE_PALETTE);
  const model = buildFireball(mulberry32(seed));
  let disposed = false;
  return {
    render(t) {
      if (disposed) return;
      const w = canvas.width || FIREBALL.width;
      const h = canvas.height || FIREBALL.height;
      clearCanvas(ctx, w, h);
      if (!Number.isFinite(t) || t < 0 || t >= FIREBALL.duration) return; // 一次性：结束后透明空帧
      ctx.setTransform(w / FIREBALL.width, 0, 0, h / FIREBALL.height, 0, 0);
      drawFireballCharge(ctx, t, model, colors);
      drawFireballFlight(ctx, t, model, colors);
      drawFireballImpact(ctx, t, model, colors);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    },
    dispose() {
      disposed = true;
    },
  };
}

// ===========================================================================
// 条目表
// ===========================================================================
export const entries = [
  {
    id: "canvas2d:lightning-strike",
    name: "卡通·雷击",
    nameEn: "Lightning strike (cartoon)",
    desc: "契约夹具：地面法印蓄能 → 顶部阶梯先导闪电落下 → 主闪与两次复闪 → 电弧/焦痕/余烬衰减。真实 Canvas2D 风格会话交付后由画廊构建优先使用真实 catalog。",
    category: "lightning",
    style: "cartoon",
    duration: 3,
    loop: false,
    fps: 60,
    size: [960, 540],
    origin: [480, 458],
    marks: { firstStrike: 0.76, reflicks: [1.04, 1.26], impact: 0.76, ground: [480, 458] },
    tags: ["cartoon", "lightning", "strike", "ground", "impact", "one-shot", "fixture"],
    referenceEffectId: "pixelfx:lightning/lightning-strike",
    capabilities: { seed: true, palette: true },
    create: createLightningStrike,
  },
  {
    id: "canvas2d:fireball-throw",
    name: "卡通·火球术",
    nameEn: "Fireball throw (cartoon)",
    desc: "契约夹具：施法手位蓄火 → 火球沿抛物线弹道飞行并拖尾 → 目标命中爆发 → 火星/烟/余焰衰减。真实 Canvas2D 风格会话交付后由画廊构建优先使用真实 catalog。",
    category: "moves",
    style: "cartoon",
    duration: 2.5,
    loop: false,
    fps: 60,
    size: [960, 540],
    origin: [248, 336],
    marks: { hand: [248, 336], target: [742, 392], charge: 0.08, launch: 0.95, impact: 1.41 },
    tags: ["cartoon", "fire", "projectile", "throw", "explosion", "one-shot", "fixture"],
    referenceEffectId: "pixelfx:moves/fireball-throw",
    capabilities: { seed: true, palette: true },
    create: createFireballThrow,
  },
];