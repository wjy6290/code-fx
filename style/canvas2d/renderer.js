// style/canvas2d/renderer.js — code-fx 卡通风格线的零依赖 Canvas2D 小渲染器。
// 它把「做一条卡通风格线」反复要用的东西收敛成稳定契约：画布管理（CSS 尺寸/DPR/smoothing 可配）、
// normal + additive 混合、常用图元（贝塞尔 ribbon / 径向光晕 / 多层发光描边 / 粒子 / 冲击环 / 闪白 / 震动）、
// 确定性 RNG（mulberry32 + 无状态 hash rand）、main + accent 两套 ramp 与 3 套现成 palette、帧耗时统计。
// 特效契约见 effects/ember-slash.js：
//   const fx = effect.create({ palette, accent, seed });
//   const r = create({ canvas }); r.clear(bg); fx.draw(r, t); // 背景由宿主画；t >= duration 时什么都不画
// 一个特效只决定什么时刻画什么形状、颜色、多大；时间只从 t 读，任意 seek 都一样。
// ---------- 数学 / 缓动（与 pixelfx 同名同义，方便两条风格线共用「纯函数 + 确定性」写法） ----------
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (b === a ? 0 : (x - a) / (b - a));
/** t 在窗口 [t0,t1] 内的进度 0..1（窗口外夹住）。 */
export const seg = (t, t0, t1) => clamp((t - t0) / (t1 - t0));
/** Hermite 平滑：x 从 e0 到 e1 时输出 0→1。 */
export const smooth = (e0, e1, x) => {
  const t = seg(x, e0, e1);
  return t * t * (3 - 2 * t);
};
export const ease = {
  outCubic: (t) => 1 - (1 - clamp(t)) ** 3,
  inCubic: (t) => clamp(t) ** 3,
  outBack: (t, s = 1.70158) => {
    const x = clamp(t) - 1;
    return 1 + (s + 1) * x * x * x + s * x * x;
  },
};
// ---------- 确定性随机：同一 (seed, index, slot) 永远得到同一个数，特效因此可任意 seek ----------
/** 32-bit 整数 hash（与 pixelfx core/math.js 的 hash 等价）。 */
export function hash(...ns) {
  let h = 0x9e3779b9;
  for (const n of ns) {
    h = Math.imul(h ^ (n | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}
/** 无状态随机数 [0,1)：rand(seed, i, k)。 */
export const rand = (...ns) => hash(...ns) / 4294967296;
/** 有状态 mulberry32：创建期用来预生成粒子表；每帧绘制不要用它。 */
export function mulberry32(seed = 1) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// ---------- 颜色与调色板：ramp 是 hex 数组（暗→亮），换色=换整条 ramp，特效代码不动 ----------
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const rgbCache = new Map();
/** "#rrggbb" → [r,g,b]（结果缓存，热路径上避免重复 parse）。 */
export function rgb(hex) {
  let v = rgbCache.get(hex);
  if (v) return v;
  const s = String(hex).replace("#", "");
  const f = s.length === 3 ? s[0] + s[0] + s[1] + s[1] + s[2] + s[2] : s;
  if (!HEX.test(s) || f.length !== 6) throw new Error("renderer: 非法颜色 " + hex);
  const n = parseInt(f, 16);
  v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, v);
  return v;
}
/** hex + alpha → "rgba(...)"（缓存，避免每帧拼字符串）。 */
export function rgba(hex, a = 1) {
  if (a >= 1) return hex;
  const key = hex + "|" + a.toFixed(3);
  let s = rgbCache.get(key);
  if (!s) {
    const [r, g, b] = rgb(hex);
    s = `rgba(${r},${g},${b},${Math.max(0, a).toFixed(3)})`;
    rgbCache.set(key, s);
  }
  return s;
}
/** 两条 ramp（hex 数组）沿 t∈[0,1] 取色并混合；用于 3 套 palette 互换时仍保持同样明暗层次。 */
export function rampColor(ramp, t = 0.5) {
  if (ramp.length === 1) return ramp[0];
  const x = clamp(t) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(x));
  const k = x - i;
  const a = rgb(ramp[i]), b = rgb(ramp[i + 1]);
  const c = (j) => Math.round(a[j] + (b[j] - a[j]) * k).toString(16).padStart(2, "0");
  return "#" + c(0) + c(1) + c(2);
}
/** 3 套现成 palette：main 主体（暗→亮 8 阶）、accent 强调色、bg 只给 demo 画背景（特效自己不画背景）。 */
export const PALETTES = {
  ember: {
    label: "余烬 Ember",
    main: ["#2a0d08", "#5a180c", "#a52a0e", "#e8541a", "#ff8a24", "#ffc44a", "#fff0b0", "#ffffff"],
    accent: ["#1b2a4a", "#2f5c94", "#5aa8d8", "#9fdcff", "#e8fbff", "#ffffff"],
    bg: ["#0b1226", "#05060c", "#28548c"],
  },
  frost: {
    label: "霜寒 Frost",
    main: ["#0b1430", "#16306a", "#1f5aa8", "#2f8fd8", "#5ac0f0", "#9fe2ff", "#dff6ff", "#ffffff"],
    accent: ["#241a4a", "#4a2f8c", "#7c5cd0", "#b79cf5", "#e6dcff", "#ffffff"],
    bg: ["#071426", "#030710", "#1f6a8c"],
  },
  toxic: {
    label: "剧毒 Toxic",
    main: ["#0d1a0c", "#1d3a14", "#356b18", "#58a01e", "#8ad82a", "#c4f04a", "#efffc0", "#ffffff"],
    accent: ["#2a0a26", "#5a1450", "#96308a", "#d05ac4", "#f59ce8", "#ffe0f8", "#ffffff"],
    bg: ["#0a140b", "#030703", "#2a5c1e"],
  },
};
// ---------- 粒子：创建期一次预生成（确定性），绘制期按 age 求闭式位置——可 seek、无跨帧状态 ----------
/**
 * spec: { count, seed, at, spread, angle, speed, life, delay, size, sizeEnd, colors, gravity, drag, streak, flicker, alpha }
 * at 是出生点（{x,y}，或 (i, rnd) => {x,y}）；colors 用离散色以复用光晕贴图。位置 =
 * 出生点 + v·(1-e^(-drag·age))/drag + ½g·age²；寿命/大小/颜色都是 age 的函数。
 */
export function createParticles(spec = {}) {
  const rnd = mulberry32((spec.seed ?? 1) >>> 0);
  const R = (pair) => pair[0] + (pair[1] - pair[0]) * rnd();
  const count = spec.count ?? 32;
  const spread = spec.spread ?? 0;
  const colors = spec.colors ?? ["#ffffff"];
  const list = [];
  for (let i = 0; i < count; i++) {
    const o = typeof spec.at === "function" ? spec.at(i, rnd) : spec.at ?? { x: 0, y: 0 };
    const a = Math.atan2(o.y ?? 0, o.x ?? 0) + (spec.angle ? 0 : 0); // 保持可读：方向交给 angle
    const dir = spec.angle ? R(spec.angle) : a;
    const spd = R(spec.speed ?? [40, 200]);
    const sz = R(spec.size ?? [1, 3]);
    const life = R(spec.life ?? [0.4, 1]);
    list.push({
      x: o.x + R([-spread, spread]),
      y: o.y + R([-spread, spread]),
      vx: Math.cos(dir) * spd,
      vy: Math.sin(dir) * spd,
      life, delay: R(spec.delay ?? [0, 0.08]), sz, szEnd: sz * (spec.sizeEnd ?? 0.35),
      color: colors[Math.floor(rnd() * colors.length)],
      ph: rnd() * TAU, spin: (rnd() - 0.5) * 2,
    });
  }
  const gravity = spec.gravity ?? 0, drag = spec.drag ?? 0, streak = spec.streak ?? 0;
  const flicker = spec.flicker ?? 0, baseAlpha = spec.alpha ?? 1;
  return {
    list,
    /** 在时间 t 绘制：born 是这一批粒子的出生时刻（秒）。opts.gain 用于整体淡出。 */
    draw(r, t, born = 0, opts = {}) {
      const gain = baseAlpha * (opts.gain ?? 1);
      if (gain <= 0.003 || t <= born) return;
      r.save();
      r.blend("add");
      for (const p of list) {
        const age = t - born - p.delay;
        if (age <= 0 || age >= p.life) continue;
        const u = age / p.life;
        const f = drag > 0 ? (1 - Math.exp(-drag * age)) / drag : age;
        const x = p.x + p.vx * f;
        const y = p.y + p.vy * f + 0.5 * gravity * age * age;
        let a = gain * clamp(age / 0.025) * (1 - u) ** 1.35;
        if (flicker) a *= 1 - flicker * (0.5 + 0.5 * Math.sin(age * 22 + p.ph));
        if (a <= 0.004) continue;
        const sz = lerp(p.sz, p.szEnd, u);
        // 拖尾：朝运动反方向延伸一小段，卡通高光读起来像速度线
        if (streak > 0 && age > streak) {
          const af = drag > 0 ? (1 - Math.exp(-drag * (age - streak))) / drag : age - streak;
          const px = p.x + p.vx * af;
          const py = p.y + p.vy * af + 0.5 * gravity * (age - streak) ** 2;
          r.stroke(r.line(px, py, x, y), { w: Math.max(0.8, sz * 0.5), color: p.color, alpha: a * 0.55, cap: "round", blend: "add" });
        }
        r.glow(x, y, sz * 2.6, p.color, a * 0.9);
      }
      r.restore();
    },
  };
}
// ---------- 渲染器实例 ----------
/**
 * o: { canvas, width, height, dpr=1, smoothing=true, shadow=true, alpha=true, statsWindow=120 }
 * dpr 默认 1 让截图/性能口径稳定；shadow=false 用来量「移动端 shadowBlur 慢路径」的成本。
 */
export function create(o = {}) {
  const canvas = o.canvas ?? document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: o.alpha !== false });
  if (!ctx) throw new Error("renderer: 拿不到 Canvas2D context");
  const st = {
    w: o.width ?? canvas.width ?? 960,
    h: o.height ?? canvas.height ?? 540,
    dpr: o.dpr ?? 1,
    smoothing: o.smoothing !== false,
    shadow: o.shadow !== false,
  };
  const N = o.statsWindow ?? 120;
  const samples = new Float64Array(N);
  let ringN = 0;
  let ringHead = 0;
  const glowCache = new Map();
  function reset() {
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
  function applyCanvasSize() {
    canvas.width = Math.max(1, Math.round(st.w * st.dpr));
    canvas.height = Math.max(1, Math.round(st.h * st.dpr));
    canvas.style.width = st.w + "px";
    canvas.style.height = st.h + "px";
    ctx.imageSmoothingEnabled = st.smoothing;
    reset();
  }
  /** 改 CSS 尺寸（DPR 可变）：会重置 backing store，必须在画背景之前调。 */
  function resize(w, h, dpr = st.dpr) {
    st.w = w;
    st.h = h;
    st.dpr = dpr;
    applyCanvasSize();
  }
  /** 每帧开头：重置变换/混合/透明度，并按需填背景。fill 为 null 时清透明。 */
  function clear(fill = null) {
    reset();
    if (fill == null) ctx.clearRect(0, 0, st.w, st.h);
    else {
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, st.w, st.h);
    }
  }
  function setSmoothing(on) {
    st.smoothing = !!on;
    ctx.imageSmoothingEnabled = st.smoothing;
  }
  function blend(mode) {
    ctx.globalCompositeOperation = mode === "add" ? "lighter" : mode === "screen" ? "screen" : "source-over";
  }
  function alpha(a) {
    ctx.globalAlpha = clamp(a);
  }
  // ---- 颜色/渐变 ----
  function grad(x0, y0, x1, y1, stops) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [u, color, a = 1] of stops) g.addColorStop(clamp(u), rgba(color, a));
    return g;
  }
  function radial(x, y, r0, r1, stops) {
    const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
    for (const [u, color, a = 1] of stops) g.addColorStop(clamp(u), rgba(color, a));
    return g;
  }
  // ---- 光晕：同一颜色只光栅化一次 64×64 径向渐变贴图，之后 drawImage 缩放 ----
  function glowSprite(color) {
    let c = glowCache.get(color);
    if (c) return c;
    const size = 64;
    c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const m = size / 2;
    const rg = g.createRadialGradient(m, m, 0, m, m, m);
    rg.addColorStop(0, rgba(color, 1));
    rg.addColorStop(0.24, rgba(color, 0.9));
    rg.addColorStop(0.58, rgba(color, 0.22));
    rg.addColorStop(1, rgba(color, 0));
    g.fillStyle = rg;
    g.fillRect(0, 0, size, size);
    glowCache.set(color, c);
    return c;
  }
  /** 径向渐变光晕（加色叠加请先 blend("add")）。radius 是光晕直径的一半。 */
  function glow(x, y, radius, color, a = 1) {
    if (a <= 0.004 || radius <= 0.05) return;
    ctx.globalAlpha = clamp(a);
    ctx.drawImage(glowSprite(color), x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
  }
  // ---- 路径 ----
  /** 点列 → Path2D。 */
  function path(points, close = true) {
    const p = new Path2D();
    if (!points.length) return p;
    p.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) p.lineTo(points[i][0], points[i][1]);
    if (close) p.closePath();
    return p;
  }
  /** 直线段 → Path2D（给 stroke 用）。 */
  function line(x0, y0, x1, y1) {
    const p = new Path2D();
    p.moveTo(x0, y0);
    p.lineTo(x1, y1);
    return p;
  }
  const curveTangent = (curve, u, eps = 1e-3) => {
    const a = curve(Math.max(0, u - eps));
    const b = curve(Math.min(1, u + eps));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };
  /**
   * 沿任意参数曲线 curve(u)→{x,y} 生成「变宽」的月牙/笔触多边形：
   * 外缘沿法线 +width(u)，内缘沿法线 -width(u)·inner。这是卡通斩击/火舌的主图元。
   */
  function ribbonPath(curve, u0, u1, width, opts = {}) {
    const inner = opts.inner ?? 0.55;
    const segments = Math.max(2, opts.segments ?? 26);
    const outer = [];
    const back = [];
    for (let i = 0; i <= segments; i++) {
      const u = u0 + (u1 - u0) * (i / segments);
      const p = curve(u);
      const tan = curveTangent(curve, u);
      const w = width(u, p);
      outer.push([p.x - tan.y * w, p.y + tan.x * w]);
      back.push([p.x + tan.y * w * inner, p.y - tan.x * w * inner]);
    }
    return path(outer.concat(back.reverse()), true);
  }
  /** 逐段填色的变宽笔触：colorFn(u) 沿曲线变色（火焰/气刃的渐层），段数越多越平滑。 */
  function ribbonFill(curve, u0, u1, width, colorFn, s = {}) {
    const segments = Math.max(2, s.segments ?? 16);
    const inner = s.inner ?? 0.55;
    for (let i = 0; i < segments; i++) {
      const a = u0 + (u1 - u0) * (i / segments);
      const b = u0 + (u1 - u0) * ((i + 1) / segments);
      const pa = curve(a), pb = curve(b), ta = curveTangent(curve, a), tb = curveTangent(curve, b);
      const wa = width(a), wb = width(b);
      fill(path([
        [pa.x - ta.y * wa, pa.y + ta.x * wa],
        [pb.x - tb.y * wb, pb.y + tb.x * wb],
        [pb.x + tb.y * wb * inner, pb.y - tb.x * wb * inner],
        [pa.x + ta.y * wa * inner, pa.y - ta.x * wa * inner],
      ]), { color: colorFn((a + b) / 2), alpha: s.alpha, blend: s.blend });
    }
  }
  /** 描边：blur>0 时进入 shadowBlur 慢路径（renderer.create({shadow:false}) 可全局关掉）。 */
  function stroke(p, s = {}) {
    if (!p || s.alpha <= 0.002 || s.color == null) return;
    ctx.save();
    blend(s.blend ?? "normal");
    ctx.globalAlpha = s.alpha == null ? 1 : clamp(s.alpha);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(0.1, s.w ?? 1);
    ctx.lineCap = s.cap ?? "round";
    ctx.lineJoin = s.join ?? "round";
    if (st.shadow && s.blur) {
      ctx.shadowColor = rgba(s.color, 0.9);
      ctx.shadowBlur = s.blur;
    }
    ctx.stroke(p);
    ctx.restore();
  }
  /** 填充：color 或 gradient 二选一。 */
  function fill(p, s = {}) {
    if (!p || s.alpha <= 0.002) return;
    ctx.save();
    blend(s.blend ?? "normal");
    ctx.globalAlpha = s.alpha == null ? 1 : clamp(s.alpha);
    ctx.fillStyle = s.gradient ?? s.color;
    if (st.shadow && s.blur) {
      ctx.shadowColor = rgba(s.shadowColor ?? (typeof s.color === "string" ? s.color : "#ffffff"), 0.85);
      ctx.shadowBlur = s.blur;
    }
    ctx.fill(p);
    ctx.restore();
  }
  /**
   * 发光描边 = 多层 additive 描边：外圈宽而淡（带 shadowBlur 的 bloom）→ 中圈实色 → 白热核心。
   * 这是「无 per-pixel bloom 的 Canvas2D」里最有效的发光手段。
   */
  function glowStroke(p, s = {}) {
    const w = s.width ?? 8;
    const layers = s.layers ?? [
      [2.7, 0.2, 2.4],
      [1.55, 0.55, 1.0],
    ];
    for (const [wm, am, bm] of layers)
      stroke(p, { w: w * wm, color: s.color, alpha: (s.alpha ?? 1) * am, cap: "round", blend: "add", blur: (s.blur ?? w) * bm });
    if (s.core) stroke(p, { w: w * (s.coreWidth ?? 0.32), color: s.core, alpha: (s.alpha ?? 1) * (s.coreAlpha ?? 0.95), cap: "round", blend: "add" });
  }
  /** 冲击环（可压扁成地面上的椭圆环）。 */
  function ring(x, y, radius, s = {}) {
    const w = s.w ?? 2;
    if (radius <= w || (s.alpha ?? 1) <= 0.004) return;
    ctx.save();
    blend(s.blend ?? "add");
    ctx.globalAlpha = clamp(s.alpha ?? 1);
    ctx.strokeStyle = s.color;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    if (st.shadow && s.blur) {
      ctx.shadowColor = rgba(s.color, 0.85);
      ctx.shadowBlur = s.blur;
    }
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * (s.squash ?? 1), 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  /** 以 (x,y) 为心的径向闪光（命中白闪）。 */
  function flash(x, y, radius, stops, s = {}) {
    if ((s.alpha ?? 1) <= 0.004 || radius <= 0) return;
    ctx.save();
    blend(s.blend ?? "add");
    const g = radial(x, y, 0, radius, stops);
    ctx.globalAlpha = clamp(s.alpha ?? 1);
    ctx.fillStyle = g;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
  }
  /** 全屏闪光（只用于屏幕空间；调用方自己 save/restore 变换）。 */
  function screenFlash(color, a, mode = "add") {
    if (a <= 0.003) return;
    ctx.save();
    blend(mode);
    ctx.globalAlpha = clamp(a);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, st.w, st.h);
    ctx.restore();
  }
  /** 确定性震动：返回 [dx,dy]，只在命中后 decay 秒内有效（和 t 绑定，seek 一致）。 */
  function shake(t, at, amp, s = {}) {
    const since = t - at;
    const decay = s.decay ?? 0.32;
    if (since < 0 || since > decay) return [0, 0];
    const k = (1 - since / decay) ** 2;
    const f = s.freq ?? 46;
    return [Math.sin(since * f * 2.1) * amp * k, Math.cos(since * f * 1.7) * amp * 0.7 * k];
  }
  // ---- 帧耗时统计（最近 N 帧）----
  function push(ms) {
    samples[ringHead] = ms;
    ringHead = (ringHead + 1) % N;
    if (ringN < N) ringN++;
  }
  function sample(fn) {
    const t0 = performance.now();
    fn();
    push(performance.now() - t0);
    return samples[(ringHead - 1 + N) % N];
  }
  function stats() {
    if (!ringN) return { n: 0, avg: 0, p90: 0, max: 0 };
    const a = Array.from(samples.slice(0, ringN)).sort((x, y) => x - y);
    return {
      n: ringN,
      avg: a.reduce((s, v) => s + v, 0) / a.length,
      p90: a[Math.min(a.length - 1, Math.floor(a.length * 0.9))],
      max: a[a.length - 1],
    };
  }
  applyCanvasSize();
  return {
    canvas,
    ctx,
    get w() {
      return st.w;
    },
    get h() {
      return st.h;
    },
    get dpr() {
      return st.dpr;
    },
    get shadow() {
      return st.shadow;
    },
    resize,
    reset,
    clear,
    setSmoothing,
    save: () => ctx.save(),
    restore: () => ctx.restore(),
    translate: (x, y) => ctx.translate(x, y),
    rotate: (a) => ctx.rotate(a),
    scale: (x, y = x) => ctx.scale(x, y),
    blend,
    alpha,
    // 颜色/渐变
    grad,
    radial,
    // 图元
    glow,
    glowSprite,
    path,
    line,
    ribbonPath,
    ribbonFill,
    stroke,
    fill,
    glowStroke,
    ring,
    flash,
    screenFlash,
    shake,
    // 统计
    stats,
    sample,
    push,
  };
}