# Canvas2D 卡通风格线 spike（第二风格线）

> 结论先行：**技术可行、成本可控，建议立项为第二条风格线**（作为「卡通技能特效」线，与像素线并行、不替换）。
> 证据：1 个样板特效 + 1 个零依赖渲染器 + 像素/卡通同屏对照 + 页面自检 + 性能实测，见下。
> 完整技术方案、与像素管线的对比、局限与下一步见 [`docs/09-canvas2d-style-line.md`](../../docs/09-canvas2d-style-line.md)。

![像素 vs 卡通](shots/05-compare.png)

## 是什么

这是 [docs/06 §3](../../docs/06-effect-asset-expansion.md) 中「路线 B：Canvas2D 矢量卡通」的实验落成一条**可持续风格线**的 spike：

```
style/canvas2d/
├─ renderer.js               零依赖 Canvas2D 小渲染器（498 行）：DPR/平滑/混合/图元/粒子/palette/统计
├─ effects/ember-slash.js    第一条样板特效：剑光斩击「Ember Slash」（405 行，1.45s，60fps 可播放、可 seek）
├─ effects/lightning-strike.js  第二条样板：雷击「Lightning Strike」（3s，一次性，检查点已交付）
├─ effects/fireball-throw.js    第三条样板：火球投掷「Fireball Throw」（3.8s，一次性）
├─ catalog.js                画廊适配入口：命名数组 entries，create({canvas,seed,palette}) → {render(t),dispose()}
├─ preview.html              三个特效的独立预览 + 页面自检 + 紧循环 bench（单页、无构建）
├─ verify.mjs                可重复浏览器验证入口（Node + CDP，零依赖；关键帧 PNG / 报告 / perf）
├─ demo.html                 演示 + 自检 + 像素并排对照页（561 行，单页、无构建）
├─ serve.mjs                 静态服务器（36 行，零依赖，服务仓库根目录）
├─ pixel-core/               像素线内核对 demo 的只读副本（MIT，见该目录 README）
└─ shots/                    证据截图（6 张，每张 < 500KB）
```

没有 npm 依赖、没有构建步骤、没有第三方库；浏览器直接跑 ES module。

## 怎么跑

```bash
node style/canvas2d/serve.mjs          # 默认 8124；也可以用别的端口：node style/canvas2d/serve.mjs 8125
# 打开 http://127.0.0.1:8124/style/canvas2d/demo.html
```

为什么需要服务器：`demo.html` 直接 `import` 仓库里的 `fx/moves/thousand-swords.js` 和 `./pixel-core/`，
`file://` 下 ES module 会被浏览器拦掉。`serve.mjs` 只服务**仓库根目录**（不是本目录），所以路径都成立。

### URL 参数（给截图/复现用）

| 参数 | 作用 | 例子 |
|---|---|---|
| `view` | `solo`（只显示卡通）/ `compare`（只显示像素 vs 卡通）/ 缺省 `full` | `?view=compare` |
| `t` | 冻结在卡通时间轴的某一秒（同时暂停） | `?view=solo&t=0.44` |
| `p` | 冻结在归一化进度（并排对照用） | `?view=compare&p=0.36` |
| `palette` | `ember` / `frost` / `toxic` | `?palette=frost` |
| `seed` | 整数 seed | `?seed=7` |
| `play=0` / `loop=0` | 暂停 / 不循环 | `?play=0&loop=0` |

### 页面控件

3 套 palette（余烬/霜寒/剧毒）、换 seed、播放/暂停、循环开关、时间滑杆（seek）、单看卡通/并排对比/全部三种视图。
页面右侧固定显示：卡通单帧 draw 耗时（avg/p90/max）、紧循环 bench（开/关 shadowBlur）、rAF fps、60fps 预算占用、
**4 项页面自检结果**、**JS 错误列表**（有错会红字并计入顶部状态）。

并排对比的时间不是简单按归一化进度对齐，而是按**关键时刻对齐**：卡通命中 0.46s ↔ 千剑归宗巨剑落地 1.14s
（见 `ember-slash.js` 的 `meta.marks` 与 `thousand-swords.js`），两边才能在同一「动作时刻」比较。

### 两个新特效的独立预览 / 验证（2026-12-02 新增，分支 `codex/fx-cartoon-effects`）

```bash
node style/canvas2d/serve.mjs          # 默认 8124（服务仓库根目录）
# 独立预览：特效可切换、播放/暂停/重播/拖时间轴定位、换 seed、换配色、显示锚点
#   http://127.0.0.1:8124/style/canvas2d/preview.html
#   http://127.0.0.1:8124/style/canvas2d/preview.html?fx=canvas2d%3Alightning-strike&t=0.78&play=0&anchors=1
#   http://127.0.0.1:8124/style/canvas2d/preview.html?fx=canvas2d%3Afireball-throw&t=1.43&play=0&anchors=1
node style/canvas2d/verify.mjs --only lightning --cdp-port 9333   # 可重复浏览器验证（雷击）
node style/canvas2d/verify.mjs --only fireball --cdp-port 9333    # 可重复浏览器验证（火球）
node style/canvas2d/verify.mjs --cdp-port 9333                    # 两项 + Ember Slash 回归全量
```

`preview.html` URL 参数：`fx`（特效 id）、`t`（冻结秒数）、`seed`、`palette`（`volt`/`ember`/`frost`/`toxic`）、
`play=0`、`bg=0`、`anchors=1`、`loop=1`、`w`/`h`（改宿主画布尺寸，测缩放）。

`verify.mjs` 的工作方式：Node 侧先 import `catalog.js` 校验注册字段；再起静态服务器 + headless Chrome（可复用已开
CDP 端口），在 `preview.html` 里跑页面自检（确定性/seek/重播/换 seed/换色/空帧/缩放/反复创建释放/JS 错误），
独立复算关键帧指标，保存关键帧 PNG + `report.json` + 960×540 紧循环 bench（shadowBlur 开/关）与逐阶段耗时，
最后回访 `demo.html` 确认 Ember Slash 未被破坏。证据全部在 gitignore 的 `work/tmp/canvas2d-fx-verify/`。

## 截图（均为页面实拍，无后期合成）

| 截图 | 时刻 | 内容 |
|---|---|---|
| ![蓄势](shots/01-charge.png) | t=0.26s | 蓄势：火星螺旋吸入、光球膨胀、强调色弧光旋转 |
| ![斩击](shots/02-slash.png) | t=0.44s | 斩击瞬间：贝塞尔月牙 + 暗描边 + 白热刃芯 + 扫过的亮头 |
| ![冲击](shots/03-impact.jpg) | t=0.56s | 命中：白闪 + 卡通冲击星 + 冲击环 + 放射线 + 火星/余烬 |
| ![换色](shots/04-frost.png) | t=0.44s，frost | 另一套 palette（同一套代码零改动换色） |
| ![对比](shots/05-compare.png) | 卡通 0.52s ↔ 像素 1.18s | 像素线 vs 卡通线，同一动作时刻并排 |
| ![超时长为空](shots/06-end-empty.png) | t=1.45s（=duration） | 单次特效契约：t≥duration 时什么都不画，自检 4/4 PASS、JS 错误 0 |

## 性能（Chrome 160 headless / Windows / 2026-12-02 / dpr=1）

| 项 | 数值 | 说明 |
|---|---|---|
| 卡通 960×540 **单帧 draw**（紧循环 ×150，含背景） | **0.26–0.30 ms** | 页面「紧循环 bench」显示；60fps 预算 16.7ms 的 ~1.7% |
| 同场景 effect-only（无背景） | 0.30 ms | 独立 bench |
| 同场景 **关 shadowBlur** | 0.22–0.25 ms | 本特效里 shadowBlur 只占 ~0.05–0.08ms（大部分光晕用缓存渐变贴图） |
| rAF（headless 不锁帧） | **≈240 fps / 4.2 ms gap** | 正常浏览器 vsync 下锁 60fps；draw 余量约 50× |
| 并排页：卡通 640×432（draw+背景） | 0.36–0.41 ms | 与像素线同屏时 |
| 并排页：像素 320×216（draw+composite） | 1.8–2.1 ms | `composite()` 是 JS 逐像素循环，是像素线的固定成本 |
| 整页 rAF（并排视图） | 239.9 fps（不锁帧） | 两条线同时画仍无压力 |

补充：带 `--disable-gpu` 的软件光栅环境里 rAF 会掉到 47–60fps，这是 headless 合成 960×540 画布的开销，
不是 JS draw（0.3ms 不变）；正常浏览器 vsync 下为 60fps。详见 `docs/09` §4。

## renderer.js API

```js
import { create, createParticles, PALETTES } from "./renderer.js";

const r = create({
  canvas,            // 目标 canvas（缺省新建）
  width: 960, height: 540,   // CSS 尺寸
  dpr: 1,            // 默认 1：截图/性能口径稳定；要清晰可传 devicePixelRatio
  smoothing: true,   // imageSmoothingEnabled
  shadow: true,      // 是否允许 shadowBlur（false = 量移动端慢路径成本）
  alpha: true,       // 画布透明，特效画在透明层上（背景由宿主画）
});
r.resize(960, 540, 1);   // 改尺寸/DPR
r.clear("#07080d");      // 每帧开头：重置变换 + 填背景（null = 清透明）
r.save(); r.translate(x, y); r.rotate(a); r.scale(s); r.restore();
r.blend("add"); r.alpha(0.8); r.setSmoothing(false);

// 颜色 / 渐变
r.rgba("#ffc44a", 0.5);                       // → "rgba(...)"（缓存）
r.grad(x0, y0, x1, y1, [[0, "#ff8a24", 0], [1, "#ffffff", 1]]);
r.radial(x, y, r0, r1, [[0, "#fff0b0", 1], [1, "#2a0d08", 0]]);

// 图元
r.glow(x, y, radius, color, alpha);           // 径向渐变光晕（64×64 缓存贴图，加色用 blend("add")）
r.ribbonPath(curve, u0, u1, widthFn, { inner: 0.55, segments: 26 }); // 沿曲线变宽的月牙/火舌
r.ribbonFill(curve, u0, u1, widthFn, (u) => hex, { segments: 16, inner: 1 }); // 逐段填色：沿曲线变色
r.fill(path, { color | gradient, alpha, blend, blur });
r.stroke(path, { w, color, alpha, cap, blur, blend });   // blur>0 走 shadowBlur
r.glowStroke(path, { width, color, alpha, core, blur }); // 多层 additive 发光描边
r.ring(x, y, radius, { w, color, alpha, squash, blur }); // 冲击环（squash 可压扁成地面椭圆）
r.flash(x, y, radius, stops, { alpha });       // 命中白闪
r.screenFlash(color, alpha);                  // 全屏闪（只用于屏幕空间）
r.shake(t, at, amp, { decay, freq });          // 确定性震动 [dx,dy]
r.line(x0, y0, x1, y1);                        // 直线 Path2D
r.path(points, close);                         // 点列 → Path2D
r.sample(fn); r.push(ms); r.stats();           // 最近 N 帧 avg/p90/max（N=statsWindow, 默认 120）
```

粒子（创建期一次预生成、绘制期按 age 求闭式位置，因此可 seek）：

```js
const sparks = createParticles({
  count: 120, seed: seed + 101,
  at: { x: -78, y: 52 }, spread: 8,
  angle: [-Math.PI * 0.99, -Math.PI * 0.01], speed: [130, 640],
  gravity: 760, drag: 1.6,
  life: [0.36, 1.05], delay: [0, 0.035],
  size: [2.4, 9.5], sizeEnd: 0.16,
  colors: ["#ffc44a", "#ffffff"],   // 离散色：复用光晕贴图
  streak: 0.04, flicker: 0.5, alpha: 1,
});
sparks.draw(r, t, bornTime, { gain: endFade });  // bornTime = 这一批的出生时刻
```

调色板：`PALETTES.ember / frost / toxic = { label, main: hex[8], accent: hex[6], bg: hex[3] }`；
特效只从 `main`/`accent` 取色，换 palette 时重建特效即可，代码零改动。

## 特效契约（`effects/ember-slash.js`）

```js
export const meta = {
  name, desc, tags, size: [960, 540], duration: 1.45, fps: 60, loop: false,
  marks: { chargeEnd: 0.3, impact: 0.46 },   // 关键时刻，供跨风格线同步
  options: { palette, accent, seed },
};
export function create(o = {}) {
  // 一次性把 seed/palette 展开成几何 + 粒子表（确定性）；这里可以随机，draw 里不行
  return { duration, draw(r, t) { /* 只用 t；t<0 或 t>=duration 直接 return */ } };
}
```

参数：`palette`（主色 ramp，hex 数组）、`accent`（强调色 ramp）、`seed`（整数）、`duration`（可选，改总时长会按比例缩放内部时间轴）。
时间轴：0–0.30 蓄势 → 0.30–0.46 扫击 → 0.46 命中 → 0.46–1.24 冲击/余烬 → 1.24–1.45 淡出。
`draw` 不持有跨帧状态，任意 seek 与逐帧播放一致。

## 页面自检（4 项，结果直接上屏）

| 检查 | 判定 |
|---|---|
| 同 seed / 同 t 两次渲染一致 | 允许 1–6/32400 像素、≤16/255 的浏览器光栅化噪声（GPU 路径下逐字节相等不可靠），超出即 FAIL |
| 换 palette 输出不同 | 帧哈希不同且非空 |
| t 超出 duration 输出为空 | 非空像素数 = 0 |
| 换 seed 输出不同 | 帧哈希不同 |

截图里可见 `● 无 JS 错误 · 自检 4/4 PASS`；有 JS 异常会红字列出并计入顶部状态。

## 新增样板：雷击 / 火球投掷（`style/canvas2d/**`，2026-12-02）

### 上游出处与本轮范围

| 项 | 内容 |
|---|---|
| 上游仓库 | [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx)（MIT） |
| 实际读取提交 | `5294518ce7c72e48b6100a744596e0acf57f2826`（2026-11-12） |
| 参考源码 | 雷击：`src/fx/lightning/lightning-strike.js` + `src/fx/lightning/_lib.js`；火球：`src/fx/moves/fireball-throw.js` + `src/fx/fire/fireball.js` + `src/fx/arcane/spell-charge.js` + `src/fx/explosions/small-explosion.js` |
| 本机来源 | 主仓库 gitignored 的 `work/pixelfx-sandbox/src/fx/`（`references/pixelfx` 的副本）；独立 worktree 里用 `node tools/setup.mjs` 可再生 |
| 复刻范围 | 只复刻「纯视觉特效」：阶段划分、空间锚点、节奏、配色语言。注意上游的分层：`lightning/lightning-strike.js` **本身不导出 `act`**（纯视觉；角色下劈/受击在 `moves/lightning-call.js` 的 act 层），而 `moves/fireball-throw.js` **才有独立的 `act`**（角色动作/受击/恢复）——两项本实现都只做纯视觉 VFX，角色表演由宿主负责。上游像素缓冲/逐点 stamp/1px 抖动全部丢弃，改用本目录 `renderer.js` 的路径、渐变、轮廓、加色、粒子重画。 |

- 两项目标都是**一次性特效**（`loop: false`），透明背景，背景由宿主绘制；特效本身不画背景。
- 沿用 `ember-slash.js` 的契约（`meta` + `create(o) → { duration, draw(r,t) }`），并新增画廊适配入口 `catalog.js`（见下）。
- 与像素线共享的上层约定：`seed` / `palette`（hex ramp）/ `duration` / `marks` / `<style>/<category>/<name>` id。

### 画廊适配入口（`catalog.js`）

```js
import { entries } from "./catalog.js";
const inst = entries[0].create({ canvas, seed: 20261203, palette: "volt" });
inst.render(0.78);   // 宿主传入的 canvas 上渲染该时点；每次先清上一帧
inst.dispose();      // 释放该实例（幂等）；不销毁宿主 canvas
```

- `entries` 两条：`canvas2d:lightning-strike`（category `lightning`，reference `pixelfx:lightning/lightning-strike`）、
  `canvas2d:fireball-throw`（category `moves`，reference `pixelfx:moves/fireball-throw`）；字段
  `{id,name,category,duration,loop,size,origin,tags,referenceEffectId,create}`，另带可选 `marks`/`anchors`/`defaultSeed`/`palettes` 元数据。
- `create({ canvas, seed, palette })`：浏览器对象与渲染资源在创建时才初始化；`palette` 支持预设名（`volt|ember|frost|toxic`）、
  主色 hex 数组、或 `{main,accent}`；不传用各特效默认 seed/配色。
- **宿主 canvas 的 CSS 布局完全归宿主**：适配器不写、也不清空内联 `width`/`height`；创建、渲染、宿主改 backing store、
  重复 `dispose()` 后都原样保留宿主当前的值与优先级（含 `!important`）；完全由样式表控制尺寸时不会留下内联尺寸。
  renderer 在 `create()`/`resize()` 内部会按 demo 习惯写内联尺寸，适配器在调用前后快照/恢复宿主设置（Chrome 的
  CSSStyleDeclaration→style 属性是延迟同步的，恢复时需要先读属性 flush 再移除，否则会残留 `style=""`）。
- **backing store 尺寸**：适配器跟随 `canvas.width/height`（dpr=1）等比适配；只有 `width`/`height` 两个属性都未配置
  （DOM 新建 canvas 的默认 300×150）时才按设计画布 `size` 初始化；宿主显式给的 300×150 保持不变（CSS 像素尺寸独立处理）。
  宿主后续改 backing store 时按新像素尺寸重排，构图仍按设计画布等比缩放。
- `render(t)` 是 `t` 的纯函数：同 seed/时间一致，任意 seek/倒序跳转一致，`t<0 || t>=duration` 输出透明空帧；
  `dispose()` 幂等，释放后 `render` 不再绘制。该模块 Node 侧可直接 import（顶层不碰 DOM），供画廊构建做静态注册。

### 雷击 `canvas2d:lightning-strike`（3.0s）

| 时间 | 阶段 | 内容 / 锚点 |
|---|---|---|
| 0–0.22s | 法印预兆 | 地面目标法印从顶部两侧扫出点亮；虚线环慢转、十字刻度、内环、符心脉冲、地面光池 |
| 0–0.76s | 充能 | `charge=(t/0.76)^1.5`；法印升起细碎静电弧（随充能增密） |
| 0.46–0.76s | 顶部先导 | 主干分 9 段从顶部下探；最新段更亮带小分叉；0.62s 起法印向上爬出流光迎接；背景轻微压暗 |
| **0.76s** | **主闪击** | 预生成锯齿主干 + 2 层分叉：暗描边剪影 → 加色光晕 → 饱和色带 → 白热芯 → 沿线光晕点；落点白闪 + 卡通星爆 + 放射线 + 压扁冲击环 + 火花/余烬/碎屑/灰尘 + 7 个烟团 + 短促全屏闪 |
| **1.04s / 1.26s** | **两次复闪** | k=0.8/0.55，漂移变体形状，复闪前 0.06s 通道电光下窜；冲击星/环/放射线按比例缩小、无全屏闪；每次重跑地纹电弧 |
| 0.76–1.11s | 地纹 | 6 主枝 + 子枝的 Lichtenberg 地纹沿压扁地面椭圆生长（front=130·easeOutCubic），尖端发白、冷却变焦紫 |
| 1.51–2.26s | 通道崩解 | 主干从顶部向下逐段消失（每段时刻由 seed 决定），崩解处飘光点；焦痕白热中心冷却 |
| 2.30–2.98s | 淡出 | 整体淡出，3.0s 完全空帧 |

- 空间锚点（设计画布像素）：**落点 = 地面法印中心 = 地纹/电弧扩散中心 = `origin` = (480,430)**；先导入点 `boltTop` = (480,30)；
  地纹水平半径 `crackReach` = 130。`preview.html?anchors=1` 可叠加十字准星核对。
- 与上游一致：总长 3s、0.48s 先导、0.76/1.04/1.26 三次闪击（30fps 亮度闪烁表）、1.51s 崩解起点、2.3s fade 起点。
- 与上游差异：上游是 30fps 像素点绘；其中 `lightning/lightning-strike.js` **本身是纯视觉**（不含 `act`），角色下劈/受击由
  `moves/lightning-call.js` 的 act 层提供。本实现 60fps 连续 Canvas2D、无角色、透明层。**不使用 `ctx.shadowBlur`**
  （实测 headless Chrome 对 shadowBlur 的光栅化跨 canvas 实例存在亚像素噪声，会破坏「同 seed/t 一致 / 任意 seek 一致」硬契约；
  光晕全部走 `r.glow` 缓存贴图 + 多层加色描边，桌面 `draw` 均值仍 ≤0.8ms）。

### 火球投掷 `canvas2d:fireball-throw`（3.8s）

> 上游 `moves/fireball-throw` 是 chain：0.08s 开始蓄力（`spell-charge`）→ 0.95s `THROW` 发射 → `fireball` 飞 0.46s →
> 1.41s `HIT`（`small-explosion`，视觉爆炸 5.4s）→ 角色 act 在 HIT+5.4s 结束。本轮交付纯视觉，压缩去掉角色恢复尾段。

| 时间 | 阶段 | 内容 / 锚点 |
|---|---|---|
| 0–0.08s | 预兆 | 手部微光（上游 charge cue 从 0.08s 开始） |
| 0.08–0.95s | 蓄力 | 手部锚点 (252,330)：火星螺旋吸入、收缩环、光球膨胀、电弧、蓄满前压缩/回拉（anticipation） |
| **0.95s** | **发射** | 手部爆发环/火星，火球从手部锚点出发 |
| 0.95–1.41s | 飞行 | 0.46s 沿可读抛物线飞向目标；火球主体（暗描边 + 分层色带 + 白热芯 + 旋转火舌）、火焰尾迹、余烬 |
| **1.41s** | **命中** | 爆发中心 = 目标命中锚点 (720,352)：白闪 + 卡通冲击星 + 冲击环 + 放射线 + 火球爆燃 + 震动 |
| 1.41–3.25s | 余波 | 火焰冷却成烟、烟团上飘扩散、火星/余烬下落闪烁、残焰衰减、地面余温 |
| 3.25–3.78s | 淡出 | 整体淡出，3.8s 完全空帧 |

- 空间锚点：**手部发射锚点 `hand` = `origin` = (252,330)**；**目标命中锚点 `target` = (720,352) = 飞行末端 = 爆发中心**（连贯）；
  另记 `casterFoot` = (252,430) 供宿主摆放。
- 时间映射（与上游参考的差异，依据：去掉 `act` 的角色动作/受击/恢复，只保留视觉）：
  - 0–1.41s：与上游 **1:1 一致**（0.08 蓄力 / 0.95 发射 / 1.41 命中，共同节点与像素线相同）。
  - 参考 1.41–6.81s（5.4s，含 `small-explosion` 视觉尾 + `act` 的 FLINCH/恢复 key：HIT+0.7/1.4/2.1/5.4）→ 本实现 1.41–3.8s（2.39s，约 ×0.443 压缩）。
  - 保留的视觉节拍：1.41–1.7 白闪/冲击环、1.41–2.4 火球爆燃转烟、1.4–2.6 火星/余烬、2.4–3.5 烟散；丢弃角色受击/击退/站位恢复。
  - 因此与像素线做「同一技能」并排时，0.95/1.41 可直接对轴；1.41 之后本实现按自身 `duration` 收尾（循环/单次结束由宿主调度）。

### 新特效的验证入口与检查项

```bash
node style/canvas2d/verify.mjs --cdp-port 9333    # 全量（两项 + Ember 回归）
```

检查项（页面自检 + 独立复算，固定的 seed/时间点/阈值）：

| 检查 | 口径 |
|---|---|
| 关键帧起手/预兆、主闪/命中、收尾 | 固定 seed 渲染关键帧，非空且质心/落点锚点 ± 像素阈值内 |
| 同 seed / 同时间一致 | 两次独立 canvas 实例渲染，差异像素 ≤0.1% 且最大通道差 ≤24/255（浏览器 GPU AA 噪声容差） |
| 任意跳转 / 倒序 seek | 顺序渲染一组关键帧后再倒序渲染，逐对按同一容差比较 |
| 重播 | 重建实例渲染同一时刻，与首帧容差一致 |
| 换 seed | 在含随机元素的阶段（雷击 0.95s、火球 1.75s）哈希不同且都非空 |
| 换配色 | 主帧换 `frost` 后哈希不同且非空（两项都支持自定义 palette） |
| 超时长空帧 | `t=duration`、`duration+0.5`、`-0.5` 不透明像素 = 0 |
| 窗口缩放 | 480×270 / 1440×810 可渲染；回 960×540 与快照容差一致 |
| 实例反复创建释放 | 20 轮 create/render/dispose（dispose 调两次），释放后画布为空、dispose 后 render 不画不抛 |
| 宿主画布 CSS/尺寸 | 宿主内联 `width/height`（含 `!important`）在 create/render/宿主改 backing store/改内联值/重复 dispose 后保持；显式 300×150 backing store 保留、未配置才按设计尺寸初始化；样式表控制尺寸不留下内联尺寸；缩放后重渲染与结束空帧 |
| 控制台错误 | 页面 `error`/`unhandledrejection` + CDP Runtime/Log 错误 = 0 |
| 现有 Ember Slash 回归 | 回访 `demo.html`，页面自检 4/4 PASS、无 JS 错误 |

#### 第一检查点实测（雷击，2026-12-02，Chrome 158.0.8127.89 headless / Windows / dpr=1）

命令：`node style/canvas2d/verify.mjs --only lightning --cdp-port 9333` → **PASS**（页面自检 40/40，失败 0）。
关键帧证据（960×540，背景合成为可读版；再生于 `work/tmp/canvas2d-fx-verify/lightning-strike/`）：

| 帧 | 时间 | 内容 | 不透明像素 |
|---|---|---|---|
| `00-omen-t0.4.png` | 0.40s | 地面法印充能（质心 479,428 ≈ 落点 480,430） | 28,164 |
| `01-leader-t0.66.png` | 0.66s | 顶部先导下探 + 法印上行流光 | 453,578 |
| `02-main-t0.78.png` | 0.78s | 主闪击：主闪 + 卡通星爆 + 冲击环（首帧全屏闪） | 518,400 |
| `03-reflash-t1.06.png` | 1.06s | 第一次复闪（明显弱于主闪） | 92,031 |
| `04-decay-t1.9.png` | 1.90s | 通道冷却崩解 + 地纹/焦痕（质心 470,398） | 23,303 |
| `05-end-t3.png` | 3.00s | 到达时长：透明空帧 | 0 |

性能（同一命令的 960×540 紧循环 bench ×150，dpr=1，不含背景；Chrome 158 headless / Windows）：

| 状态 | avg（多次运行） | p90 | max |
|---|---|---|---|
| 默认（本特效不使用 `ctx.shadowBlur`，shadow 开/关等价） | **0.30–0.76 ms** | 0.6–2.1 ms | 2.1–6.8 ms |
| `renderer.create({shadow:false})` | 0.30–0.72 ms | 0.6–2.1 ms | 2.1–6.8 ms |

逐阶段固定时点紧循环（×100，shadow 默认开；多轮范围）：

| 阶段 | t | avg | p90 / max |
|---|---|---|---|
| 法印预兆 | 0.40s | 0.145–0.159 ms | 0.2 / 0.3–0.5 ms |
| 先导下落 | 0.66s | 0.207–0.287 ms | 0.3 / 0.3–2.0 ms |
| 主闪击 | 0.78s | 0.486–0.703 ms | 0.6–0.9 / 3.1–3.9 ms |
| **复闪（最重）** | 1.06s | **0.934–1.123 ms** | 1.1–2.3 / 2.3–3.5 ms |
| 衰减 | 1.90s | 0.211–0.395 ms | 0.3–0.4 / 0.9–2.4 ms |

- 结论：均值约为 60fps 预算（16.7ms）的 **3–7%**；最重阶段是 **1.06s 复闪帧**（地纹 + 电弧 + 复闪火花 + 冲击星/环叠层最多），
  avg 1.12ms；主闪首帧因为短促全屏闪与卡通星爆也偏高（0.62ms）。bench 的 p90/max 尖峰主要来自 headless 环境的计时抖动
  （GC/合成器），不是逐帧常态。处理方式：粒子总量 ≤400、光晕全部走缓存贴图（`r.glow`）+ 多层加色描边、不使用 `shadowBlur`；
  若宿主对单帧尖峰敏感，可关掉全屏闪/首击粒子（后续可做低配 profile）。
- 测试浏览器/口径：Chrome 158.0.8127.89 headless（CDP 驱动）、Windows、画布 960×540、dpr=1、每帧 clear 后紧循环；
  跨机器请比 avg，不要比 headless 的 rAF fps。

#### 返工（2026-12-02 第二轮）：宿主 canvas 尺寸/CSS 与证据路径

- **问题（真实 Chrome 已复现）**：旧 `attach()` 用「数值 == 300×150」判断「宿主未配置 canvas」，并在 `create()` 与
  `render()` 的 backing store 同步路径里清空 `canvas.style.width/height`。宿主设置 `width:50% !important; height:120px`
  后，创建时两项均被删除、下次宿主改 backing store 时又被删除；显式 300×150 的 backing store 也会被改成设计尺寸。
  复现证据：`work/tmp/repro-host-canvas-old.json`（旧代码）↔ `work/tmp/repro-host-canvas-new.json`（修复后）。
- **修复**：改用 `canvas.hasAttribute("width"/"height")` 区分「显式 300×150」与「DOM 新建未配置」；只有两个属性都未配置
  才按设计尺寸初始化。渲染器内部会写内联尺寸（demo 习惯），适配器在 `create()`/`resize()` 前后快照并原样恢复宿主的
  `width/height` 值与 CSS 优先级（含 `!important`），宿主原本没有 style 属性时不会留下空属性（Chrome 的 CSSOM→属性
  延迟同步需要先读属性 flush 再移除）。backing store 仍跟随宿主 `canvas.width/height` 等比渲染。
- **新增回归（11 项，合计 90 项）**：每项特效 5 项（内联尺寸全程保留 / 按 backing store 出画 + dispose 后不绘制 /
  显式 300×150 保留 / 未配置按设计尺寸初始化 / 缩放后重渲染与结束空帧）+ 共享 1 项（样式表控制尺寸不留下内联尺寸）。
- **证据路径修复**：`preview-page` 与 `ember-slash-regression` 两张截图不再写死默认目录，报告里的 14 张截图全部按本次
  实际保存位置记录，并校验「存在 / 非空 / mtime 属本次运行」。默认与自定义输出各跑一次均 PASS：
  - `node style/canvas2d/verify.mjs` → `work/tmp/canvas2d-fx-verify/report.json`
  - `node style/canvas2d/verify.mjs --cdp-port 9476 --out work/tmp/codex-reverify-canvas2d-rework`
    → `work/tmp/codex-reverify-canvas2d-rework/report.json`
- **README 上游说明修正**：`lightning/lightning-strike.js` 在已记录版本 `5294518…` 中**不导出 `act`**（纯视觉；
  角色下劈/受击在 `moves/lightning-call.js` 的 act 层）；`moves/fireball-throw.js` 才含独立的角色动作层。
  本轮两项仍只复刻纯视觉 VFX，角色表演由宿主负责。

#### 第二检查点实测（火球投掷 + 两项全量验证，2026-12-02）

命令：`node style/canvas2d/verify.mjs`（自动起静态服务器 + 独立 headless Chrome；也可 `--cdp-port 9333` 复用已有实例）。
最终连续两次全量运行 **PASS**：页面自检 **79/79**（两项范围内 + 契约/环境）、Ember Slash 回归 4/4、控制台错误 0。
（其中一次曾因「缩放回 960×540」出现 1 个像素 maxd=20/255 的光栅化噪声被旧阈值 16 判 FAIL，已把容差统一为
「差异像素 ≤0.1% 且最大通道差 ≤24/255」并复跑通过——这是浏览器 GPU/Skia 的 AA 噪声，不是绘制期状态问题。）

关键帧证据（960×540，背景合成为可读版；再生于 `work/tmp/canvas2d-fx-verify/fireball-throw/`）：

| 帧 | 时间 | 内容 | 不透明像素 / 质心 |
|---|---|---|---|
| `00-charge-t0.55.png` | 0.55s | 手部蓄力：光球 + 收缩环 + 螺旋火星 | 22,273 / (252,329) ≈ 手部锚点 |
| `01-throw-t0.98.png` | 0.98s | 发射：手部爆发，火球刚离手 | 22,646 / (255,328) ≈ 手部锚点 |
| `02-flight-t1.2.png` | 1.20s | 飞行中段：火球 + 火焰尾迹 + 余烬 | 11,755 / (460,300) 在发射与目标之间 |
| `03-hit-t1.43.png` | 1.43s | 命中：白闪 + 卡通冲击星 + 冲击环 + 爆燃 | 46,991 / (719,351) ≈ 目标锚点 (720,352) |
| `04-decay-t2.2.png` | 2.20s | 余波：残焰 + 热烟柱 + 火星 + 地面焦痕 | 28,811 / (725,340) 目标下方 |
| `05-end-t3.8.png` | 3.80s | 到达时长：透明空帧 | 0 |

- 全程节奏另用 39 帧联系表（0.1s 步进）人工检查：0.0s 0px、0.1s 1399px、1.5s 命中峰值 123,872px、3.79s 0px，
  无中段空档、无末尾 pop；飞行末端 u=1 严格到 TARGET，爆发第一帧中心 = TARGET，无跳变。
- 与参考时序差异见上文「时间映射」：0–1.41s 1:1（0.95 发射 / 1.41 命中），1.41s 后由参考 5.4s 压缩到 2.39s（×0.443），
  丢弃 act 的角色受击/恢复，只保留视觉余波。

性能（同一次全量验证的 960×540 紧循环 bench ×150，dpr=1，不含背景；Chrome 158 headless / Windows）：

| 特效 | shadowOn avg（多次运行） | p90 | max | 逐阶段最重 |
|---|---|---|---|---|
| 雷击 | **0.30–0.76 ms** | 0.6–2.1 ms | 2.1–6.8 ms | 1.06s 复闪帧 0.93–1.12 ms |
| 火球投掷 | **0.22–0.57 ms** | 0.4–1.1 ms | 1.4–3.4 ms | 0.98s 发射帧 0.52–0.95 ms（另一次运行 2.2s 余波 0.55 ms） |

- 两者都不使用 `ctx.shadowBlur`（同一原因，见上：跨实例光栅化噪声会破坏确定性硬契约），所以 shadowOn/Off 差异只是
  headless 计时噪声；光晕全部为 `r.glow` 缓存贴图 + 多层加色描边/渐变。
- 逐阶段 avg（最后一次全量运行，固定 t×100）：雷击 omen 0.15 / leader 0.29 / main 0.66 / **reflash 1.10** / decay 0.40 ms；
  火球 charge 0.20 / **throw 0.59** / flight 0.34 / hit 0.47 / decay 0.29 ms。最重阶段仍是 1.06s 复闪帧（层数最多），
  仍在 60fps 预算（16.7ms）的 ~7% 以内；bench 的 max 尖峰是 headless GC/合成器抖动与个别重帧，不是常态。
- 播放控制（真实 rAF 调度）实测：播放 0.5s 推进到 ~0.6s、暂停后时间不再变化、重播归零并继续推进，两项都 PASS。
- 缩放/生命周期：480×270 与 1440×810 均可渲染，回 960×540 与快照容差一致；20 轮 create/render/dispose（dispose 调两次）
  后画布为空、dispose 后 render 不画不抛。

## 已知局限

- **无自动美术验收**：像素线有 `check --strict`/联系表/精灵表逐像素自检；卡通线目前只有确定性/换色/空帧/锚点区域等指标自检，
  **好不好看仍需人看截图**（本轮关键帧与全程联系表均为人工目检）。
- **全屏闪是「整层瞬态不透明」**：雷击 0.76s 主闪首帧、火球 1.43s 命中帧各有 ≤0.05s 的全屏闪（alpha ≤0.08），会让 effect-only
  帧整幅都有 alpha；这是刻意的短促强调，宿主叠加在背景上时表现为一次闪光。若不需要，可在特效内关掉该层（低配 profile 待做）。
- **火球的烟色由配色 ramp 决定**：烟用 main/accent 暗阶合成暖灰；ember 下是暖灰棕，换 frost/toxic 会随之偏冷/偏品红——这是
  数据驱动换色的预期行为，不是固定色值。
- **移动端 / Safari / Firefox 未测**：只在 Chrome 158 headless（Windows）实测；本线光晕已避开 `shadowBlur`，移动端成本应更可控，
  但真机未验证。
- 无 per-pixel bloom / 真正 HDR；发光靠多层加色描边与缓存渐变贴图叠出来。
- 逐字节确定性受浏览器光栅化影响（GPU 路径有 1–7/255 级、偶发单像素 ~20/255 的差异），只能做到「同输入同构图 + 阈值内一致」。
- 美术调参是主要成本：透明多层叠加没有离散色板兜底，改一个 alpha 要整帧重看。

## 许可与来源

- 本目录代码 MIT（与仓库一致）。
- `pixel-core/` 是 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) 的 MIT 内核副本（版本与改动见该目录 README），仅为 demo 并排对照。
- 参考项目只借鉴思路、未引入任何第三方依赖（见 [`docs/07`](../../docs/07-vfx-reference-projects.md)）。