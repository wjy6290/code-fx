// style/canvas2d/effects/lightning-strike.js — 卡通风格线：雷击「Lightning Strike」。
//
// 参考：patch-gg/pixelfx `src/fx/lightning/lightning-strike.js` 与 `_lib.js`（MIT，VOLT/PLASMA 配色、
// 阶段划分、空间锚点与节奏），上游提交 5294518ce7c72e48b6100a744596e0acf57f2826（patch-gg/pixelfx）。
// 本文件只用本仓库 renderer.js 的图元与程序化画法重画，不复制上游像素内核代码（不上屏 pixel 缓冲、
// 不逐点 stamp 光栅、不 1px 抖动）；上游只有「什么时候发生什么」被沿用，形状/分层/颜色全部是本仓库的
// Canvas2D 写法：暗描边剪影 → 加色宽光晕 → 主体色带 → 白热核心 → 沿线光晕点。
//
// 关于 shadowBlur：本特效不使用 ctx.shadowBlur。实测 headless Chrome（Skia）对 shadowBlur 的光栅化
// 跨 canvas 实例存在亚像素不确定（同一 t 反复 capture 的像素哈希不稳定），会直接破坏「同 seed/t 一致」
// 与「任意 seek / 倒序 / 缩放回基准构图一致」这几条硬契约；因此所有光晕走 renderer 推荐路径：
// 缓存 glow 贴图（r.glow）+ 多层加色描边。bench 里 shadowOn/shadowOff 因此接近，这是有意的取舍。
//
// 契约（与 effects/ember-slash.js 相同）：
//   const fx = create({ palette, accent, seed });   // 创建期把 seed 展开成几何 + 粒子表
//   fx.draw(r, t);                                  // 绘制期只读 t；t < 0 或 t >= duration 什么都不画
// 一次性特效，时长 3s；0.76s 主闪击，1.04s / 1.26s 两次复闪（与上游 STROKES 一致）。
//
// 编排（默认 duration = 3s，设计画布 960×540，local = canvas - (480,270)）：
//   0.00–0.76  地面法印预兆：虚线环从顶部两侧扫出点亮、慢转、十字刻度、内环、符心脉冲；
//              法印升起细碎静电弧；0.46–0.76 顶部先导分段下探，0.62 起法印上空流爬上迎接。
//   0.46–0.77  场景轻微压暗，主闪帧收起，让主闪更亮。
//   0.76       主闪击：预生成锯齿主干 + 分叉，白热首帧、落点卡通星爆/放射线/冲击环/火花，
//              短促全屏闪（≤0.10）；地纹随 front 长出，电弧沿地纹奔跑。
//   1.04/1.26  两次复闪：漂移变体 + 更低亮度，复闪前 0.06s 通道里有电光下窜；每次重新触发地纹电弧、
//              更小的地面冲击环与火花。
//   1.49–2.26  通道从顶部向下逐段崩解（每段消失时刻见 gone[]），崩解处飘小光点；地纹/焦痕冷却成焦痕。
//   2.30–2.98  整体淡出；3.0s 完全空帧。
import {
  TAU, clamp, smooth, lerp, ease, rand, mulberry32, rampColor, createParticles,
} from "../renderer.js";

/** 默认主色 ramp（暗→亮 8 阶）：改编自上游 VOLT。 */
export const VOLT_MAIN = ["#120a33", "#2a1b78", "#4630c0", "#5a62f0", "#58a6ff", "#9ed8ff", "#e4f6ff", "#ffffff"];
/** 默认强调色 ramp（暗→亮 6 阶）：改编自上游 PLASMA（青色等离子与主色区分）。 */
export const VOLT_ACCENT = ["#071726", "#0c3a55", "#1ab8e6", "#7ff3ff", "#c8f8ff", "#ffffff"];

export const meta = {
  name: "Lightning Strike 雷击",
  desc: "卡通雷击：地面法印蓄能 → 顶部先导闪电落到落点 → 主闪击与两次复闪 → 地纹电弧与焦痕衰减。",
  tags: ["lightning", "electric", "strike", "spell", "target", "impact", "ground", "one-shot", "cartoon", "canvas2d"],
  size: [960, 540],
  /** 设计画布像素：地面法印/落点/扩散中心三合一锚点。 */
  origin: [480, 430],
  duration: 3,
  fps: 60,
  loop: false,
  /** 关键时刻（秒，设计时轴）。阶段时点与上游 lightning-strike.js 对齐。 */
  marks: {
    omen: 0, // 法印开始点亮
    leader: 0.48, // 顶部先导闪电开始下落（上游 LEAD0）
    firstStrike: 0.76, // 主闪击（上游 STROKES[0].t）
    secondStrike: 1.04, // 第一次复闪
    thirdStrike: 1.26, // 第二次复闪
    scorch: 1.51, // 通道开始崩解（最后一击 + 0.25）
    fadeStart: 2.3, // 焦痕/地纹整体淡出开始（上游 fade 2.3）
    end: 3,
  },
  /** 空间锚点（设计画布像素）。地面法印、落点、扩散中心 = origin，三者对齐。 */
  anchors: {
    strike: [480, 430], // 落点 / 法印中心 / 地纹与电弧扩散中心
    boltTop: [480, 30], // 顶部引导闪电起点
    crackReach: 130, // 地纹水平扩散半径（px）
  },
  options: {
    palette: VOLT_MAIN,
    accent: VOLT_ACCENT,
    seed: 20261203,
  },
};

// ---- 时间轴（秒，设计时轴）。所有相位都从这里读。 ------------------------------------------
const T = {
  reveal: 0.22, // 法印虚线环从顶部两侧扫出点亮
  darkStart: 0.46, // 场景压暗开始
  darkEnd: 0.66, // 压暗最深
  veilOff: 0.75, // 压暗在主闪帧收起（0.75→0.77 淡出）
  leader: 0.46, // 顶部先导开始下落
  streamer: 0.62, // 法印上空流开始上爬
  first: 0.76, // 主闪击
  second: 1.04, // 第一次复闪
  third: 1.26, // 第二次复闪
  dartLead: 0.06, // 复闪前多少秒通道里开始有电光下窜
  scorch: 1.51, // 通道开始崩解（最后一击 + 0.25）
  fadeStart: 2.3, // 整体淡出开始
  fadeEnd: 2.98, // 整体淡出结束（3.0s 为空帧）
  end: 3,
};
const STROKES = [
  { t: T.first, k: 1 },
  { t: T.second, k: 0.8 },
  { t: T.third, k: 0.55 },
];
const FLICK = [1, 0.72, 0.3, 0.95, 0.5, 0.8, 0.22];
/** 上游同款亮度闪烁：按 30fps 帧号查 FLICK（确定性，可 seek）。 */
const level = (a) => (a < 0 ? 0 : FLICK[Math.floor(a * 30 + 1e-4)] ?? 0);

// 设计空间以画布中心为原点：canvas (480,430) → local (0,160)
const STRIKE = { x: 0, y: 160 };
const TOP = { x: 0, y: -240 };
const MEET = { x: 0, y: STRIKE.y - 58 }; // 先导与上行流光交汇的高度（local 102）
const RX = 92; // 法印椭圆半长轴（远看也要读得出「地面目标法印」）
const SY = 0.30; // 地面透视压扁（y 方向只有 x 的 0.30 倍）
const REACH = 130; // 地纹水平扩散半径
const SPAN_Y = STRIKE.y - TOP.y; // 通道纵向长度（400）

// ============================================================================================
// 纯几何工具（模块级；只吃 rng/常量，不碰 DOM）
// ============================================================================================
/** 角度距 c 的归一化距离 [0,1]（用于法印从顶部两侧扫出的 reveal）。 */
const angDist = (a, c = -Math.PI / 2) => {
  let d = (a - c) % TAU;
  if (d < 0) d += TAU;
  if (d > Math.PI) d = TAU - d;
  return d / Math.PI;
};

/** 椭圆采样成点列（renderer 只依赖 Path2D，不额外提供 arc 图元）。 */
function ellipsePoints(cx, cy, rx, ry, n, a0 = 0, span = TAU) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * span;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}

/**
 * 大结构折线 + 细碎折角（中点位移）。
 *
 * 中点位移的振幅逐级衰减（0.55），所以同时有「少而大的折角」和边缘的细碎抖动——
 * 这正是卡通闪电的读法：远看是一道大锯齿，近看边缘毛糙。y 单调（先导分段裁剪依赖它）。
 */
function midpointPath(rng, x0, y0, x1, y1, jag, target) {
  let pts = [[x0, y0], [x1, y1]];
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  let amp = len * jag;
  while (pts.length < target && pts.length < 256) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const off = (rng() * 2 - 1) * amp;
      next.push(
        [(ax + bx) * 0.5 - ((by - ay) / l) * off, (ay + by) * 0.5 + ((bx - ax) / l) * off],
        [bx, by],
      );
    }
    pts = next;
    amp *= 0.55;
  }
  return pts;
}

/**
 * 一道闪电：1 根主干 + 3 根向下外侧分叉（各带 1 根小分叉），总共 5–8 条路径。
 * 返回 [{ pts, w }]，主干 w=1、主分叉 0.6、小分叉 0.33。
 */
function buildBolt(rng) {
  const trunk = midpointPath(rng, TOP.x, TOP.y, STRIKE.x, STRIKE.y, 0.13, 22);
  const paths = [{ pts: trunk, w: 1 }];
  const anchors = [3, 8, 14];
  for (let b = 0; b < anchors.length; b++) {
    const si = Math.min(trunk.length - 2, anchors[b] + ((rng() * 3) | 0));
    const [sx, sy] = trunk[si];
    const side = rng() < 0.5 ? -1 : 1;
    const a = Math.PI / 2 + side * (0.5 + rng() * 0.65);
    const len = 88 + rng() * 82;
    addBranch(rng, sx, sy, a, len, 0.6, 0, paths);
  }
  return paths;
}

/** 从 (sx,sy) 向下外侧长一根分叉；depth<1 时再分出 1 根更细的小分叉。 */
function addBranch(rng, sx, sy, a, len, w, depth, out) {
  const ex = sx + Math.cos(a) * len;
  const ey = sy + Math.sin(a) * len;
  const pts = midpointPath(rng, sx, sy, ex, ey, 0.22, 9);
  out.push({ pts, w });
  if (depth < 1 && rng() < 0.55) {
    const m = pts[Math.floor(pts.length * (0.3 + rng() * 0.35))];
    const side = rng() < 0.5 ? -1 : 1;
    const a2 = Math.PI / 2 + side * (0.55 + rng() * 0.7);
    addBranch(rng, m[0], m[1], a2, len * (0.35 + rng() * 0.25), w * 0.55, depth + 1, out);
  }
  return out;
}

/** 分叉裁剪：不越出设计画布左右、不穿到更远处；主干保留完整（保证 TOP→STRIKE 两端锚点）。 */
function keepBolt(paths) {
  const out = [];
  for (const q of paths) {
    if (q.w >= 1) {
      out.push(q);
      continue;
    }
    const pts = [];
    for (const p of q.pts) {
      if (Math.abs(p[0]) > 425 || p[1] > STRIKE.y + 3 || p[1] < TOP.y - 10) break;
      pts.push(p);
    }
    if (pts.length > 4) out.push({ w: q.w, pts });
  }
  return out;
}

/**
 * 漂移变体：同一道主干在中间弯出不同形状（复闪用），但两端仍严格落在 TOP / STRIKE。
 * 位移 = dx·sin(π·(y-TOP)/(STRIKE-TOP))：y=TOP 与 y=STRIKE 时都为 0。
 */
function driftBolt(paths, dx) {
  return paths.map((q) => ({
    w: q.w,
    pts: q.pts.map(([x, y]) => [x + dx * Math.sin((Math.PI * (y - TOP.y)) / SPAN_Y), y]),
  }));
}

/** 把点列截到 y ≤ yMax，并在边界处插值出精确的触点（先导分段下探用）。 */
function clipAtY(pts, yMax) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p[1] > yMax) {
      if (i > 0) {
        const a = pts[i - 1];
        const k = (yMax - a[1]) / (p[1] - a[1] || 1);
        out.push([a[0] + (p[0] - a[0]) * k, yMax]);
      }
      return out;
    }
    out.push(p);
  }
  return out;
}

/**
 * Lichtenberg 地纹：6 条主枝 + 子枝，全部从落点 (0,0) 出发，落在压扁的地面椭圆上
 * （y 位移只有 x 的 SY 倍），所以读作「地上的裂纹」而不是空中的闪电。
 * 返回 [{ pts: [[x, y, d], ...], w }]，d 是离落点的行进距离（配合 front 生长）。
 */
function growCracks(rng) {
  const out = [];
  const grow = (x0, y0, a, len, w, depth) => {
    const pts = [[x0, y0, 0]];
    let x = x0;
    let y = y0;
    let d = 0;
    let guard = 0;
    while (d < len && guard++ < 160) {
      a += (rng() * 2 - 1) * (0.5 / (1 + depth * 0.8));
      const stp = 3.4 * (0.65 + rng() * 0.7);
      x += Math.cos(a) * stp;
      y += Math.sin(a) * stp * SY;
      d += stp;
      pts.push([x, y, d]);
      if (depth < 2 && pts.length > 5 && rng() < 0.11) {
        grow(
          x,
          y,
          a + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.7),
          (len - d) * (0.3 + rng() * 0.35),
          w * 0.62,
          depth + 1,
        );
      }
    }
    out.push({ pts, w });
  };
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 === 0 ? (rng() - 0.5) * 1.1 : Math.PI + (rng() - 0.5) * 1.1;
    grow(0, 0, dir, REACH * (0.55 + rng() * 0.45), i % 3 === 0 ? 1.2 : 1, 0);
  }
  return out;
}

/**
 * 创建一条特效实例。
 * @param {{palette?: string[], accent?: string[], seed?: number, duration?: number}} [o]
 * @returns {{duration: number, draw(r, t): void}}
 */
export function create(o = {}) {
  const main = o.palette?.length ? o.palette : meta.options.palette;
  const accent = o.accent?.length ? o.accent : meta.options.accent;
  const seed = (o.seed ?? meta.options.seed) | 0;
  const D = o.duration ?? meta.duration;
  const rate = meta.duration / D; // 宿主改时长时按比例缩放内部时间轴

  // 颜色只从两条 ramp 取；换 palette = 换两条数组，代码零改动。
  const C = {
    ink: rampColor(main, 0),
    deep: rampColor(main, 0.14),
    body: rampColor(main, 0.36),
    mid: rampColor(main, 0.52),
    hot: rampColor(main, 0.7),
    hot2: rampColor(main, 0.86),
    pale: rampColor(main, 0.95),
    white: rampColor(main, 1),
    rim: rampColor(accent, 0.42),
    rimMid: rampColor(accent, 0.62),
    rimHot: rampColor(accent, 0.8),
    rimWhite: rampColor(accent, 1),
  };
  /** 焦痕/地纹的冷却色阶：T 从 0（冷）到 1（白热）映射到 main ramp 的暗→亮。 */
  const HEAT = Array.from({ length: 17 }, (_, i) => rampColor(main, 0.08 + 0.92 * (i / 16)));
  const heatColor = (Tv) => HEAT[Math.round(clamp(Tv) * 16)];
  /** 光晕点只用 4 个量化色（减少 glow 贴图颜色种类/每帧贴图创建数）。 */
  const HEAT_GLOW = [rampColor(main, 0.32), rampColor(main, 0.5), rampColor(main, 0.7), rampColor(main, 0.9)];
  const heatGlow = (Tv) => HEAT_GLOW[Math.round(clamp(Tv) * 3)];

  // ============================================================================================
  // 创建期：几何 + 粒子表（确定性；绘制期零随机，只有 rand(seed, frame, ...) 这种无状态抽样）
  // ============================================================================================
  const rnd = mulberry32(seed * 7 + 3);
  // 主干从 TOP 到 STRIKE；两道漂移变体两端仍严格落在 TOP / STRIKE（复闪形状不同、落点相同）
  const mainBolt = keepBolt(buildBolt(rnd));
  const bolts = [mainBolt, driftBolt(mainBolt, 92), driftBolt(mainBolt, -130)];
  const trunk = mainBolt[0].pts;
  // 最后一击后通道从顶部向下逐段崩解：每段的消失时刻（与上游同式，y 归一化到 TOP→STRIKE）
  const gone = trunk.map(([, y], i) =>
    T.scorch + 0.75 * (0.55 * rand(seed, i, 5) + 0.45 * clamp((y - TOP.y) / SPAN_Y)));
  const cracks = growCracks(rnd);

  /** 卡通星爆的长短尖刺（预生成；长刺远、短刺近，读作爆发而不是雪花）。 */
  const starSpikes = Array.from({ length: 24 }, (_, i) => {
    const q = rand(seed, i, 31);
    return i % 2 ? 0.2 + q * 0.14 : 0.72 + q * 0.42;
  });

  /** 落点放射线（方向/长度/粗细固定；颜色按 tint 从两条 ramp 取）。 */
  const rays = Array.from({ length: 10 }, (_, i) => ({
    a: (i / 10) * TAU + (rand(seed, i, 41) - 0.5) * 0.6,
    r0: 46 + rand(seed, i, 42) * 26,
    len: 58 + rand(seed, i, 43) * 92,
    w: 2 + rand(seed, i, 44) * 3.2,
    delay: rand(seed, i, 45) * 0.05,
    tint: rand(seed, i, 46),
  }));

  /** 手绘烟团：普通混合的径向渐变，用 main 暗阶；主闪后上飘扩散。 */
  const smoke = Array.from({ length: 7 }, (_, i) => ({
    ang: rand(seed, i, 21) * TAU,
    dist: 8 + rand(seed, i, 22) * 40,
    rise: 34 + rand(seed, i, 23) * 60,
    delay: rand(seed, i, 24) * 0.3,
    size: 18 + rand(seed, i, 25) * 22,
    tint: rampColor(main, 0.05 + rand(seed, i, 26) * 0.1),
  }));

  /** 每次闪击一批粒子（创建期一次生成；born 在 draw 时显式传该次闪击时刻）。 */
  const batches = STROKES.map((s, i) => {
    const k = s.k;
    const n = (base) => Math.max(2, Math.round(base * k));
    const sparks = createParticles({
      count: n(64),
      seed: seed + 101 + i * 17,
      at: STRIKE,
      spread: 8,
      angle: [-Math.PI * 0.98, -Math.PI * 0.02],
      speed: [120 * (0.7 + 0.3 * k), 520 * (0.65 + 0.35 * k)],
      gravity: 640,
      drag: 1.9,
      life: [0.3, 0.8],
      delay: [0, 0.035],
      size: [2.2, 8],
      sizeEnd: 0.16,
      colors: [C.white, C.hot2, C.rimWhite],
      streak: 0.032,
      alpha: 1,
    });
    const embers = createParticles({
      count: n(16),
      seed: seed + 202 + i * 17,
      at: STRIKE,
      spread: 26,
      angle: [-Math.PI * 0.92, -Math.PI * 0.08],
      speed: [26, 120],
      gravity: -150,
      drag: 1.7,
      life: [0.55, 1.15],
      delay: [0, 0.26],
      size: [1.6, 4.6],
      sizeEnd: 0.4,
      colors: [C.hot, C.rimHot],
      flicker: 0.5,
      alpha: 1,
    });
    const grit = createParticles({
      count: n(16),
      seed: seed + 303 + i * 17,
      at: STRIKE,
      spread: 10,
      angle: [-Math.PI * 0.95, -Math.PI * 0.05],
      speed: [90, 280],
      gravity: 900,
      drag: 1.2,
      life: [0.3, 0.7],
      delay: [0, 0.04],
      size: [1.6, 4.2],
      sizeEnd: 0.25,
      colors: [C.hot2, C.rimHot],
      streak: 0, // 碎屑不拖尾：小颗粒只留光点，避免暗底上糊成细线
      alpha: 1,
    });
    const dust = createParticles({
      count: n(10),
      seed: seed + 404 + i * 17,
      at: STRIKE,
      spread: 16,
      angle: [-Math.PI * 0.9, -Math.PI * 0.1],
      speed: [30, 120],
      gravity: 140,
      drag: 2.4,
      life: [0.4, 0.95],
      delay: [0, 0.18],
      size: [5, 13],
      sizeEnd: 1.5,
      colors: [C.deep, C.body, C.mid],
      alpha: 0.5,
    });
    return { sparks, embers, grit, dust };
  });

  // ============================================================================================
  // 时间轴查询（都是 tt 的纯函数）
  // ============================================================================================
  const chargeAt = (tt) => clamp(tt / T.first) ** 1.5;
  const heatAt = (tt) => {
    let h = 0;
    for (const s of STROKES) {
      if (tt < s.t) continue;
      h = Math.max(h, s.k * clamp(1 - (tt - s.t) / 1.6) ** 1.4);
    }
    return h;
  };
  const strokeAt = (tt) => {
    for (let i = STROKES.length - 1; i >= 0; i--) {
      if (tt >= STROKES[i].t) {
        return { i, s: STROKES[i], a: tt - STROKES[i].t, k: level(tt - STROKES[i].t) * STROKES[i].k };
      }
    }
    return null;
  };

  // ============================================================================================
  // 绘制：场景压暗（普通混合；放在法印/闪电之前，主闪帧收起）
  // ============================================================================================
  function drawVeil(r, tt) {
    const dark = 0.42 * smooth(T.darkStart, T.darkEnd, tt) * (1 - smooth(T.veilOff, T.veilOff + 0.02, tt));
    if (dark <= 0.012) return;
    r.save();
    r.blend("normal");
    r.alpha(dark);
    // 半径收到 480：画布四角在渐变半径之外 → 边缘 alpha 归 0，整层不会变成实心色块
    r.ctx.fillStyle = r.radial(0, -40, 20, 480, [
      [0, C.ink, 1],
      [0.6, C.ink, 0.5],
      [1, C.ink, 0],
    ]);
    r.ctx.fillRect(-486, -276, 972, 552);
    r.restore();
  }

  // ============================================================================================
  // 绘制：地面法印（分远/近两半，近半在闪电之后画，让闪电像插进地面）
  // ============================================================================================
  function drawSigilHalf(r, tt, near) {
    const burnt = tt > T.first ? tt - T.first : -1;
    if (burnt > 0.45) return;
    const a0 = burnt < 0 || burnt < 0.07 ? 1 : 1 - (burnt - 0.07) / 0.38;
    if (a0 <= 0.01) return;
    const hot = burnt >= 0 && burnt < 0.07;
    const k = chargeAt(tt);
    const reveal = clamp(tt / T.reveal);
    const spin = tt * 0.85;
    const glowK = 0.4 + 0.6 * k;
    const onNear = (a) => (Math.sin(a) >= 0) === near;

    r.blend("add");
    // ---- 地面光池 + 外圈余光：让法印在暗底上有「在地上发光」的存在感 ----
    if (!near) {
      groundEllipseFill(r, 0, STRIKE.y, 150, 54, [
        [0, C.mid, 0.22 + 0.2 * k],
        [0.6, C.body, 0.11],
        [1, C.deep, 0],
      ], a0 * glowK, "add");
      r.glow(0, STRIKE.y - 4, 96 + 40 * k, C.hot, 0.16 + 0.24 * k);
    }
    if (reveal > 0.2) {
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TAU + spin * 0.7;
        if (!onNear(a) || angDist(a) > reveal) continue;
        const rr = RX + 18;
        const pts = [];
        for (let j = 0; j <= 2; j++) {
          const aa = a + j * 0.06;
          pts.push([Math.cos(aa) * rr, STRIKE.y + Math.sin(aa) * rr * SY]);
        }
        r.stroke(r.path(pts, false), {
          w: 2.6,
          color: near ? C.rim : C.hot,
          alpha: a0 * glowK * 0.3,
          cap: "round",
          blend: "add",
        });
      }
    }
    // ---- 环状虚线：22 段，从顶部两侧按角度距离扫出点亮 ----
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * TAU + spin;
      if (!onNear(a) || angDist(a) > reveal) continue;
      const pts = [];
      for (let j = 0; j <= 3; j++) {
        const aa = a + j * 0.042;
        pts.push([Math.cos(aa) * RX, STRIKE.y + Math.sin(aa) * RX * SY]);
      }
      const col = hot ? C.white : near ? (k > 0.6 ? C.hot2 : C.hot) : (k > 0.6 ? C.hot : C.mid);
      r.stroke(r.path(pts, false), {
        w: near ? 5.2 : 4,
        color: col,
        alpha: a0 * glowK * (near ? 1 : 0.85),
        cap: "round",
        blend: "add",
      });
      if (i % 2 === 0) r.glow(pts[1][0], pts[1][1], 12 + 10 * k, C.mid, 0.2 * k * a0);
    }
    // ---- 4 个十字刻度（法印转满一圈后出现） ----
    if (reveal >= 0.999) {
      for (let j = 0; j < 4; j++) {
        const a = -spin * 0.5 + (j * TAU) / 4 + Math.PI / 4;
        if (!onNear(a)) continue;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const col = hot ? C.white : near ? C.hot2 : C.hot;
        r.stroke(
          r.line(c * (RX - 11), STRIKE.y + s * (RX - 11) * SY, c * (RX + 11), STRIKE.y + s * (RX + 11) * SY),
          { w: 4, color: col, alpha: a0 * glowK * 0.9, cap: "round", blend: "add" },
        );
      }
    }
    // ---- 内环：一圈小光点（反方向慢转） ----
    if (tt > 0.3) {
      const ia = clamp((tt - 0.3) / 0.12) * a0;
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * TAU - spin * 0.6;
        if (!onNear(a)) continue;
        r.glow(
          Math.cos(a) * 44,
          STRIKE.y + Math.sin(a) * 44 * SY,
          4.6 + 2.4 * k,
          near ? C.hot2 : C.mid,
          ia * glowK * 0.9,
        );
      }
    }
    // ---- 中心符心脉冲（只画近半，压在最前） ----
    if (near) {
      const pulse = 0.6 + 0.4 * Math.sin(tt * (10 + 30 * k));
      const col = hot || k > 0.5 ? C.white : C.hot2;
      const rr = 5 + 4 * k + pulse * 2;
      r.fill(r.path([[0, STRIKE.y - rr], [rr * 0.9, STRIKE.y], [0, STRIKE.y + rr], [-rr * 0.9, STRIKE.y]]), {
        color: col,
        alpha: a0 * (0.5 + 0.5 * k),
        blend: "add",
      });
      r.glow(0, STRIKE.y, 14 + 14 * k, C.hot2, (0.25 + 0.4 * k * pulse) * a0);
      for (let j = 0; j < 4; j++) {
        const a = (j * TAU) / 4 + Math.PI / 4 + spin * 0.4;
        r.stroke(
          r.line(
            Math.cos(a) * (rr + 3),
            STRIKE.y + Math.sin(a) * (rr + 3) * SY,
            Math.cos(a) * (rr + 3 + 4 + 3 * pulse),
            STRIKE.y + Math.sin(a) * (rr + 3 + 4 + 3 * pulse) * SY,
          ),
          { w: 2, color: C.hot2, alpha: a0 * 0.55 * (0.5 + 0.5 * pulse), cap: "round", blend: "add" },
        );
      }
    }
  }

  // ============================================================================================
  // 绘制：法印升起的细碎静电弧（0.15–0.76s，无状态 rand(seed, frame) → 可 seek）
  // ============================================================================================
  function drawChargeArcs(r, tt) {
    if (tt < 0.15 || tt >= T.first) return;
    const k = chargeAt(tt);
    const f = Math.floor(tt * 30);
    const n = Math.round(2 + 6 * k);
    r.blend("add");
    for (let i = 0; i < n; i++) {
      const a = rand(seed, 61, f, i) * TAU;
      const bx = Math.cos(a) * RX * (0.55 + 0.45 * rand(seed, 62, f, i));
      const by = STRIKE.y + Math.sin(a) * RX * SY;
      const len = (8 + 22 * k) * (0.6 + 0.6 * rand(seed, 63, f, i));
      const drift = (rand(seed, 64, f, i) - 0.5) * 16;
      const pts = [];
      for (let j = 0; j <= 4; j++) {
        const v = j / 4;
        pts.push([
          bx + drift * v + (rand(seed, 65, f, i, j) - 0.5) * 10 * Math.sin(Math.PI * v),
          by - len * v,
        ]);
      }
      r.stroke(r.path(pts, false), {
        w: 2.2,
        color: i % 3 === 0 ? C.white : C.rimHot,
        alpha: (0.4 + 0.5 * k) * (0.5 + 0.5 * rand(seed, 66, f, i)),
        cap: "round",
        blend: "add",
      });
      const tip = pts[4];
      r.glow(tip[0], tip[1], 9, C.rimMid, 0.5 * k);
    }
    r.glow(0, STRIKE.y - 2, 56, C.mid, 0.14 + 0.3 * k);
  }

  // ============================================================================================
  // 绘制：顶部先导闪电（分段下探到 MEET，最新一段更亮、带小分叉与光晕）
  // ============================================================================================
  function drawLeader(r, tt, endFade) {
    if (tt < T.leader || tt >= T.first) return;
    const u = clamp((tt - T.leader) / (T.first - T.leader));
    const step = Math.min(9, Math.floor(u * 9) + 1);
    const fresh = 1 - ((u * 9) % 1);
    const yReach = TOP.y + (MEET.y - TOP.y) * (step / 9) ** 1.2;
    const yPrev = step <= 1 ? TOP.y : TOP.y + (MEET.y - TOP.y) * ((step - 1) / 9) ** 1.2;
    r.blend("add");
    let tip = null;
    for (const q of bolts[0]) {
      const clipped = clipAtY(q.pts, yReach);
      if (clipped.length < 2) continue;
      const isTrunk = q.w >= 1;
      const oldPts = [];
      const youngPts = [];
      for (const p of clipped) {
        if (p[1] <= yPrev) oldPts.push(p);
        else youngPts.push(p);
      }
      if (oldPts.length > 1) {
        const old = r.path(oldPts, false);
        r.stroke(old, {
          w: isTrunk ? 16 : 9,
          color: C.body,
          alpha: 0.18 * endFade,
          cap: "round",
          join: "round",
          blend: "add",
        });
        r.stroke(old, {
          w: isTrunk ? 4.4 : 2.6,
          color: C.hot,
          alpha: 0.8 * endFade,
          cap: "round",
          join: "round",
          blend: "add",
        });
      }
      if (youngPts.length > 1) {
        if (oldPts.length) youngPts.unshift(oldPts[oldPts.length - 1]);
        const young = r.path(youngPts, false);
        r.stroke(young, {
          w: isTrunk ? 6.5 : 3.2,
          color: fresh > 0.45 ? C.hot2 : C.hot,
          alpha: (0.45 + 0.55 * fresh) * endFade,
          cap: "round",
          join: "round",
          blend: "add",
        });
        if (isTrunk) {
          r.stroke(young, {
            w: 2,
            color: C.white,
            alpha: (0.3 + 0.45 * fresh) * endFade,
            cap: "round",
            blend: "add",
          });
        }
      }
      if (isTrunk) {
        for (let i = 1; i < clipped.length - 1; i += 4) {
          r.glow(clipped[i][0], clipped[i][1], 7, C.mid, 0.14 * endFade);
        }
        tip = clipped[clipped.length - 1];
      }
    }
    if (tip) {
      r.glow(tip[0], tip[1], 10 + 8 * fresh, C.hot2, (0.4 + 0.4 * fresh) * endFade);
      r.glow(tip[0], tip[1], 26, C.mid, 0.22 * endFade);
    }
  }

  // ============================================================================================
  // 绘制：法印向上爬的上行流光（0.62–0.76s，与先导在 MEET 相遇并引出主闪）
  // ============================================================================================
  function drawStreamer(r, tt, endFade) {
    if (tt < T.streamer || tt >= T.first) return;
    const u = clamp((tt - T.streamer) / (T.first - T.streamer));
    const tipY = STRIKE.y - (STRIKE.y - MEET.y) * ease.outCubic(u);
    const f = Math.floor(tt * 30);
    const pts = [];
    for (let i = 0; i <= 7; i++) {
      const v = i / 7;
      pts.push([
        (rand(seed, 77, f, i) - 0.5) * 16 * Math.sin(Math.PI * v),
        STRIKE.y + (tipY - STRIKE.y) * v,
      ]);
    }
    r.blend("add");
    r.stroke(r.path(pts, false), { w: 10, color: C.mid, alpha: 0.22 * endFade, cap: "round", blend: "add" });
    r.stroke(r.path(pts, false), { w: 3.6, color: C.hot2, alpha: 0.85 * endFade, cap: "round", blend: "add" });
    r.stroke(r.path(pts, false), { w: 1.5, color: C.white, alpha: 0.9 * endFade, cap: "round", blend: "add" });
    const tip = pts[pts.length - 1];
    r.glow(tip[0], tip[1], 10 + 8 * u, C.white, 0.55 * endFade);
    r.glow(tip[0], tip[1], 28, C.hot2, 0.32 * endFade);
  }

  // ============================================================================================
  // 绘制：落点焦痕（深色椭圆；白热中心在 drawScorchHeat 里单独叠，好让地纹压在上层）
  // ============================================================================================
  /**
   * 贴地椭圆光斑：椭圆 Path + 圆形 radial 渐变裁剪。刻意不做 scale(1, SY) 的非均匀变换——
   * 实测非均匀变换下的渐变光栅化在 headless Chrome 上会偶发 1–2/255 的跨实例差异，
   * 会破坏「同 t 逐字节一致」的 seek 检查。
   */
  function groundEllipseFill(r, cx, cy, rx, ry, stops, alpha, blend = "add") {
    r.fill(r.path(ellipsePoints(cx, cy, rx, ry, 22)), {
      gradient: r.radial(cx, cy, 0, Math.max(rx, 1), stops),
      alpha,
      blend,
    });
  }

  function drawScorchBase(r, tt, endFade) {
    if (tt < T.first) return;
    r.blend("normal");
    groundEllipseFill(r, 0, STRIKE.y, 48, 15.5, [
      [0, C.ink, 0.96],
      [0.6, C.deep, 0.9],
      [1, C.deep, 0],
    ], endFade, "normal");
  }

  function drawScorchHeat(r, tt, T0, endFade) {
    if (T0 <= 0.02) return;
    const hl = clamp(T0 * 1.8);
    const gx = 26 + 16 * clamp(T0 * 1.5);
    r.blend("add");
    groundEllipseFill(r, 0, STRIKE.y, gx, gx * 0.34, [
      [0, C.white, 0.5 * hl],
      [0.38, C.hot2, 0.3 * hl],
      [1, C.deep, 0],
    ], endFade);
    r.glow(0, STRIKE.y, 64 + 46 * T0, C.hot, 0.24 * T0 * endFade);
  }

  // ============================================================================================
  // 绘制：地面 Lichtenberg 地纹（随 front 生长；尖端发白，冷却经 main ramp 变暗成焦痕）
  // ============================================================================================
  function drawCracks(r, tt, cur, T0, endFade) {
    if (tt < T.first) return;
    const front = REACH * ease.outCubic(clamp((tt - T.first) / 0.35));
    const arcK = cur && cur.a < 0.14 ? cur.s.k * (1 - cur.a / 0.14) : 0;
    // 1) 焦痕底：暗色裂口（始终在）
    r.blend("normal");
    for (let bi = 0; bi < cracks.length; bi++) {
      const br = cracks[bi];
      const pts = [];
      for (const p of br.pts) {
        if (p[2] > front) break;
        pts.push([p[0], STRIKE.y + p[1]]);
      }
      if (pts.length < 2) continue;
      r.stroke(r.path(pts, false), {
        w: br.w >= 1 ? 6 : 3.6,
        color: C.ink,
        alpha: 0.95 * endFade,
        cap: "round",
        join: "round",
      });
    }
    // 2) 冷却后裂口仍是 main 暗阶的「焦紫」，保证衰减阶段读得出地纹
    r.blend("add");
    for (let bi = 0; bi < cracks.length; bi++) {
      const br = cracks[bi];
      const pts = [];
      for (const p of br.pts) {
        if (p[2] > front) break;
        pts.push([p[0], STRIKE.y + p[1]]);
      }
      if (pts.length < 2) continue;
      r.stroke(r.path(pts, false), {
        w: br.w >= 1 ? 2.6 : 1.6,
        color: C.mid,
        alpha: 0.62 * endFade,
        cap: "round",
        join: "round",
        blend: "add",
      });
    }
    // 3) 热度色带：按距离分段取冷却色；新长出的尖端发白/强调色
    for (let bi = 0; bi < cracks.length; bi++) {
      const br = cracks[bi];
      const vis = [];
      for (const p of br.pts) {
        if (p[2] > front) break;
        vis.push(p);
      }
      if (vis.length < 3) continue;
      const freshTip = front < REACH - 0.5 && vis[vis.length - 1][2] > front - 9;
      const CH = 8;
      for (let j = 0; j < vis.length - 1; j += CH) {
        const e = Math.min(vis.length, j + CH + 1);
        const mid = vis[Math.min(vis.length - 1, j + (CH >> 1))];
        const q = mid[2] / REACH;
        const noise = rand(seed, bi, j, 9);
        const Tv = T0 * (1.15 - q) * (br.w < 1 ? 0.82 : 1) - noise * 0.26;
        const tip = freshTip && e >= vis.length;
        if (!tip && Tv < 0.04) continue;
        const pts = [];
        for (let k = j; k < e; k++) pts.push([vis[k][0], STRIKE.y + vis[k][1]]);
        const col = tip || (arcK > 0.3 && noise < 0.85)
          ? (q < 0.55 ? C.white : C.rimWhite)
          : heatColor(Tv);
        r.stroke(r.path(pts, false), {
          w: (tip ? 4 : 2.3 + 2 * br.w) * (0.8 + 0.2 * clamp(Tv + 0.2)),
          color: col,
          alpha: (tip ? 0.95 : 0.36 + 0.58 * clamp(Tv)) * endFade,
          cap: "round",
          join: "round",
          blend: "add",
        });
        if (!tip && Tv > 0.14 && j % 16 === 0) {
          r.glow(mid[0], STRIKE.y + mid[1], 12 + 8 * br.w, heatGlow(Tv + 0.15), 0.3 * Tv * endFade);
        }
      }
      if (freshTip) {
        const tp = vis[vis.length - 1];
        r.glow(tp[0], STRIKE.y + tp[1], 16, C.rimWhite, 0.62 * endFade);
        r.glow(tp[0], STRIKE.y + tp[1], 7, C.white, 0.85 * endFade);
      }
    }
    if (T0 > 0.1) {
      r.glow(0, STRIKE.y, 78 + 42 * T0, heatGlow(0.55 + 0.35 * T0), 0.24 * T0 * endFade);
    }
  }

  // ============================================================================================
  // 绘制：每次闪击沿地纹重新奔跑的电弧
  // ============================================================================================
  function drawCrackleArcs(r, tt, cur, endFade) {
    if (!cur || cur.a >= 0.4) return;
    const fadeK = 1 - cur.a / 0.4;
    const run = cur.i === 0
      ? REACH * ease.outCubic(clamp(cur.a / 0.35))
      : REACH * clamp(cur.a / 0.22);
    const f = Math.floor(tt * 30);
    const sK = cur.s.k;
    r.blend("add");
    for (let bi = 0; bi < cracks.length; bi++) {
      const br = cracks[bi];
      if (br.w < 1 && rand(seed, 92, f, bi) < 0.45) continue;
      if (rand(seed, 91, f, bi) < 0.35) continue;
      let j1 = br.pts.findIndex((p) => p[2] > run);
      if (j1 < 0) j1 = br.pts.length;
      const j0 = Math.max(0, j1 - 11);
      if (j1 - j0 < 3) continue;
      const pts = [];
      for (let k = j0; k < j1; k++) {
        const p = br.pts[k];
        pts.push([
          p[0] + (rand(seed, 93, f, bi, k) - 0.5) * 5,
          STRIKE.y + p[1] - 2.5 - rand(seed, 94, f, bi, k) * 3,
        ]);
      }
      r.stroke(r.path(pts, false), {
        w: 2.4,
        color: C.white,
        alpha: (0.15 + 0.7 * fadeK) * endFade * sK,
        cap: "round",
        blend: "add",
      });
      const tip = pts[pts.length - 1];
      r.glow(tip[0], tip[1], 13, C.rimWhite, 0.55 * fadeK * sK * endFade);
    }
  }

  // ============================================================================================
  // 绘制：复闪前的「电光下窜」——沿下一道通道从上往下点亮一道头光
  // ============================================================================================
  function drawDart(r, tt, next, endFade) {
    const tr = bolts[STROKES.indexOf(next)][0].pts;
    const u = clamp((tt - (next.t - T.dartLead)) / T.dartLead);
    const i1 = Math.max(2, Math.floor(u * (tr.length - 1)));
    r.blend("add");
    r.stroke(r.path(tr.slice(0, i1 + 1), false), {
      w: 2.6,
      color: C.body,
      alpha: 0.6 * endFade,
      cap: "round",
      blend: "add",
    });
    const head = tr.slice(Math.max(0, i1 - 14), i1 + 1);
    r.stroke(r.path(head, false), {
      w: 2,
      color: C.hot2,
      alpha: 0.9 * endFade,
      cap: "round",
      blend: "add",
    });
    for (let i = 0; i < head.length; i += 4) {
      r.glow(head[i][0], head[i][1], 10, C.rimHot, 0.34 * endFade);
    }
    const tip = tr[i1];
    r.glow(tip[0], tip[1], 18, C.white, 0.5 * endFade);
  }

  // ============================================================================================
  // 绘制：完整闪电（暗描边剪影 → 加色宽光晕 → mid/hot 主体 → 白热核心 → 沿线光晕点）
  // ============================================================================================
  function drawBolt(r, shape, k, hero, endFade) {
    if (k <= 0.02) return;
    const tierOf = (q) => (q.w >= 1 ? 0 : q.w >= 0.5 ? 1 : 2);
    const wHalo = [38, 26, 15];
    const wInk = [32, 21, 14];
    const wBody = [16, 10, 6.5];
    const wHot = [8, 5, 3.3];
    const wCore = [2.2, 1.4, 1];
    const vis = (q) => q.w >= 1 || k >= 0.5;
    const ka = Math.sqrt(k); // 闪烁时保留粗细、只降亮度（否则只剩白芯、读作一根细线）
    const paths = shape.filter(vis);

    // 1) 宽而淡的加色光晕（宽描边 + 缓存光晕；不用 shadowBlur，见文件头说明）
    r.blend("add");
    for (const q of paths) {
      const tier = tierOf(q);
      if (tier === 2) continue;
      r.stroke(r.path(q.pts, false), {
        w: wHalo[tier], color: C.body, alpha: 0.07 * k * endFade, cap: "round", join: "round", blend: "add",
      });
      r.stroke(r.path(q.pts, false), {
        w: wHalo[tier] * 0.62, color: C.mid, alpha: 0.1 * k * endFade, cap: "round", join: "round", blend: "add",
      });
    }
    // 场景被照亮（缓存光晕贴图）
    r.glow(0, -40, 210, C.mid, 0.06 * k * endFade);
    r.glow(0, STRIKE.y - 4, 58 + 28 * k, C.hot, 0.12 * k * endFade);

    // 2) 暗描边剪影：夹在光晕与主体之间 → 外发光 / 暗边 / 饱和色带 / 白芯 四层清楚可读
    r.blend("normal");
    for (const q of paths) {
      r.stroke(r.path(q.pts, false), {
        w: wInk[tierOf(q)],
        color: C.ink,
        alpha: 0.98 * endFade * Math.min(1, k * 1.8),
        cap: "round",
        join: "round",
      });
    }
    r.blend("add");
    // 3) 主体色带：不透明饱和 mid（蓝紫）铺底读作色块 → hot 提亮 → 白芯
    for (const q of paths) {
      r.stroke(r.path(q.pts, false), {
        w: wBody[tierOf(q)],
        color: hero ? C.hot : C.mid,
        alpha: endFade,
        cap: "round",
        join: "round",
      });
    }
    r.blend("add");
    for (const q of paths) {
      r.stroke(r.path(q.pts, false), {
        w: wHot[tierOf(q)],
        color: hero ? C.hot2 : C.hot,
        alpha: 0.78 * ka * endFade,
        cap: "round",
        join: "round",
        blend: "add",
      });
    }
    // 4) 白热核心：细，不要糊成一团白
    for (const q of paths) {
      r.stroke(r.path(q.pts, false), {
        w: wCore[tierOf(q)],
        color: C.white,
        alpha: 0.85 * endFade,
        cap: "round",
        join: "round",
        blend: "add",
      });
    }
    // 5) 沿主干间隔的光晕点（便宜，读起来是辉光而不是均匀色管）
    const tp = shape[0].pts;
    for (let i = 2; i < tp.length - 1; i += 4) {
      const big = i % 12 === 0;
      r.glow(tp[i][0], tp[i][1], big ? 26 : 14, big ? C.mid : C.hot2, (big ? 0.16 : 0.1) * k * endFade);
    }
    for (let qi = 1; qi < shape.length; qi++) {
      if (!vis(shape[qi])) continue;
      const pts = shape[qi].pts;
      for (let i = 1; i < pts.length - 1; i += 5) {
        r.glow(pts[i][0], pts[i][1], 9, C.hot, 0.1 * k * endFade);
      }
    }
  }

  // ============================================================================================
  // 绘制：最后一击后的通道冷却 / 从顶部向下逐段崩解（崩解处飘小光点）
  // ============================================================================================
  function drawCoolingChannel(r, tt, cur, endFade) {
    const crumble = cur.i === STROKES.length - 1;
    const cool = clamp((cur.a - 0.23) / 0.45);
    const pts = bolts[cur.i][0].pts;
    const colors = [C.body, C.mid, C.hot, C.hot2];
    const widths = [2.8, 3.8, 4.8, 6.2];
    const bucketOf = (h) => (h > 0.7 ? 3 : h > 0.42 ? 2 : h > 0.18 ? 1 : 0);
    let run = null;
    const flush = () => {
      if (run && run.pts.length > 1) {
        r.stroke(r.path(run.pts, false), {
          w: widths[run.b],
          color: colors[run.b],
          alpha: (0.3 + 0.18 * run.b) * endFade,
          cap: "round",
          join: "round",
          blend: "add",
        });
      }
      run = null;
    };
    const hotDots = [];
    r.blend("add");
    for (let i = 0; i < pts.length - 1; i++) {
      if (crumble && tt >= gone[i]) {
        // 崩解处飘出的小光点（确定性 rand(seed, i, 6)）
        const age = tt - gone[i];
        if (age < 0.55 && rand(seed, i, 6) < 0.55) {
          r.glow(
            pts[i][0] - age * 6,
            pts[i][1] - age * 26,
            3.5 + 3 * (1 - age / 0.55),
            i % 3 === 0 ? C.white : C.hot2,
            0.55 * (1 - age / 0.55) * endFade,
          );
        }
        continue;
      }
      const h = crumble
        ? 1 - clamp((tt - T.third - 0.23) / Math.max(0.06, gone[i] - T.third - 0.23))
        : 1 - cool;
      const b = bucketOf(h);
      if (!run || run.b !== b) {
        flush();
        run = { b, pts: [[pts[i][0], pts[i][1]]] };
      }
      run.pts.push([pts[i + 1][0], pts[i + 1][1]]);
      if (i % 5 === 0 && h > 0.25) hotDots.push([pts[i][0], pts[i][1], h]);
    }
    flush();
    for (const [x, y, h] of hotDots) r.glow(x, y, 6 + 6 * h, C.mid, 0.16 * h * endFade);
  }

  // ============================================================================================
  // 绘制：闪击冲击（落点白闪 / 卡通星爆 / 放射线 / 冲击环）；中心严格在 STRIKE
  // ============================================================================================
  function drawImpact(r, tt, si, endFade) {
    const s = STROKES[si];
    const since = tt - s.t;
    if (since < 0 || since > 1.1) return;
    const k = s.k;

    // 1) 落点白闪（小而快，压扁成地面椭圆）
    const fl = 1 - clamp(since / 0.13);
    if (fl > 0.01) {
      const gr = 34 + 58 * ease.outCubic(clamp(since / 0.13));
      r.blend("add");
      groundEllipseFill(r, 0, STRIKE.y, gr, gr * 0.36, [
        [0, C.white, 0.38 * fl * k],
        [0.4, C.hot2, 0.22 * fl * k],
        [1, C.deep, 0],
      ], endFade);
    }

    // 2) 卡通星爆：细长尖刺 + 暗描边 + 白热核心（中心严格在 STRIKE；复闪整体更小更弱）
    const kk = 0.55 + 0.45 * k;
    const st = clamp(since / 0.28);
    const grow = 0.5 + 0.62 * ease.outBack(st);
    const shrink = 1 - 0.72 * ease.inCubic(clamp((since - 0.14) / (0.34 + 0.32 * k)));
    const burstFade = 1 - smooth(0.13 + 0.08 * k, 0.4 + 0.16 * k, since);
    const sc = grow * shrink;
    if (sc > 0.02 && burstFade > 0.01) {
      const pts = [];
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        const rr = starSpikes[i] * 70 * kk * sc;
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.74]);
      }
      const star = r.path(pts);
      r.save();
      r.translate(0, STRIKE.y);
      r.rotate(-0.24 + st * 0.32);
      r.blend("add");
      r.glow(0, 0, 96 * kk * sc, C.hot2, 0.22 * k * burstFade * endFade);
      r.blend("normal");
      r.fill(star, {
        gradient: r.radial(0, 0, 0, 72 * kk * sc, [
          [0, C.white, 1],
          [0.14, C.hot2, 1],
          [0.42, C.hot, 1],
          [0.76, C.mid, 1],
          [1, C.body, 1],
        ]),
        alpha: k * burstFade * endFade,
      });
      r.stroke(star, {
        w: 5 * (0.7 + 0.3 * k), color: C.ink, alpha: 0.92 * k * burstFade * endFade, join: "round",
      });
      r.blend("add");
      r.fill(star, {
        gradient: r.radial(0, 0, 0, 22 * kk * sc, [[0, C.white, 0.85], [1, C.white, 0]]),
        alpha: k * burstFade * endFade,
      });
      r.restore();
    }

    // 3) 放射线：短促、暗描边 + 实色主体（贴地读法：y 压到 0.62，向下的线自动收短）
    const rayFade = 1 - smooth(0.06, 0.34, since);
    if (rayFade > 0.01) {
      for (const ray of rays) {
        if (ray.tint < 0.42) continue; // 只用一半，避免「白色火柴棍」堆满画面
        if (si > 0 && ray.tint < 0.75) continue; // 复闪只留 1-2 根，弱于主闪
        const d = clamp((since - ray.delay) / 0.26);
        if (d <= 0 || d >= 1) continue;
        const r0 = ray.r0 + 14 * d;
        let r1 = r0 + ray.len * 0.45 * (0.55 + 0.6 * d) * (0.6 + 0.4 * k);
        const sa = Math.sin(ray.a) * 0.62;
        if (sa > 0.02) r1 = Math.min(r1, (250 - STRIKE.y) / sa + 24);
        const ca = Math.cos(ray.a);
        const x0 = ca * r0;
        const y0 = STRIKE.y + sa * r0;
        const x1 = ca * r1;
        const y1 = STRIKE.y + sa * r1;
        const w = ray.w * 0.62 * (1 - d * 0.5);
        r.blend("normal");
        r.stroke(r.line(x0, y0, x1, y1), {
          w: w + 4, color: C.ink, alpha: 0.85 * rayFade * k * endFade, cap: "round",
        });
        r.stroke(r.line(x0, y0, x1, y1), {
          w,
          color: ray.tint > 0.6 ? C.white : C.rimWhite,
          alpha: 0.9 * rayFade * k * endFade,
          cap: "round",
        });
      }
    }

    // 4) 地面冲击环：一圈细椭圆冲击环 + 3 道错位亮弧（复闪更小）
    const d = clamp(since / 0.36);
    if (d > 0 && d < 1) {
      const rad = lerp(16, si === 0 ? 152 : 62 + 22 * k, ease.outCubic(d));
      r.ring(0, STRIKE.y, rad, {
        w: lerp(6, 1.2, d),
        color: C.white,
        alpha: (1 - d) ** 1.8 * 0.42 * k * endFade,
        squash: 0.32,
        blur: 0,
      });
    }
    for (let j = 0; j < 3; j++) {
      const da = clamp((since - j * 0.025) / 0.32);
      if (da <= 0 || da >= 1) continue;
      const rad = lerp(34, si === 0 ? 206 : 108 + 18 * k, ease.outCubic(da));
      const a0 = j * 2.1 + since * 5;
      const pts = [];
      for (let q = 0; q <= 8; q++) {
        const a = a0 + (q / 8) * 1.05;
        pts.push([Math.cos(a) * rad, STRIKE.y + Math.sin(a) * rad * 0.32]);
      }
      r.stroke(r.path(pts, false), {
        w: lerp(7, 1.2, da),
        color: C.rimWhite,
        alpha: (1 - da) * 0.55 * k * endFade,
        cap: "round",
        blend: "add",
      });
    }
  }

  // ============================================================================================
  // 绘制：火星 / 余烬 / 碎屑 / 灰尘（每次闪击一批，born 显式传该次闪击时刻）
  // ============================================================================================
  function drawParticleBatch(r, tt, i, endFade) {
    const born = STROKES[i].t;
    if (tt < born) return;
    const b = batches[i];
    b.sparks.draw(r, tt, born, { gain: endFade });
    b.grit.draw(r, tt, born, { gain: endFade });
    b.embers.draw(r, tt, born, { gain: endFade });
    b.dust.draw(r, tt, born, { gain: endFade });
  }

  // ============================================================================================
  // 绘制：手绘烟团（普通混合径向渐变，用 main 暗阶；最后画，压在亮部上读作体积）
  // ============================================================================================
  function drawSmoke(r, tt, endFade) {
    const since = tt - T.first;
    if (since < 0) return;
    r.blend("normal");
    for (const p of smoke) {
      const d = clamp((since - p.delay) / 1.5);
      if (d <= 0 || d >= 1) continue;
      const e = ease.outCubic(d);
      const dist = p.dist + e * 36;
      const x = Math.cos(p.ang) * dist;
      const y = STRIKE.y + Math.sin(p.ang) * dist * 0.35 - e * p.rise;
      const rr = p.size * (0.5 + e * 1.5);
      const a = (1 - d) ** 1.3 * 0.17 * endFade;
      r.fill(r.path(ellipsePoints(x, y, rr, rr * 0.72, 14)), {
        gradient: r.radial(x, y - rr * 0.15, 0, rr, [
          [0, p.tint, a],
          [0.55, C.deep, a * 0.6],
          [1, C.ink, 0],
        ]),
      });
    }
  }

  // ============================================================================================
  // 绘制：屏幕空间收尾（短促全屏闪 ≤0.10 + 轻微强调色顶部余辉，不盖主体）
  // ============================================================================================
  function drawScreen(r, tt, endFade) {
    // 全屏白闪：只保留主闪首 0.05s、alpha ≤ 0.08；复闪不闪全屏（避免整层 canvas 铺满）
    const a = tt - T.first;
    if (a >= 0 && a < 0.05) {
      const af = 0.08 * (1 - a / 0.05) ** 1.2 * endFade;
      if (af > 0.003) r.screenFlash(C.pale, af);
    }
    // 顶部强调色余辉：用缓存光晕贴图（不是整屏渐变填充），只亮画面上方
    let ag = 0;
    for (const s of STROKES) {
      const d = tt - s.t;
      if (d >= 0) ag = Math.max(ag, s.k * (1 - clamp(d / 0.85)) ** 1.8);
    }
    ag *= endFade;
    if (ag > 0.01) {
      r.blend("add");
      r.glow(r.w / 2, -30, r.w * 0.22, C.rim, 0.1 * ag);
      r.glow(r.w / 2, -70, r.w * 0.13, C.rimMid, 0.07 * ag);
    }
  }

  // ============================================================================================
  // 主绘制：只读 t；任意 seek / 倒序都一致
  // ============================================================================================
  function draw(r, t) {
    if (t < 0 || t >= D) return; // 单次特效契约：超出 duration 不画（页面自检会验证）
    const tt = t * rate;
    const endFade = 1 - smooth(T.fadeStart, T.fadeEnd, tt);
    if (endFade <= 0.0005) return;
    const sc = Math.min(r.w / 960, r.h / 540); // 等比适配任意画布，构图不变形
    const sh0 = r.shake(tt, T.first, 12, { decay: 0.34, freq: 43 });
    const sh1 = r.shake(tt, T.second, 6, { decay: 0.2, freq: 52 });
    const sh2 = r.shake(tt, T.third, 4, { decay: 0.18, freq: 57 });
    const cur = strokeAt(tt);
    let next = null;
    for (const q of STROKES) {
      if (q.t > tt) {
        next = q;
        break;
      }
    }
    if (next === STROKES[0]) next = null;
    const T0 = heatAt(tt);

    r.save();
    r.translate(r.w / 2, r.h / 2);
    r.scale(sc, sc);
    r.translate(sh0[0] + sh1[0] + sh2[0], sh0[1] + sh1[1] + sh2[1]);

    drawVeil(r, tt); // 场景压暗（普通混合，先画）
    drawSigilHalf(r, tt, false); // 法印远半
    drawChargeArcs(r, tt); // 法印静电弧
    if (tt >= T.first) {
      drawScorchBase(r, tt, endFade); // 焦痕底色
      drawCracks(r, tt, cur, T0, endFade); // 地纹生长/冷却
      drawCrackleArcs(r, tt, cur, endFade); // 地纹电弧奔跑
      drawScorchHeat(r, tt, T0, endFade); // 焦痕白热中心 + 余温
    }
    drawLeader(r, tt, endFade); // 顶部先导
    drawStreamer(r, tt, endFade); // 法印上行流光
    if (next && tt > next.t - T.dartLead) drawDart(r, tt, next, endFade); // 复闪前电光下窜
    else if (cur && cur.k > 0.02) drawBolt(r, bolts[cur.i], cur.k, cur.i === 0 && cur.a < 1 / 30, endFade);
    else if (cur) drawCoolingChannel(r, tt, cur, endFade); // 冷却 / 崩解
    drawSigilHalf(r, tt, true); // 法印近半（在闪电之后画 → 闪电像插进地面）
    for (let i = 0; i < STROKES.length; i++) drawImpact(r, tt, i, endFade); // 冲击（中心严格在 STRIKE）
    for (let i = 0; i < STROKES.length; i++) drawParticleBatch(r, tt, i, endFade); // 火花/余烬/碎屑/灰尘
    drawSmoke(r, tt, endFade); // 烟团
    r.restore();

    drawScreen(r, tt, endFade); // 屏幕空间：全屏闪 + 顶部余辉
  }

  return { duration: D, draw };
}