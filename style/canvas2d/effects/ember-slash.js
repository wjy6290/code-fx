// style/canvas2d/effects/ember-slash.js — 卡通风格线样板资产：剑光斩击「Ember Slash」。
//
// 为什么把它做成模板而不是 demo：它把「一个技能特效该怎么组织」写成了可复制的结构——
//   1) meta：名字/时长/画布/参数默认值（palette / accent / seed）；
//   2) create(o)：把 seed + palette 一次性展开成几何数据和粒子表（创建期随机、绘制期零随机）；
//   3) draw(r, t)：只有 t，没有跨帧状态；任意 seek 都出同一帧；t >= duration 时什么都不画。
// 换色 = 换整条 ramp；换 seed = 同一套编排、不同的火星/余烬分布。复制这个文件改几何与相位，
// 就是下一个同风格特效（火球、冰锥、雷击…），不用碰 renderer.js。
//
// 编排（默认 duration = 1.45s，60fps）：
//   0.00–0.30  起手蓄势：火星被吸向手部、光球膨胀、两道强调色弧光旋转
//   0.30–0.46  弧形剑光：沿贝塞尔曲线扫出月牙（渐变主体 + 暗描边 + 白热刃口 + 残影）
//   0.46       命中：白闪 + 卡通冲击星 + 3 道冲击环 + 放射线 + 震动
//   0.46–1.30  余韵：火星抛物线下落、余烬上飘闪烁、烟团扩散
//   1.30–1.45  整体淡出（保证最后一帧不「pop」）
import {
  TAU, clamp, seg, smooth, lerp, ease, rand, rampColor, createParticles, PALETTES,
} from "../renderer.js";

export const meta = {
  name: "Ember Slash 剑光斩击",
  desc: "卡通剑光：起手蓄势 → 弧形斩击 → 命中冲击星/冲击环 → 火星与余烬飘散。纯函数可 seek。",
  tags: ["slash", "sword", "fire", "cartoon", "canvas2d", "impact", "one-shot"],
  size: [960, 540],
  origin: [480, 270],
  duration: 1.45,
  fps: 60,
  loop: false,
  /** 关键时刻（秒）：给工具/demo 做跨风格线同步用（例如像素线的巨剑落地在 1.14s）。 */
  marks: { chargeEnd: 0.3, impact: 0.46 },
  options: {
    palette: PALETTES.ember.main,
    accent: PALETTES.ember.accent,
    seed: 20261202,
  },
};

// ---- 时间轴（秒）。所有相位都从这里读，改这里就能重排节奏。 --------------------------------
const T = {
  charge: 0.3, // 蓄势结束（光球最大）
  slash: 0.3, // 月牙开始扫出
  slashEnd: 0.46, // 月牙扫到命中点
  impact: 0.46, // 命中帧
  ring: 1.24, // 冲击环完全消散
  end: 1.45, // 特效结束（与 meta.duration 一致）
};
const HAND = { x: 246, y: -44 }; // 蓄力手位（设计空间：960×540 中心为原点）
const IMPACT = { x: -78, y: 52 }; // 命中点
const SLASH = { p0: { x: 312, y: -120 }, c: { x: 130, y: -150 }, p1: IMPACT };

// ---- 斩击曲线：二次贝塞尔 + 沿曲线变化的宽度（0 端收尖、中段最宽） -------------------------
const curve = (u) => {
  const a = (1 - u) ** 2, b = 2 * (1 - u) * u, c = u * u;
  return { x: a * SLASH.p0.x + b * SLASH.c.x + c * SLASH.p1.x, y: a * SLASH.p0.y + b * SLASH.c.y + c * SLASH.p1.y };
};
const slashWidth = (u) => Math.sin(Math.PI * clamp(u)) ** 0.9 * 27;

/**
 * 创建一条特效实例。
 * @param {object} o  { palette: hex[]（主色 ramp）, accent: hex[]（强调色 ramp）, seed: number, duration?: number }
 * @returns {{ duration: number, draw(r, t): void }}  draw 是 t 的纯函数，可任意 seek。
 */
export function create(o = {}) {
  const main = o.palette?.length ? o.palette : meta.options.palette;
  const accent = o.accent?.length ? o.accent : meta.options.accent;
  const seed = (o.seed ?? meta.options.seed) | 0;
  const D = o.duration ?? meta.duration;
  const rate = meta.duration / D; // duration 可被宿主改短/改长：内部时间按比例缩放

  // ---- 颜色：只从两条 ramp 取，不出现裸色值；换 palette 后所有元素自动换色 ------------------
  const C = {
    ink: rampColor(main, 0), // 暗描边（剪影）
    deep: rampColor(main, 0.16),
    body: rampColor(main, 0.38),
    mid: rampColor(main, 0.52),
    hot: rampColor(main, 0.72),
    hot2: rampColor(main, 0.86),
    white: rampColor(main, 1),
    rim: rampColor(accent, 0.55),
    rimHot: rampColor(accent, 0.82),
    rimWhite: rampColor(accent, 1),
  };
  const sparkColors = [C.hot2, C.hot, C.white, C.white, C.rimHot];
  const emberColors = [C.hot, C.hot2, C.rimHot];

  // ---- 粒子表：创建期用 mulberry32 一次性生成（确定性），绘制期只按 age 求位置 ---------------
  const sparks = createParticles({
    count: 120,
    seed: seed + 101,
    at: IMPACT,
    spread: 8,
    angle: [-Math.PI * 0.99, -Math.PI * 0.01],
    speed: [130, 640],
    gravity: 760,
    drag: 1.6,
    life: [0.36, 1.05],
    delay: [0, 0.035],
    size: [2.4, 9.5],
    sizeEnd: 0.16,
    colors: sparkColors,
    streak: 0.04,
    alpha: 1,
  });
  const embers = createParticles({
    count: 70,
    seed: seed + 202,
    at: IMPACT,
    spread: 42,
    angle: [-Math.PI * 0.92, -Math.PI * 0.08],
    speed: [30, 140],
    gravity: -150,
    drag: 1.8,
    life: [0.5, 0.98],
    delay: [0, 0.28],
    size: [1.6, 4.6],
    sizeEnd: 0.42,
    colors: emberColors,
    flicker: 0.5,
    alpha: 1,
  });

  // ---- 蓄势火星：绕手部螺旋吸入。纯 rand(seed,i,k)，绘制时只依赖 t ----------------------------
  const motes = Array.from({ length: 30 }, (_, i) => ({
    ang: rand(seed, i, 1) * TAU,
    r: 70 + rand(seed, i, 2) * 180,
    ph: rand(seed, i, 3) * TAU,
    size: 1.1 + rand(seed, i, 4) * 1.9,
    spin: 0.5 + rand(seed, i, 5) * 1.6,
    bright: rand(seed, i, 6),
  }));

  // ---- 烟团：8 个确定性径向渐变，命中后上飘扩散（普通 alpha，读作体积而非光） ------------------
  const smoke = Array.from({ length: 8 }, (_, i) => ({
    ang: rand(seed, i, 11) * TAU,
    spread: 26 + rand(seed, i, 12) * 50,
    rise: 40 + rand(seed, i, 13) * 70,
    delay: i * 0.028,
    size: 22 + rand(seed, i, 14) * 26,
    tint: rampColor(main, 0.08 + rand(seed, i, 15) * 0.12),
  }));

  // ============================================================================================
  function drawCharge(r, t) {
    const k = smooth(0, T.charge - 0.02, t);
    if (k <= 0.001) return;
    const consume = 1 - smooth(T.charge, T.charge + 0.1, t); // 斩击开始后光球被「抽走」
    if (consume <= 0.001) return;

    // 手部冷色氛围 + 暖色光球
    r.blend("add");
    r.glow(HAND.x, HAND.y, 95 + 70 * k, C.mid, 0.16 * k * consume);

    // 螺旋火星
    for (const m of motes) {
      const pull = 1 - 0.78 * ease.outCubic(k);
      const ang = m.ang + t * m.spin * 2.2;
      const wob = Math.sin(t * 6 + m.ph) * 7;
      const rr = m.r * pull + wob;
      const x = HAND.x + Math.cos(ang) * rr;
      const y = HAND.y + Math.sin(ang) * rr * 0.72;
      const a = (0.2 + 0.62 * k) * (0.55 + 0.45 * Math.sin(t * 7 + m.ph)) * consume;
      const color = m.bright > 0.8 ? C.white : m.bright > 0.45 ? C.hot2 : C.rimHot;
      r.glow(x, y, m.size * 7, color, a);
    }

    // 光球：暗描边环（卡通剪影）+ 三层加色
    const orb = 18 + 34 * k + Math.sin(t * 20) * 2.5;
    r.stroke(r.path(circlePoints(HAND.x, HAND.y, orb * 1.28, 20)), { w: 2.6, color: C.ink, alpha: 0.5 * k * consume });
    r.blend("add");
    r.glow(HAND.x, HAND.y, orb * 2.5, C.hot, 0.45 * k * consume);
    r.glow(HAND.x, HAND.y, orb * 1.15, C.hot2, 0.8 * k * consume);
    r.glow(HAND.x, HAND.y, orb * 0.58, C.white, 0.95 * k * consume);

    // 两道旋转强调色弧线（绕光球），给蓄势一个「在转」的读法
    for (let i = 0; i < 2; i++) {
      const rot = t * (2.4 + i * 1.3) + i * 2.1;
      const pts = [];
      for (let j = 0; j <= 16; j++) {
        const a = rot + (j / 16) * TAU * 0.72;
        const rr = orb * (1.65 + i * 0.42);
        pts.push([HAND.x + Math.cos(a) * rr, HAND.y + Math.sin(a) * rr]);
      }
      r.stroke(r.path(pts, false), { w: 2.4 - i * 0.7, color: i ? C.rimHot : C.hot2, alpha: 0.65 * k * consume, blend: "add", blur: 8 });
    }
  }

  // ============================================================================================
  function drawSlash(r, t) {
    const appear = smooth(T.slash, T.slash + 0.08, t);
    const fade = 1 - smooth(T.impact, T.impact + 0.2, t); // 命中后 0.2s 内收掉月牙，把画面让给冲击
    const tipU = clamp(seg(t, T.slash, T.slashEnd) * 1.12);
    if (appear <= 0.01 || fade <= 0.01 || tipU <= 0.05) return;

    // 月牙随扫击逐渐变长（0→1），而不是一开始就整条出现：t=0.40 时只到全程 70% 处
    const solid = appear * fade;
    const endU = Math.max(0.08, tipU);
    const outer = r.ribbonPath(curve, 0.02, endU, (u) => slashWidth(u) + 3, { inner: 1.5, segments: 26 });
    const body = r.ribbonPath(curve, 0.02, endU, slashWidth, { inner: 0.55, segments: 26 });

    // 1) 暗描边：先画一圈更宽的深色，让月牙在任何背景上都有卡通剪影
    r.fill(outer, { color: C.ink, alpha: 0.5 * solid });
    // 2) 宽而淡的 additive bloom（shadowBlur 在这里最贵，renderer 可全局关掉）
    r.glowStroke(body, { width: 20, color: C.hot, alpha: 0.46 * solid, blur: 30 });
    // 3) 主体：沿斩击方向的白热渐变，热区集中在命中端
    r.fill(body, {
      gradient: r.grad(SLASH.p0.x, SLASH.p0.y, IMPACT.x, IMPACT.y, [
        [0, C.deep, 0],
        [0.14, C.body, 0.32],
        [0.44, C.mid, 0.68],
        [0.74, C.hot, 0.92],
        [1, C.white, 1],
      ]),
      alpha: (0.66 + 0.34 * appear) * fade,
      blend: "add",
    });
    // 4) 白热刃芯：沿曲线中轴的一条细线，颜色随 u 从橙到白（ribbonFill 的「沿曲线变色」）
    r.ribbonFill(curve, 0.03, endU, (u) => Math.max(0.7, slashWidth(u) * 0.14), (u) => (u > 0.72 ? C.white : u > 0.4 ? C.hot2 : C.hot), {
      segments: 20,
      inner: 1,
      alpha: 0.6 * solid,
      blend: "add",
    });

    // 5) 白热刃口：亮头沿曲线头扫过，拖 9 个递减残影
    const tip = curve(tipU);
    r.blend("add");
    for (let j = 0; j < 9; j++) {
      const u = clamp(tipU - j * 0.036);
      if (u <= 0.03) break;
      const p = curve(u);
      const sz = (1 - j / 9) * (16 - j * 1.1) * (0.7 + 0.3 * appear);
      r.glow(p.x, p.y, sz, j < 2 ? C.white : C.hot2, (0.72 - j * 0.07) * solid);
    }
    r.glow(tip.x, tip.y, 16 + 6 * Math.sin(t * 40), C.white, solid);
    // 6) 两道错位残影：让「扫过去」这件事有速度感
    for (let i = 0; i < 2; i++) {
      r.save();
      r.translate(i ? -7 : 6, i ? -6 : -8);
      r.fill(r.ribbonPath(curve, 0.08, clamp(tipU - 0.03), () => 3.4, { inner: 1, segments: 20 }), {
        color: i ? C.rimWhite : C.hot2,
        alpha: (0.22 - i * 0.08) * solid,
        blend: "add",
      });
      r.restore();
    }
  }

  // ============================================================================================
  function drawImpact(r, t, endFade) {
    const since = t - T.impact;
    if (since < 0) return;

    // 1) 命中白闪：小而快，别盖住后面的冲击星
    const fr = 90 + 340 * ease.outCubic(clamp(since / 0.15));
    r.flash(IMPACT.x, IMPACT.y, fr, [
      [0, C.white, 0.7 * (1 - clamp(since / 0.14))],
      [0.32, C.hot2, 0.32 * (1 - clamp(since / 0.22))],
      [1, C.deep, 0],
    ]);

    // 2) 冲击环：细、亮、快速扩散；内层白热、外层强调色
    for (let i = 0; i < 3; i++) {
      const d = clamp((since - i * 0.04) / (T.ring - T.impact) / (1 - i * 0.12));
      if (d <= 0 || d >= 1) continue;
      r.ring(IMPACT.x, IMPACT.y, lerp(18, 250, ease.outCubic(d)) * (1 - i * 0.1), {
        w: lerp(8, 1.1, d),
        color: i === 0 ? C.white : i === 1 ? C.rimHot : C.rim,
        alpha: (1 - d) ** 1.6 * 0.8 * endFade,
        blur: 14 * (1 - d),
      });
    }

    // 3) 放射速度线：12 条，起点贴环外，长短/宽窄不一（放在星后面当背景爆发线）
    r.save();
    r.blend("add");
    for (let i = 0; i < 12; i++) {
      const d = clamp(since / 0.3 - (i % 4) * 0.012);
      if (d <= 0 || d >= 1) continue;
      const a = (i / 12) * TAU + 0.22;
      const r0 = lerp(58, 175, ease.outCubic(d));
      const r1 = r0 + lerp(120, 20, d) * (i % 2 ? 0.75 : 1);
      r.stroke(
        r.line(
          IMPACT.x + Math.cos(a) * r0,
          IMPACT.y + Math.sin(a) * r0 * 0.88,
          IMPACT.x + Math.cos(a) * r1,
          IMPACT.y + Math.sin(a) * r1 * 0.88,
        ),
        { w: lerp(6, 1, d), color: i % 3 === 0 ? C.white : i % 2 ? C.rimHot : C.hot2, alpha: (1 - d) * 0.68 * endFade, cap: "round" },
      );
    }
    r.restore();

    // 4) 卡通冲击星：长/短尖刺交替 + 粗暗描边；主体用普通混合、不透明渐变，读作「实心卡通星」
    const st = clamp(since / 0.32);
    const grow = 0.55 + 0.65 * ease.outBack(st);
    const shrink = 1 - 0.8 * ease.inCubic(clamp((since - 0.2) / 0.55));
    const starFade = 1 - smooth(0.52, 0.8, since); // 冲击星在 0.8s 前收干净，把画面留给余烬
    const scale = grow * shrink;
    if (scale > 0.02 && starFade > 0.01) {
      const pts = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * TAU;
        const spike = i % 2 ? 40 : 128 + Math.sin(i * 2.7) * 24;
        pts.push([Math.cos(a) * spike * scale, Math.sin(a) * spike * scale * 0.92]);
      }
      const star = r.path(pts);
      r.save();
      r.translate(IMPACT.x, IMPACT.y);
      r.rotate(-0.28 + st * 0.5);
      // 外发光（加色）→ 实心星体（普通混合，带明暗）→ 暗描边 → 白热核心
      r.glow(0, 0, 170 * scale, C.hot2, 0.3 * endFade * starFade);
      r.fill(star, {
        gradient: r.radial(0, 0, 0, 132 * scale, [
          [0, C.white, 1],
          [0.32, C.hot2, 1],
          [0.78, C.hot, 1],
          [1, C.hot, 0.98],
        ]),
        alpha: endFade * starFade,
      });
      r.stroke(star, { w: 4.6, color: C.ink, alpha: 0.72 * endFade * starFade });
      r.fill(star, {
        gradient: r.radial(0, 0, 0, 74 * scale, [
          [0, C.white, 0.95],
          [1, C.white, 0],
        ]),
        alpha: endFade * starFade,
        blend: "add",
      });
      r.restore();
    }

    // 5) 火星（抛物线下落 + 拖尾）与余烬（上飘闪烁）
    sparks.draw(r, t, T.impact, { gain: endFade });
    embers.draw(r, t, T.impact, { gain: endFade });

    // 6) 烟团：普通 alpha 的径向渐变，上飘扩散；放在粒子之后压住一部分亮部更像体积烟
    for (const s of smoke) {
      const d = clamp((since - s.delay) / 0.75);
      if (d <= 0 || d >= 1) continue;
      const dist = s.spread + ease.outCubic(d) * 40;
      const x = IMPACT.x + Math.cos(s.ang) * dist;
      const y = IMPACT.y + Math.sin(s.ang) * dist * 0.5 - d * s.rise;
      const rr = s.size * (0.5 + d * 1.6);
      const a = (1 - d) * 0.16 * endFade;
      r.fill(r.path(circlePoints(x, y, rr, 16)), {
        gradient: r.radial(x, y, 0, rr, [
          [0, s.tint, a],
          [0.6, C.ink, a * 0.55],
          [1, C.ink, 0],
        ]),
      });
    }
  }

  // ============================================================================================
  /** 冷色侧光：在屏幕空间盖一层强调色渐变（不跟设计空间缩放，避免小画布上出现色块边界）。 */
  function drawRim(r, t, endFade) {
    const a = smooth(T.slash, T.slash + 0.16, t) * (1 - smooth(T.slash + 0.4, T.end, t)) * 0.2 * endFade;
    if (a <= 0.005) return;
    const s = Math.min(r.w / 960, r.h / 540);
    const x0 = r.w / 2 + SLASH.p0.x * s, y0 = r.h / 2 + SLASH.p0.y * s;
    const x1 = r.w / 2 + IMPACT.x * s, y1 = r.h / 2 + IMPACT.y * s;
    r.save();
    r.blend("add");
    r.alpha(a);
    r.ctx.fillStyle = r.grad(x0, y0, x1, y1, [
      [0, C.rim, 1],
      [1, C.rim, 0],
    ]);
    r.ctx.fillRect(0, 0, r.w, r.h);
    r.restore();
  }

  // ============================================================================================
  function draw(r, t) {
    if (t < 0 || t >= D) return; // 单次特效契约：超出 duration 不画（页面自检会验证）
    const tt = t * rate;
    const s = Math.min(r.w / 960, r.h / 540); // 等比适配任意画布，构图不变形
    const shake = r.shake(tt, T.impact, 13, { decay: 0.3, freq: 46 });
    const endFade = 1 - smooth(T.end - 0.16, T.end, tt); // 收尾淡出，避免最后一帧 pop
    r.save();
    r.translate(r.w / 2, r.h / 2);
    r.scale(s, s);
    r.translate(shake[0], shake[1]);
    drawCharge(r, tt);
    drawSlash(r, tt);
    drawImpact(r, tt, endFade);
    r.restore();
    drawRim(r, tt, endFade); // 屏幕空间叠加，放在最后
  }

  return { duration: D, draw };
}

/** 圆采样成点列（renderer 只依赖 Path2D，不额外提供 arc 图元）。 */
function circlePoints(x, y, radius, segments) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * TAU;
    pts.push([x + Math.cos(a) * radius, y + Math.sin(a) * radius]);
  }
  return pts;
}