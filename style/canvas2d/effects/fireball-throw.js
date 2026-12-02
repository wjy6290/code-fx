// style/canvas2d/effects/fireball-throw.js — 卡通风格线：火球投掷「Fireball Throw」。
//
// 参考：patch-gg/pixelfx `src/fx/moves/fireball-throw.js`（MIT，chain 阶段/空间锚点/节奏）+
// `src/fx/fire/fireball.js`（头身/火舌/尾迹/烟/余烬的视觉语言）+
// `src/fx/arcane/spell-charge.js`（蓄力：火星吸入、收缩环、光球、电弧）+
// `src/fx/explosions/small-explosion.js`（命中：白闪/冲击环/火→烟/焦痕）。
// 上游提交 5294518ce7c72e48b6100a744596e0acf57f2826（2026-11-12，MIT）。
// 上游只有「什么时候发生什么」被沿用；形状/分层/颜色全部用本仓库 renderer.js 的 Canvas2D 图元重画，
// 不复制上游像素内核（不上屏像素缓冲，不逐点 stamp，不 1px 抖动）。上游 act 层的角色动作/受击/恢复
// 由宿主负责，本特效是纯视觉 VFX。
//
// 关于 shadowBlur：本特效**不使用** ctx.shadowBlur。实测 headless Chrome（Skia）对 shadowBlur 的
// 光栅化跨 canvas 实例存在亚像素不确定（同一 t 反复 capture 的像素哈希不稳定），会直接破坏「同 seed/t
// 一致」与「任意 seek / 倒序一致」的硬契约。所有光晕走 renderer 的推荐路径：缓存好的 r.glow 渐变贴图
// + 多层加色描边 + 径向/线性渐变。因此 bench 的 shadowOn / shadowOff 应该几乎相等（有意的取舍）。
//
// 契约（与 effects/ember-slash.js、effects/lightning-strike.js 相同）：
//   const fx = create({ palette, accent, seed });   // 创建期把 seed 展开成几何 + 粒子表
//   fx.draw(r, t);                                  // 绘制期只读 t；t < 0 或 t >= duration 什么都不画
// 一次性特效，时长 3.8s；0.08s 开始蓄力、0.95s 发射、1.41s 命中（与上游 charge/THROW/HIT 一致）。
//
// 编排（默认 duration = 3.8s，设计画布 960×540，local = canvas - (480,270)）：
//   0.00–0.08  预兆：手部一点微光（上游 charge cue 从 0.08s 开始，之前几乎空）。
//   0.08–0.95  蓄力 @HAND(-228,60)：火星/光点螺旋吸入（半径由大收小）、3 道收缩环、光球 6→24 膨胀、
//              暗描边剪影 + 分层加色 + 白热芯 + 旋转强调色弧/射线条、偶发细电弧；
//              0.875–0.95 压缩/回拉 anticipation（球略缩 + 反向拉、手部光晕增强），读得出「要扔了」。
//   0.95       发射：手部白闪 + 2 道小冲击环 + 放射速度线 + 22 颗火星；火球从 HAND 出发。
//   0.95–1.41  飞行（0.46s）：二次贝塞尔弹道 HAND → 控制点 (0,-10) → TARGET(240,82)，弧顶比直线高约
//              40px，末端严格落在 TARGET（= 命中爆发中心）。火球：暗描边剪影 → 深色外圈 → 渐变主体
//              （橙红→亮黄）→ 白热芯 + 5 条后卷火舌 + 旋转强调色弧；尾迹沿 u-0.03…u-0.32 的带状火焰
//              （球体→尾部收细，白热→橙→暗红→烟）+ 8 个延迟火焰/烟团 + 24 个解析余烬。
//   1.41       命中 @TARGET(240,82)：白闪 + 卡通冲击星（长短尖刺/暗描边/白热芯）+ 3 道冲击环 +
//              13 条放射速度线 + 12 个径向爆燃火团 + 火星/余烬 + 短促全屏闪（≤0.075、0.05s）+ 确定性震动。
//   1.41–3.25  余波：火团冷却成烟（火→暗红→烟灰，普通混合的烟团上飘扩散）、火星/余烬抛物线下落闪烁、
//              目标处 3 条残焰逐渐熄灭、地面 (240,160)（canvas 720,430）焦痕/余温淡出。
//   3.25–3.78  整体淡出（乘 endFade），3.8s 完全空帧；所有元素都有渐入渐出，不会「突然 pop」。
import {
  TAU, clamp, smooth, lerp, ease, rand, mulberry32, rampColor, createParticles, PALETTES,
} from "../renderer.js";

export const meta = {
  name: "Fireball Throw 火球投掷",
  desc: "卡通火球投掷：手部蓄力 → 火球带尾迹沿可读弹道飞向目标 → 命中爆发 → 火星/烟/残焰衰减。",
  tags: ["move", "fire", "spell", "projectile", "explosion", "one-shot", "cartoon", "canvas2d"],
  size: [960, 540],
  /** 设计画布像素：手部发射锚点（特效从这里开始，可挂到手部骨骼）。 */
  origin: [252, 330],
  duration: 3.8,
  fps: 60,
  loop: false,
  /** 关键时刻（秒，设计时轴）。0.08/0.95/1.41 与上游 charge t / THROW / HIT 一致。 */
  marks: {
    chargeStart: 0.08, // 上游 chain charge cue t=0.08
    chargeFull: 0.95, // 蓄满并发射（上游 THROW）
    throw: 0.95,
    hit: 1.41, // 上游 HIT = THROW + FLY(0.46)
    fadeStart: 3.25,
    end: 3.8,
  },
  /** 空间锚点（设计画布像素）。飞行末端 = 爆发中心 = target，保证连贯。 */
  anchors: {
    hand: [252, 330], // 手部发射锚点
    target: [720, 352], // 目标命中锚点 / 爆发中心
    casterFoot: [252, 430], // 施法者脚下（给宿主摆放用，不参与绘制）
  },
  options: {
    palette: PALETTES.ember.main,
    accent: PALETTES.ember.accent,
    seed: 20261203,
  },
};

// ---- 时间轴（秒，设计时轴）。所有相位都从这里读。 -------------------------------------------
const T = {
  chargeStart: 0.08,
  chargeFull: 0.95,
  throw: 0.95,
  hit: 1.41,
  fly: 0.46, // 上游 FLY = HIT - THROW
  fadeStart: 3.25,
  fadeEnd: 3.78, // 3.8s（= duration）为空帧
  end: 3.8,
};
// 设计空间以画布中心为原点：hand (252,330) → (-228,60)，target (720,352) → (240,82)
const HAND = { x: -228, y: 60 };
const TARGET = { x: 240, y: 82 };
/** target 正下方的地面（canvas 720,430）：焦痕/余温的位置。 */
const GROUND = { x: 240, y: 160 };
/** 弹道二次贝塞尔控制点：local (0,-10) → 弧顶比 HAND→TARGET 直线高约 40px。 */
const ARC = { x: 0, y: -10 };
/** HAND→TARGET 的单位方向，蓄力回拉 / 发射方向用。 */
const DIR = (() => {
  const dx = TARGET.x - HAND.x;
  const dy = TARGET.y - HAND.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
})();

// ============================================================================================
// 纯几何工具（模块级；只吃参数，不碰 DOM / 不用随机）
// ============================================================================================
/** 二次贝塞尔弹道：u=0 严格 HAND，u=1 严格 TARGET（保证与爆发中心连贯）。 */
function fly(u) {
  const v = 1 - u;
  return {
    x: v * v * HAND.x + 2 * v * u * ARC.x + u * u * TARGET.x,
    y: v * v * HAND.y + 2 * v * u * ARC.y + u * u * TARGET.y,
  };
}
/** 弹道切线（单位向量，指向发射方向）；u 两端用内部差分夹住。 */
function flyTan(u) {
  const uu = clamp(u, 0.001, 0.999);
  const dx = 2 * (1 - uu) * (ARC.x - HAND.x) + 2 * uu * (TARGET.x - ARC.x);
  const dy = 2 * (1 - uu) * (ARC.y - HAND.y) + 2 * uu * (TARGET.y - ARC.y);
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}
/** 二次贝塞尔单点（火舌/残焰的曲线用）。 */
function qbez(p0, c, p1, q) {
  const v = 1 - q;
  return {
    x: v * v * p0.x + 2 * v * q * c.x + q * q * p1.x,
    y: v * v * p0.y + 2 * v * q * c.y + q * q * p1.y,
  };
}
/** 圆采样成点列（renderer 只依赖 Path2D，不额外提供 arc 图元）。 */
function circlePoints(x, y, r, n, a0 = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * TAU;
    pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
  }
  return pts;
}
/** 椭圆采样成点列（地面焦痕 / 蓄力环的透视压扁都在点列上做，不用非均匀 scale）。 */
function ellipsePoints(cx, cy, rx, ry, n, a0 = 0, span = TAU) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * span;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
}
/** 开弧点列（环/弧线描边用）。 */
function arcPoints(cx, cy, rx, ry, a0, span, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * span;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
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

  // ---- 颜色：只从 main / accent 两条 ramp 取；换 palette = 换两条数组，代码零改动 -----------
  const C = {
    ink: rampColor(main, 0), // 暗描边剪影
    deep: rampColor(main, 0.14),
    body: rampColor(main, 0.34),
    mid: rampColor(main, 0.5),
    hot: rampColor(main, 0.68),
    hot2: rampColor(main, 0.84),
    pale: rampColor(main, 0.94),
    white: rampColor(main, 1),
    rim: rampColor(accent, 0.42),
    rimMid: rampColor(accent, 0.62),
    rimHot: rampColor(accent, 0.8),
    rimWhite: rampColor(accent, 1),
  };
  // 烟色：低饱和「暖中性暗烟」。年轻烟取 main 暗阶（0.16→0.06，偏暖棕），老烟转到 accent 暗阶
  // （≤0.24，略偏冷）；合成 ramp 只在相邻暗色之间插值，不会出现亮蓝/米白/脏紫，也不会在深背景上
  // 变成蓝色气泡。暖色只由烟柱底部的加色余火（见 drawAftermath 的 underGlow）提供。
  const SMOKE_RAMP = [
    rampColor(main, 0.22),
    rampColor(main, 0.15),
    rampColor(main, 0.09),
    rampColor(accent, 0.15),
    rampColor(accent, 0.24),
  ];
  const SMOKE_C = Array.from({ length: 9 }, (_, i) => rampColor(SMOKE_RAMP, i / 8));
  const smokeAt = (q) => SMOKE_C[Math.round(clamp(q) * 8)];

  // ============================================================================================
  // 创建期：几何 + 粒子表（确定性；draw 期零随机，只有 rand(seed, frame, ...) 这种无状态抽样）
  // ============================================================================================
  const rnd = mulberry32(seed * 13 + 7);

  /** 蓄力螺旋火星：每颗有独立螺旋半径/自转/周期；绘制时按 mod 周期求 q，天然可 seek。 */
  const motes = Array.from({ length: 34 }, (_, i) => ({
    ang: rand(seed, i, 1) * TAU,
    spin: 0.55 + rand(seed, i, 2) * 0.95,
    r0: 88 + rand(seed, i, 3) * 86,
    period: 0.34 + rand(seed, i, 4) * 0.22,
    phase: rand(seed, i, 5) * 0.35,
    size: 1.3 + rand(seed, i, 6) * 2.3,
    bright: rand(seed, i, 7),
  }));

  /** 3 道收缩环（相位错开 → 任意时刻都有 2–3 道在收）：半径大→光球、虚线随 t 慢转。 */
  const chargeRings = [
    { phase: 0.0, period: 0.46, life: 0.38, r0: 126, spin: 1.0, squash: 0.86 },
    { phase: 0.15, period: 0.46, life: 0.38, r0: 106, spin: -0.7, squash: 0.8 },
    { phase: 0.3, period: 0.46, life: 0.38, r0: 88, spin: 0.55, squash: 0.9 },
  ];

  /** 命中卡通星爆的 28 根长短尖刺（长刺远、短刺近，读作爆发而不是雪花）。 */
  const starSpikes = Array.from({ length: 28 }, (_, i) => {
    const q = rand(seed, i, 31);
    return i % 2 ? 0.26 + q * 0.16 : 0.82 + q * 0.5;
  });

  /** 命中放射速度线（方向/长度/粗细固定；颜色按 tint 从两条 ramp 取）。 */
  const rays = Array.from({ length: 13 }, (_, i) => ({
    a: (i / 13) * TAU + (rand(seed, i, 41) - 0.5) * 0.55,
    r0: 42 + rand(seed, i, 42) * 22,
    len: 52 + rand(seed, i, 43) * 112,
    w: 1.8 + rand(seed, i, 44) * 3.2,
    delay: rand(seed, i, 45) * 0.045,
    tint: rand(seed, i, 46),
  }));

  /** 命中径向爆燃火团：从爆发中心向外抛、扩散、冷却成烟。 */
  const burstBlobs = Array.from({ length: 12 }, (_, i) => ({
    a: (i / 12) * TAU + (rand(seed, i, 81) - 0.5) * 0.55,
    dist: 22 + rand(seed, i, 82) * 70,
    r0: 7 + rand(seed, i, 83) * 9,
    r1: 24 + rand(seed, i, 84) * 26,
    delay: rand(seed, i, 85) * 0.07,
    life: 0.55 + rand(seed, i, 86) * 0.8,
  }));

  /** 命中后上飘的体积烟团（普通混合；火团冷却后接力成烟柱。尺寸/延迟错落，避免几个大圆块）。 */
  const hitSmoke = Array.from({ length: 13 }, (_, i) => {
    const a = rand(seed, i, 91) * TAU;
    const dist = 3 + rand(seed, i, 92) * 30;
    return {
      x0: TARGET.x + Math.cos(a) * dist,
      y0: TARGET.y + 6 + Math.sin(a) * dist * 0.72,
      drift: (rand(seed, i, 93) - 0.5) * 86,
      rise: 64 + rand(seed, i, 94) * 120,
      size: 10 + rand(seed, i, 95) * 22,
      delay: 0.1 + rand(seed, i, 96) * 0.62,
      life: 1.45 + rand(seed, i, 97) * 0.9,
    };
  });

  /** 飞行尾迹上的延迟火焰团（8 个）：位置 = 弹道更早的 u + 少量侧移/上升；只做火，不做烟。 */
  const flightPuffs = Array.from({ length: 8 }, (_, i) => ({
    du: 0.035 + (i / 7) * 0.255 + rand(seed, i, 61) * 0.015,
    side: rand(seed, i, 62) * 2 - 1,
    rise: 10 + rand(seed, i, 63) * 26,
    size: 5 + rand(seed, i, 64) * 7,
    ph: rand(seed, i, 65) * TAU,
  }));

  /** 尾迹的暗烟团（9 个软圆，沿弹道更早的 u 铺开）：代替硬边 ink ribbon 做尾迹剪影。 */
  const trailSmoke = Array.from({ length: 9 }, (_, i) => ({
    du: 0.045 + (i / 8) * 0.3 + rand(seed, i, 121) * 0.02,
    side: rand(seed, i, 122) * 2 - 1,
    rise: 8 + rand(seed, i, 123) * 22,
    size: 7 + rand(seed, i, 124) * 11,
  }));

  /** 飞行中被甩下的 24 颗余烬：按出生 u 解析求弹道锚点，再叠加自身速度/重力/衰减。 */
  const flightEmbers = Array.from({ length: 24 }, (_, i) => ({
    born: T.throw + ((i + 0.5) / 24) * T.fly,
    vx: 120 + rand(seed, i, 71) * 340,
    vy: (rand(seed, i, 72) - 0.5) * 170,
    life: 0.22 + rand(seed, i, 73) * 0.4,
    size: 1.2 + rand(seed, i, 74) * 2.0,
    col: rand(seed, i, 75),
    ph: rand(seed, i, 76) * TAU,
  }));

  /** 命中处的 3 条残焰（先旺后熄；各自的长度/宽度/摆动/倾斜都不同，叠成一个火簇而不是三颗牙）。 */
  const restFlames = [
    { dx: -14, dy: 16, len: 54, wid: 13, ph: 0.4, sway: 12, lean: -0.28 },
    { dx: 2, dy: 20, len: 86, wid: 19, ph: 2.1, sway: -8, lean: 0.12 },
    { dx: 20, dy: 13, len: 44, wid: 10, ph: 4.0, sway: 7, lean: 0.34 },
  ];

  /** 地面焦痕的不规则轮廓（18 个半径倍率，创建期固定 → 可 seek；读作烧出来的斑而不是画上去的椭圆）。 */
  const scorchShape = Array.from({ length: 18 }, () => 0.78 + rnd() * 0.42);

  /** 地面焦痕上的 8 个余温光点（贴地椭圆分布，冷却时闪烁）。 */
  const groundEmbers = Array.from({ length: 8 }, (_, i) => ({
    a: rand(seed, i, 111) * TAU,
    d: 8 + rand(seed, i, 112) * 35,
    ph: rand(seed, i, 113) * TAU,
    sp: 9 + rand(seed, i, 114) * 9,
  }));

  // ---- 粒子表：创建期一次预生成，draw 期按 age 闭式求位置（born 显式传入 → 可 seek） ----------
  const dirA = Math.atan2(DIR.y, DIR.x);
  /** 发射瞬间手部放射火星（短命，0.2–0.5s，读作「出手」而不是持续烟花）。 */
  const throwSparks = createParticles({
    count: 22,
    seed: seed + 101,
    at: HAND,
    spread: 6,
    angle: [dirA - 1.15, dirA + 1.15],
    speed: [110, 420],
    gravity: 520,
    drag: 2.1,
    life: [0.2, 0.46],
    delay: [0, 0.03],
    size: [1.8, 5.2],
    sizeEnd: 0.18,
    colors: [C.white, C.hot2, C.hot, C.rimHot],
    streak: 0.03,
    alpha: 1,
  });
  /** 命中火星：全向、快、带拖尾。 */
  const hitSparks = createParticles({
    count: 56,
    seed: seed + 202,
    at: TARGET,
    spread: 7,
    angle: [-Math.PI, Math.PI],
    speed: [150, 700],
    gravity: 720,
    drag: 1.65,
    life: [0.3, 0.95],
    delay: [0, 0.04],
    size: [2.8, 9.5],
    sizeEnd: 0.16,
    colors: [C.white, C.hot2, C.hot, C.rimHot],
    streak: 0.035,
    alpha: 1,
  });
  /** 命中余烬：先上抛再被重力带着下落，闪烁，活得比火星久（余波阶段的主要光点）。 */
  const hitEmbers = createParticles({
    count: 28,
    seed: seed + 303,
    at: TARGET,
    spread: 34,
    angle: [-Math.PI * 0.95, -Math.PI * 0.05],
    speed: [50, 200],
    gravity: 240,
    drag: 2.0,
    life: [0.7, 1.9],
    delay: [0, 0.3],
    size: [1.6, 4.4],
    sizeEnd: 0.35,
    colors: [C.hot, C.hot2, C.rimHot],
    flicker: 0.55,
    alpha: 1,
  });

  // ============================================================================================
  // 绘制：预兆（0–0.08s，只有手部一点微光）
  // ============================================================================================
  function drawOmen(r, tt, endFade) {
    if (tt >= T.chargeStart + 0.04) return;
    const a = smooth(0, T.chargeStart, tt) * endFade;
    if (a <= 0.004) return;
    r.blend("add");
    r.glow(HAND.x, HAND.y, 16 + 14 * a, C.hot, 0.16 * a);
    r.glow(HAND.x, HAND.y, 6, C.hot2, 0.24 * a);
  }

  // ============================================================================================
  // 绘制：手部蓄力（0.08–0.95s）—— 火星螺旋吸入 / 收缩环 / 光球分层 / 细电弧 / anticipation
  // ============================================================================================
  function drawCharge(r, tt, endFade) {
    if (tt < T.chargeStart || tt > T.throw + 0.06) return;
    const k = smooth(T.chargeStart, T.chargeFull, tt);
    const vis = smooth(T.chargeStart, T.chargeStart + 0.14, tt);
    const consume = 1 - smooth(T.throw - 0.015, T.throw + 0.045, tt); // 出手时把光球让给火球
    const gain = vis * consume * endFade;
    if (gain <= 0.004) return;
    // 蓄满前的压缩/回拉：球略缩、往反方向拉 5.5px、手部光晕增强（读得出「要扔了」）
    const antic = smooth(0.875, T.throw - 0.012, tt) * (1 - smooth(T.throw, T.throw + 0.02, tt));
    const cx = HAND.x - DIR.x * 5.5 * antic;
    const cy = HAND.y - DIR.y * 5.5 * antic;
    const pulse = 1 + 0.03 * Math.sin(tt * 19);
    const orbR = (7.5 + 20 * k) * (1 - 0.13 * antic) * pulse;
    const f = Math.floor(tt * 30);

    r.blend("add");
    // 手部环境光：越蓄越亮，anticipation 再补一层
    r.glow(cx, cy, 92 + 50 * k, C.hot, (0.1 + 0.12 * k) * gain);
    r.glow(cx, cy, 42 + 14 * k, C.hot2, (0.16 + 0.18 * k + 0.18 * antic) * gain);
    r.glow(HAND.x, HAND.y, 18, C.white, (0.1 + 0.15 * k) * gain);

    // ---- 1) 火星/光点螺旋吸入：半径由大收小（q 走 1 圈即被吸进光球） ----
    for (const m of motes) {
      const age = tt - T.chargeStart - m.phase;
      if (age < 0) continue;
      const q = (age % m.period) / m.period;
      const rOuter = m.r0 * (1 - 0.45 * k);
      const rr = orbR + (rOuter - orbR) * (1 - q) ** 1.6;
      const ang = m.ang + m.spin * TAU * (0.35 + q) + tt * 0.35;
      const x = cx + Math.cos(ang) * rr;
      const y = cy + Math.sin(ang) * rr * 0.86;
      const a = Math.sin(Math.PI * q) ** 0.55 * (1 - smooth(0.84, 1, q))
        * (0.4 + 0.6 * m.bright) * gain;
      if (a <= 0.01) continue;
      // 拖一小段尾巴（朝入球方向），读作「被吸进去」
      const q2 = Math.max(0, q - 0.08);
      const rr2 = orbR + (rOuter - orbR) * (1 - q2) ** 1.6;
      const ang2 = m.ang + m.spin * TAU * (0.35 + q2) + tt * 0.35;
      r.stroke(
        r.line(cx + Math.cos(ang2) * rr2, cy + Math.sin(ang2) * rr2 * 0.86, x, y),
        {
          w: 1.4,
          color: m.bright > 0.6 ? C.hot2 : C.hot,
          alpha: a * 0.6,
          cap: "round",
          blend: "add",
        },
      );
      r.glow(x, y, m.size * 6.2, m.bright > 0.78 ? C.white : m.bright > 0.45 ? C.hot2 : C.rimHot, a * 0.8);
    }

    // ---- 2) 3 道收缩环（虚线弧段，随 t 慢转；半径大 → 光球，越近越暗，避免在球心叠出一团白） ----
    for (let i = 0; i < chargeRings.length; i++) {
      const rg = chargeRings[i];
      const age = tt - T.chargeStart - rg.phase;
      if (age < 0) continue;
      const q = (age % rg.period) / rg.life;
      if (q >= 1) continue;
      const rr = lerp(rg.r0 * (0.78 + 0.22 * k) - 16 * antic, orbR * 1.9, ease.inCubic(q));
      const collapseFade = smooth(orbR * 1.9, orbR * 3.1, rr); // 贴近光球就收掉，别叠白
      const a = Math.sin(Math.PI * q) ** 0.6 * (0.6 + 0.3 * k) * collapseFade * gain;
      if (a <= 0.01) continue;
      const rot = tt * (0.9 + i * 0.3) + i * 2.1;
      for (let j = 0; j < 7; j++) {
        const aa = rot + (j / 7) * TAU;
        r.stroke(r.path(arcPoints(cx, cy, rr, rr * rg.squash, aa, TAU / 7 - 0.18, 4), false), {
          w: 2 + 1.8 * (1 - q),
          color: q > 0.86 ? C.rimWhite : q > 0.45 ? C.rimHot : C.rimMid,
          alpha: a,
          cap: "round",
          blend: "add",
        });
        if (j % 2 === 0 && q < 0.7) {
          const mx = cx + Math.cos(aa + 0.2) * rr;
          const my = cy + Math.sin(aa + 0.2) * rr * rg.squash;
          r.glow(mx, my, 5 + 4 * (1 - q), C.rimHot, a * 0.5);
        }
      }
    }

    // ---- 3) 偶发细电弧（每帧用无状态 rand 抽样 → 可 seek；30fps 闪烁读作噼啪） ----
    {
      const n = 1 + Math.round(2 * k);
      for (let i = 0; i < n; i++) {
        const a0 = rand(seed, 61, f, i) * TAU;
        const a1 = a0 + (rand(seed, 62, f, i) - 0.5) * 1.2;
        const len = 9 + 22 * k + rand(seed, 63, f, i) * 10;
        const sx = cx + Math.cos(a0) * (orbR + 1.5);
        const sy = cy + Math.sin(a0) * (orbR + 1.5);
        const ex = sx + Math.cos(a1) * len;
        const ey = sy + Math.sin(a1) * len;
        const pts = [];
        for (let j = 0; j <= 4; j++) {
          const q = j / 4;
          const jag = j === 0 || j === 4 ? 0 : (rand(seed, 64, f, i, j) - 0.5) * 9;
          pts.push([sx + (ex - sx) * q - Math.sin(a1) * jag, sy + (ey - sy) * q + Math.cos(a1) * jag]);
        }
        const tip = pts[4];
        r.stroke(r.path(pts, false), {
          w: 2.4 + 0.8 * k,
          color: i === 0 ? C.white : C.rimWhite,
          alpha: (0.4 + 0.45 * k) * (0.55 + 0.45 * rand(seed, 65, f, i)) * gain,
          cap: "round",
          blend: "add",
        });
        r.glow(tip[0], tip[1], 8 + 5 * k, C.rimHot, 0.5 * gain);
      }
    }

    // ---- 4) 光球：分层加色光晕 → 暗描边剪影 → 深色外圈 → 渐变主体 → 白热芯 → 旋转强调弧 ----
    r.blend("add");
    r.glow(cx, cy, orbR * 3.4, C.hot, (0.15 + 0.13 * k) * gain);
    r.glow(cx, cy, orbR * 1.9, C.hot2, (0.22 + 0.2 * k) * gain);
    r.glow(cx, cy, orbR * 0.72, C.white, (0.26 + 0.18 * k) * gain);
    if (antic > 0.01) r.glow(cx, cy, orbR * 1.2, C.rimWhite, 0.36 * antic * gain);

    r.blend("normal");
    const rx = orbR * (1 + 0.1 * antic); // anticipation 轻微横向压缩（椭圆用点列，不做非均匀 scale）
    const ry = orbR * (1 - 0.12 * antic);
    r.fill(r.path(ellipsePoints(cx, cy, rx + 4, ry + 4, 24)), { color: C.ink, alpha: 0.94 * gain });
    r.fill(r.path(ellipsePoints(cx, cy, rx + 1.8, ry + 1.8, 24)), { color: C.deep, alpha: 0.95 * gain });
    r.fill(r.path(ellipsePoints(cx, cy, rx, ry, 24)), {
      gradient: r.radial(cx - orbR * 0.14, cy - orbR * 0.18, orbR * 0.08, orbR * 1.04, [
        [0, C.white, 1],
        [0.16, C.hot2, 1],
        [0.44, C.hot, 1],
        [0.74, C.mid, 1],
        [1, C.body, 0.96],
      ]),
      alpha: gain,
    });
    r.blend("add");
    // 内部旋转色带（强调色），让球「在转」
    for (let i = 0; i < 2; i++) {
      const rot = tt * (2.6 + i * 1.5) + i * 2.4;
      const pts = [];
      for (let j = 0; j <= 10; j++) {
        const a = rot + (j / 10) * 2.3;
        const rr = orbR * (0.55 + i * 0.2);
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      r.stroke(r.path(pts, false), {
        w: i ? 1.6 : 2.4,
        color: i ? C.rim : C.rimHot,
        alpha: (0.34 - 0.14 * i) * gain,
        cap: "round",
        blend: "add",
      });
    }
    // 左上高光弧：给球一个方向感（火球不是一团均匀的橙雾）
    r.stroke(r.path(arcPoints(cx, cy, orbR * 1.02, orbR * 1.02, -2.65, 1.55, 8), false), {
      w: 2.8,
      color: C.rimWhite,
      alpha: 0.5 * gain,
      cap: "round",
      blend: "add",
    });
    // 白热芯（加色小光斑 + 缓存光晕，不糊白整个球）
    r.fill(r.path(circlePoints(cx - orbR * 0.06, cy - orbR * 0.08, orbR * 0.32, 18)), {
      color: C.white,
      alpha: 0.8 * gain,
      blend: "add",
    });
    r.glow(cx, cy, orbR * 0.6, C.white, 0.35 * gain);

    // 光球外圈旋转强调弧（2 道反向转，读作「能量在被拧紧」）
    for (let i = 0; i < 2; i++) {
      const rot = tt * (2.6 + i * 1.5) + i * 2.4;
      const rr = orbR * (1.75 + i * 0.4);
      const pts = [];
      for (let j = 0; j <= 10; j++) {
        const a = rot + (j / 10) * 1.5;
        pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
      }
      r.stroke(r.path(pts, false), {
        w: i ? 1.5 : 2.2,
        color: i ? C.rim : C.rimHot,
        alpha: (0.4 - 0.14 * i + 0.2 * antic) * gain,
        cap: "round",
        blend: "add",
      });
    }
    // 球外 8 根强调色射线条（逐帧无状态闪烁；anticipation 时更长）
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * TAU + tt * 1.4;
      const L = (3 + 7 * rand(seed, 17, f, i)) * (0.6 + 0.4 * k) * (1 + antic * 0.6);
      const x0 = cx + Math.cos(a0) * (orbR + 2.5);
      const y0 = cy + Math.sin(a0) * (orbR + 2.5);
      r.stroke(r.line(x0, y0, x0 + Math.cos(a0) * L, y0 + Math.sin(a0) * L), {
        w: 2,
        color: i % 2 ? C.hot2 : C.rimHot,
        alpha: (0.3 + 0.35 * k) * gain,
        cap: "round",
        blend: "add",
      });
    }
    // anticipation 收束环：蓄满瞬间再压一圈白热环
    if (antic > 0.02) {
      r.ring(cx, cy, orbR * (1.3 - 0.1 * antic), {
        w: 3,
        color: C.rimWhite,
        alpha: 0.75 * antic * gain,
      });
      r.glow(cx, cy, orbR * 1.5, C.rimHot, 0.3 * antic * gain);
    }
  }

  // ============================================================================================
  // 绘制：发射（0.95s）—— 手部白闪 + 2 道小冲击环 + 放射速度线 + 火星
  // ============================================================================================
  function drawHandBurst(r, tt, endFade) {
    const since = tt - T.throw;
    if (since < 0 || since > 0.5) return;
    const gain = endFade;

    const fl = 1 - clamp(since / 0.12);
    if (fl > 0.01) {
      r.flash(HAND.x, HAND.y, 26 + 82 * ease.outCubic(clamp(since / 0.14)), [
        [0, C.white, 0.55 * fl],
        [0.3, C.hot2, 0.34 * fl],
        [1, C.deep, 0],
      ], { alpha: 0.9 * gain });
      r.blend("add");
      r.glow(HAND.x, HAND.y, 60 + 50 * fl, C.hot, 0.4 * fl * gain);
      r.glow(HAND.x, HAND.y, 26, C.white, 0.5 * fl * gain);
    }
    for (let i = 0; i < 2; i++) {
      const d = clamp((since - i * 0.03) / 0.22);
      if (d <= 0 || d >= 1) continue;
      r.ring(HAND.x, HAND.y, lerp(12 + i * 8, 78 + i * 22, ease.outCubic(d)), {
        w: lerp(5 - i, 1, d),
        color: i ? C.rimHot : C.white,
        alpha: (1 - d) ** 1.7 * 0.8 * gain,
      });
    }
    const d2 = clamp(since / 0.18);
    if (d2 > 0 && d2 < 1) {
      r.blend("add");
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + 0.2;
        const r0 = 6 + 28 * d2;
        const r1 = r0 + 18 * (1 - d2) + 6;
        r.stroke(
          r.line(
            HAND.x + Math.cos(a) * r0,
            HAND.y + Math.sin(a) * r0,
            HAND.x + Math.cos(a) * r1,
            HAND.y + Math.sin(a) * r1,
          ),
          { w: 2, color: i % 3 ? C.hot2 : C.white, alpha: (1 - d2) ** 1.6 * 0.55 * gain, cap: "round", blend: "add" },
        );
      }
    }
    throwSparks.draw(r, tt, T.throw, { gain: gain * (1 - smooth(0.34, 0.5, since)) });
  }

  // ============================================================================================
  // 绘制：飞行（0.95–1.41s）—— 延迟火焰/烟团 → 带状尾迹 → 余烬 → 火球（含火舌）
  // ============================================================================================
  /** 火球主体的 5 条火舌/冠羽（root 在球体后缘，短促、强收缩、向后卷，读作火舌而不是平铺色块）。 */
  const TONGUES = [
    { lat: 0.0, len: 46, curl: 0.25, rise: 4, w: 6.0, ph: 0.0 },
    { lat: 0.4, len: 38, curl: -0.35, rise: 6, w: 5.0, ph: 1.7 },
    { lat: -0.4, len: 40, curl: 0.4, rise: 7, w: 5.0, ph: 3.1 },
    { lat: 0.78, len: 28, curl: -0.55, rise: 5, w: 4.0, ph: 4.4 },
    { lat: -0.78, len: 30, curl: 0.55, rise: 6, w: 4.0, ph: 5.6 },
  ];

  /** 一条火舌：暗描边 → 渐变主体（根黄热→梢暗红，不用白色）→ 很小的加色白热芯。 */
  function drawTongue(r, x, y, R, back, perp, t, tt, gain) {
    const len = t.len * (0.85 + 0.2 * Math.sin(tt * 11 + t.ph)) * (R / 15.5);
    const curl = t.curl + Math.sin(tt * 7 + t.ph) * 0.1;
    const rise = t.rise * (0.8 + 0.2 * Math.sin(tt * 9 + t.ph * 2)) * (R / 15.5);
    const root = {
      x: x + perp.x * t.lat * R * 0.8 + back.x * R * 0.22,
      y: y + perp.y * t.lat * R * 0.8 + back.y * R * 0.22,
    };
    const ctrl = {
      x: root.x + back.x * len * 0.45 + perp.x * curl * len * 0.5,
      y: root.y + back.y * len * 0.45 + perp.y * curl * len * 0.5 - rise * 0.4,
    };
    const tip = {
      x: root.x + back.x * len + perp.x * curl * len * 1.05,
      y: root.y + back.y * len + perp.y * curl * len * 1.05 - rise,
    };
    const curve = (q) => qbez(root, ctrl, tip, q);
    const width = (q) => Math.max(0.4, t.w * (R / 15.5) * (1 - q) ** 0.88
      * (0.9 + 0.1 * Math.sin(tt * 16 + q * 6 + t.ph)));
    // 1) 暗描边剪影
    r.blend("normal");
    r.fill(r.ribbonPath(curve, 0, 1, (q) => width(q) + 2.2, { inner: 0.55, segments: 16 }), {
      color: C.ink,
      alpha: 0.85 * gain,
    });
    // 2) 渐变主体：根亮黄热 → 中段橙 → 梢暗红（亮黄只在最根部一小截）
    r.fill(r.ribbonPath(curve, 0, 1, width, { inner: 0.55, segments: 16 }), {
      gradient: r.grad(root.x, root.y, tip.x, tip.y, [
        [0, C.hot2, 1],
        [0.14, C.hot, 1],
        [0.55, C.hot, 0.95],
        [0.82, C.body, 0.8],
        [1, C.deep, 0],
      ]),
      alpha: 0.95 * gain,
    });
    // 3) 白热芯：很小（前 22%、宽度 0.28），避免出现米白大色块
    r.blend("add");
    r.fill(r.ribbonPath(curve, 0.04, 0.22, (q) => Math.max(0.5, width(q) * 0.28), { inner: 0.8, segments: 8 }), {
      color: C.pale,
      alpha: 0.2 * gain,
      blend: "add",
    });
    r.glow(root.x, root.y, t.w * 1.1, C.hot2, 0.16 * gain);
  }

  /** 火球本体：光晕 → 火舌（在球体之后） → 暗描边剪影 → 深色外圈 → 渐变主体 → 白热芯。 */
  function drawBall(r, x, y, R, back, perp, tt, gain) {
    r.blend("add");
    r.glow(x, y, R * 3.4, C.hot, 0.2 * gain);
    r.glow(x, y, R * 2.0, C.hot2, 0.36 * gain);
    r.glow(x + back.x * R * 0.45, y + back.y * R * 0.45, R * 1.0, C.white, 0.5 * gain);

    for (const tg of TONGUES) drawTongue(r, x, y, R, back, perp, tg, tt, gain);

    r.blend("normal");
    r.fill(r.path(circlePoints(x, y, R + 2.8, 24)), { color: C.ink, alpha: 0.95 * gain });
    r.fill(r.path(circlePoints(x, y, R + 1.2, 24)), { color: C.deep, alpha: 0.98 * gain });
    r.fill(r.path(circlePoints(x, y, R, 24)), {
      gradient: r.radial(x - R * 0.12, y - R * 0.16, R * 0.08, R * 1.02, [
        [0, C.white, 1],
        [0.2, C.hot2, 1],
        [0.5, C.hot, 1],
        [0.8, C.mid, 1],
        [1, C.body, 1],
      ]),
      alpha: gain,
    });
    r.blend("add");
    // 前缘暖高光：软光晕画在球体内部，不再用脱离剪影的亮弧/环
    r.glow(x - back.x * R * 0.5, y - back.y * R * 0.5, R * 0.6, C.hot2, 0.3 * gain);
    // 白热芯
    r.glow(x - R * 0.08, y - R * 0.1, R * 0.78, C.white, 0.62 * gain);
    r.fill(r.path(circlePoints(x - R * 0.06, y - R * 0.08, R * 0.3, 16)), {
      color: C.white,
      alpha: 0.78 * gain,
      blend: "add",
    });
    // 后缘暖光：让火舌根部融进球体
    r.glow(x + back.x * R * 0.6, y + back.y * R * 0.6, R * 0.55, C.hot, 0.2 * gain);
  }

  function drawFlight(r, tt, endFade) {
    if (tt < T.throw) return;
    const trailGain = smooth(T.throw, T.throw + 0.04, tt) * (1 - smooth(T.hit, T.hit + 0.1, tt)) * endFade;
    if (trailGain <= 0.004) return;
    const u = clamp((tt - T.throw) / T.fly);

    // ---- (a) 尾迹暗烟：沿弹道更早的 u 铺 9 个软圆烟团（代替硬边 ink ribbon 做剪影；外沿 alpha 归 0） ----
    r.blend("normal");
    for (const p of trailSmoke) {
      const up = u - p.du;
      if (up < 0.004) continue;
      const pos = fly(up);
      const grow = clamp(p.du / 0.34);
      const px = pos.x + p.side * (4 + 22 * grow);
      const py = pos.y - (p.rise * grow * 0.45 + 30 * grow * grow);
      const rad = p.size * (0.7 + 1.45 * grow);
      const a = 0.17 * smooth(0.004, 0.03, p.du) * (1 - smooth(0.2, 0.34, p.du)) * trailGain;
      if (a <= 0.01) continue;
      const tint = smokeAt(0.05 + 0.5 * grow);
      r.fill(r.path(circlePoints(px, py, rad, 14)), {
        gradient: r.radial(px, py - rad * 0.12, 0, rad, [
          [0, tint, a],
          [0.45, tint, a * 0.6],
          [0.75, C.ink, a * 0.18],
          [1, C.ink, 0],
        ]),
      });
    }

    // ---- (b0) 尾迹上的延迟火焰团（只做火、不带白；球已经跑前面去了） ----
    for (const p of flightPuffs) {
      const up = u - p.du;
      if (up < 0.002) continue;
      const age = (u - up) * T.fly; // 秒
      const pos = fly(up);
      const px = pos.x + p.side * (6 + 80 * age);
      const py = pos.y - (p.rise * age + 80 * age * age);
      const rad = p.size * (1 + age * 5.2);
      const fireA = clamp(1 - age / 0.16);
      if (fireA <= 0.01) continue;
      r.blend("add");
      r.fill(r.path(circlePoints(px, py, rad * 0.85, 12)), {
        gradient: r.radial(px, py, 0, rad * 0.85, [
          [0, C.hot2, 0.78 * fireA],
          [0.35, C.hot, 0.55 * fireA],
          [0.7, C.body, 0.3 * fireA],
          [1, C.deep, 0],
        ]),
        alpha: trailGain,
      });
      r.glow(px, py, rad * 1.6, C.hot, 0.16 * fireA * trailGain);
    }

    // ---- (b) 暖色火焰带 + (c) 加色外光晕 + (d) 贴球白热芯（全部柔边，不出现白/米色实心带） ----
    const u0 = Math.max(0, u - 0.34);
    const u1 = Math.max(u0 + 1e-3, u - 0.02);
    if (u > 0.012 && u1 - u0 > 0.012) {
      const widthAt = (uu) => {
        const q = clamp((uu - u0) / (u1 - u0));
        return (0.7 + 14.8 * q ** 1.35)
          * (1 + 0.26 * Math.sin(q * 15 + tt * 6 + 0.7))
          * (1 + 0.14 * Math.sin(q * 37 - tt * 9));
      };
      const g0 = fly(u0);
      const g1 = fly(u1);
      // (b1) 外焰：宽而淡，深红→橙。inner 取接近 1（两侧对称）——
      // 之前用 0.5 会让 ribbon 单侧向下多出一大块楔形，读起来像米白/奶油色 artifact。
      r.blend("normal");
      r.fill(r.ribbonPath(fly, u0, u1, (uu) => widthAt(uu) * 1.15, { inner: 0.85, segments: 40 }), {
        gradient: r.grad(g0.x, g0.y, g1.x, g1.y, [
          [0, C.deep, 0.2],
          [0.2, C.deep, 0.55],
          [0.5, C.body, 0.72],
          [0.82, C.hot, 0.82],
          [1, C.hot, 0.86],
        ]),
        alpha: 0.66 * trailGain,
      });
      // (b2) 内焰：窄而亮，橙→亮黄（亮黄只保留在贴近球体的一小段）
      r.fill(r.ribbonPath(fly, u0, u1, (uu) => widthAt(uu) * 0.5, { inner: 0.9, segments: 40 }), {
        gradient: r.grad(g0.x, g0.y, g1.x, g1.y, [
          [0, C.body, 0.22],
          [0.25, C.hot, 0.48],
          [0.62, C.hot, 0.68],
          [0.9, C.hot2, 0.72],
          [1, C.hot2, 0.8],
        ]),
        alpha: 0.76 * trailGain,
      });
      // (c) 加色外光晕：2 条不同宽度的柔光带（也对称，避免单侧大块暖色楔形）
      r.blend("add");
      r.fill(r.ribbonPath(fly, u0, u1, (uu) => widthAt(uu) * 1.5 + 4, { inner: 0.85, segments: 30 }), {
        color: C.hot,
        alpha: 0.09 * trailGain,
        blend: "add",
      });
      r.fill(r.ribbonPath(fly, u0, u1, (uu) => widthAt(uu) * 1.1 + 2, { inner: 0.9, segments: 30 }), {
        color: C.hot,
        alpha: 0.06 * trailGain,
        blend: "add",
      });
      // (d) 白热芯：只贴球体最后 ~0.05u，细；从透明到 hot2/pale，不做整条白带
      const c0 = Math.max(u0, u1 - 0.05);
      const cp0 = fly(c0);
      r.fill(r.ribbonPath(fly, c0, u1, (uu) => Math.max(0.8, widthAt(uu) * 0.22), { inner: 0.9, segments: 12 }), {
        gradient: r.grad(cp0.x, cp0.y, g1.x, g1.y, [
          [0, C.hot, 0],
          [0.55, C.hot2, 0.5],
          [1, C.pale, 0.85],
        ]),
        alpha: 0.8 * trailGain,
        blend: "add",
      });
      r.glow(g1.x, g1.y, 18, C.hot2, 0.22 * trailGain);
    }

    // ---- 3) 被甩下的 24 颗解析余烬（出生 u 的弹道锚点 + 自身速度/重力/衰减） ----
    r.blend("add");
    for (const e of flightEmbers) {
      const age = tt - e.born;
      if (age <= 0 || age >= e.life) continue;
      const uBorn = (e.born - T.throw) / T.fly;
      const p0 = fly(clamp(uBorn));
      const f = (1 - Math.exp(-2.4 * age)) / 2.4;
      const x = p0.x + e.vx * f;
      const y = p0.y + e.vy * f + 0.5 * 420 * age * age;
      const un = age / e.life;
      const a = clamp(age / 0.02) * (1 - un) ** 1.2 * 0.9 * trailGain;
      const sz = e.size * (1 - 0.5 * un);
      const fa = (1 - Math.exp(-2.4 * Math.max(0, age - 0.03))) / 2.4;
      const px = p0.x + e.vx * fa;
      const py = p0.y + e.vy * fa + 0.5 * 420 * Math.max(0, age - 0.03) ** 2;
      const flick = 0.7 + 0.3 * Math.sin(age * 26 + e.ph);
      r.stroke(r.line(px, py, x, y), {
        w: Math.max(0.9, sz * 0.75),
        color: e.col > 0.6 ? C.white : C.hot2,
        alpha: a * 0.55 * flick,
        cap: "round",
        blend: "add",
      });
      r.glow(x, y, sz * 3.8, e.col > 0.72 ? C.white : e.col > 0.3 ? C.hot2 : C.rimHot, a * 0.85 * flick);
    }

    // ---- 4) 火球本体（到命中帧立即收掉，让位给爆发） ----
    if (tt < T.hit) {
      const gain = smooth(T.throw, T.throw + 0.03, tt) * endFade;
      if (gain > 0.003) {
        const pos = fly(u);
        const dir = flyTan(u);
        const back = { x: -dir.x, y: -dir.y };
        const perp = { x: -dir.y, y: dir.x };
        const R = 17.5 + 0.9 * Math.sin(tt * 23);
        drawBall(r, pos.x, pos.y + Math.sin(tt * 19) * 1.1, R, back, perp, tt, gain);
      }
    }
  }

  // ============================================================================================
  // 绘制：命中（1.41s）—— 白闪 / 卡通星 / 冲击环 / 放射线 / 径向爆燃火团 / 火星余烬
  // ============================================================================================
  function drawImpact(r, tt, endFade) {
    const since = tt - T.hit;
    if (since < 0) return;
    const gain = endFade;

    // 1) 爆发中心白闪（局部，不是全屏）
    const fl = 1 - clamp(since / 0.13);
    if (fl > 0.01) {
      r.flash(TARGET.x, TARGET.y, 40 + 240 * ease.outCubic(clamp(since / 0.16)), [
        [0, C.white, 0.75 * fl],
        [0.28, C.hot2, 0.42 * fl],
        [0.62, C.hot, 0.18 * fl],
        [1, C.deep, 0],
      ], { alpha: gain });
    }
    const flashGlow = 1 - clamp(since / 0.4);
    if (flashGlow > 0.01) {
      r.blend("add");
      r.glow(TARGET.x, TARGET.y, 92 + 30 * (1 - flashGlow), C.hot, 0.15 * flashGlow * gain);
    }

    // 2) 径向爆燃火团：外抛 + 扩散 + 冷却成烟（火→暗红→烟灰）
    for (const b of burstBlobs) {
      const d = clamp((since - b.delay) / b.life);
      if (d <= 0 || d >= 1) continue;
      const ex = ease.outCubic(clamp(d * 3));
      const bx = TARGET.x + Math.cos(b.a) * b.dist * ex;
      const by = TARGET.y + Math.sin(b.a) * b.dist * ex * 0.85 - d * 12;
      const rad = lerp(b.r0, b.r1, ease.outCubic(clamp(d * 2.6))) * (1 - 0.3 * d);
      const fireA = (1 - smooth(0.22, 0.62, d)) * (1 - 0.25 * d);
      if (fireA > 0.01) {
        r.blend("add");
        r.glow(bx, by, rad * 1.8, C.hot, 0.2 * fireA * gain);
        r.fill(r.path(circlePoints(bx, by, rad, 14)), {
          gradient: r.radial(bx, by, 0, rad, [
            [0, C.white, 0.95 * fireA],
            [0.25, C.hot2, 0.85 * fireA],
            [0.6, C.hot, 0.58 * fireA],
            [1, C.deep, 0],
          ]),
          alpha: gain,
        });
      }
      const smokeA = smooth(0.25, 0.62, d) * (1 - d) ** 1.2;
      if (smokeA > 0.01) {
        r.blend("normal");
        const tint = smokeAt(0.1 + 0.55 * smooth(0.3, 0.85, d));
        r.fill(r.path(circlePoints(bx, by, rad * 1.05, 14)), {
          gradient: r.radial(bx, by, 0, rad * 1.05, [
            [0, tint, 0.16 * smokeA],
            [0.55, smokeAt(0.05), 0.1 * smokeA],
            [1, C.ink, 0],
          ]),
          alpha: gain,
        });
      }
    }

    // 3) 3 道冲击环
    for (let i = 0; i < 3; i++) {
      const d = clamp((since - i * 0.045) / (0.3 + i * 0.06));
      if (d <= 0 || d >= 1) continue;
      const rad = lerp(18, i === 0 ? 190 : i === 1 ? 140 : 100, ease.outCubic(d));
      r.ring(TARGET.x, TARGET.y, rad, {
        w: lerp(7, 1.1, d),
        color: i === 0 ? C.white : i === 1 ? C.rimWhite : C.rimHot,
        alpha: (1 - d) ** 1.8 * 0.75 * gain,
      });
    }

    // 4) 13 条放射速度线（暗描边 + 实色主体，卡通速度线而不是白色火柴棍）
    const rayFade = 1 - smooth(0.05, 0.3, since);
    if (rayFade > 0.01) {
      for (const ray of rays) {
        const d = clamp((since - ray.delay) / 0.26);
        if (d <= 0 || d >= 1) continue;
        const r0 = ray.r0 + 24 * d;
        const r1 = r0 + ray.len * (0.35 + 0.65 * d);
        const ca = Math.cos(ray.a);
        const sa = Math.sin(ray.a);
        const x0 = TARGET.x + ca * r0;
        const y0 = TARGET.y + sa * r0 * 0.92;
        const x1 = TARGET.x + ca * r1;
        const y1 = TARGET.y + sa * r1 * 0.92;
        const w = ray.w * (1 - 0.5 * d);
        r.blend("normal");
        r.stroke(r.line(x0, y0, x1, y1), { w: w + 2.2, color: C.ink, alpha: 0.6 * (1 - d) * rayFade * gain, cap: "round" });
        r.stroke(r.line(x0, y0, x1, y1), {
          w: w * 1.25,
          color: ray.tint > 0.6 ? C.white : ray.tint > 0.3 ? C.hot2 : C.rimHot,
          alpha: 0.9 * (1 - d) * rayFade * gain,
          cap: "round",
        });
      }
    }

    // 5) 卡通冲击星：长短尖刺 + 粗暗描边 + 白热芯（普通混合的实心星，读作「实心卡通星」）
    const st = clamp(since / 0.18);
    const grow = 0.3 + 0.7 * ease.outBack(st);
    const shrink = 1 - 0.62 * ease.inCubic(clamp((since - 0.16) / 0.45));
    const starFade = 1 - smooth(0.3, 0.58, since);
    const sc = grow * shrink;
    if (sc > 0.02 && starFade > 0.01) {
      const inner = [];
      const outer = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * TAU;
        const rr = starSpikes[i] * 94 * sc;
        inner.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.88]);
        // 描边层：同一颗星整体放大 1.16（fill 两层做「粗描边」，不用粗 stroke —— 粗 stroke 会把
        // 细尖刺内部吃掉、远看变成一圈棕色木棒）
        outer.push([Math.cos(a) * rr * 1.16, Math.sin(a) * rr * 1.16 * 0.88]);
      }
      const star = r.path(inner);
      r.save();
      r.translate(TARGET.x, TARGET.y);
      r.rotate(-0.22 + since * 0.9);
      r.blend("add");
      r.glow(0, 0, 120 * sc, C.hot2, 0.18 * gain * starFade);
      r.blend("normal");
      r.fill(r.path(outer), { color: C.ink, alpha: 0.92 * gain * starFade });
      r.fill(star, {
        gradient: r.radial(0, 0, 0, 150 * sc, [
          [0, C.white, 1],
          [0.18, C.hot2, 1],
          [0.55, C.hot, 1],
          [0.85, C.hot, 1],
          [1, C.mid, 1],
        ]),
        alpha: gain * starFade,
      });
      r.blend("add");
      r.fill(star, {
        gradient: r.radial(0, 0, 0, 128 * sc, [
          [0, C.white, 0.65],
          [0.35, C.hot2, 0.28],
          [1, C.hot2, 0],
        ]),
        alpha: gain * starFade,
      });
      r.restore();
    }

    // 6) 火星（快、带拖尾）与余烬（先上抛后下落、闪烁）
    hitSparks.draw(r, tt, T.hit, { gain });
    hitEmbers.draw(r, tt, T.hit, { gain });
  }

  // ============================================================================================
  // 绘制：地面焦痕 / 余温（target 正下方 canvas 720,430；命中后出现，随余波淡出）
  // ============================================================================================
  function drawScorch(r, tt, endFade) {
    const since = tt - T.hit;
    if (since < 0) return;
    const ap = smooth(0, 0.12, since);
    const heat = clamp(1 - (since - 0.04) / 1.0) ** 1.2;
    // 深色焦痕（普通混合；轮廓按创建期固定的 18 个半径倍率起伏，读作「地上被烧黑的一块」）
    r.blend("normal");
    const scorchPts = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      const m = scorchShape[i];
      scorchPts.push([GROUND.x + Math.cos(a) * 44 * m, GROUND.y + Math.sin(a) * 13.5 * m]);
    }
    r.fill(r.path(scorchPts), {
      gradient: r.radial(GROUND.x, GROUND.y, 0, 44, [
        [0, C.ink, 0.95 * ap],
        [0.6, C.ink, 0.72 * ap],
        [0.88, C.deep, 0.34 * ap],
        [1, C.deep, 0],
      ]),
      alpha: endFade,
    });
    // 短时间内的一点余温（只在前 ~1.1s，快速冷掉，不做成一滩岩浆）
    if (heat > 0.02) {
      r.blend("add");
      const gx = 6 + 15 * heat;
      r.fill(r.path(ellipsePoints(GROUND.x, GROUND.y, gx, gx * 0.32, 16)), {
        gradient: r.radial(GROUND.x, GROUND.y, 0, gx, [
          [0, C.hot2, 0.34 * heat * ap],
          [0.5, C.hot, 0.18 * heat * ap],
          [1, C.deep, 0],
        ]),
        alpha: endFade,
      });
      r.glow(GROUND.x, GROUND.y, 52, C.hot, 0.16 * heat * heat * ap * endFade);
    }
    // 地面余温光点：闪几下就没
    for (const ge of groundEmbers) {
      const fl = 0.5 + 0.5 * Math.sin(tt * ge.sp + ge.ph);
      const ta = (1 - smooth(0.6, 1.7, since)) * heat * fl;
      if (ta <= 0.03) continue;
      const x = GROUND.x + Math.cos(ge.a) * ge.d;
      const y = GROUND.y + Math.sin(ge.a) * ge.d * 0.32;
      r.glow(x, y, 4.5, ge.a > 3 ? C.hot : C.hot2, ta * 0.42 * endFade);
    }
  }

  // ============================================================================================
  // 绘制：余波（1.41–3.25s）—— 烟团上飘扩散 / 目标处残焰熄灭 / 地面余温（焦痕在 drawScorch）
  // ============================================================================================
  function drawAftermath(r, tt, endFade) {
    const since = tt - T.hit;
    if (since < 0) return;
    const gain = endFade;

    // 1) 体积烟柱：13 个上飘 + 扩散的软圆烟团（普通混合，压在火/残焰上读作体积）。
    //    烟色是低饱和暖中性暗烟（main 暗阶→accent 暗阶）；烟团尺寸/延迟错落、外沿 alpha 归 0，
    //    整柱越往上越淡越散；底下先铺一层加色余火暖光，暖光被暗烟遮出层次（不是蓝色气泡）。
    const under = 1 - smooth(0.15, 1.35, since); // 烟柱底下的余火暖光（火还没完全熄）
    if (under > 0.02) {
      r.blend("add");
      r.glow(TARGET.x + 2, TARGET.y + 24, 86 + 22 * under, C.hot, 0.22 * under * gain);
      r.glow(TARGET.x + 4, TARGET.y - 26, 62, C.hot, 0.14 * under * gain);
      r.glow(TARGET.x + 8, TARGET.y - 76, 46, C.hot, 0.08 * under * gain);
    }
    for (const p of hitSmoke) {
      const d = clamp((since - p.delay) / p.life);
      if (d <= 0 || d >= 1) continue;
      const e = ease.outCubic(d);
      const x = p.x0 + p.drift * e;
      const y = p.y0 - p.rise * e;
      const rad = p.size * (0.5 + e * 1.6);
      const upFade = 1 - 0.5 * e; // 越往上越淡
      const a = Math.sin(Math.PI * Math.min(1, d * 1.08)) ** 1.1 * 0.24 * upFade * gain;
      if (a <= 0.008) continue;
      const tint = smokeAt(0.08 + 0.72 * smooth(0.08, 0.9, d));
      // 先垫两层更宽的淡暖光，再把暗烟画上去：暗烟挡住暖光中心，边缘就出现「被火光照亮的烟」
      r.blend("add");
      r.glow(x, y - rad * 0.12, rad * 1.9, C.hot2, a * 0.28);
      r.glow(x, y - rad * 0.1, rad * 1.3, C.hot, a * 0.75);
      r.blend("normal");
      r.fill(r.path(circlePoints(x, y, rad, 16)), {
        gradient: r.radial(x, y - rad * 0.18, 0, rad, [
          [0, tint, a],
          [0.3, tint, a * 0.72],
          [0.55, tint, a * 0.38],
          [0.78, C.ink, a * 0.12],
          [1, C.ink, 0],
        ]),
        alpha: 1,
      });
    }

    // 2) 目标处残焰：火根暖光 + 暗色炭底 + 3 条逐渐熄掉的火舌（暗描边 + 渐变主体 + 白热芯）
    const ap = smooth(0.05, 0.3, since);
    const fade = 1 - smooth(0.95, 1.95, since);
    const fk = ap * fade * gain;
    if (fk > 0.01) {
      const baseY = TARGET.y + 18;
      const breathe = 0.7 + 0.3 * Math.sin(tt * 12.5);
      r.blend("add");
      r.glow(TARGET.x + 2, baseY, 48 + 16 * breathe, C.hot, 0.2 * fk * breathe);
      r.glow(TARGET.x + 2, baseY, 18, C.hot2, 0.2 * fk);
      r.blend("normal");
      r.fill(r.path(ellipsePoints(TARGET.x + 2, baseY + 2, 27, 8, 14)), { color: C.ink, alpha: 0.5 * fk });
      // 火根的一小团火（把三条火舌「焊」在同一个燃烧中心上）
      r.blend("add");
      r.fill(r.path(circlePoints(TARGET.x + 2, baseY - 6, 22 + 5 * breathe, 16)), {
        gradient: r.radial(TARGET.x + 2, baseY - 6, 0, 30, [
          [0, C.white, 0.6 * fk],
          [0.3, C.hot2, 0.45 * fk],
          [0.7, C.hot, 0.2 * fk],
          [1, C.deep, 0],
        ]),
      });
      for (const f of restFlames) {
        const bx = TARGET.x + f.dx;
        const by = TARGET.y + f.dy;
        const bt = 0.62 + 0.38 * Math.sin(tt * (8 + f.ph * 1.7) + f.ph * 2.3);
        const len = f.len * fk * (0.6 + 0.4 * bt) * (0.92 + 0.08 * Math.sin(tt * 2 + f.ph));
        const wid = f.wid * (0.5 + 0.5 * bt) * (0.45 + 0.55 * fk);
        if (len < 2 || wid < 0.6) continue;
        const sway = f.sway * Math.sin(tt * 5.5 + f.ph) * (0.3 + 0.7 * fk);
        const curve = (q) => ({
          x: bx + f.lean * len * q ** 1.25 + sway * q * q
            + Math.sin(tt * 8 + q * 3 + f.ph) * 2.8 * q,
          y: by - len * q,
        });
        const width = (q) => Math.max(0.5, wid * (1 - q) ** 0.7
          * (0.8 + 0.25 * Math.sin(tt * 14 + q * 6 + f.ph)));
        const p0 = curve(0);
        const p1 = curve(1);
        // 暗描边剪影（宽一圈，先画）
        r.blend("normal");
        r.fill(r.ribbonPath(curve, 0, 1, (q) => width(q) + 3, { inner: 0.5, segments: 12 }), {
          color: C.ink,
          alpha: 0.72 * fk,
        });
        // 渐变主体：根白热 → 中段橙 → 梢暗红
        r.fill(r.ribbonPath(curve, 0, 1, width, { inner: 0.5, segments: 12 }), {
          gradient: r.grad(p0.x, p0.y, p1.x, p1.y, [
            [0, C.hot2, 1],
            [0.16, C.hot, 1],
            [0.5, C.hot, 0.92],
            [0.8, C.body, 0.5],
            [1, C.deep, 0],
          ]),
          alpha: 0.96 * fk,
        });
        // 白热芯（只占前 40%，且不抢主体颜色）
        r.blend("add");
        r.fill(r.ribbonPath(curve, 0.03, 0.4, (q) => Math.max(0.6, width(q) * 0.36), { inner: 0.8, segments: 8 }), {
          color: C.pale,
          alpha: 0.3 * fk,
          blend: "add",
        });
        r.glow(bx, by - len * 0.4, len * 1.35, C.hot, 0.2 * fk * bt);
        r.glow(bx, by - len * 0.2, wid * 2.4, C.hot2, 0.16 * fk);
      }
    }
  }

  // ============================================================================================
  // 绘制：屏幕空间收尾（短促全屏闪：≤0.075 alpha、≤0.05s、仅命中帧）
  // ============================================================================================
  function drawScreen(r, tt, endFade) {
    const a = tt - T.hit;
    // 短促全屏闪：峰值 ≤0.08、窗口 ≤0.05s、只在命中帧；alpha 控制在不把整帧像素推过「不透明」判定的量级
    if (a >= 0 && a < 0.04) {
      const af = 0.06 * (1 - a / 0.04) ** 1.3 * endFade;
      if (af > 0.003) r.screenFlash(C.pale, af);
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
    const shHit = r.shake(tt, T.hit, 10.5, { decay: 0.32, freq: 46 });
    const shThrow = r.shake(tt, T.throw, 2.4, { decay: 0.14, freq: 44 });

    r.save();
    r.translate(r.w / 2, r.h / 2);
    r.scale(sc, sc);
    r.translate(shHit[0] + shThrow[0], shHit[1] + shThrow[1]);

    drawScorch(r, tt, endFade); // 地面焦痕/余温（最底层）
    drawOmen(r, tt, endFade); // 预兆：手部微光
    drawCharge(r, tt, endFade); // 蓄力：火星/收缩环/光球/电弧/anticipation
    drawHandBurst(r, tt, endFade); // 发射：手部爆发
    drawFlight(r, tt, endFade); // 飞行：尾迹/火团/余烬/火球
    drawImpact(r, tt, endFade); // 命中：白闪/星/环/放射线/爆燃/火星
    drawAftermath(r, tt, endFade); // 余波：烟团/残焰
    r.restore();

    drawScreen(r, tt, endFade); // 屏幕空间：短促全屏闪
  }

  return { duration: D, draw };
}