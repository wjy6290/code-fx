// style/canvas2d/effects/fireball-throw.js — 卡通风格线：火球投掷「Fireball Throw」。
//
// 参考：patch-gg/pixelfx `src/fx/moves/fireball-throw.js`（MIT，阶段/锚点/节奏）+
// `src/fx/fire/fireball.js` + `src/fx/arcane/spell-charge.js`（火球与蓄力的视觉语言，
// 二者分别改编自 Sprite Fusion 的 MIT 开源 fireball / energy / explosion 教程）。
// 上游提交 5294518ce7c72e48b6100a744596e0acf57f2826（2026-11-12）。
// 本文件只用本仓库 renderer.js 的图元重新画；上游 act 层的角色动作/受击由宿主负责，本特效纯视觉。
//
// 契约（与 effects/ember-slash.js 相同）：
//   const fx = create({ palette, accent, seed });
//   fx.draw(r, t);   // 绘制期只读 t；t < 0 或 t >= duration 什么都不画
// 一次性特效；0.08s 开始蓄力、0.95s 发射、1.41s 命中（与上游 charge/THROW/HIT 一致）。
import { clamp, smooth, lerp, ease, rand, mulberry32, rampColor, createParticles, PALETTES } from "../renderer.js";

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

// ---- 时间轴（秒，设计时轴） -----------------------------------------------------------------
const T = {
  chargeStart: 0.08,
  throw: 0.95,
  hit: 1.41,
  fadeStart: 3.25,
  end: 3.8,
};
// 设计空间以画布中心为原点：hand (252,330) → (-228,60)，target (720,352) → (240,82)
const HAND = { x: -228, y: 60 };
const TARGET = { x: 240, y: 82 };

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
  const rate = meta.duration / D;

  const C = {
    ink: rampColor(main, 0),
    deep: rampColor(main, 0.16),
    body: rampColor(main, 0.36),
    mid: rampColor(main, 0.52),
    hot: rampColor(main, 0.7),
    hot2: rampColor(main, 0.85),
    pale: rampColor(main, 0.95),
    white: rampColor(main, 1),
    rim: rampColor(accent, 0.5),
    rimHot: rampColor(accent, 0.78),
    rimWhite: rampColor(accent, 1),
  };
  const rnd = mulberry32(seed * 11 + 5);

  // ============================================================================================
  function draw(r, t) {
    if (t < 0 || t >= D) return;
    const tt = t * rate;
    const s = Math.min(r.w / 960, r.h / 540);
    r.save();
    r.translate(r.w / 2, r.h / 2);
    r.scale(s, s);
    // TODO(实现): 蓄力 → 弹道飞行/尾迹 → 命中爆发 → 火星/烟/残焰衰减
    r.restore();
    void tt;
    void rnd;
    void HAND;
    void TARGET;
    void clamp;
    void smooth;
    void lerp;
    void ease;
    void rand;
    void createParticles;
    void T;
  }

  return { duration: D, draw };
}