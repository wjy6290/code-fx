// style/canvas2d/catalog.js — 卡通风格线的画廊适配入口。
//
// 画廊构建（Node）与浏览器都 import 本模块的命名数组 `entries`；下面的 create() 只在真正创建播放实例时
// 才碰 canvas / Canvas2D context，所以 Node 侧构建可以安全 import 本文件做静态注册。
//
// 每条记录：
//   { id, name, category, duration, loop, size, origin, tags, referenceEffectId, create }
//   create({ canvas, seed, palette }) => { duration, render(timeSeconds), dispose() }
//
// 约定：
// - `palette` 可以是 PALETTE_PRESETS 里的名字（"volt"/"ember"/"frost"/"toxic"），也可以是主色 hex 数组，
//   或 { main: hex[], accent: hex[] }。不传时用该特效的默认配色（见各 effects/*.js 的 meta.options）。
// - `seed` 不传时用该特效的默认 seed；同 seed + 同时间在同一环境内输出一致（任意 seek/倒放都一样）。
// - 宿主 canvas 的 CSS 布局完全归宿主：适配器不写、也不清空内联 `width`/`height`，创建/渲染/宿主改
//   backing store/重复 dispose 后都原样保留宿主当前的值与优先级（含 `!important`）；完全由样式表控制尺寸时
//   不留下内联尺寸。renderer 在 create()/resize() 内部会按 demo 习惯写 `canvas.style.width/height`，本适配器
//   会先快照宿主的内联尺寸与优先级，再在调用后原样恢复。
// - 宿主 canvas 的 backing store 尺寸由调用方决定：适配器跟随 `canvas.width/height`（dpr=1）等比适配。
//   只有 width/height 两个属性都未配置（DOM 新建 canvas 的默认 300×150）时，才按设计画布 `size` 初始化；
//   宿主显式给的 300×150 保持不变，CSS 像素尺寸独立处理。宿主后续改 backing store 时按新像素尺寸重排，
//   构图仍按设计画布等比缩放。
// - 生命周期由调用方调度：只响应 render(t)；dispose() 幂等，可重复调用，会清空本实例画过的内容。
import { create as createRenderer, PALETTES } from "./renderer.js";
import * as lightning from "./effects/lightning-strike.js";
import * as fireball from "./effects/fireball-throw.js";

/** 可用的命名配色（均为主色 ramp + 强调色 ramp 两条 hex 数组）。 */
export const PALETTE_PRESETS = {
  volt: { label: "伏特 Volt", main: lightning.meta.options.palette, accent: lightning.meta.options.accent },
  ember: { label: PALETTES.ember.label, main: PALETTES.ember.main, accent: PALETTES.ember.accent },
  frost: { label: PALETTES.frost.label, main: PALETTES.frost.main, accent: PALETTES.frost.accent },
  toxic: { label: PALETTES.toxic.label, main: PALETTES.toxic.main, accent: PALETTES.toxic.accent },
};

const isHexRamp = (v) => Array.isArray(v) && v.length >= 2 && v.every((c) => typeof c === "string" && /^#?[0-9a-f]{3,8}$/i.test(c));

/** 把宿主传入的 palette 解析成 {main, accent}；不认识的值退回特效默认配色。 */
function resolvePalette(palette, defaults) {
  if (isHexRamp(palette)) return { main: palette, accent: defaults.accent };
  if (palette && typeof palette === "object") {
    const main = isHexRamp(palette.main) ? palette.main : null;
    const accent = isHexRamp(palette.accent) ? palette.accent : null;
    if (main) return { main, accent: accent ?? defaults.accent };
  }
  if (typeof palette === "string") {
    const p = PALETTE_PRESETS[palette];
    if (p) return { main: p.main, accent: p.accent };
  }
  return { main: defaults.palette, accent: defaults.accent };
}

/**
 * 快照宿主 canvas 的 width/height 内联值及 CSS 优先级（含 !important）。
 * renderer 的 create()/resize() 会按 demo 习惯写 canvas.style.width/height，适配器在调用后用它原样还回去。
 */
function snapshotInlineSize(canvas) {
  return {
    hasStyleAttr: canvas.hasAttribute("style"),
    width: { value: canvas.style.getPropertyValue("width"), priority: canvas.style.getPropertyPriority("width") },
    height: { value: canvas.style.getPropertyValue("height"), priority: canvas.style.getPropertyPriority("height") },
  };
}
/** 恢复宿主的内联 width/height 与优先级；不碰宿主的其它内联样式；宿主原本没有 style 属性时不留下空属性。 */
function restoreInlineSize(canvas, snap) {
  for (const [prop, item] of [["width", snap.width], ["height", snap.height]]) {
    if (item.value) canvas.style.setProperty(prop, item.value, item.priority);
    else if (canvas.style.getPropertyValue(prop)) canvas.style.removeProperty(prop);
  }
  if (!snap.hasStyleAttr && canvas.style.length === 0) {
    // Chrome 的 CSSStyleDeclaration → style 属性同步是延迟的：直接 removeAttribute("style") 会被随后的一次
    // 空属性序列化覆盖（留下 style=""）。先读一次属性强制 flush，再移除，才能恢复「原本没有 style 属性」。
    void canvas.getAttribute("style");
    canvas.removeAttribute("style");
  }
}

/**
 * 为一个特效模块创建画廊实例。
 * @param {{id: string, size: number[], duration: number}} entry 目录记录
 * @param {{create: Function, meta: object}} effect 特效模块
 * @param {{canvas: HTMLCanvasElement, seed?: number, palette?: any, shadow?: boolean}} opts
 * @returns {{duration: number, render(t: number): void, dispose(): void}}
 */
function attach(entry, effect, { canvas, seed, palette, shadow = true } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") throw new Error(`catalog: ${entry.id} create() 需要 { canvas }`);
  const [dw, dh] = entry.size;
  // width/height 两个属性都未配置时才视为「DOM 新建 canvas 的默认 300×150」，按设计画布初始化；
  // 宿主显式给的 300×150（HTML 属性或 JS 赋值）保持不变——数值相等不能作为判断依据。
  const unconfiguredBacking = !canvas.hasAttribute("width") && !canvas.hasAttribute("height");
  const styleSnap = snapshotInlineSize(canvas);
  if (unconfiguredBacking) {
    canvas.width = dw;
    canvas.height = dh;
  }
  const width = canvas.width || dw;
  const height = canvas.height || dh;
  let renderer;
  try {
    renderer = createRenderer({ canvas, width, height, dpr: 1, alpha: true, shadow });
  } finally {
    // 创建期 renderer 会拿 canvas 的内联 CSS 尺寸做 demo 布局；适配器把宿主当前值/优先级还原。
    restoreInlineSize(canvas, styleSnap);
  }
  renderer.clear(null);

  const defaults = effect.meta.options;
  const colors = resolvePalette(palette, defaults);
  const fx = effect.create({ palette: colors.main, accent: colors.accent, seed: seed ?? defaults.seed });
  let disposed = false;
  let knownW = canvas.width;
  let knownH = canvas.height;

  return {
    duration: fx.duration ?? entry.duration,
    /** 在宿主的 canvas 上渲染指定时点；每次先清掉上一帧，超出 [0, duration) 时输出透明空帧。 */
    render(t) {
      if (disposed) return;
      if (canvas.width !== knownW || canvas.height !== knownH) {
        knownW = canvas.width;
        knownH = canvas.height;
        const snap = snapshotInlineSize(canvas);
        try {
          renderer.resize(knownW || dw, knownH || dh, 1);
        } finally {
          restoreInlineSize(canvas, snap);
        }
      }
      renderer.clear(null);
      fx.draw(renderer, t);
    },
    /** 释放实例持有的资源（幂等）。不销毁宿主 canvas，只清掉本实例画的内容。 */
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.clear(null);
    },
  };
}

function makeEntry(def) {
  const m = def.effect.meta;
  const entry = {
    id: def.id,
    name: m.name,
    category: def.category,
    duration: m.duration,
    loop: false,
    size: [...m.size],
    origin: [...m.origin],
    tags: [...m.tags],
    referenceEffectId: def.referenceEffectId,
    // 可选元数据：给跨风格对齐/宿主定位用的关键时刻与空间锚点（设计画布像素）。
    marks: { ...m.marks },
    anchors: { ...m.anchors },
    defaultSeed: m.options.seed,
    palettes: Object.keys(PALETTE_PRESETS),
    create(opts) {
      return attach(entry, def.effect, opts);
    },
  };
  return entry;
}

export const entries = [
  makeEntry({
    id: "canvas2d:lightning-strike",
    effect: lightning,
    category: "lightning",
    referenceEffectId: "pixelfx:lightning/lightning-strike",
  }),
  makeEntry({
    id: "canvas2d:fireball-throw",
    effect: fireball,
    category: "moves",
    referenceEffectId: "pixelfx:moves/fireball-throw",
  }),
];