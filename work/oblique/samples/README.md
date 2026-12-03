# 固定镜头 2D 斜俯视像素特效样板（独立预览交付）

> 任务：code-fx 固定镜头 2D 斜俯视像素特效原型 — 斜俯视像素样板及横版参考播放器。
> 分支：`codex/fx-oblique-pixel-samples`；写入范围：`work/oblique/samples/**`。
> **基线 SHA：`4f497a7477c94f4fc7ede890dcda1f58461c1a0a`**（从该 `origin/main` 新建独立 worktree）。
> 任务 20（画廊动画）在另一分支开发，本轮不依赖其改动；本目录自带独立预览页，可单独运行、单独验收。

三个样板都按「世界坐标定义 + 场景投影绘制」重写：`heal-aoe`（Pixelfx 治疗阵）、`fireball-throw`（Pixelfx 火球投掷）、
`afterimage-recall`（自研残影回锋）。每个样板同时交付**可播放的横版原版对照**（上游/本仓库原特效经 `runtime/player.js`
回放）和**关键时点说明**，并有 187 条 Node 断言 + 29 个 headless Chrome 场景的自动验证。

---

## 0. 摘要

| 项 | 结论 |
|---|---|
| 样板入口 | `work/oblique/samples/index.mjs` → `samples`（三个样板对象） |
| 样板接口 | `id`、`name`、`referenceEffectId`、`duration`、`frameAt(t, {seed, facing, resolveAnchor})`、`createReferencePlayer({canvas, seed})` |
| 世界点 | `{ x, y, z }`：x/y 地面坐标，z 离地高度（向上为正）。纵深压缩、高度缩放只在场景 `project({x,y,z})` 里 |
| 绘制项 | `layer: "ground" \| "world"`、`groundPoint: {x,y}`、`draw(ctx, project)`；贴身项带 `actor` + `relativeOrder` |
| 层语义 | `relativeOrder: -1` = 在角色**之前**绘制（角色后层，被角色遮挡）；`+1` = 在角色**之后**绘制（角色前层，覆盖角色） |
| 横版原版 | `createReferencePlayer` 返回 `{ render(t), dispose() }`；原版 pixelfx 源码按固定 SHA vendor 在本目录，跑在仓库 `runtime/core` 上 |
| 运行测试 | `node work/oblique/samples/test.mjs` → `ok 6 suites, 187 checks, 0 failures` |
| 运行预览 | `node runtime/serve.mjs 8123` → <http://127.0.0.1:8123/work/oblique/samples/preview.html> |
| 浏览器验证 | `node work/oblique/samples/tools/verify-preview.mjs`（Chrome）→ 截图与 `verify-report.json` 在 `work/tmp/oblique-shots/` |
| 像素边缘 | 设计分辨率 480×270（横版原版用各自 `meta.size`）× 整数倍最近邻放大；所有绘制落到整数设计像素（测试断言） |

---

## 1. 目录与文件

```
work/oblique/samples/
  index.mjs                    # samples 入口（三个样板模块）
  fx/heal-aoe.mjs              # 样板 1：Pixelfx 治疗阵（斜俯视）
  fx/fireball-throw.mjs        # 样板 2：Pixelfx 火球投掷（斜俯视）
  fx/afterimage-recall.mjs     # 样板 3：残影回锋（斜俯视）
  lib/math.mjs                 # 确定性 hash 随机、缓动、8 方向、色板/颜色
  lib/pixel.mjs                # 像素绘制原语（点/线/圆/环/地面 disc/抖动/投影世界线/定向精灵）
  lib/scene.mjs                # 参考场景：固定斜俯视 project + actor/resolveAnchor + 8 方向工具
  lib/host.mjs                 # 参考宿主：清屏、按 groundPoint.y 排序、角色前后层插入、Canvas 状态隔离、整数放大
  lib/actors.mjs               # 预览用地面网格 + 两个像素角色（非接口，仅供独立预览）
  lib/refplayer.mjs            # 横版原版播放器：runtime/player.js 的 seek+render 封装
  test.mjs                     # Node 验收（零依赖，按 runtime/test.mjs 风格输出 ok/FAIL）
  test/*.test.mjs              # 6 个套件：接口/治疗阵/火球/残影/宿主/横版原版
  preview.html                 # 独立预览页（斜俯视 + 横版原版对照 + 时间轴 + 8 方向 + 截图状态 JSON）
  tools/verify-preview.mjs     # headless Chrome 自动验证 + 截图（需要 Chrome/Chromium）
  vendor/pixelfx/              # 横版原版源码（pixelfx @ 5294518c，MIT，逐字节拷贝 + core shim），见 PROVENANCE.md
```

`vendor/pixelfx/` 里 `src/core/index.js` 是对仓库 `runtime/core/index.js` 的 re-export shim；其余文件与上游逐字节一致，
文件级 SHA-256 见 [`vendor/pixelfx/PROVENANCE.md`](vendor/pixelfx/PROVENANCE.md)。`runtime/core` 是仓库对同一上游 core 的
副本（除 docs/08 §3.1 记录的 3 行 `Painter.line(NaN)` 守卫外与上游逐字节一致），因此横版原版跑的是与原 upstream
一致的 effect 代码和内核（含那一处已记录的守卫）。

---

## 2. 运行方式

### 2.1 Node 验收（无需浏览器、零依赖）

```bash
node work/oblique/samples/test.mjs
# ok 6 suites, 187 checks, 0 failures (0.5s)
```

覆盖：接口字段、绘制项契约、同 seed 复现、从任意时间跳帧（乱序求值一致）、一次性结束清空、整数像素；
三个样板各自的验收场景（见 §4）；参考宿主的排序/层/状态隔离；三个横版原版的加载、seek 确定性、整数放大与 dispose
（用 `test/dom-stub.mjs` 的 canvas/ImageData stub 驱动 `runtime/player.js`，并覆盖火球原版 2.9s 之后的尾部帧）。

### 2.2 独立预览页

```bash
node runtime/serve.mjs 8123
# 打开 http://127.0.0.1:8123/work/oblique/samples/preview.html
```

页面内容：左侧斜俯视舞台（设计分辨率 480×270，2× 最近邻放大）；右上看横版原版对照（同 seed、同时间轴）；
右侧关键时点表；下方时间轴/播放/单帧/关键帧按钮；可切换三个样板、8 个地面朝向、seed、施法后移动、挂点/朝向叠加。

URL 参数（页面加载即同步到地址栏，便于截图与缺陷复现）：

```
?sample=heal-aoe|fireball-throw|afterimage-recall
&t=1.18            # 直接停在该秒（自动暂停）
&paused=1          # 暂停
&seed=1
&facing=0..7       # 8 个地面方向（FACING_8：0=屏幕右，顺时针每 45°）
&drift=1           # 施法后角色移动（火球默认开）
&overlay=1         # 显示脚点/手部/受击点挂点与朝向
&ref=0             # 关闭横版原版（纯斜俯视截图用）
&loop=1
```

例：火球命中帧截图 = `...preview.html?sample=fireball-throw&t=1.41&seed=1&paused=1&ref=0`。

### 2.3 浏览器自动验证（可选，需要 Chrome）

```bash
node work/oblique/samples/tools/verify-preview.mjs
# 默认 chrome: C:/Program Files/Google/Chrome/Application/chrome.exe，可用 --chrome 或 CHROME 指定
# 可用 --out <dir> 改输出目录、--port <n> 改端口、--only <name 子串> 只跑部分场景
```

脚本起 `runtime/serve.mjs`，对 29 个场景分别跑一次 `--dump-dom`（断言 `body[data-ready=1]`、`JS errors: 0`、
`#state-json` 可解析且 sample/t/seed/facing/层计数一致、原版播放器 ready 或按 `ref=0` 关闭）和一次 `--screenshot`。产物（gitignored）：

```
work/tmp/oblique-shots/*.png              # 每个关键时点/方向一张证据截图
work/tmp/oblique-shots/verify-report.json # 场景、URL、断言与页面内 state 快照
```

---

## 3. 接口契约（场景/宿主对接用）

### 3.1 世界点与场景投影

```js
// 所有样板内部几何都用世界点；场景负责把它投影到设计画布。
const world = { x, y, z };            // x/y 地面坐标；z 离地高度，向上为正
const screen = project(world);        // -> { x, y } 设计画布坐标

// 参考投影（lib/scene.mjs，固定斜俯视第一轮）：
// screenX = originX + x * xScale
// screenY = originY + y * depth - z * height     // depth=0.62 纵深压缩，height=1.15 高度缩放
```

设计分辨率 480×270；宿主按整数倍最近邻放大（预览页 2×，`imageSmoothingEnabled=false`）。
贴地形状（治疗环、地面 wash、焦痕、冲击环、影子）全部由世界点投影后绘制；火球核心、火星、月牙条带等
屏幕朝向图元允许在投影位置直接绘制——但仍是**世界点决定位置**，不是固定屏幕坐标。

### 3.2 场景向样板提供的两个函数

```js
resolveAnchor(actor, hook, time) -> { x, y, z }
// actor: "caster" | "target"
// hook:  "feet" | "hand" | "hit"
// time:  本次施法开始后的秒数（允许查询任意时刻，包括当前帧之后的关键时刻）
```

样板会在**固定时刻**查询关键挂点，例如火球在 0.95s 查询 `caster.hand`、1.41s 查询 `target.hit` 与 `target.feet`；
残影在每道残影的出生时刻查询手部基准、在回收时查询**当前**手部。这是「从任意时间跳帧也能确定发射位置、命中位置、
残影位置」的前提：`frameAt(t)` 不依赖从 0 播放的历史状态。

`facing` 是当前施法的地面朝向单位向量 `{x, y}`（首轮视为整段施法固定；样板用它重建残影扫掠弧）。
`seed` 为数字；同 `(t, seed, facing, resolveAnchor)` 必得同帧。

### 3.3 样板入口

```js
import { samples, samplesById } from "./work/oblique/samples/index.mjs";
const sample = samplesById.get("fireball-throw");

sample.id;                 // "fireball-throw"
sample.name;               // "火球投掷"
sample.referenceEffectId;  // "pixelfx:moves/fireball-throw"
sample.duration;           // 2.9（秒；一次性）
const items = sample.frameAt(t, { seed, facing, resolveAnchor });

const ref = sample.createReferencePlayer({ canvas, seed });  // 横版原版
await ref.ready;                                            // 浏览器里可 await；render 会排队
ref.render(t);                                              // seek + 绘制该帧
ref.dispose();
```

### 3.4 绘制项与宿主职责

```js
// frameAt 返回数组，每项：
{
  id: "heal-ring",            // 帧内唯一，便于调试/测试
  layer: "ground" | "world",  // ground 先画；world 与角色按深度排序
  groundPoint: { x, y },      // 地面排序锚点（世界坐标，两项都必须有）
  actor: "caster",            // 可选：贴身项，钉在角色深度槽
  relativeOrder: -1 | 1,      // 可选：-1 在角色之前绘制（角色后层），+1 在角色之后（前层）
  draw(ctx, project) { ... }, // 只画自己的内容；宿主负责清屏/排序/状态隔离
}
```

宿主必须做：① 每帧清屏一次；② `ground` 项按 `project(groundPoint).y` 从远到近排序绘制；③ `world` 项与场景角色
精灵按同一深度顺序交错；④ 带 `actor` 的项插入该角色槽：`-1` 在角色精灵**之前**、`+1` 在**之后**；⑤ 每次
`item.draw` 包在 `ctx.save()/restore()` 里。参考实现（也是测试对象）见 `lib/host.mjs`。

注意事项：

- `draw(ctx, project)` 只允许画自己的内容，不得清屏、不得依赖其他项留下的 Canvas 状态；
- `frameAt` 在 `t >= duration` 返回 `[]`（一次性结束契约）；残影在 1.5s 提前清空、`duration=1.6`
  （与原版一致：1.5s 后不再绘制），两者都返回空；
- `groundPoint` 是**地面**点：空中项也用它做深度排序，不要传屏幕坐标；
- 投影函数可以是任意单调斜俯视（不要求仿射），样板不假设投影形状。

---

## 4. 三个样板与关键时点

### 4.1 `heal-aoe` — Pixelfx 治疗阵

- 参考：`pixelfx@5294518c src/fx/holy/heal-aoe.js`（`referenceEffectId: pixelfx:holy/heal-aoe`）。
- 保留节拍：绿光种子汇入地面 → 治疗环从脚点向外扩散 → 环扫过的地面上十字光点（plus signs）升起并独立上浮 →
  地面余辉渐隐。原版 meta：256×136 / 2.9s / 30fps。
- 斜俯视重建：圆心 = 施法开始时的 `caster.feet`（`resolveAnchor(..., 0)`）；环前缘半径是**只依赖时间与距离**的
  outCubic 函数，其反函数给出「距离 d 的地面点被扫过的精确时刻」；26 个 plus sign 的地面位置按 seed 散布在半径
  `sqrt(0.04..0.92)*REACH` 上，出生时刻 = 该半径的环到达时刻 + 0..0.06s 抖动，z 从 1 独立上升到 18–34，
  地面锚点永不随 z 变化（绘制时 plus 允许 ±1.5 世界单位的横向摇摆）；屏幕朝向的 crest/sparkle 用投影位置画。

| t | 关键时点 |
|---:|---|
| 0.12s | 绿光汇聚 |
| 0.30s | 种子入地 / 环释放（radius 0） |
| 0.62s | 环扩散到约 62% REACH（REACH=96 世界单位） |
| 1.05s | 环扫过外圈 |
| 1.62s | 十字光点升起中 |
| 2.30s | 地面余辉渐隐 |

验收（`test/heal.test.mjs`）：**8 个地面方向、距离 60 的等距点在同一时刻被环扫过（到达时刻差 ≤1e-12s）**；
环前缘在到达时刻前后跨过该圆；26 个 plus sign 的出生时刻/地面半径与环到达一致；同 seed 复现、种子变化重排。

### 4.2 `fireball-throw` — Pixelfx 火球投掷

- 参考：`pixelfx@5294518c src/fx/moves/fireball-throw.js` + 子件 `arcane/spell-charge`、`fire/fireball`、
  `explosions/small-explosion`（`referenceEffectId: pixelfx:moves/fireball-throw`）。
- 保留节拍：蓄力（0.08–0.95s，跟随当前手部）→ 0.95s 出手 → 0.46s 飞行 → 1.41s 命中 → 爆焰/焦痕/余波。
- 斜俯视重建：蓄力每帧查询 `caster.hand@t`；出手帧之后固定使用 `caster.hand@0.95s` 作为发射点、
  `target.hit@1.41s` 作为命中点、`target.feet@1.41s` 作为脚点。飞行 = 地面直线轨迹（发射点→命中点的 x/y）
  + 独立 z 弹道（`lerp(z0,z1,p) + 11·sin(πp)`）。火球核心按**投影后的飞行方向**旋转；影子贴当前地面点；
  尾迹按固定时间间隔发射，所以每个尾迹点留在它飞过的空间位置。爆焰中心 = 受击点，焦痕/地面冲击环 = 脚点。

| t | 关键时点 |
|---:|---|
| 0.30s | 蓄力开始 |
| 0.75s | 满蓄力 |
| 0.95s | 出手：捕获 `hand@0.95s` |
| 1.18s | 飞行中段 |
| 1.41s | 命中：球与爆焰同时到达 `target.hit` |
| 1.62s | 爆焰展开 |
| 2.20s | 余波 / 焦痕 |

验收（`test/fireball.test.mjs`）：8 个方向逐一验证 1.41s 时球位置 == 命中挂点（误差 1e-9）且爆焰同点、
焦痕/冲击环 == 目标脚点；**发射后施法者移动不改变已捕获的飞行轨迹**（移动/静止场景在飞行帧的绘制轨迹哈希完全一致，
同时手部挂点确实移动了）；核心朝向与投影速度方向一致（cos > 0.9999）。

### 4.3 `afterimage-recall` — 自研残影回锋

- 参考：本仓库 `fx/melee/afterimage-recall.js`（`referenceEffectId: code-fx:melee/afterimage-recall`，
  原版 240×152 / 1.6s / 30fps）。
- 保留节拍：起手聚光 → 0.12–0.22s 扫掠 → 六道月牙残影悬停 → 0.45s 起从最老（远端）一道开始逐个回收：
  白闪、光点沿微弯路径回到掌心、残影消失 → 1.25s 最后一道回到拳心、收束爆点 → 1.5s 后清空。
- 斜俯视重建：扫掠弧由**地面朝向**重建（世界椭圆，半径 38，绕施法开始时的手部锚点，从远端侧扫到近端）；
  每道残影的空间锚点 = 它出生时扫掠边缘到达的弧点（固定在世界空间，角色移动也不动）；回收光点终点 =
  **当前** `caster.hand@t`；弧的靠近相机的一半交给 `actor:"caster", relativeOrder:+1`（角色前层），远的一半
  `-1`（角色后层）——层归属按**角色当前脚点**判定（宿主把贴身项插到角色当前深度槽），所以角色走动时同一批
  固定锚点的残影会重新分到前后层；地面紫光属于 `ground` 层。

| t | 关键时点 |
|---:|---|
| 0.12s | 起手 |
| 0.20s | 扫掠命中 |
| 0.33s | 六道残影悬停 |
| 0.50s | 第一道回收（白闪 + 光点回手） |
| 0.85s | 回收中段 |
| 1.25s | 掌心收束 |
| 1.50s | 清空 |

验收（`test/afterimage.test.mjs`）：朝向 +90° 使弧上每点绕手旋转 +90°（z 不变）；残影空间锚点在角色移动时保持不变；
回收顺序严格从 0→5；每颗回收光点在到达时刻终点 == 当前手部挂点（含角色移动场景）；最后一颗与收束对齐当前掌心；
八方向下每道残影的层归属都符合「近相机 → +1、远相机 → -1」规则，且标准朝向下前后层都非空。

---

## 5. 横版原版对照（许可与加载方式）

| 样板 | 原版来源 | 加载 |
|---|---|---|
| `heal-aoe` | `pixelfx@5294518c src/fx/holy/heal-aoe.js` + `holy/_lib.js` | vendored 源码 + `runtime/player.js` |
| `fireball-throw` | `pixelfx@5294518c src/fx/moves/fireball-throw.js` + charge/fireball/small-explosion 子件 | vendored 源码 + `runtime/player.js` |
| `afterimage-recall` | 本仓库 `fx/melee/afterimage-recall.js` | 直接 import 仓库源码（预览页 import map 把 `../../core/index.js` 映射到 `runtime/core`） |

- 原版播放器返回 `{ render(t), dispose() }`：`render(t)` = `runtime/player.js` 的确定性 seek（重建 + 按 30Hz 固定步长重放）
  + `render()`，因此任意 t 的横版帧与顺序播放一致（docs/08 §3.6）；
- `runtime/player.js` 需要 DOM；Node 测试用 `test/dom-stub.mjs` 的 canvas/ImageData stub 驱动真实播放器，
  断言原版帧非空、同 seed 确定性、不同 seed 变化、整数放大、dispose 后 render 为 no-op；
- 预览页右侧即横版原版画布，与左侧斜俯视共用时间轴/seed；URL `ref=0` 可关闭以加速截图；
- 注意：预览时间轴与斜俯视样板共用 `0..sample.duration`，而火球横版原版完整时长 6.81s（斜俯视样板 2.9s）。
  原版更长的尾部可直接调用 `createReferencePlayer` 后 `render(t)`（Node 测试已覆盖 3.5s 尾部帧），或使用
  `runtime/demo.html?fx=moves/fireball-throw`；预览页会在原版说明里标注该截断。

### 许可与署名

- `vendor/pixelfx/` 为 upstream `patch-gg/pixelfx` @ `5294518ce7c72e48b6100a744596e0acf57f2826` 的逐字节副本，
  MIT（Copyright (c) 2026 Patch / Copyright (c) 2026 Hugo Duprez），`LICENSE`、`NOTICE.md` 与
  文件级 SHA-256 见 [`vendor/pixelfx/PROVENANCE.md`](vendor/pixelfx/PROVENANCE.md)。
- 上游文件头对 Sprite Fusion（Hugo Duprez, MIT）的适配说明原样保留；`runtime/core` 的 Hugo Duprez / Hollow Crown
  署名已在仓库根 `NOTICE.md` 与 `runtime/README.md` 中。
- `fx/melee/afterimage-recall.js` 为本仓库自研代码，不涉及第三方许可。

---

## 6. 验证记录（本机实测）

环境：Windows，Node v25.8.1，Chrome 160 headless（`--headless=new --no-sandbox --disable-gpu`），
设计分辨率 480×270、预览 2× 放大；原版画布按各自 `meta.size` × 整数倍（火球原版 356×244 用 1×，其余 2×）。

| 验证 | 命令 | 结果 |
|---|---|---|
| Node 验收 | `node work/oblique/samples/test.mjs` | **ok 6 suites, 187 checks, 0 failures**（0.5s） |
| 浏览器验证 | `node work/oblique/samples/tools/verify-preview.mjs` | **29 scenarios, 0 failures**；`JS errors: 0`、`body[data-ready=1]`、state JSON 一致 |
| 截图证据 | 同上 | `work/tmp/oblique-shots/*.png`（治疗阵 6 帧、火球 7 帧 + 8 方向、残影 7 帧）+ `verify-report.json` |

已覆盖的验收场景：

- **八方向**：三个样板在 8 个 `facing` 下均可绘制（接口套件）；火球 8 方向命中对齐（误差 1e-9）；
  残影 8 方向层归属符合深度规则；浏览器 8 张火球命中截图（`fireball-dir-0..7.png`）。
- **同 seed 复现**：每样板关键帧同 seed 两次求值绘制哈希一致；Node 套件覆盖；不同 seed 必定改变至少一个关键帧。
- **从任意时间跳到关键帧**：关键帧按正序/逆序/乱序求值结果一致（`test/interface.test.mjs`）；
  浏览器 `?t=` 直接进入关键帧并与 `#state-json` 对账。
- **结束清空**：三样板 `frameAt(duration) == []`、`frameAt(duration+1.5) == []`；残影 1.5s 提前清空。
- **横版原版**：三样板原版播放器非空、seek 确定性、不同 seed 变化、整数放大、dispose 后 no-op。
- **像素边缘**：所有 `fillRect` 坐标为整数（接口/宿主套件），宿主整数倍最近邻放大。

> 产物路径为 worktree 内 `work/tmp/`（ `.gitignore` 忽略，不入库）；`verify-report.json` 记录每个场景的 URL 与页面内
> state 快照，可用于复跑对账。

---

## 7. 与场景/集成方对接注意

1. **场景替换**：`lib/scene.mjs` / `lib/actors.mjs` / `lib/host.mjs` 只是独立预览的参考实现；生产宿主只需实现
   `project`、`resolveAnchor`、按 §3.4 排序绘制即可，样板模块本身不含 DOM/Canvas 之外的依赖（不 import 任何 `runtime/`，
   横版原版除外）。
2. **`resolveAnchor` 必须支持按时间查询**（包括当前 t 之后的关键时刻），否则跳帧会得到不同结果；火球在
   0.95/1.41s 固定查询，残影按每道残影的出生时刻查询手部基准并查询当前手部。
3. **`facing` 视为整段施法固定**（首轮约定）：残影弧在施法时按该朝向重建；若游戏在施法中途转身，宿主应传入
   施法开始时的朝向，或未来扩展为时间函数（接口不变，样板当前按常量处理）。
4. **`relativeOrder` 语义**：`-1` 先于角色绘制（角色后层/被遮挡），`+1` 后于角色绘制（角色前层/覆盖角色）。
   若宿主层排序方向相反，请在集成层翻转符号，而不是改样板。
5. **设计分辨率与放大**：480×270 是预览设计分辨率，样板对分辨率无硬编码（投影可换）；宿主须用整数倍最近邻放大，
   否则像素边缘会糊。样板绘制全部落在整数设计像素（测试有断言）。
6. **参考版本**：`referenceEffectId` 与 `vendor/pixelfx/PROVENANCE.md` 的 SHA 对应；上游升级后需重新 vendor 并复跑
   `test.mjs`（原版节拍/尺寸若变，横版对照与关键时点说明需同步）。
7. **任务 20**：本分支不包含画廊动画相关改动，也不依赖 `gallery/`；集成时按 `work/oblique/samples/**` 整体合并即可。

---

## 8. 已知限制

- 斜俯视样板是**节拍/空间关系重写**，不是上游模拟粒子逐帧复刻：为支持任意跳帧，粒子/拖尾用封闭形式（hash 随机 +
  时间函数）表达，视觉密度与原版不同；
- 残影扫掠弧在斜俯视里采用手部高度的世界椭圆（160° 扫掠）；原版是屏幕平面上的斜椭圆（约 92°）。为表达
  「前后层交给场景」与朝向重建做了几何适配；
- 治疗阵地面 wash 用 2 世界单位网格 + Bayer 抖动填充，单帧约数万次 1px 填充（桌面 Chrome 无压力；移动端可加大 step 或缓存）；
- 参考宿主（`lib/host.mjs`）是**参考实现**，未实现相机旋转/缩放、角色动画、角色遮挡裁剪等生产需求；
- 浏览器自动验证脚本依赖本机 Chrome；CI 环境需自行提供 Chrome 路径（`CHROME` 环境变量）。

---

*基线 `4f497a7477c94f4fc7ede890dcda1f58461c1a0a` · 分支 `codex/fx-oblique-pixel-samples` · 上游参考 `pixelfx@5294518c`（MIT）*