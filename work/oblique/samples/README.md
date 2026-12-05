# 固定镜头 2D 斜俯视像素特效样板（独立预览交付）

> 任务：code-fx 固定镜头 2D 斜俯视像素特效原型 — 斜俯视像素样板及横版参考播放器。
> 分支：`codex/fx-oblique-pixel-samples`；写入范围：`work/oblique/samples/**`。
> **基线 SHA：`4f497a7477c94f4fc7ede890dcda1f58461c1a0a`**（从该 `origin/main` 新建独立 worktree）。
> Codex 验收基线：远端提交 `1ed06ec`（任务 23 返修在其上继续，改动仍限 `work/oblique/samples/**`）。
> 任务 20（画廊动画）在另一分支开发，本轮不依赖其改动；本目录自带独立预览页，可单独运行、单独验收。

首轮三个样板都按「世界坐标定义 + 场景投影绘制」重写：`heal-aoe`（Pixelfx 治疗阵）、`fireball-throw`（Pixelfx 火球投掷）、
`afterimage-recall`（自研残影回锋）。每个样板同时交付**可播放的横版原版对照**（上游/本仓库原特效经 `runtime/player.js`
回放）和**关键时点说明**（任务 23 时代的 217 条 Node 断言 + 34 个静态 headless Chrome 场景 + 28 条真实控件交互断言
作为历史记录保留在 §6；预览页在首批收口时已改用官方场景宿主，当前验证入口见 §2.3/§10.1）。

> **首批（batch-1）扩展**：在 `codex/fx-oblique-first-batch` 分支上，本目录新增 20 条 pixelfx 空间改编
> （`code-fx:oblique/<sampleId>`）+ 1 条屏幕兼容项（`transitions/iris` 保留原 UID），并把共用能力沉淀到
> `lib/pixel.mjs`（正立数字 `pixelText` / `drawPixelList`）与场景宿主（多目标、角色位移、道具锚点、screen 层、
> `replaceActor`、`characterPixels`）；接口与文件所有权见 [BATCH1-CONTRACT.md](BATCH1-CONTRACT.md)，验收表见
> [BATCH1-ACCEPTANCE.md](BATCH1-ACCEPTANCE.md)，244 条上游适配清单见 [BATCH1-ADAPTATION-MATRIX.md](BATCH1-ADAPTATION-MATRIX.md)。

---

## 0. 摘要

| 项 | 结论 |
|---|---|
| 样板入口 | `work/oblique/samples/index.mjs` → `samples`（首轮 3 + 首批 20 + 全量扩充 198 = 221 条；`transitions/iris` 等 18 条 screen-compat 与 5 条天空 index-only 保留原 UID，不在此数组） |
| 样板接口 | `id`、`name`、`referenceEffectId`、`duration`、`loop?`、`scene?`、`frameAt(t, {seed, facing, resolveAnchor, characterPixels})`、`createReferencePlayer({canvas, seed})`（详见 BATCH1-CONTRACT.md） |
| 世界点 | `{ x, y, z }`：x/y 地面坐标，z 离地高度（向上为正）。纵深压缩、高度缩放只在场景 `project({x,y,z})` 里 |
| 绘制项 | `layer: "ground" \| "world" \| "screen"`、`groundPoint: {x,y}`、`draw(ctx, project)`；贴身项带 `actor` + `relativeOrder`；角色顶替项带 `replaceActor`；screen 层不参与地面排序 |
| 层语义 | `relativeOrder: -1` = 在角色**之前**绘制（角色后层，被角色遮挡）；`+1` = 在角色**之后**绘制（角色前层，覆盖角色） |
| 横版原版 | `createReferencePlayer` 返回 `{ render(t), dispose() }`；原版 pixelfx 源码按固定 SHA vendor 在本目录，跑在仓库 `runtime/core` 上 |
| 运行测试 | `node work/oblique/samples/test.mjs` → 8 个既有/通用套件 + 8 个分组套件（子进程），1,272 in-process checks，全部 0 failures；单套件也可独立运行 |
| 适配矩阵校验 | `node work/oblique/samples/tools/verify-matrix.mjs` → 12 组断言（244 行覆盖/交付对账/样板注册表/§4.4 进度/§5 异常项等，输出 ok/FAIL 与 `--json` 摘要）；**需先 `node tools/setup.mjs`**（读取 gitignored 的 `references/pixelfx` 上游清单） |
| 运行预览 | `node runtime/serve.mjs 8123` → <http://127.0.0.1:8123/work/oblique/samples/preview.html>（官方场景宿主渲染全部 221 条样板 + 可播横版原版） |
| 预览页浏览器验证 | `node work/oblique/samples/tools/verify-batch1-preview.mjs`（Chrome/CDP）→ 29 条断言（含火球原版 6.81s 尾部三条路径），截图与 `verify-report.json` 在 `work/tmp/oblique-batch1-preview/` |
| 场景锚点面板验证 | `node work/oblique/scene/verify-batch1-anchors.mjs`（headless Chrome）→ 12 条断言，验证状态 JSON 读取当帧 plan.anchors（重落腾空脚点高度 / 链电三目标挂点） |
| 像素边缘 | 设计分辨率 320×180（官方场景宿主/预览页/画廊；横版原版用各自 `meta.size`）× 整数倍最近邻放大；所有绘制落到整数设计像素（测试断言） |

---

## 1. 目录与文件

```
work/oblique/samples/
  index.mjs                    # samples 入口（首轮 3 + 首批 20 + 全量扩充 198 = 221 个样板模块）
  fx/heal-aoe.mjs              # 样板 1：Pixelfx 治疗阵（斜俯视）
  fx/fireball-throw.mjs        # 样板 2：Pixelfx 火球投掷（斜俯视）
  fx/afterimage-recall.mjs     # 样板 3：残影回锋（斜俯视）
  fx/<batch1>.mjs              # 首批 20 条空间改编（见 §10 表格）
  fx/<growth>.mjs              # 全量扩充 198 条（A–F 六线 G2–G10，见 §12 汇总）
  BATCH1-CONTRACT.md           # 首批样板/场景能力/分层/循环/验收的开发契约
  BATCH1-ACCEPTANCE.md         # 21 个代表案例的验收表（原版 UID / 新 UID / 关键时点 / 断言 / 证据）
  BATCH1-ADAPTATION-MATRIX.md  # 244 条上游特效的斜俯视适配清单与后续分批依据
  lib/math.mjs                 # 确定性 hash 随机、缓动、8 方向、色板/颜色
  lib/pixel.mjs                # 像素绘制原语（点/线/圆/环/地面 disc/抖动/投影世界线/定向精灵）
  lib/scene.mjs                # 参考场景：固定斜俯视 project + actor/resolveAnchor + 8 方向工具
  lib/host.mjs                 # 参考宿主：清屏、按 groundPoint.y 排序、角色前后层插入、Canvas 状态隔离、整数放大
  lib/actors.mjs               # 预览用地面网格 + 两个像素角色（非接口，仅供独立预览）
  lib/refplayer.mjs            # 横版原版播放器：runtime/player.js 的 seek+render 封装
  test.mjs                     # Node 验收（零依赖，按 runtime/test.mjs 风格输出 ok/FAIL）
  test/*.test.mjs              # 既有 7 个套件 + batch1-generic + 37 个分组/线级套件（batch-1、G2–G9、GP2、接缝返修 grow-seam-repair）
  test/scene-support.mjs       # 分组套件共用的真实场景宿主驱动（录帧/哈希/像素探针）
  test/fixtures/loop-fixture.mjs # 循环扩容夹具（不注册；验证循环验收对新增样板自动生效）
  preview.html                 # 独立预览页（官方场景宿主：多目标/道具/位移/screen/replaceActor + 横版原版 + 状态 JSON）
  tools/verify-batch1-preview.mjs # headless Chrome：预览页断言（4 个代表案例 + 注册表驱动的全部样板可渲染；早期 23 条口径）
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
# 8 个既有/通用套件 + 8 个分组套件（子进程），全部 0 failures
```

覆盖：接口字段、绘制项契约（ground/world/screen、relativeOrder、replaceActor）、同 seed 复现、从任意时间跳帧
（乱序求值一致）、一次性结束清空、循环连续驱动/接缝/数据驱动扩容、整数像素与性能；三个首轮样板各自的验收场景
（见 §4）与首批 20 条的专项验收（见 §10）；参考宿主的排序/层/状态隔离；221 个横版原版的加载、seek 确定性与 dispose
（用 `test/dom-stub.mjs` 的 canvas/ImageData stub 驱动 `runtime/player.js`，覆盖原版尾部帧）。

### 2.2 独立预览页（官方场景宿主）

```bash
node runtime/serve.mjs 8123
# 打开 http://127.0.0.1:8123/work/oblique/samples/preview.html
```

页面用**正式场景宿主** `work/oblique/scene/index.mjs`（320×180 设计分辨率、固定斜俯视投影、多目标/道具锚点、
面向感知位移、screen 层、replaceActor、水下体积）渲染 `samples/index.mjs` 里全部 221 条样板；右侧同时播放该样板的横版原版
（`createReferencePlayer` + `runtime/player.js`，共享 seed/时间轴）。下方控制：样板切换、播放/暂停、单帧/关键帧、
8 方向、seed、时间轴 seek、调试叠层、缩放；页面把当帧渲染计划（actors/props/anchors/order/replaceActor）写入
`<pre id="state-json">` 与 `window.__OBLIQUE_PREVIEW__`，供无头浏览器断言。

URL 参数（页面加载即同步到地址栏，便于截图与缺陷复现）：

```
?sample=chain-lightning          # 任意已注册 sampleId（221 条）
&t=0.41                          # 直接停在该秒（自动暂停）
&paused=1                        # 暂停
&seed=3
&facing=e|se|s|sw|w|nw|n|ne      # 8 个地面方向（兼容旧 ?facing=0..7）
&debug=1                         # 显示挂点/排序调试叠层
&ref=0                           # 关闭横版原版（纯斜俯视截图用）
&scale=2                         # 整数倍最近邻放大
&hash=1                          # 强制计算画布哈希
&pixels=1                        # 输出整帧像素统计
```

例：`...preview.html?sample=chain-lightning&t=0.41&paused=1&seed=3&facing=e&debug=1&hash=1`；
`...preview.html?sample=waterfall&t=0.05&paused=1&ref=0&scale=2`。

> 历史说明：任务 23 时代的 mock-host 预览页脚本（34 个静态场景 / 28 条真实控件交互）已在首批收口时退役
> （页面改用正式场景宿主，旧脚本依赖的 DOM/state 接口不再存在）；当前验证入口是下面的 2.3。

### 2.3 浏览器自动验证（可选，需要 Chrome）

```bash
node work/oblique/samples/tools/verify-batch1-preview.mjs   # 预览页 29 checks
node work/oblique/scene/verify-batch1-anchors.mjs           # 场景预览挂点/状态 JSON 12 checks
# 每批交付验收（新增条目逐 UID）：画廊搜索/卡片可播/「打开横版原版」关联 + 独立预览页可播/原版尾部
node work/oblique/samples/tools/verify-delivery-browser.mjs --uids code-fx:oblique/<sampleId>,... [--require-uid-search]
node work/oblique/samples/tools/verify-delivery-browser.mjs --samples <sampleId>,...   # 由 sampleId 推导 UID
# keep-UID 交付（G10/GP1）：验证既有横版卡片在画廊可搜索/可播且无 perspective（不新增斜俯视卡片）
node work/oblique/samples/tools/verify-delivery-browser.mjs --uids-file work/tmp/f-keep-uids.txt --keep-uid --no-preview
# 按 UID 的屏幕合成预览（G10 screen-compat）：19 条 keep-UID 合成 PNG + HTML 接触表 → work/tmp/screen-compat-preview/
node work/oblique/scene/tools/screen-compat-preview.mjs [--uid <upstream UID>] [--group transitions|hud|impact|iris-regression]
```

- `verify-batch1-preview.mjs`：起 `runtime/serve.mjs` + CDP 真实浏览器，覆盖：页面在官方场景宿主启动、
  全部注册样板可渲染且 0 JS 错误（含 23 条 batch-1 固定名单与全量注册表驱动）；chain-lightning @0.41s 有施法者 + 三个可见目标（plan actorIds 与真实像素）；
  sword-combo 脚点随时间真实位移（33 世界单位）；disintegrate 使用 `characterPixels` + `replaceActor`；
  waterfall 有真实地形道具（cliff base/top）；damage-number screen 层；播放/暂停/拖轴/八方向/同帧确定性；
  横版原版 ready 且共享时间轴。截图/报告：`work/tmp/oblique-batch1-preview/`。
- `verify-batch1-anchors.mjs`：headless Chrome dump state JSON，断言 `scene/preview.mjs` 的挂点面板/状态 JSON
  读取**当帧 plan.anchors**：heavy-landing 腾空帧 caster feet z=46（地面帧 z=0），chain-lightning 暴露
  target/target2/target3 三个 hit 挂点；截图/报告：`work/tmp/oblique-batch1-scene/`。
- 场景预览页自身的历史回归（77 checks）仍可跑：`node work/oblique/scene/verify-preview.mjs`。

### 2.4 适配矩阵校验（需先 `node tools/setup.mjs`）

```bash
node tools/setup.mjs                                      # 前置：拉取 references/pixelfx（244 条上游清单；gitignored）
node work/oblique/samples/tools/verify-matrix.mjs          # 12 组断言；OK 退出 0 / FAIL 退出 1 / 缺上游退出 2
node work/oblique/samples/tools/verify-matrix.mjs --json   # CI 用 JSON 摘要
node work/oblique/samples/tools/sync-vendor-provenance.mjs --check  # vendor 逐字节 + PROVENANCE 再生成校验（0/1/2；--write 重生成）
node work/oblique/samples/tools/sync-vendor-provenance.mjs --self-test  # LF/CRLF 检出等价 + 非换行字节改动负例（PROVENANCE 只记录 git blob/LF 归一化字节）
```

**跨换行可复现（2026-12-05 返修）**：同一提交的 **LF 与 CRLF 两份独立检出**实测 `--check`/`--write` 均
exit 0 且 `git status` 干净，生成文档的 Git blob 哈希一致（`2affe5774d1dca01a22fa6f6929a89a8b976b993`，归一化
sha256 相同；`--self-test` 在两种检出下均 PASS）。负例：把 `src/fx/holy/heal-aoe.js` 翻转一个**非换行字节**后
`--check` exit 1（`on-disk bytes differ from pinned upstream blob`）；仅把该文件改成 CRLF（纯行尾变化）后
`--check` 仍 exit 0。追踪文档只含 git blob / LF 归一化字节；原始本地字节哈希在 gitignored 的
`work/tmp/vendor-provenance-diagnostics.log`。证据日志：`work/tmp/prov-evidence/`。

与 §2.1 的纯 Node 验收不同，本命令要读 `references/pixelfx/src/fx/index.js`（244 条上游特效的唯一清单）与
`gallery/manifest.json`；`references/pixelfx` 由 `tools/setup.mjs` 拉取且不入库，缺失时脚本打印
`run node tools/setup.mjs first` 并以退出码 2 结束。校验内容：§3 的 244 行覆盖/唯一性/10 列与全文列对齐、
交付对账（`2 + 21 + D + P = 244`、`P = 221 - D`）、增量交付行证据（`delivered Gx`/`verified GPx` token +
sample UID + `evidence <仓库相对路径>`）、样板/画廊注册表与 §3 行一一对账、keep-UID 行（G10/GP1）的横版卡片保留、
pending 的 `dispatch` 唯一归属、§4.4 交付进度表、§5 异常项覆盖（S1/S2/SKY/UW）、§2.1 能力表「全部」列、摘要常量
（244 / loop 108 / multi-target 2 / 证据 R42 C42 P160）与 §0.1 合计对账算术。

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

设计分辨率 320×180（官方场景宿主/预览页/画廊一致；首批收口前的 mock-host 预览页为 480×270，已退役）；
宿主按整数倍最近邻放大（预览页 2×，`imageSmoothingEnabled=false`）。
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
精灵按同一深度顺序交错；④ 带 `actor` 的项插入该角色**当前**深度槽：`-1` 在角色精灵**之前**、`+1` 在**之后**
（贴身项本身的世界锚点可以固定在出生位置，只要按角色当前位置判断前后层即可——afterimage 就是这样做的）；
⑤ 每次 `item.draw` 包在 `ctx.save()/restore()` 里；⑥ 每次 `item.draw` 前 **`ctx.beginPath()`**——Canvas 的
当前路径不在 `save()/restore()` 状态栈里，不重置会让后一项的 `fill()` 复用前一项的路径。参考实现（也是测试对象）
见 `lib/host.mjs`。

注意事项：

- `draw(ctx, project)` 只允许画自己的内容，不得清屏、不得依赖其他项留下的 Canvas 状态/路径；
- `frameAt` 在 `t >= duration` 返回 `[]`（一次性结束契约）；残影在 1.5s 提前清空、`duration=1.6`
  （与原版一致：1.5s 后不再绘制），两者都返回空；
- `groundPoint` 是**地面**点：空中项也用它做深度排序，不要传屏幕坐标；
- 投影函数可以是任意单调斜俯视（不要求仿射），样板不假设投影形状。

### 3.5 参考场景的姿态与挂点（任务 23 统一）

参考场景把「锚点」与「可见像素」统一为同一套姿态数据，避免手部挂点悬空：

| hook | 世界位置 | 参考 pawn 的可见像素 |
|---|---|---|
| `feet` | 角色地面位置，z=0 | 双脚/影子/地面朝向箭头 |
| `hand` | `feet + facing*6`（世界单位），z=10 | 刀刃握把像素**正好画在** `project(hand)`，手臂从肩连到该点 |
| `hit` | `feet + facing*3`，z=10 | 胸口标记像素**正好画在** `project(hit)`（目标为草靶十字） |

z=10 经 `height=1.15` 投影约高出脚点 11.5 设计像素，与 pawn 躯干/握点高度一致；旧版 hand z=30 而武器画在
屏幕固定位置，西北朝向时掌心收束比可见武器高约 22 设计像素。`test/anchor.test.mjs` 与浏览器的
`anchorEvidence()` 对 8 个朝向逐一验证：握点/胸口像素落在投影挂点 ≤2.5px 内，火球蓄力、残影收束、回收光点
的可见像素质心落在当前手部挂点 ≤4.5px 内。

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
  光丝：plus 上升时从地面连到当前投影点，采样点密度由**投影后的实际距离**决定（旧实现用屏幕 Y 差值取步数，
  `p.y - ground.y` 为负导致循环不执行、光丝永远不画）；`test/heal.test.mjs` 用投影后的世界线段回归此问题。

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
- 横版原版完整时长 6.81s（斜俯样板 2.9s）：预览页共享时间轴覆盖 `max(样板, 原版)`，`t > 2.9s` 时左侧显示样板已结束、
  右侧继续渲染原版尾部；入口是 URL `?t=`（如 `?t=3.5`）、拖动时间轴或正常播放跨过样板结束点，没有独立的按钮/关键帧入口（见 §2.2）；Node/浏览器验证覆盖 3.5s 原版帧。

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
- 斜俯视重建：扫掠弧由**地面朝向**重建（世界椭圆，半径 38）；每道残影在**自己的出生时刻**查询
  `caster.hand@ap`，用当时的手部锚点重建该道的弧并把弧中点锁在世界空间（弧长参数化用参考弧，长度与平移无关）；
  扫掠边缘跟随当前手部（`hand@t`），命中标记用 `hand@HIT_T`；回收光点终点 = **当前** `caster.hand@t`。
  前后层按**弧段相对角色当前脚点的深度**分配：近相机（ground y 大）→ `actor:"caster", relativeOrder:+1`
  （角色前层），远相机 → `-1`（角色后层）——因此朝北挥砍时六道残影全部在角色后方（全 -1），朝东时弧线跨越
  角色前后（-1/+1 都有），角色走动时同一批固定锚点的残影会按**当前**深度槽重新分层；地面紫光属于 `ground` 层。
- **实时刀光分层（返修二轮）**：正在挥出的 `recall-sweep` 按**当前**刀锋/短尾迹/火星各自的世界地面位置与施法者
  当前脚点比较：后方段 `relativeOrder:-1`、前方段 `+1`。同一帧弧线跨越角色深度时，在弧长方向二分出精确交界，
  把实时刀锋 span 拆成两段分别交给前后层；短尾迹和从刀锋脱落的火星也按各自位置归层。朝北 0.205s 只有
  `recall-sweep-back` 且在角色精灵之前绘制；朝东 0.20s 同一帧输出 `recall-sweep-back/-front`，split boundary=0，
  角色精灵夹在两段之间。已凝固六道残影的出生锚点/凝固位置/回收顺序/落手行为保持不变。
  真实像素回归（西北向 0.215s、投影 depth=0.15/height=0.7）：旧整段 `+1` 渲染覆盖 17 个角色像素，修复后
  后层刀光与角色的重叠像素全部保留角色颜色（16/16）；南向 0.20s 前方刀光仍正常覆盖角色（42/42）。
- **刀尖跨深度线（返修三轮）**：刀尖闪光/辉光原来沿用 `splitArcSpanByDepth` 末段的 `layer.tip`；当末段短于
  拆分阈值时（东北/西南 0.215s 恰好刀尖贴脚点深度线），tip 从前后两层同时消失。现在刀尖**独立按
  `arc.atS(sHead).p` 的世界深度归层**，每个有效挥砍帧只有一层持有 `tip=true` 并只绘制一次：
  NE/SW 的 0.214/0.215/0.216s 实测 tip 顺序分别为 NE `[-1,1,1]`、SW `[1,-1,-1]`，0.215s 在正确层出现；
  任务 22 联合页（324b191 previewer）真实时间轴复测：NE 0.215s 刀尖附近亮点 18→34、SW 15→31，
  0.214/0.216s 的画布 hash 与修复前完全一致（见 §6.1）。

| t | 关键时点 |
|---:|---|
| 0.12s | 起手 |
| 0.20s | 扫掠命中 |
| 0.33s | 六道残影悬停 |
| 0.50s | 第一道回收（白闪 + 光点回手） |
| 0.85s | 回收中段 |
| 1.25s | 掌心收束 |
| 1.50s | 清空 |

验收（`test/afterimage.test.mjs`）：朝向 +90° 使弧上每点绕手旋转 +90°（z 不变）；**挥砍期间移动**：令施法者从
0.10s 起移动 60 世界单位，六道残影的锚点全部改变（实测位移 6.78/20.83/24.78/27.58/31.02/31.92 世界单位，
旧实现因统一用 t=0 手部而全部与静止用例重合，是本次修复的 bug）；**凝固后继续移动**：0.30s 起移动时六道锚点与
静止用例完全一致且在 0.33/0.42s 保持不变；**直接跳到停留帧**与顺序播放一致；回收顺序严格 0→5；每颗回收光点在
到达时刻终点 == 当前手部挂点（含角色移动场景）；最后一颗与收束对齐当前掌心；朝北全后层、朝东跨越前后层，
宿主对 ±1 层的实际像素遮挡另由浏览器真实 Canvas 探针验证（§2.3.2）。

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
- **原版尾部直接可播**：共享时间轴覆盖 `max(样板 duration, 原版 duration)`（火球 6.81s）。`t > 2.9s` 时左侧舞台
  显示「斜俯视样板已结束」，右侧继续渲染原版；尾部入口是 URL `?t=3.5`、拖动时间轴或播放跨过 2.9s，预览页
  **没有**单独的「原版尾部 ▶」按钮或尾部关键帧按钮（旧说明已同步更正）。
  静态浏览器验证覆盖 `t=3.5s`（`sampleEnded/refT/timelineEnd`），交互回归读取原版画布实际像素
  （3.5s 帧 nonBackground=22923），Node 测试覆盖 3.5s 尾部 seek 确定性。

### 许可与署名

- `vendor/pixelfx/` 为 upstream `patch-gg/pixelfx` @ `5294518ce7c72e48b6100a744596e0acf57f2826` 的逐字节副本，
  MIT（Copyright (c) 2026 Patch / Copyright (c) 2026 Hugo Duprez），`LICENSE`、`NOTICE.md` 与
  文件级 SHA-256 见 [`vendor/pixelfx/PROVENANCE.md`](vendor/pixelfx/PROVENANCE.md)。
- 上游文件头对 Sprite Fusion（Hugo Duprez, MIT）的适配说明原样保留；`runtime/core` 的 Hugo Duprez / Hollow Crown
  署名已在仓库根 `NOTICE.md` 与 `runtime/README.md` 中。
- `fx/melee/afterimage-recall.js` 为本仓库自研代码，不涉及第三方许可。

---

## 6. 验证记录（本机实测，历史）

> 任务 23 时代的 mock-host 预览页（480×270、旧 DOM/state 接口）已在首批收口时被官方场景宿主页面取代，
> 下表的「静态浏览器验证 / 真实控件交互」脚本已退役；当前预览页验证入口见 §2.3，首批 Node/浏览器结果见 §10.1。

环境：Windows，Node v25.8.1，Chrome 160 headless（`--headless=new --no-sandbox --disable-gpu`），
设计分辨率 480×270、预览 2× 放大；原版画布按各自 `meta.size` × 整数倍（火球原版 356×244 用 1×，其余 2×）。

| 验证 | 命令 | 结果 |
|---|---|---|
| Node 验收 | `node work/oblique/samples/test.mjs` | **ok 7 suites, 217 checks, 0 failures**（0.4s） |
| 静态浏览器验证（已退役） | `node work/oblique/samples/tools/verify-preview.mjs` | 历史：**34 scenarios, 0 failures**；含 `afterimage-09/10/11-live-sweep-*`（脚本已移除，见 §2.3） |
| 真实控件交互（已退役） | `node work/oblique/samples/tools/verify-interactive.mjs` | 历史：**ok 28 interactive checks, 0 failures**（脚本已移除，见 §2.3） |
| 截图/遥测证据 | 同上 | 历史：`work/tmp/oblique-shots/*.png`、`verify-report.json`、`interactive-report.json`；首批收口后证据见 §10.1 |

已覆盖的验收场景：

- **八方向**：三个样板在 8 个 `facing` 下均可绘制（接口套件）；火球 8 方向命中对齐（误差 1e-9）；
  残影 8 方向层归属符合深度规则（朝北全 -1、朝东 -1/+1）；浏览器 8 张火球命中截图（`fireball-dir-0..7.png`）；
  八方向 hand/hit 挂点与实际像素对齐（`anchorEvidence` 8/8：武器握点像素在投影 hand ≤2.5px、目标胸口像素在
  hit ≤2.5px、蓄力/收束/回收光点质心 ≤4.5px）。
- **同 seed 复现**：每样板关键帧同 seed 两次求值绘制哈希一致；Node 套件覆盖；不同 seed 必定改变至少一个关键帧。
- **从任意时间跳到关键帧**：关键帧按正序/逆序/乱序求值结果一致（`test/interface.test.mjs`）；
  浏览器 `?t=` 直接进入关键帧并与 `#state-json` 对账。
- **结束清空**：三样板 `frameAt(duration) == []`、`frameAt(duration+1.5) == []`；残影 1.5s 提前清空。
- **横版原版**：三样板原版播放器非空、seek 确定性、不同 seed 变化、整数放大、dispose 后 no-op；
  火球原版 3.5s 尾部可播（Node seek 确定性 + 交互回归 `refT=3.5 / nonBackground=22923`）。
- **像素边缘**：所有 `fillRect` 坐标为整数（接口/宿主套件），宿主整数倍最近邻放大。
- **实时刀光（返修二轮）**：Node `test/afterimage.test.mjs` 直接调用真实 `frameAt` + 扫掠 draw：朝北 0.205s
  刀光 item 为 `recall-sweep-back`（-1）且绘制顺序在 `actor:caster` 之前；朝东 0.20s 同一帧拆成
  `recall-sweep-back/-front`（-1/+1），split boundary=0，后段在角色前绘制、前段在角色后绘制；两层 draw 都实际
  产生像素。浏览器 `sweepEvidence()/sweepOcclusion()` 提供同一组排序证据和真实画布像素遮挡回归；静态场景
  `afterimage-09/10/11-live-sweep-*` 将其固化为可截图、可由任务 22 联合验收直接试载的证据。
- **真实控件交互（任务 23）**：Play 0.7s 内时间连续推进；Pause 冻结；拖时间轴 seek；切样板/方向/双栏同步；
  快速开关原版与切换样板期间的延迟加载 race 无残留错误；路径隔离（后一项 `fill()` 不再复用前一项路径）；
  `relativeOrder` 前后层的真实像素遮挡。
- **刀尖跨深度线（返修三轮）**：`test/afterimage.test.mjs` 用任务 22 的 `layout.mjs` 挂点公式复刻 NE/SW
  0.214/0.215/0.216s：每帧 `sweepSplit.layers` 中恰好一层 `tip=true`，tip 顺序 NE `[-1,1,1]`、SW `[1,-1,-1]`，
  且 tip owner 的 draw 在投影刀尖位置实际画出闪光/辉光；静态场景 `state.sweep[].tip` 也断言每帧只有 1 个 tip owner。

> 产物路径为 worktree 内 `work/tmp/`（ `.gitignore` 忽略，不入库）；`verify-report.json` / `interactive-report.json`
> 记录每个场景/操作的 URL、断言与页面内 state 快照，可用于复跑对账。

### 6.1 任务 22 联合页复测（324b191 previewer + 本分支 samples）

在临时 joint worktree（`origin/main@324b191` 的 `work/oblique/scene` + 本分支 `work/oblique/samples`）用真实
时间轴逐帧复测；URL 形如
`/work/oblique/scene/preview.html?sample=afterimage-recall&facing=ne&t=0.215&paused=1&hash=1`。
用页面内真实 Canvas 读取刀尖投影点半径 6 设计像素的亮点数，并记录整帧 hash / sweep 排序：

| 朝向 / 时间 | 修复前刀尖亮点 | 修复后刀尖亮点 | 画布 hash（前→后） |
|---|---:|---:|---|
| NE 0.214s | 32 | 32 | `a098f9a5`（不变） |
| **NE 0.215s** | **18** | **34** | `84201d64 → c87f3228` |
| NE 0.216s | 33 | 33 | `f84ee9a8`（不变） |
| SW 0.214s | 27 | 27 | `df919d3e`（不变） |
| **SW 0.215s** | **15** | **31** | `e7c319d9 → 31a157d4` |
| SW 0.216s | 28 | 28 | `35ad93a6`（不变） |

0.215s 两种朝向的刀尖层分别从「两层都没有 tip」恢复为 NE `+1`、SW `-1`；0.214/0.216s 前后帧像素 hash 完全
不变，说明只修了跨线帧，未改正常刀光/残影表现。证据：`joint-22-before/after-{ne,sw}-{0214,0215,0216}.png`、
`joint-22-tip-before.json`、`joint-22-tip-after.json`（均在本 worktree `work/tmp/oblique-shots/`，并同步到主仓库
`work/tmp/oblique-samples-evidence/`）。

---

## 7. 与场景/集成方对接注意

1. **场景替换**：`lib/scene.mjs` / `lib/actors.mjs` / `lib/host.mjs` 只是独立预览的参考实现；生产宿主只需实现
   `project`、`resolveAnchor`、按 §3.4 排序绘制即可，样板模块本身不含 DOM/Canvas 之外的依赖（不 import 任何 `runtime/`，
   横版原版除外）。
2. **`resolveAnchor` 必须支持按时间查询**（包括当前 t 之后的关键时刻），否则跳帧会得到不同结果；火球在
   0.95/1.41s 固定查询，残影按每道残影的出生时刻查询手部基准并查询当前手部。
3. **`facing` 视为整段施法固定**（首轮约定）：残影弧在施法时按该朝向重建；若游戏在施法中途转身，宿主应传入
   施法开始时的朝向，或未来扩展为时间函数（接口不变，样板当前按常量处理）。
4. **`relativeOrder` 语义**：`-1` 先于角色绘制（角色后层/被遮挡），`+1` 后于角色绘制（角色前层/覆盖角色），
   按角色**当前**深度槽比较；若宿主层排序方向相反，请在集成层翻转符号，而不是改样板。
5. **Canvas 路径隔离**：宿主在每次 `item.draw` 前必须 `beginPath()`（save/restore 不管路径），否则后一项的
   `fill()` 会复用前一项路径。`lib/host.mjs` 已实现，Node/浏览器测试均有回归。
6. **参考场景挂点**：`lib/actors.mjs` 的 pawn 使用与样板相同的 `resolveAnchor` 计算画握点/胸口；生产场景换角色
   时也应让可见手部与 `hand`、胸口与 `hit` 对齐（§3.5），否则残影收束/火球蓄力会看起来偏离角色。
7. **设计分辨率与放大**：320×180 是官方场景宿主/预览页/画廊的统一设计分辨率（样板对分辨率无硬编码，投影可换；首批收口前的 mock-host 预览页为 480×270，已退役）；宿主须用整数倍最近邻放大，
   否则像素边缘会糊。样板绘制全部落在整数设计像素（测试有断言）。
8. **时间轴**：预览页共享时间轴覆盖原版全长（`max(sample.duration, refDuration)`），`t > sample.duration` 时
   `frameAt` 为空、由宿主画「已结束」占位，横版原版可继续播放到 6.81s；生产接入时可选择同样的策略或只播样板区间。
9. **参考版本**：`referenceEffectId` 与 `vendor/pixelfx/PROVENANCE.md` 的 SHA 对应；上游升级后需重新 vendor 并复跑
   `test.mjs`（原版节拍/尺寸若变，横版对照与关键时点说明需同步）。
10. **任务 20**：本分支不包含画廊动画相关改动，也不依赖 `gallery/`；集成时按 `work/oblique/samples/**` 整体合并即可。

---

## 8. 已知限制

- 斜俯视样板是**节拍/空间关系重写**，不是上游模拟粒子逐帧复刻：为支持任意跳帧，粒子/拖尾用封闭形式（hash 随机 +
  时间函数）表达，视觉密度与原版不同；
- 残影扫掠弧在斜俯视里采用手部高度的世界椭圆（160° 扫掠）；原版是屏幕平面上的斜椭圆（约 92°）。为表达
  「逐道出生时刻挂点 + 前后层交给场景」做了几何适配；弧半径 38 世界单位，角色精灵与弧在屏幕上基本不重叠，
  因此前后层实际遮挡由真实 Canvas 探针用合成角色/项验证（宿主规则），逐个残影的层归属则由深度规则断言；
- 治疗阵地面 wash 用 2 世界单位网格 + Bayer 抖动填充，单帧约数万次 1px 填充（桌面 Chrome 无压力；移动端可加大 step 或缓存）；
- 参考宿主（`lib/host.mjs`）是**参考实现**，未实现相机旋转/缩放、角色动画、角色遮挡裁剪等生产需求；
- 浏览器/交互验证脚本依赖本机 Chrome；CI 环境需自行提供 Chrome 路径（`CHROME` 环境变量），交互回归还需要
  Node ≥22 的全局 WebSocket（本机 Node v25 实测）。

---

## 9. 任务 23 返修对照（Codex 验收基线 `1ed06ec`）

| # | 返修项 | 修复 | 证据 |
|---|---|---|---|
| 1 | 预览状态发布中断动画/拖轴/切方向切移动报错 | `render()` 写只读 getter → TypeError；改为内部 `lastSummary` + getter，`pause/play` 立即发布状态；tick/render 捕获异常不中断循环 | 交互：Play 0.7s 内 t 0→0.8 连续；Pause 冻结；拖轴 1.25→1.9；全程 `JS errors: 0` |
| 1 | 横版延迟加载竞态 | 每次加载 generation token，过期回调忽略；关闭/切样板/重开原版不会访问已清空的 reference | 交互：快速开关原版、切样板后立即开关，`refReady=true`、无 stale 报错 |
| 1 | 真实控件交互 + Canvas 路径隔离 | 新增 `tools/verify-interactive.mjs`（CDP 真实鼠标事件；页面改用官方场景宿主后该脚本已退役）；宿主每次 item 前 `beginPath()`，两连续项探针 | 交互 28 条断言全过；path 探针 white=64/red=0 |
| 2 | 参考场景姿态/挂点对齐 | `createActor` hand=`+facing*6,z=10`、hit=`+facing*3,z=10`；pawn 在 `project(hand)` 画握把、`project(hit)` 画胸口 | `test/anchor.test.mjs` + `anchorEvidence` 八方向 8/8；握点/胸口 ≤2.5px、蓄力/收束/回收 ≤4.5px |
| 3 | 残影出生位置 | 每道在 `ap` 查询手部、重建自身弧并锁世界中点；扫掠边缘跟当前手、命中用 `hand@HIT_T` | 挥砍期间移动 60 单位：六道锚点全部改变（6.78/20.83/24.78/27.58/31.02/31.92）；凝固后移动/0.33→0.42/跳帧均保持一致 |
| 3 | 扫掠分层 | 按弧段相对角色当前脚点的深度分 -1/+1；朝北全后层、朝东跨越前后；真实像素遮挡探针 | 交互：`north=[-1×6]`、`east=[-1,-1,-1,1,1,1]`、层遮挡 probe ok |
| 3 | 实时刀光分层（返修二轮） | `recall-sweep` 不再整段 `+1`：刀锋 span 按当前脚点深度二分拆分，短尾迹/火星按各自位置归层；六道残影逻辑不变 | Node：north 0.205s 单后层且在 actor 前；east 0.20s 前后层 boundary=0 且夹住 actor；浏览器：legacy 覆盖 17 像素→修复后 16/16 恢复、前方 42/42 正常覆盖；静态 34 场景含 3 个 live-sweep |
| 3 | 刀尖跨深度线漏画（返修三轮） | tip 不再由 `splitArcSpanByDepth` 末段决定；按 `arc.atS(sHead).p` 的世界深度独立归层，每个有效挥砍帧只在一层绘制一次 | Node：NE/SW 0.214/0.215/0.216 每帧 1 个 tip，NE `[-1,1,1]`、SW `[1,-1,-1]`，tip owner 在投影点实际出像素；22 联合页真实时间轴 NE/SW 0.215s 亮点 18→34 / 15→31，0.214/0.216 hash 不变 |
| 4 | 治疗阵光丝 | 步数用投影后的实际距离，位置用 `project(世界点@z)` 采样；不再依赖负的屏幕 Y 差值 | `test/heal.test.mjs` 在上升 plus 上采样 3 个投影点 ≥2 命中；等距环到达断言保留 |
| 4 | 火球原版尾部入口 | 共享时间轴覆盖原版全长；入口 = URL `t>样板` / 拖轴 / 正常播放跨过 2.9s（无独立按钮/关键帧入口）；左侧结束提示 | 无头 Chrome：`?t=3.5` 直达、拖轴 1.2→3.5、播放跨过 2.9s；`refT=3.5 / nonBackground=22923` + 截图 |

---

## 10. 首批（batch-1）20 条空间改编 + 1 条屏幕兼容

分支 `codex/fx-oblique-first-batch`（基线 `origin/main @ 4bb2ab7`，上游 `pixelfx@5294518c` 244 条）。
每条改编保留原版主要阶段与辨识特征；逐条验收表（原版 UID / 新 UID / 关键时点 / 专项断言 / 浏览器证据）见
[BATCH1-ACCEPTANCE.md](BATCH1-ACCEPTANCE.md)，244 条上游适配清单见 [BATCH1-ADAPTATION-MATRIX.md](BATCH1-ADAPTATION-MATRIX.md)。

| # | sampleId / 新 UID | 上游原版 UID | 分类 | 生命周期 | 验收的共用能力 | 分组套件 |
|---:|---|---|---|---|---|---|
| 1 | `arcane-beam` | `pixelfx:arcane/arcane-beam` | arcane | 循环 1.2s | 手部挂点逐帧跟随、**光束随 facing 指向（8 方向余弦 ≥0.9991）**、能量脉冲沿束传播、末端火星 | batch1-chain |
| 2 | `bat` | `pixelfx:critters/bat` | critters | 循环 2.4s | 空中 z 起伏/八字飞行、地面影子跟随、循环接缝 | batch1-attach |
| 3 | `big-explosion` | `pixelfx:explosions/big-explosion` | explosions | 一次性 7.2s | 长时序（爆心→火球→烟柱→碎石落地→余火）、**三次主爆关键帧按画幅重映射不裁切** | batch1-impact |
| 4 | `campfire` | `pixelfx:fire/campfire` | fire | 循环 3s | 固定地面点、火/烟/火星向上运动、严格周期 | batch1-loop |
| 5 | `divine-shield` | `pixelfx:holy/divine-shield` | holy | 循环 2.4s | 角色实际位移 + `relativeOrder ±1` 后缘遮挡/前缘覆盖 | batch1-attach |
| 6 | `ice-spikes` | `pixelfx:ice/ice-spikes` | ice | 一次性 3s | 地面逐簇顺序竖起、崩裂碎片 z 落回地面 | batch1-impact |
| 7 | `heavy-landing` | `pixelfx:impacts/heavy-landing` | impacts | 一次性 1.6s | `scene.caster.moveAt` 跳跃弧 + 实际落脚点触发尘浪 | batch1-impact |
| 8 | `chain-lightning` | `pixelfx:lightning/chain-lightning` | lightning | 一次性 1.8s | 多目标（`target2/target3`）锚点、固定时刻命中顺序、**石柱前/后深度分段遮挡** | batch1-chain |
| 9 | `uppercut` | `pixelfx:melee/uppercut` | melee | 一次性 0.85s | 八方向弧线、顶点命中反馈/hit-stop、挂点对齐 | batch1-melee |
| 10 | `sword-combo` | `pixelfx:moves/sword-combo` | moves | 一次性 2.975s | **面向感知**真实前移（8 方向世界位移 = facing×33）与击退、三段动作/挂点/命中拍同步、末段劈地 | batch1-melee |
| 11 | `root-snare` | `pixelfx:nature/root-snare` | nature | 一次性 2.7s | 地面生长 + 前后绕腿贴分层、收束与崩解 | batch1-attach |
| 12 | `loot-beam` | `pixelfx:pickups/loot-beam` | pickups | 循环 2.4s | 掉落点固定、贴地波纹、竖直光柱、循环 | batch1-loop |
| 13 | `homing-missile` | `pixelfx:projectiles/homing-missile` | projectiles | 一次性 3.8s | 空中 3D 轨迹（爬升/翻转/俯冲）、烟迹留在经过位置、爆点=目标挂点 | batch1-space |
| 14 | `laser-grid` | `pixelfx:scifi/laser-grid` | scifi | 循环 3s | `scene.props` 双柱实际锚点（base/top）、扫地位置与火花一致 | batch1-space |
| 15 | `black-hole` | `pixelfx:shadow/black-hole` | shadow | 循环 4s | 倾斜盘面前后深度排序、碎屑沿轨迹吸入、循环 | batch1-space |
| 16 | `disintegrate` | `pixelfx:spawn/disintegrate` | spawn | 一次性 3.4s | `characterPixels` + `replaceActor` 逐像素自上而下瓦解、飞散像素对齐、**逐核心自身颜色/透明度** | batch1-ui |
| 17 | `stunned` | `pixelfx:status/stunned` | status | 循环 2s | 头部挂点环绕、前后层切换（±1）、循环 | batch1-attach |
| 18 | `damage-number` | `pixelfx:ui/damage-number` | ui | 一次性 1.05s | screen 层、`pixelText` 正立像素字、受击点弹出 | batch1-ui |
| 19 | `waterfall` | `pixelfx:water/waterfall` | water | 循环 2s | 地形高差（水潭/泡沫/雾/溅射全部随实际道具锚点）、下落水幕、**接缝/内部 flow 相位连续** | batch1-loop |
| 20 | `rain` | `pixelfx:weather/rain` | weather | 循环 8s | 远/近雨层（世界层遮挡 + screen 近景）、**2-D 落点与逐滴溅射一致**、连续驱动循环 | batch1-rain |
| 21 | 兼容项：保留 `pixelfx:transitions/iris` | `pixelfx:transitions/iris` | transitions | 一次性 2.2s | screen 全屏转场复用原版（背景 `none` 叠在真实斜俯视场景上） | `work/oblique/scene/test/iris-compat.test.mjs` |

### 10.1 运行验收

```bash
node work/oblique/samples/test.mjs            # 全部样板门禁（既有套件 + 首批通用契约 + 8 个分组套件，1,272 checks）
node work/oblique/scene/test.mjs              # 场景宿主（含首批共用能力 + facing-relative moveAt + 场景/精灵朝向分离）42 checks
node work/oblique/scene/test/iris-compat.test.mjs  # 虹膜屏幕兼容 57 checks（保留原 UID）
node work/oblique/samples/tools/verify-batch1-preview.mjs  # 预览页（官方场景宿主 + 火球原版尾部）29 checks
node work/oblique/scene/verify-batch1-anchors.mjs          # 场景预览挂点/状态 JSON 12 checks
node gallery/build.mjs --reference-dir <共享检出>   # 构建含 23 张斜俯视卡的单文件画廊
node gallery/tools/audit-coverage.mjs --check # 1,751 基线 + 23 additions = 1,774
node work/gallery-test.mjs                    # 画廊总验收（file:// + HTTP 子路径，逐条新增卡，50 checks）
```

### 10.2 已知差异与例外（可定位到具体原版 UID）

- `pixelfx:lightning/chain-lightning`：三目标在斜俯视里跨度更大，跳跃节拍 0.075s→0.11s（命中 0.19/0.30/0.41s）；
  WIND/HOLD/BREAK 与 1.8s 总时长不变，原因：两帧一跳在固定镜头下读不出顺序。首批收口时按石柱地面深度把每段
  闪电拆成前/后层运行项（`chain-link-<i>-back/front-<n>`），柱前可见、柱后被挡（repro 像素 (171,87) 恢复为柱石色）。
- `pixelfx:spawn/disintegrate`：角色本体在 `SNAPSHOT_T=0.3s` 冻结取样（与上游 AGONY 冻结姿态一致），否则逐帧呼吸会
  让每个像素在飞散前抖动 ±1px，无法保证「飞散像素 = 被移除的原角色像素」；飞散粒子核心逐个显式设置自身
  颜色/透明度（不再继承上一笔画布状态）。
- `pixelfx:moves/sword-combo`：步距 33 世界单位、目标移到近战位；上游三段 cue 0/0.5/1.04s 与命中拍
  （0.06/0.56/0.66/1.375s）保留。首批收口后步进/击退/命中/落点全部随 `facing` 旋转（八方向世界位移 = facing×33）。
- `pixelfx:arcane/arcane-beam`：首批收口后把假想目标沿施法朝向摆在 64 世界单位处（世界边界内），光束/末端火花
  随 8 方向旋转（世界地面方向余弦 ≥0.9991，末端与前光斑保持在画幅内）；光束长度因此较固定目标版短。
- `pixelfx:impacts/heavy-landing`：角色跳跃方向固定 world +x（`moveAt(t,{facing})` 已支持朝向相对位移，但该样板保留
  原验收的固定 +x 跳跃；八方向仍改变裂纹/尘土扇形）。
- `pixelfx:weather/rain`：首批收口后落点改为真 2-D 分布（修复 x/y 共用同一随机值的 bug），每滴雨的溅射仍锚定在
  它自己的落地点；远/近两层与遮挡语义不变。返修二轮修复 rain-mist 的周期跳变（漂移按 320 世界环绕宽度整周期对齐）。
- `pixelfx:water/waterfall`：首批收口后水潭/泡沫/雾/溅射/落点全部从真实场景锚点 `resolveAnchor("waterfall-cliff",...)`
  派生（崖台移动时整体跟随），并修复 1.999→2.001s 与内部水流回绕的纹理跳变（连续相位/整 cell 推进）。
- `pixelfx:explosions/big-explosion`：上游 Light/bloom 层与镜头震屏属宿主层能力，斜俯视样板只重绘可绘制内容；
  首批收口时按锚点周围可用画幅重映射主爆半径，三次主爆关键帧全部保持在 320×180 内（不再出现 x=348 的越界地闪）。
- `pixelfx:transitions/iris`：不新增 UID，复用原版屏幕空间特效 + `runtime/player.js`（`background:"none"`）叠加在
  真实斜俯视场景上；兼容记录与逐相位像素证据由 iris 兼容测试导出。

### 10.3 返修二轮（四项复验）

1. **角色绘制与挂点位置来源统一**：区分「场景施法朝向」与「角色精灵朝向」。`drawCharacter` / `recordCharacterPixels`
   新增 `sceneFacing` 参数，角色本体、影子、像素快照与 `moveAt`/`resolveAnchor` 挂点统一使用同一帧场景朝向；
   `moveAt(t,{facing})` 的朝向相对位移不再被精灵朝向镜像。正式宿主八方向断言真实目标胸口像素与
   `resolveAnchor(target,hit,t)` 对齐：sword-combo 0.06s 最差 **0.33px**（修复前朝东 33.68px）、arcane-beam 0.45s
   最差 **0.46px**（修复前朝东 125.80px）；复跑朝东 0.06s / 0.45s 已加入分组套件。
2. **真实扩容**：首批 20 UID / 10 循环名单只作为历史回归子集；画廊总测、`batch1-generic` 与预览验证均从实际注册表
   /manifest 推导全量集合。隔离工作树登记 1 循环 + 1 一次性夹具后，正式构建 **1,776 effects / 311 live / oblique 25 /
   additions 25**、覆盖门禁 10/10、画廊 Node 总测 19/19、样板通用测试 **1,374 checks 0 failures**（夹具自动进入
   八方向/确定性/循环连续驱动/参考播放器检查）。
3. **独立对照页火球原版尾部**：共享时间轴恢复 `max(样板 2.9s, 原版 6.81s)`；URL `?t=3.5`、拖轴到 3.5s、正常播放
   跨过 2.9s 三条路径均 `sampleEnded=true`、原版 refT 同步继续；预览验证 29 checks。
4. **rain-mist 周期跳变**：mist 漂移按 320 世界环绕宽度整周期对齐（320×整数圈/loop）。mist-only 边界帧像素距离
   由 1.000 降到 **0.606**（普通 4ms 相邻帧中位 0.583，8 seeds 最大比值 1.19），同相位 `(t,t+8,t+16)` 逐位一致；
   2-D 落点/逐滴溅射回归保持绿。

---

## 11. Growth GP2：NEW-1 水下体积（fish-school / jellyfish）

矩阵 §5.4 的 GP2（两条水下 critters）由 **NEW-1 水下体积能力**解锁；能力 API / 校验 / 三层渲染 /
`ctx.waterAt` 细节见 [`../scene/README.md` §9.7](../scene/README.md)。本节只登记样板与验收。

```js
// 样板可选声明水体；宿主注入 ctx.waterAt(worldPoint) -> { inside, depth, surfaceDistance }
export const scene = { water: { volume: { x0, y0, x1, y1, z0, z1 }, surfaceZ, tint?, caustics?, bubbles? } };
```

| # | sampleId / 新 UID | 上游原版 UID | 分类 | 生命周期 | 保留的原版节拍 / 斜俯视重建 | 验收套件 |
|---:|---|---|---|---|---|---|
| 1 | `fish-school`（`code-fx:oblique/fish-school`） | `pixelfx:critters/fish-school` | critters | 循环 4.8s | 七鱼两排顶流悬停（后排压暗）；尾摆 12 拍/循环、4 号鱼每循环冲刺 0.25s 再 1.35s 退回；嘴边气泡、斜射光柱、水底焦散；个体按世界 (x,y,z) 定位、按地面接触点与角色/石柱排序、`ctx.waterAt` 约束在水体内 | `test/grow-gp2.test.mjs` |
| 2 | `jellyfish`（`code-fx:oblique/jellyfish`） | `pixelfx:critters/jellyfish` | critters | 循环 3.2s | 每循环两次收伞上浮/放松下沉（沿用上游 `squeeze()`/`lift()` 曲线）；9 条触手 + 4 条口腕为世界空间下垂拖尾（延迟波）、伞内辉光、浮游生物与气泡；整体缓慢漂移并按地面接触点前后排序 | `test/grow-gp2.test.mjs` |

- 两条样板共用整片海床水体（`volume x∈[-150,150], y∈[-120,120], z∈[0,70]`，水面 `z=70`）；`scene.water`
  由宿主渲染成 ground/world/screen 三层（水底+焦散 / 体块+水面 / 近景水色+气泡），仍走既有 project/排序管线。
- 旧宿主不注入 `ctx.waterAt` 时，样板回退到自身描述符并调用 `constrainToWater()` 降级——个体绝不悬空在陆地机位。
- 严格循环：水体和样板动画相位都量化到 240 帧网格，`hash(t)=hash(t+D)=hash(t+2D)`；`z` 只决定绘制高度，
  排序锚点始终是地面接触 `{x,y}`。
- 横版原版：`vendor/pixelfx/src/fx/critters/fish-school.js` / `jellyfish.js`（与固定上游提交逐字节一致，
  见 `vendor/pixelfx/PROVENANCE.md`）经 `createReferencePlayer` 播放。

```bash
node work/oblique/samples/test/grow-gp2.test.mjs   # GP2 + NEW-1 专项（AC-UW-1..6，179 checks）
node work/oblique/scene/test.mjs                    # 场景宿主（含 NEW-1 5 条，47 checks）
node work/oblique/samples/test.mjs                  # 全部样板门禁（分组套件新增 grow-gp2）
```

---

*首轮基线 `4f497a7477c94f4fc7ede890dcda1f58461c1a0a` · 首批基线 `origin/main@4bb2ab7` · 上游参考 `pixelfx@5294518c`（MIT）*

---

## 12. 全量扩充 A–F 交付汇总（2026-12-05，221/221 收口）

244 条上游 pixelfx 清单 = 2 条首轮已交付 + 20 条 batch-1 空间改编 + 1 条 batch-1 iris 屏幕兼容 + **221 条待处理**。
221 条按 `BATCH1-ADAPTATION-MATRIX.md` §3 的 `dispatch` 标记分给六条制作线（A–F）+ 集成会话的共享能力项，全部交付：

| 线 | 批次 | UID 数 | 交付形态 | 专项套件（可独立运行） | 交接/证据 |
|---|---|---:|---|---|---|
| A | G2 地面形状/一次性 | 45 | 新斜俯视卡片 | `batch2-g2-core/-explosions/-arcane/-lightning/-shadow-nature/-water-ice`（6） | `GROW-A-HANDOFF.md` |
| B | G3 竖立道具/光束 | 37 | 新斜俯视卡片 | `grow-g3`（1503 checks） | `GROW-G3-HANDOFF.md` |
| C | G4 投射物/招式 | 32 | 新斜俯视卡片 | `batch1-grow-g4`（1741 checks，含 10 个 part 套件） | `GROW-C-HANDOFF.md` |
| C | G5 近战/受击 | 22 | 新斜俯视卡片 | `batch1-grow-g5`（1409 checks，含 7 个 part 套件） | `GROW-C-HANDOFF.md` |
| D | G6 状态/身体挂层 | 24 | 新斜俯视卡片 | `grow-d-conformance` + `grow-d-r/reps/s/t/u/v/w/x`（9） | `GROW-D-HANDOFF.md` |
| D | G8 生成/消散/传送 | 9 | 新斜俯视卡片 | 同上（d 线共 2633 checks） | `GROW-D-HANDOFF.md` |
| E | G7 拾取/世界物/critters | 19 | 新斜俯视卡片 | `grow-pickups-rep/a/b` + `grow-critters-fly-a/fly-b/ground`（6） | `GROW-E-HANDOFF.md`、`GROW-E-INVENTORY.md` |
| E | G9 屏幕天气循环 | 8 | 新斜俯视卡片 | `grow-weather-a/weather-b/storm`（3） | 同上（e 线共 1493 checks） |
| F | G10 屏幕兼容 | 18 | **keep-UID**（不新增卡片，原版 source-over 合成到真实场景） | `work/oblique/scene/test/screen-compat.test.mjs`（19 cases/1554 checks，含 iris 回归） | `SCREEN-COMPAT-ACCEPTANCE.md` |
| F | GP1 天空 index-only | 5 | **keep-UID**（仅保留横版卡片与源码索引，不编造空间映射） | `work/oblique/scene/test/sky-index.test.mjs`（129 checks） | `SCREEN-COMPAT-ACCEPTANCE.md` |
| 集成 | GP2 水下体积 NEW-1 | 2 | 新斜俯视卡片 + 场景水体能力 | `grow-gp2`（179 checks）+ `scene/test.mjs` NEW-1 5 checks | `GROW-E-HANDOFF.md`（GP2 归集成会话）、`work/oblique/scene/README.md` §9.7 |
| **合计** | **G2–G10 + GP1/GP2** | **221** | 198 张新卡 + 18 条 G10 keep-UID + 5 条 GP1 index-only | 聚合入口 `node work/oblique/samples/test.mjs`：8 in-process + 36 组套件 / 11368 checks / 0 failures | 244 条矩阵 `node work/oblique/samples/tools/verify-matrix.mjs` 12/12 |

收口口径与最终数字（2026-12-05）：

- 矩阵：244 = 2 + 21 + 221 + 0；§3 每行 status 为最终验收值，逐批证据见 §4.4；全量校验命令见 §6.1（新检出可运行，12 组断言）。
- 画廊：`gallery/manifest.json` **1,972 条 = 锁定基线 1,751 + 新增 221**；斜俯视视角轴 **221 条**（103 loop / 118 once，实时播放）；`code-fx:` 自研条目 232 条（221 斜俯视 + 7 像素 + 2 卡通 + 2 写实）。
- 依赖与出处：`work/oblique/samples/vendor/pixelfx/PROVENANCE.md` 266 个上游文件 / 13 个批次（round-1、batch-1、G2–G10、GP1、GP2 共 244 个 effect id 全覆盖、0 unassigned），逐字节对 `pixelfx@5294518c`；追踪文件只记录 **git blob / LF 归一化字节**（同一提交的 LF 与 CRLF 检出都通过 `--check` 且生成同一文档），原始本地字节哈希写入 gitignored 的 `work/tmp/vendor-provenance-diagnostics.log`。
- 循环接缝返修（2026-12-05 + 2026-12-05 二轮）：`work/oblique/samples/test/grow-seam-repair.test.mjs`（52 checks）分开取证共享水体前景气泡、角色实际像素、手部/命中挂点、效果本体、`spell-charge` 电弧层、`jellyfish` 微粒亮度/颜色/发光与触手纵深、`poseClock`+自定义 `moveAt` 组合：GP2 两样板与 G3 spell-charge/frost-breath/water-jet 连续跨两个周期，边界相邻帧的变化量不超过普通相邻帧范围；同相位帧在 t、t+D、t+2D 逐位一致；电弧端点/扰动、微粒亮度/颜色/发光、触手纵深、绘制/挂点/characterPixels/贴身项排序全部同周期闭合。
- 浏览器验收：每批用 `work/oblique/samples/tools/verify-delivery-browser.mjs` 按 UID 验证画廊搜索/可播/横版原版关联（G10/GP1 用 `--keep-uid` 验证既有横版卡片），阶段收口跑完整场景、样板、独立预览与画廊总测。
- 循环接缝返修（2026-12-05 返修轮）：GP2 共享前景气泡 + 水母浮游颗粒/气泡、G3 `spell-charge`/`frost-breath`/`water-jet`
  的角色绘制/手部挂点/效果本体统一到可连续回绕的姿态时钟（`scene.poseClock`），电弧 salt/相位周期闭合；
  二轮补齐电弧尖端高度、微粒亮度/颜色/发光、触手纵深和 `poseClock`+自定义 `moveAt` 组合（绘制/挂点/
  `characterPixels`/贴身项排序共用周期时刻）；专项 `grow-seam-repair.test.mjs` 52 checks，修复前后数值见
  [`SEAM-REPAIR-EVIDENCE.md`](SEAM-REPAIR-EVIDENCE.md)。
- 集成修正记录：G6 的 `crit-number`/`resurrection` 两处在集成期修掉非整数像素（见 `GROW-D-HANDOFF.md` 集成收口补充）。
