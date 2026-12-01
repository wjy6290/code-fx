# runtime/ —— code-fx 的零依赖 HTML 游戏运行时

把 `fx/` 里的 pixelfx 特效**直接**接进 HTML 游戏：一个 `<canvas>` + 两个 ESM 模块 + 一个固定步长循环。
无构建步骤、无 npm 依赖、无第三方库、无 Node API（`player.js` 只 import `./core/index.js`）。

> 决策依据：网页游戏用**运行时 JS 特效**，序列帧/三图只做引擎移植与留档（见 [`docs/06` §3.4](../docs/06-effect-asset-expansion.md)、[`docs/05`](../docs/05-three-texture-export-plan.md)）。
> 设计与验证记录：[`docs/08-html-runtime.md`](../docs/08-html-runtime.md)。

## 目录

```
runtime/
├─ core/                   上游 pixelfx src/core 的副本（15 个文件 / ~130 KB / MIT），index.js 汇总导出
├─ compat/weather-lib.js   fx/weather/cinder-drift.js 依赖的上游天气助手 clip() 的兼容层（见下）
├─ player.js               播放器：帧缓冲 + 固定步长 + ImageData/离屏 canvas 最近邻放大 + stats
├─ effects.js              特效注册表：直接 re-export `../fx/**`（不复制特效源码）
├─ demo.html               浏览器自证 demo（播放/暂停/停止/seek/换色/换 seed/循环/性能与错误面板）
├─ serve.mjs               零依赖静态服务器（服务**仓库根目录**）
└─ test.mjs                Node 无 DOM 测试（渲染 / 确定性 / 换色 / 收尾 / 大帧 / 浏览器安全）
```

`runtime/core/` 与上游 `references/pixelfx/src/core` 的唯一差异：`painter.js` 含本仓库的
`Painter.line(NaN)` 有限数守卫补丁（3 行，`patches/painter.js`），其余 15 个文件逐字节相同。上游 `NOTICE.md`
里的 Hugo Duprez（`sim.js`）与 Hollow Crown（`act.js`）署名继续生效，见仓库根 [`NOTICE.md`](../NOTICE.md)。

## 30 秒跑起来

```bash
node runtime/serve.mjs            # 默认 8123；服务仓库根，不是 runtime/
# 打开 http://127.0.0.1:8123/runtime/demo.html
```

```bash
node runtime/test.mjs             # 无 DOM 验收：3 个特效 × 20 帧 + 6 类断言
```

## 接入一个 HTML 游戏

1. 把 `runtime/` 与 `fx/` 作为**同级目录**放进游戏（例如 `<game>/runtime/` 与 `<game>/fx/`）。
   游戏只需要这两个目录，不依赖 `work/`、`gallery/` 或上游 checkout。
2. 在页面里加一个 import map（**必需**，原因见下节），然后 import 运行时。
3. 用 `requestAnimationFrame` 调 `update(dt)` + `render()`。

最小可运行页面（放在 `<game>/runtime/` 下，与 demo.html 同级）：

```html
<!doctype html>
<canvas id="view"></canvas>
<script type="importmap">
{
  "imports": {
    "../core/index.js": "./core/index.js",
    "../fx/weather/_lib.js": "./compat/weather-lib.js"
  }
}
</script>
<script type="module">
  import { createPlayer } from "./player.js";
  import { createRegistry } from "./effects.js";

  const player = createPlayer({
    canvas: document.getElementById("view"),
    scale: 2,            // 逻辑像素 -> 屏幕像素，最近邻整数放大
    fps: 30,             // 固定步长（特效的原生节奏）
    background: "ground" // 核心 backdrop：none | dark | ground | sky | light | black
  });
  player.registerAll(createRegistry());     // 3 个内置特效；也可以 register(id, module) 逐个加
  player.onDone(() => console.log("effect finished"));
  player.play("moves/thousand-swords", { seed: 7 });

  let last = performance.now();
  function frame(ts) {
    const dt = Math.min(0.25, Math.max(0, (ts - last) / 1000));
    last = ts;
    player.update(dt);   // 累加器：只按 1/fps 的整数步推进，60/144Hz 渲染不会改变模拟结果
    player.render();     // 画布绘制（每帧一次）
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
</script>
```

### 为什么需要 import map

`fx/` 里的特效是按 pixelfx 沙箱布局写的（`tools/setup.mjs` 会把 `fx/<cat>/x.js` 拷进
`work/pixelfx-sandbox/src/fx/`），因此它们 import core 的写法是 `../../core/index.js`。在「`runtime/` 与 `fx/`
同级」的布局下，这句会解析到 `<站点根>/core/index.js`，而真正的 core 在 `<站点根>/runtime/core/`。import map
把这两个 URL 映射过去（浏览器与 `runtime/test.mjs` 里的 Node 解析钩子做的是同一件事）：

| fx 里的写法 | 实际解析到 | import map 指向 |
|---|---|---|
| `../../core/index.js` | `/core/index.js` | `./core/index.js`（即 `/runtime/core/index.js`） |
| `./_lib.js`（仅 cinder-drift） | `/fx/weather/_lib.js` | `./compat/weather-lib.js` |

`_lib.js` 是上游天气特效共用助手，只存在于上游 checkout，不在本仓库 `fx/` 里；`cinder-drift.js` 只用到它的
`clip()`，而运行时的帧尺寸本来就等于特效画布、core `Painter` 自身已做边界裁剪，所以
`compat/weather-lib.js` 用恒等 `clip()` 提供逐像素等价的行为（详见该文件注释）。

> 把页面放在 `runtime/` 之外时，按相对位置改写这两个映射键（键是相对**页面 URL** 解析的，值是相对页面的目标）。
> 这是本运行时唯一需要调用方配合的布局约定。

## API

```js
const player = createPlayer({ canvas, scale = 1, fps = 30, background = "none", width, height, groundY });
```

| 选项 | 说明 |
|---|---|
| `canvas` | 目标 `<canvas>`（必填）。播放时其 backing store 会被设为 `逻辑尺寸 × scale` |
| `scale` | 整数最近邻放大倍数（默认 1）；`imageSmoothingEnabled = false` |
| `fps` | **固定步长**频率（默认 30，与特效 `meta.fps` 对齐），模拟型特效内部再按 core 的 120Hz 子步进 |
| `background` | core backdrop：`"none"`（透明）/`"dark"`/`"ground"`/`"sky"`/`"light"`/`"black"` |
| `width` / `height` | 强制逻辑帧尺寸；省略则跟随每个特效的 `meta.size` |
| `groundY` | backdrop 地平线（帧像素）；默认取特效 `meta.origin[1]` |

| 方法 / 属性 | 说明 |
|---|---|
| `register(id, module)` / `registerAll(mapOrObject)` | 注册 pixelfx 特效模块（`{meta, draw}` 或 `{meta, create}`）；内置 3 个用 `createRegistry()` |
| `play(id, opts?)` | 播放/重播。`opts`: `{ x, y, seed, palette, accent, light, options, loop, groundY }`；`x/y` 默认 `meta.origin`；`options` 是特效自己的参数；`loop` 覆盖 `meta.loop`。立即渲染第 0 帧 |
| `update(dtSeconds)` | 固定步长累加器：`dt` 累加到 ≥ `1/fps` 才推进；单次最多 8 步，超过 `0.25s` 的 dt 会被截断（切后台恢复不追帧） |
| `render()` | `clearFrame → draw back → (actor hook) → draw front → composite → putImageData → drawImage` |
| `pause()` / `resume()` | 暂停/恢复推进（`render()`/stats 照常） |
| `stop()` | 一次性特效提前收尾、循环特效 0.3s 淡出，随后触发 `onDone` 并自动停 |
| `seek(t)` | 跳到 `t` 秒：一次性特效钳在 `[0, duration]`，循环按 `duration` 取模。实现是**固定步长从 0 重放**（纯函数型精确、模拟型确定性重放）；从结束状态 seek 回时间轴内会停在暂停帧（`resume()`/`play()` 继续） |
| `setPalette(palette)` / `setSeed(n)` | 热切换：重建实例并确定性重放到当前时间（循环取相位 `t % duration`，重放成本与循环时长无关）；`setPalette(null)` 恢复特效默认 |
| `setActor(fn)` | **act 角色表演预留钩子**：`fn(painter, t)` 在特效 back/front 层之间调用，画在特效局部像素空间；本阶段不接线 `act`（见「已知限制」） |
| `onDone(cb)` | 结束回调（一次性到时长 / stop 淡出结束），参数是 player 自身；只触发一次 |
| `stats` | `{ ms, fps }`：最近 60 帧 `draw + composite` 的均值（不含 `clearFrame`/`putImageData`/放大），以及最近 60 帧的实测渲染率 |
| `time` / `duration` / `effectId` / `loop` / `paused` / `ended` / `width` / `height` / `scale` / `canvas` / `effects` | 只读状态 |
| `fps` | 固定步长频率（构造参数） |

### 固定步长与 seek 的语义

- 逻辑时钟与 core 的 `fx.t` 一致；`fps` 只决定**推进粒度**，不影响特效内部物理：模拟型特效在 core 里按
  `ceil(dt*120)` 子步进，因此 30Hz 与 144Hz 下轨迹一致。
- `seek()` 不是「改一个变量」：它重建实例，再用与播放完全相同的固定步长重放到目标时间。纯函数型特效（`draw(p,t)`）
  结果精确；模拟型特效是确定性重放（同 seed 同 t 必得同一帧），成本 ≤ 0.3s 的淡出 + 目标时长。
- 同一个 seed + 同一个 t 两次渲染逐字节一致（`runtime/test.mjs` 断言）。

### 换色 / 换 seed

`palette` 是任意长度的 `#rrggbb` 数组；core `resolveOptions` 会自动 `fit()` 到特效声明的阶数，所以短色板也安全。
内置色板见 `effects.js` 的 `PALETTES`（core 的 `fire/ice/poison/gold/candy/...`），也可以传自己的。
`palette` 只换主色板；`accent`（万剑归宗的暖金强调色）是独立选项。

## 性能（本机实测）

环境：Windows / Chrome 160.0.8171.0 dev headless（`--disable-gpu`，1600×900，CDP 实时读数，非虚拟时间）、
Node v24.18.0。`ms/frame` 是 `draw + composite`（即 `stats.ms`，不含放大与上屏），`fps` 是 `stats.fps`。

| 特效 | 画布 | 形态 | 采样帧 | ms/frame | fps |
|---|---|---|---|---|---|
| `moves/thousand-swords` | 320×216 | 一次性 | t=0.90s（剑雨） | 1.73 | 60.2 |
| `moves/thousand-swords` | 320×216 | 一次性 | t=1.15s（冲击，最重帧） | 2.28–2.69 | 60.0–64.3 |
| `moves/thousand-swords` | 320×216 | 一次性 | 播放中最近 60 帧均值 | 2.08–2.19 | 60.3 |
| `weather/cinder-drift` | 256×144 | 循环 | t=3.20s / 播放均值 | 1.02–1.23 | 60.0–60.2 |
| `impacts/splinter-burst` | 200×136 | 一次性 | t=0.60s（碎裂） | 1.19 | 60.2 |
| `impacts/splinter-burst` | 200×136 | 一次性 | 播放中最近 60 帧均值 | 1.55 | 62.4 |

Node 无 DOM 测试（`draw + composite`，20 帧中位数）：thousand-swords ≈1.2–1.3ms、cinder-drift ≈1.3ms、
splinter-burst ≈0.8ms。上游预算线是 <2ms/帧、`check.mjs` 在 >4ms 时警告；冲击帧略超 2ms 预算但仍远低于
60fps 的 16.7ms 帧预算。数字会随机器/浏览器/帧内容变化，用 demo 页面上的 `stats` 复测即可。

## demo.html

`node runtime/serve.mjs` 后打开 <http://127.0.0.1:8123/runtime/demo.html>。页面包含：特效选择、9 套 palette、
seed 重掷、播放/暂停/停止、时间滑杆（seek）、循环开关；HUD 显示 `ms/frame`（最近 60 帧）、实测 fps、逻辑/backing
canvas 尺寸、时间、palette/seed；顶部常驻 `JS errors: 0`，任何异常/未处理 rejection 会显示在底部红色面板。

查询参数便于复现截图/问题（demo 会按参数初始化）：

```
?fx=moves/thousand-swords&palette=poison&seed=9&t=1.15&paused=1
?fx=weather/cinder-drift&loop=1&t=3.2&paused=1
```

## 验证

```bash
node runtime/test.mjs
```

覆盖：① 每个特效 20 帧有非空像素；② 同 seed/同 t 两个实例的 color/light 缓冲逐字节一致；③ 换 palette 输出改变；
④ 一次性特效在 `t = duration` 时 color/light 为空（pixelfx 契约）；⑤ 960×540 大帧 40 帧不抛异常；
⑥ `player.js` 在 Node 里可 import（不触碰 DOM）且不 import 任何 Node API。

## 已知限制

1. **act / 角色表演未接入**：core 里的 `act/rig` 已随 core 带来，但 `player` 没有实现「角色 sprite 与特效 onBody 合成」
   的宿主逻辑；`setActor(fn)` 只预留了在 back/front 之间画自定义角色的位置（`docs/06` §5 决策 5：后置）。
2. **模拟型 seek 是重放**：精确、确定性，但成本与目标时间成正比（一次性特效 ≤ duration；循环特效按相位，成本有界）。
   不适合每帧 seek 的拖动预览场景（拖滑杆时可以接受）。
3. **需要 import map**（2 个键），因为 `fx/` 源码是按沙箱布局写的，且 `weather/_lib.js` 只在上下游。运行时没有改
   `fx/`，也没有把特效源码复制进 `runtime/`（避免与画廊/沙箱漂移）。
4. **渲染是 CPU 像素合成**：没有 WebGL/bloom/后处理；单帧成本随 glow 数量上升（冲击帧最重）。上游内核的约束
   （整数像素、无抗锯齿、Bayer 抖动 alpha）全部继承。
5. **无帧间插值**：像素画不插值；30Hz 逻辑在 60/144Hz 屏幕上会显示重复帧（特效内部 12fps 姿态步进是刻意设计）。
6. **一处刻意保留的行为**：一次性特效自然结束的那一帧按契约画空，`render()` 会把背景画出来（不会残留最后一帧）；
   需要「结束画面定格」的玩法请在 `onDone` 里自行 `pause()`/截图。

## 许可与署名

- `runtime/` 代码：MIT（本仓库）。
- `runtime/core/*`：复制自 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx)（MIT, Copyright (c) 2026 Patch），
  `painter.js` 含本仓库补丁；上游 `sim.js`（Hugo Duprez）与 `act.js`（Hollow Crown）的 MIT 署名继续生效。
- `fx/**` 仍由仓库根统一许可（自创 MIT）；`runtime/` 不复制、不修改它们。
- 详细署名见仓库根 [`NOTICE.md`](../NOTICE.md)。