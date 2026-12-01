# 08 · HTML 游戏运行时：把 pixelfx 特效零依赖接进网页游戏

> **状态（2026-12-02）**：P0 已落地——`runtime/`（内核副本 + 播放器 + 注册表 + demo + 测试 + 静态服务器），
> `node runtime/test.mjs` 14 项断言全过，headless Chrome 实机截图 5 张无报错，独立目录（仅 `runtime/` + `fx/`）复跑通过。
> 实现与 API 参考：[`runtime/README.md`](../runtime/README.md)。
>
> 关联决策：[`06` §3.4](06-effect-asset-expansion.md)（网页游戏用运行时 JS，序列帧只留档）、
> [`06` §5](06-effect-asset-expansion.md)（act 角色表演后置）、[`05` 三图导出](05-three-texture-export-plan.md)、
> [`02` 平台接入矩阵](02-platform-integration.md)。

---

## 0. 摘要

| 问题 | 结论 |
|---|---|
| 画廊能播，游戏能直接用吗？ | 能，但画廊把 core + 247 个特效打包内联进单文件 HTML；游戏要的是**可 import 的轻量运行时**，而不是 1.2MB 画廊 |
| 运行时多大？ | `runtime/` 约 **172 KB 源码**（core 副本 130 KB + 播放器/demo/注册表/测试/服务器/兼容层约 42 KB；另 README 13 KB），**零依赖、零构建** |
| 网页游戏怎么接？ | `createPlayer({canvas, scale, fps, background})` + `player.play(id, opts)` + 每帧 `update(dt)`/`render()`；详见 §3 |
| 性能 | 本机 headless Chrome 160：3 个特效 **1.0–2.7 ms/帧**（draw+composite），60fps 富余（§5.3） |
| 与序列帧的关系 | 互不替代：网页游戏跑 JS 运行时（可换色/换 seed/任意分辨率）；序列帧/三图只给不能跑 JS 的引擎与存档（§6） |
| 已知限制 | act 角色表演未接线（留 `setActor` 钩子）；模拟型 seek 是确定性重放；需要 2 条 import map；CPU 合成无后处理 |

---

## 1. 背景：为什么不是「再做一个画廊」

`gallery/index.html` 是**单文件自包含**的展示页：构建脚本用 esbuild 把 `src/core` 和全部特效打进一个 HTML，
双击即可看。这个形态适合「浏览/评审」，不适合「游戏运行」：

| 需求 | 画廊 | 游戏运行时 |
|---|---|---|
| 引入方式 | 双击 1.2 MB HTML | `<script type="module"> import` |
| 代码形态 | 打包内联 | 源码 ESM，可直接读/改/树摇 |
| 特效集合 | 247 个（动态扫描 + 懒加载） | 按需注册（当前 3 个自研；可继续加） |
| 依赖 | 构建期 esbuild | **零依赖，零构建** |
| 播放控制 | 滚动自动播放、详情弹窗 | 游戏循环驱动：固定步长、暂停/停止、seek、onDone、stats |

所以 runtime 是对上游内核的**合法封装**（MIT，署名见 §7）：core 原样拷贝，播放语义、画布缩放、固定步长、
换色/换 seed、结束回调这些「游戏需要但画廊不需要」的部分由 `player.js` 提供。

---

## 2. 架构

```
                      ┌────────────────────────────── 游戏自己的 rAF 循环 ───────────────────────────┐
                      │  player.update(dtSeconds)                 player.render()                     │
                      ▼                                           ▼                                  │
runtime/player.js ── 固定步长累加器 ──► core.createFx(mod, opts).update(1/fps)       clearFrame(frame)
        │                 │                   │ 模拟型内部再 120Hz 子步进                 fx.draw(frame,"back")
        │                 │                   ▼                                        (setActor 钩子)
        │                 │            effect module（fx/**，纯函数型 draw(p,t) 或 create(o)）
        │                 │                   │                                        fx.draw(frame,"front")
        │                 └───────────────────┴──────────────► core.Painter ───────────────┘
        │                                                                                  │
        │                    composite(frame.color/light, ImageData, backdrop)  ◄──────────┘
        │                                          │
        └────────────── putImageData(离屏 canvas) → drawImage 最近邻 ×scale → 目标 <canvas>
```

| 文件 | 职责 |
|---|---|
| `runtime/core/*.js` | 上游 `pixelfx/src/core` 的逐字节副本（15 文件，130 KB，MIT）。双缓冲帧、Painter、sim、color、math、fx/act/rig/chain 等；`index.js` 汇总导出 |
| `runtime/player.js` | 播放器：帧缓冲复用、固定步长累加器、ImageData + 离屏 canvas 放大、backdrop、暂停/停止/seek、换色/换 seed、stats、actor 钩子 |
| `runtime/effects.js` | 注册表：`import * as` 直接 re-export `../fx/moves/thousand-swords.js`、`../fx/impacts/splinter-burst.js`、`../fx/weather/cinder-drift.js`；另导出 `PALETTES`/`EFFECT_IDS` |
| `runtime/compat/weather-lib.js` | `cinder-drift` 依赖的上游 `fx/weather/_lib.js` 的 `clip()` 兼容层（§3.3） |
| `runtime/demo.html` | 自证页：特效/palette/seed/播放控制/seek/loop + 性能面板 + 错误面板 + URL 参数 |
| `runtime/serve.mjs` | 38 行零依赖静态服务器，服务**仓库根**（让 `./core` 与 `../fx` 同时可 import） |
| `runtime/test.mjs` | Node 无 DOM 测试：14 项断言，失败退出码 1 |

**硬边界**：`runtime/` 不 import 任何 `work/`、`gallery/`、Node API；游戏只拷 `runtime/` + `fx/` 就能跑（§5.2 已验证）。

---

## 3. 关键设计决策

### 3.1 core 用副本，不用符号链接/包

- 上游未发布 npm 包，`references/pixelfx` 是可再生 checkout（不入库）。运行时必须**自包含**才能被游戏项目拷贝，
  所以 `runtime/core/` 是 15 个文件的物理副本。
- 与上游唯一差异是 `painter.js` 的 `Painter.line(NaN)` 有限数守卫（`patches/painter.js`，3 行）：该 bug 会让
  进程 100% CPU 挂死（[`01` §14.9](01-pixelfx-core-architecture.md)），运行时没有理由保留它。
- 升级上游时：`node tools/setup.mjs` 后把 `work/pixelfx-sandbox/src/core/*.js` 重新拷进 `runtime/core/`，再补一次
  painter 补丁（或直接拷沙箱版，setup 会自动应用补丁），跑 `node runtime/test.mjs` 回归。
- MIT 署名保留在 `runtime/README.md` 与仓库根 `NOTICE.md`；上游 `NOTICE.md` 里 Hugo Duprez（`sim.js`）/
  Hollow Crown（`act.js`）的署名继续生效。

### 3.2 特效注册表不复制源码

`runtime/effects.js` 静态 `import` 仓库 `fx/**` 的真实模块，不维护第二份特效源码：

- 画廊/沙箱/运行时永远用同一份特效代码，不会漂移；
- 新增特效只加一行 import（或游戏自己 `player.register(id, module)`）；
- 代价：`fx/` 源码里的 import 路径是按 pixelfx **沙箱布局**写的（`src/fx/<cat>/x.js → src/core/`），见 §3.3。

### 3.3 两条 import map：沙箱布局与上游 `_lib.js`

`fx/*.js` 里的 `import ... from "../../core/index.js"` 在沙箱里解析到 `src/core/`；在「`runtime/` + `fx/` 同级」的
游戏目录里会解析到 `<站点根>/core/index.js`。浏览器标准做法是 import map（URL-like specifier 的映射）：

```html
<script type="importmap">
{ "imports": {
    "../core/index.js": "./core/index.js",
    "../fx/weather/_lib.js": "./compat/weather-lib.js"
} }
</script>
```

- 第一条把沙箱路径指到 `runtime/core/`；
- 第二条处理一个仓库遗留问题：`fx/weather/cinder-drift.js` 用了上游天气特效共用助手 `_lib.js`，但该文件只存在于
  上游 checkout（`tools/setup.mjs` 有意只 overlay 我们自己的 `fx`，跳过 `_` 开头的共享文件）。`cinder-drift` 只用到
  `clip()`；运行时帧尺寸本来就等于特效画布，core `Painter.put/add/blendPx/glow` 每个写入都做边界检查，
  所以 `runtime/compat/weather-lib.js` 用恒等 `clip()` 提供**逐像素等价**的行为（文件内有论证）。
- 这条映射是「不改 `fx/`、不复制特效源码」约束下的最小方案；Node 侧的 `runtime/test.mjs` 用
  `module.registerHooks()` 做同样的两条解析映射。

### 3.4 固定步长：逻辑 30Hz，渲染多少 Hz 都不影响结果

```js
update(dt) {
  accumulator += min(dt, 0.25);
  while (accumulator >= 1/fps && steps < 8) { fx.update(1/fps); accumulator -= 1/fps; }
}
```

- **逻辑步长固定**（默认 30Hz = 特效 `meta.fps`），`render()` 只在显示帧调用；60/144Hz 下同一 seed 的模拟结果一致。
- core 的模拟型特效在 `fx.update(dt)` 内部再按 `ceil(dt*120)` 做 120Hz 子步进——轨迹与宿主帧率解耦。
- 累加器上限（0.25s / 8 步）保证切后台、断点、长 GC 后不出现「补帧雪崩」；代价是极端卡顿时会丢时间而不是补帧。
  对单次技能特效这是正确的取舍（宁可稍慢，也不要一帧内跑几百步把主线程钉死）。

### 3.5 渲染路径：ImageData + 离屏 canvas + 最近邻放大

- core 的 32 位色内存布局刻意与 `ImageData` 字节序一致（[`01` §1](01-pixelfx-core-architecture.md)），所以
  `new ImageData(new Uint8ClampedArray(frame.color.buffer), w, h)` 是**零拷贝**视图，`composite()` 直接写进
  `ImageData.data`。
- `putImageData` 到帧尺寸离屏 canvas → `ctx.imageSmoothingEnabled = false` → 一次 `drawImage` 放大到目标 canvas。
  目标 canvas 的 backing store = 逻辑尺寸 × `scale`，CSS 负责最终显示尺寸。
- 帧缓冲、ImageData、离屏 canvas、backdrop 都按尺寸复用/缓存；每帧不 new 大数组（`stats` 的环形缓冲也是预分配）。

### 3.6 seek / 换色 / 换 seed：读取而非突变

`createFx()` 只暴露 `t` getter，没有 setter。运行时的做法统一为「**重建 + 确定性重放**」：

- `seek(t)`：重建实例，用与播放相同的固定步长从 0 推进到 `t`。纯函数型特效 `draw(p,t)` 天然精确；模拟型特效
  同 seed 重放必得同一帧（core 的确定性是硬约束，[`01` §7](01-pixelfx-core-architecture.md)）。
- `setPalette()/setSeed()`：同样重建 + 重放；循环特效按相位 `t % duration` 重放，成本有界。
- 代价：模拟型 seek 是 O(t)；收益：不需要改 core、不需要给每个特效加序列化、结果与真实播放逐像素一致。
  对「技能特效」这个使用场景（时长 0.2–2s）完全可接受。

### 3.7 demo 的可复现性设计

`demo.html` 支持查询参数 `?fx=&palette=&seed=&loop=&t=&paused=1`，因此截图/缺陷报告可以精确定位到
「哪个特效、哪套色、哪个 seed、第几秒」。页面常驻 `JS errors: 0` 徽标，任何 `error` / `unhandledrejection`
都会在底部红色面板显示；`window.__RUNTIME__` / `window.__RUNTIME_ERRORS__` 供 CDP 探针读取。

---

## 4. API（摘要）

完整参考见 [`runtime/README.md`](../runtime/README.md)；这里只列契约。

```js
const player = createPlayer({ canvas, scale = 1, fps = 30, background = "none", width, height, groundY });

player.register(id, effectModule);       // 或 player.registerAll(createRegistry())
player.play(id, { x, y, seed, palette, accent, options, loop });
player.pause(); player.resume(); player.stop();
player.seek(t);                          // 一次性钳 [0,duration]，循环按 duration 取模
player.update(dtSeconds);                // 固定步长累加器
player.render();                         // 画一帧到 canvas
player.setPalette(palette);              // null = 特效默认
player.setSeed(n);
player.onDone(cb);                       // cb(player)，只触发一次
player.stats;                            // { ms, fps } —— 最近 60 帧 draw+composite 均值 / 实测渲染率
```

- `x/y` 是特效 origin 在**帧空间**的位置，默认 `meta.origin`；`options` 透传特效自己的参数（如万剑归宗的 `count`）。
- `background` 使用 core `backdrop()`：`none/dark/ground/sky/light/black`；`groundY` 默认特效 origin 的 y。
- `setActor(fn)`：act 层预留钩子，在 back/front 之间调用 `fn(painter, t)`（本阶段不实现角色合成，见 §7）。

---

## 5. 验证

### 5.1 Node 无 DOM 测试（`node runtime/test.mjs`）

```
ok moves/thousand-swords frames=20 nonEmpty=19 size=320x216 median=1.389ms
ok moves/thousand-swords determinism same-seed@t=0.40s identical
ok moves/thousand-swords palette swap changes output
ok moves/thousand-swords empty at t=duration (1.8s)
ok weather/cinder-drift frames=20 nonEmpty=20 size=256x144 median=1.245ms
ok weather/cinder-drift determinism same-seed@t=0.40s identical
ok weather/cinder-drift palette swap changes output
ok impacts/splinter-burst frames=20 nonEmpty=20 size=200x136 median=0.838ms
ok impacts/splinter-burst determinism same-seed@t=0.40s identical
ok impacts/splinter-burst palette swap changes output
ok impacts/splinter-burst empty at t=duration (1.5s)
ok large frame 960x540 draws 40 frames without throwing
ok player module imports without DOM
ok player.js imports no Node APIs

ok 3 effects, 14 checks, 0 failures
```

断言对应任务要求：① 非空像素；② 同 seed 同 t 逐字节一致（color + light 两个缓冲）；③ 换 palette 输出改变；
④ 一次性特效 `t = duration` 为空（pixelfx 契约）；⑤ 960×540 大帧不抛异常；另加⑥浏览器安全（player 可在 Node
import 且不含 Node API）。测试用 `module.registerHooks()` 复刻 import map，不依赖 DOM、不依赖 `work/`。

### 5.2 headless Chrome 实机 + 独立目录

```bash
node runtime/serve.mjs                      # 8123，服务仓库根
# 截图（Chrome 160 headless；本机需 --no-sandbox，否则 Chrome 自身沙箱启动失败）
chrome --headless=new --no-sandbox --disable-gpu --window-size=1600,900 \
       --screenshot=shot.png \
       "http://127.0.0.1:8123/runtime/demo.html?fx=moves/thousand-swords&t=1.15&paused=1&seed=9"
```

实测截图（本地产物在 `work/tmp/runtime-shots/`，不入库）：

| 截图 | URL | 结果 |
|---|---|---|
| 万剑归宗中段 | `?fx=moves/thousand-swords&t=1.15&paused=1&seed=9` | 冲击帧正常，`JS errors: 0`，2.69ms / 60.3fps |
| 换色（poison） | 同上 + `&palette=poison` | 剑/冲击环变绿，`JS errors: 0`，2.28ms / 64.3fps |
| 循环特效 | `?fx=weather/cinder-drift&loop=1&t=3.2&paused=1` | 余烬/烟/炭火正常，`JS errors: 0`，1.07ms / 60.1fps |
| 冲击特效 | `?fx=impacts/splinter-burst&t=0.6&paused=1` | 木桩碎裂/木屑正常，`JS errors: 0`，1.19ms / 60.2fps |
| 播放中 | `?fx=moves/thousand-swords&seed=9`（1.3s 后截） | `state=playing`，t=1.40s，2.19ms / 60.3fps |

**独立运行验证**：`work/tmp/standalone/` 只放 `runtime/` + `fx/`（不含 `work/` 其它内容、`references/`、`gallery/`），
从该目录起 `node runtime/serve.mjs 8137`，同一 URL 截图正常、0 报错；`node runtime/test.mjs` 在该目录同样 14 项全过。
说明运行时没有隐式依赖沙箱或上游 checkout。

> 注：本机 `chrome --headless --screenshot` 需要补 `--no-sandbox`（Chrome 自身沙箱在本环境启动失败，与页面无关）；
> 实时性能数据用 CDP `Runtime.evaluate` 读取 `player.stats`，避免 `--virtual-time-budget` 把 rAF 加速导致的 fps/耗时失真。

### 5.3 性能（页面实测 `stats`）

环境：Chrome 160.0.8171.0 dev headless、`--disable-gpu`、1600×900、CDP 实时读数；Node v24.18.0。

| 特效 | 画布 | 形态 | 采样 | ms/帧（draw+composite） | fps |
|---|---|---|---|---|---|
| `moves/thousand-swords` | 320×216 | one-shot | t=0.90s 剑雨 | 1.73 | 60.2 |
| `moves/thousand-swords` | 320×216 | one-shot | t=1.15s 冲击（最重帧） | 2.28–2.69 | 60.0–64.3 |
| `moves/thousand-swords` | 320×216 | one-shot | 播放中最近 60 帧均值 | 2.08–2.19 | 60.3 |
| `weather/cinder-drift` | 256×144 | loop | t=3.20s / 播放均值 | 1.02–1.23 | 60.0–60.2 |
| `impacts/splinter-burst` | 200×136 | one-shot | t=0.60s 碎裂 | 1.19 | 60.2 |
| `impacts/splinter-burst` | 200×136 | one-shot | 播放中最近 60 帧均值 | 1.55 | 62.4 |

- 统计口径：`player.stats.ms` = `draw(back) + draw(front) + composite`，不含 `clearFrame`/`putImageData`/放大/上屏。
- 参考基线：上游预算 <2ms/帧，`check.mjs` 在 >4ms 警告；万剑归宗的**冲击帧**略超 2ms 预算（glow/射线最密的一帧），
  但离 60fps 的 16.7ms 帧预算仍很远；循环/普通帧在 1–2ms。
- 与 [`06` §2.2](06-effect-asset-expansion.md) 的「~0.5ms/帧」不是同一口径（那是静态分镜、不同机器/帧选择）；
  本表是运行时 `draw+composite` 的实时读数，**以本表为准**。

---

## 6. 与序列帧 / 引擎移植的关系

| | 运行时 JS（本文，网页游戏主路线） | 序列帧 / 三图（[`05`](05-three-texture-export-plan.md)、[`06` §3.4](06-effect-asset-expansion.md)） |
|---|---|---|
| 用于 | 网页游戏、Demo、评审 | Godot/Unity/GameMaker 等不能跑 JS 的引擎；离线存档/宣传 |
| 换色/换 seed | 实时、零成本 | 需重新烘焙 |
| 分辨率 | 任意清晰度（逻辑像素 × 整数倍） | 固定分辨率，放大即糊 |
| 运行时成本 | 每帧 JS（本机 1–3ms/特效） | 几乎为零（一张图） |
| 内存 | 无贴图内存 | 图集内存 |

决策（`06` §3.4）不变：**序列帧/三图只留档、不接入网页运行时**。两者共享同一份 `fx/` 源码与 core，互不阻塞：
运行时接网页游戏，导出工具接引擎移植。

---

## 7. 已知限制

1. **act / 角色表演未接入**（`06` §5 决策 5：后置）。core 的 `act/rig/actor` 已随副本带来，但运行时没有实现
   「24×38 站立 sprite → 姿势 sprite 最近邻映射 / onBody 染色 / hit-stop 震屏」的宿主逻辑。`player.setActor(fn)`
   只预留了在特效 back/front 之间画自定义角色的位置；真正的 act 支持需要按游戏角色尺寸重建映射表（`01` §9.4）。
2. **模拟型 seek 是重放**：确定性、逐像素等价，但成本 O(t)；连续拖动滑杆时每次 seek 都会重放。技能特效（<2s）
   没问题，超长模拟特效需要别的方案（记录状态快照/关键帧）。
3. **import map 是接入约定**：两条映射（core 与 weather `_lib`）来自「不改 `fx/`、不复制特效源码」的约束。
   页面不在 `runtime/` 目录下时要按相对位置改键。
4. **CPU 像素合成，无后处理**：没有 bloom/tonemap/AA；冲击帧 glow 多时最重（本机 ~2.7ms）。上游内核的整数网格、
   Bayer 抖动 alpha、离散色板等约束全部继承（[`06` §1.2](06-effect-asset-expansion.md)）。
5. **无帧间插值**：像素画不插值；逻辑 30Hz 在 60/144Hz 屏上会显示重复帧。
6. **一次性特效自然结束时按契约画空**：`render()` 输出背景而非残留最后一帧；需要定格请自行 `pause()` 或截图。
7. **未在移动端/低端机实测**：性能数据来自本机 headless Chrome；移动端需按 `scale`/画布/同屏特效数复测。
8. **未接构建工具**：纯 ESM 源码；如果游戏用 Vite/webpack，import map 可以由打包器 alias 取代（把
   `../../core/index.js` 映射到 runtime core 即可）。

---

## 8. 下一步建议

1. **act 接线**（价值最高）：先用固定 24×38 灰模跑通 `actTiming` 驱动 + `stockActor` 合成 + hit-stop 震动，再考虑
   接游戏真实角色；API 位置已在 `player.setActor()`。
2. **运行时性能档位**：`scale`、同屏特效数、`light` 开关；给移动端一个「关闭 glow 光层」的降级开关（composite 的
   `lightK` 已是现成参数）。
3. **特效池扩充**按 [`06` §2.4](06-effect-asset-expansion.md) 的地图走；新增特效只要在 `fx/` 里过 `check --strict`，
   `runtime/effects.js` 加一行 import 即自动可用。
4. **游戏引擎适配层**（可选）：Phaser/Cocos 的 `GameObject` 封装（本质是喂同一个 `player`）；如果目标引擎不能跑 ESM，
   回退到三图导出（`docs/05`）。
5. **运行时验收自动化**：把 demo 的 URL 参数 + CDP 截图/stats 探针固化成 `runtime/verify-browser.mjs`（需要本机 Chrome），
   进 CI 时用无头浏览器跑「0 报错 + 非空像素 + ms 预算」。

---

*相关：[`README`](../runtime/README.md) · [`01` 内核](01-pixelfx-core-architecture.md) · [`05` 三图导出](05-three-texture-export-plan.md) · [`06` 资产池](06-effect-asset-expansion.md) · [`07` 参考项目](07-vfx-reference-projects.md)*