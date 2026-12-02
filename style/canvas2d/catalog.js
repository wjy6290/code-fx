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
// - 宿主 canvas 的尺寸由调用方决定：适配器跟随 canvas.width/height 等比适配；若宿主拿到的还是
//   新建 canvas 的默认 300×150，则按设计画布 `size` 初始化。适配器不改宿主的 CSS 布局。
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
 * 为一个特效模块创建画廊实例。
 * @param {{id: string, size: number[], duration: number}} entry 目录记录
 * @param {{create: Function, meta: object}} effect 特效模块
 * @param {{canvas: HTMLCanvasElement, seed?: number, palette?: any, shadow?: boolean}} opts
 * @returns {{duration: number, render(t: number): void, dispose(): void}}
 */
function attach(entry, effect, { canvas, seed, palette, shadow = true } = {}) {
  if (!canvas || typeof canvas.getContext !== "function") throw new Error(`catalog: ${entry.id} create() 需要 { canvas }`);
  const [dw, dh] = entry.size;
  // 新建 canvas 的默认尺寸（300×150）视为「宿主还没设置」，按设计画布初始化；否则跟随宿主尺寸。
  if (canvas.width === 300 && canvas.height === 150) {
    canvas.width = dw;
    canvas.height = dh;
  }
  const width = canvas.width || dw;
  const height = canvas.height || dh;
  const renderer = createRenderer({ canvas, width, height, dpr: 1, alpha: true, shadow });
  renderer.clear(null);
  // renderer 会写 canvas 的内联 CSS 尺寸（方便 demo 页）；画廊里布局归宿主，这里清掉。
  canvas.style.width = "";
  canvas.style.height = "";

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
        renderer.resize(knownW || dw, knownH || dh, 1);
        canvas.style.width = "";
        canvas.style.height = "";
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