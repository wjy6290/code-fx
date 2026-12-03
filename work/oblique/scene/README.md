# work/oblique/scene —— 固定镜头 2D 斜俯视测试场景 + 独立夹具 + 并排预览

> 分支：`codex/fx-oblique-scene` ｜ 写入范围：`work/oblique/scene/**`
> 基线：`origin/main @ 4f497a7477c94f4fc7ede890dcda1f58461c1a0a`（2026-12-03 从最新 origin/main 新建独立 worktree）
> 样板侧（23 的 samples 分支）在 `work/oblique/samples/**`，本分支不包含、不修改它；预览页会自动加载并排对照。

## 0. 摘要

| 项 | 结果 |
|---|---|
| 场景入口（接收 samples 数组） | `createObliqueScene({ samples })` / `createScenePlayer({ canvas, samples })`，见 `index.mjs` |
| 独立夹具 | `fixtureSamples`：3 个样板（火球飞行 / 绕柱遮挡 / 八方向扇形），只检出本分支即可验证全部验收点 |
| 场景内容 | 设计分辨率 **320×180**；地面网格 + 两个像素角色（脚点/朝向）+ 石柱；固定斜俯视投影 `project({x,y,z})` |
| 排序 | 角色、石柱、普通 world 项按地面接触点投影 Y 排序；`actor + relativeOrder(±1)` 贴身层钉在角色深度槽、紧邻角色 |
| 预览页 | 横版原版 + 斜俯版本并排、同一秒数；样板切换 / 八方向 / 播放暂停 / 重播 / 拖时间轴 / seed / 调试叠层 / 整数倍缩放 |
| Node 测试 | `node work/oblique/scene/test.mjs` → **22 checks, 0 failures** |
| 浏览器测试 | `node work/oblique/scene/verify-preview.mjs` → **50 checks, 0 failures** + 6 张截图 |
| 与 23 样板联调 | 载入其工作树快照（3 个样板）：0 JS errors，排序/贴身层/原版播放器/结束清空全部通过（见 §6.3） |

## 1. 文件与入口

```
work/oblique/scene/
├─ index.mjs          公共入口：场景/播放器/投影/挂点/八方向/夹具 samples 统一从这里导出
├─ layout.mjs         世界点、投影参数、场景布局、八方向、resolveAnchor、像素朝向（纯 JS，无 DOM）
├─ scene.mjs          场景/宿主：frameAt -> 校验 -> 与角色/石柱一起排序 -> plan -> Canvas 渲染；
│                     另含 assertSampleContract / validateDrawItem / createScenePlayer / createObliqueScene
├─ art.mjs            场景美术：地面网格、像素角色、石柱、调试叠层（全部整数像素 fillRect/扫描线）
├─ pixel.mjs          像素绘制小工具（整数 fillRect、扫描线多边形/椭圆、像素折线、确定性随机）
├─ fixture.mjs        独立夹具：3 个 sample（共同接口）+ 横版原版播放器
├─ test.mjs           Node 无 DOM 测试（mock Canvas 2D 记录绘制操作与状态）
├─ preview.html       并排预览页（import map 兼容 23 的 samples 直接 import 仓库 fx/）
├─ preview.css
├─ preview.mjs        预览页逻辑：URL 参数、播放/暂停/seek、八方向、调试、缩放、浏览器自检、state JSON
├─ verify-preview.mjs 无头 Chrome 验证脚本：runtime/serve.mjs 起服务 + --dump-dom 断言 + 截图
└─ README.md
```

最小接入（浏览器，23 的 samples 或夹具都适用）：

```js
import { createObliqueScene, fixtureSamples } from "./index.mjs";

const app = createObliqueScene({ samples: fixtureSamples }); // ← 接收 samples 数组
const player = app.createPlayer({ canvas: document.querySelector("canvas") });
player.setFacing({ x: Math.SQRT1_2, y: -Math.SQRT1_2 });     // 八方向之一
const plan = player.render(1.2);                             // 纯时间函数：同 t/seed/facing 必得同一帧
```

## 2. 接口契约（共同约定的落地）

### 2.1 世界点与投影

世界点 `{ x, y, z }`：`x/y` 是地面坐标，`z` 是离地高度（向上为正）。首轮普通固定斜俯视，
`project({x,y,z}) -> {x,y}`（设计画布坐标，320×180）：

```
screenX = 160 + x
screenY = 112 + y * 0.55 - z * 0.85
```

- 地面 `+x` → 屏幕右，地面 `+y` → 屏幕下（纵深压缩 0.55），`+z` → 屏幕上（高度缩放 0.85）；
- **纵深压缩/高度缩放只在场景投影里做**；样板用世界坐标定义地面形状和轨迹，绘制时调用 `project`；
- `project` 的 `z` 可省略（按 0 处理）；`x/y` 必须是有限数字。

### 2.2 场景向样板提供的两个能力

`frameAt(t, { seed, facing, resolveAnchor })` 的第二个参数：

| 提供物 | 说明 |
|---|---|
| `facing` | 归一化的地面朝向单位向量 `{x,y}`；八方向由预览页切换，样板用它旋转地面扇形/弧线等 |
| `resolveAnchor(actor, hook, time)` | `actor ∈ caster/target`，`hook ∈ feet/hand/hit`，`time` = 本次施法开始后的秒数；返回世界点 `{x,y,z}`。**任意时刻可查询**（包括当前渲染 t 之后/之前的时刻），跳帧也不影响发射点/命中点/残影位置 |

场景实现（`layout.mjs`）：

- `feet` 恒为角色地面脚点（`z=0`，不随时间移动）——脚点和排序锚点因此稳定；
- `hand` 在角色朝向前方 + 侧向偏移，带呼吸/施法抬手的连续函数；`hit` 在胸口高度并轻微呼吸；
- 施法者的朝向跟随场景 `facing`，受击者始终面向施法者。

### 2.3 样板入口与 frameAt 绘制项

每个 sample（`fixtureSamples` 或 23 的 `samples`）必须包含：

```js
{
  id, name, referenceEffectId, duration,          // duration 秒，一次性样板
  frameAt(t, { seed, facing, resolveAnchor }) -> item[],
  createReferencePlayer({ canvas, seed }) -> { render(t), dispose() }  // 横版原版
}
```

`frameAt` 返回的每一项：

| 字段 | 约定 |
|---|---|
| `layer` | `"ground"` 或 `"world"` |
| `groundPoint` | 地面排序锚点 `{x,y}`（world 项必须；ground 项可选/23 的约定要求都有） |
| `actor` + `relativeOrder` | 可选贴身项：`actor ∈ caster/target`，`relativeOrder = -1` 画在角色前一层（先画、可被角色遮挡）/ `+1` 画在角色后一层（后画、盖住角色） |
| `id` | 可选；调试/排序标签会用它（23 的样板都带 id） |
| `draw(ctx, project)` | 只画自己的内容；宿主负责清屏、排序、Canvas 状态隔离；`project` 是场景投影 |

一次性样板在 `t >= duration`（以及 `t < 0`）返回空数组 `[]`。

### 2.4 宿主职责与排序规则（`scene.mjs`）

1. 每帧清屏一次，先画地面背景，再 `ground` 层，再 `world` 层，最后（可选）调试叠层；
2. **ground 层**：带 `groundPoint` 的项按 `project(groundPoint).y` 从远到近排序（与 23 的约定一致）；没有锚点的项保持样板数组顺序并排在后面（夹具兼容）；同 Y 用数组顺序稳定 tie-break；
3. **world 层**：角色、石柱与普通 world 项一起按地面接触点投影 Y 从远（小）到近（大）排序；
   - 角色/石柱的排序锚点 = 脚点/柱底的地面投影；
   - 贴身项不参与自身 `groundPoint` 排序，而是钉到 `actor` 的深度槽：`-1` 紧贴角色之前、`+1` 紧贴角色之后；即使有同 Y 的普通项也不会插进角色与贴身层之间；
   - 同锚点用创建顺序稳定 tie-break，`plan.order` 是确定的；
4. **Canvas 状态隔离**：每个 `item.draw` 包在 `ctx.save()`/`ctx.restore()` 里，并在绘制前重置 `globalAlpha/globalCompositeOperation/lineWidth/filter/shadow/setLineDash` 与 `imageSmoothingEnabled=false`；样板脏状态不会泄漏给后续项，也不会污染页面其它绘制；
5. 宿主不替样板补画内容；一次性样板结束后只保留场景角色/石柱。

`plan` 结构（渲染/测试/预览共用）：

```js
{
  sampleId, t, seed, debug, facing, design, projection,
  ground: [{ label, groundPoint, sortY, draw }],          // 已按 §2.4 排序
  entries: [{ kind: "actor"|"pillar"|"world", label, actorId?, item?, groundPoint?, sortY, tier, anchorX, draw }],
  order: ["target", "heal-plus-18", "pillar", ...],       // 便于断言/调试
  counts: { effectGround, effectWorld, scene, ordered },
  debugMarkers: { worldProjections, anchors, sortAnchors }
}
```

### 2.5 与 23 的 samples 分支集成

预览页会尝试 `fetch("../samples/index.mjs")` 并动态 import；检出/合入 `work/oblique/samples/**` 后，
下拉框自动出现 samples 分支的样板（夹具始终保留，可切换对照）。为无缝接入已做的兼容：

- `preview.html` 增加 import map（`/core/index.js -> /runtime/core/index.js` 等），让 samples 里直接 import 仓库
  `fx/` 原版的样板也能加载（与 `runtime/demo.html` 同一套约定）；
- 原版播放器如返回 `ready` Promise（23 的 `createSideViewPlayer` 会异步加载 `runtime/player.js`），
  预览页会在 ready 后重新测量画布尺寸并补渲染一帧；
- ground 项带 `groundPoint` 时也按投影 Y 排序（§2.4-2，23 的宿主约定）；
- 绘制项 `id` 用作排序标签（便于集成对照/调试）；
- world 项的 `groundPoint` 必填；贴身项若省略 `groundPoint`，回退到所属角色脚点（比共同接口更宽容，不改变语义）。

## 3. 场景内容

| 元素 | 世界位置 / 说明 |
|---|---|
| 施法者 `caster` | 世界 `(-70, 34)`（脚点），蓝袍 + 法杖，八方向像素朝向 |
| 受击者 `target` | 世界 `(82, -30)`（脚点），红袍 + 长枪，始终面向施法者 |
| 石柱 `pillar` | 世界 `(8, -6)`，柱高 78 世界单位；用同一投影算柱底/柱顶，按柱底地面 Y 参与排序 |
| 地面 | 世界 `x ∈ [-150,150]`、`y ∈ [-120,120]`，24 单位网格 + 棋盘淡纹 + 确定性草簇/碎石 |

- 所有角色脚点、挂点、石柱排序锚点都用同一个 `project`；
- 角色身体有 2 帧呼吸微动，但脚点/影子/排序锚点不动（§6.1 验证）；
- 像素边缘：全部绘制落在整数设计像素（`fillRect`/扫描线），页面用整数倍最近邻放大（CSS `image-rendering: pixelated`）。

## 4. 本地预览

```bash
# 在 worktree 根目录（work/oblique/scene 的三级父目录）执行：
node runtime/serve.mjs 8123
# 浏览器打开：
# http://127.0.0.1:8123/work/oblique/scene/preview.html
```

`runtime/serve.mjs` 服务仓库根，所以页面能 import 场景模块与（如存在）`../samples/index.mjs`。

页面功能：样板切换（含原版 `referenceEffectId` 展示）、八方向 3×3 按钮、播放/暂停、重播、拖时间轴、seed、调试叠层、缩放（自动/1×/2×/3×）；左右两侧共用同一个 `t`。
URL 参数用于复现/截图：

```
?sample=fixture-fireball&facing=se&t=0.9&paused=1&debug=1&seed=7&scale=2
?sample=fixture-occlusion&facing=s&t=0.1&paused=1&debug=1
?sample=fixture-direction&facing=nw&t=0.75&paused=1
?sample=heal-aoe&t=0.62&paused=1&hash=1        # samples 分支合入后
```

- `paused=1` 暂停在 `t`；`hash=1` 强制计算 canvas 像素 hash；`selftest=1` 打开页面即跑浏览器内自检；
- 页面把当前状态写入隐藏的 `<pre id="state-json">`，同时挂到 `window.__OBLIQUE_PREVIEW__`，供无头浏览器断言。

调试图层（`debug=1`）用一组颜色显示：脚点、`resolveAnchor` 手部挂点、命中挂点、world 项的飞行地面投影（`groundPoint`）、world 层排序锚点（角色/石柱/普通项/贴身层分别着色）；页面下方同时列出远→近排序、当前时间挂点世界坐标、投影参数。图例见 `art.mjs` 的 `DEBUG_LEGEND`。

## 5. 测试与验证命令

```bash
# 1) Node 无 DOM 测试（22 checks）
node work/oblique/scene/test.mjs

# 2) 无头 Chrome 页面验证（50 checks + 6 张截图；需要 Chrome/Edge）
node work/oblique/scene/verify-preview.mjs
#   可选：--port 8141 --out work/tmp/oblique-scene；CHROME=/path/to/chrome 指定浏览器

# 3) 原有仓库最小验证（本分支不动 fx/、core/、gallery/；仍建议跑补丁检查）
node tools/apply-patches.mjs --check
```

`verify-preview.mjs` 自己用 `node runtime/serve.mjs <port>` 起服务，然后对 9 个 URL 做 `--dump-dom`：断言 0 JS errors、
样板/时间正确、场景排序包含角色与石柱、石柱前后遮挡顺序、浏览器自检全过、canvas hash 非空、同 URL 两次 hash 一致、
不同时间 hash 不同、八方向画面不同；最后保存 6 张截图到 `work/tmp/oblique-scene/`（`.gitignore` 覆盖）。

## 6. 验证结果（本机实测）

环境：Windows / Node v25.8.1 / Chrome 160 headless（`--headless=new --no-sandbox --disable-gpu`）。

### 6.1 Node 测试（22 checks, 0 failures）

覆盖：投影方向与压缩/高度；z 改变绘制高度但脚点/排序锚点稳定；`resolveAnchor` 恒定脚点、任意时刻纯函数可查；
八方向 facing → 手部前伸/角色像素朝向；8 方向产生 8 个不同帧；角色/普通项按投影 Y 排序；贴身层 ±1 紧邻角色
（同 Y 普通项不插队）；石柱前后遮挡可复现；一次性样板结束为空；同 t/seed/facing 稳定重现 + 任意时间跳转稳定；
换 seed 改变随机细节；ground 层先于 world 层且按锚点排序；带 id 项标签；Canvas 状态隔离（save/restore 配平、
脏 alpha/lineWidth/采样设置不泄漏）；调试开关不改变排序；samples 数组入口/播放器 API/样板契约校验；横版原版
播放器可复现且 dispose 后为空操作；所有 fillRect 坐标为整数。

### 6.2 浏览器测试（50 checks, 0 failures）

```
✓ 50/50 checks passed
截图：work/tmp/oblique-scene/{fireball-debug,fireball-flight,occlusion-behind,occlusion-front,direction-ne,direction-sw}.png
```

其中浏览器内自检 10 项（页面 `?selftest=1`，同一份代码在真实 Canvas 上跑）：同 t 稳定、0.2→1.7→0.2 跳帧稳定、
八方向 8 个不同画面、调试不改变排序、一次性结束为空（场景仍绘制）、石柱前后遮挡顺序切换、z 高度/脚点稳定、
横版原版同 t 可复现、画布非空、夹具契约完整。

### 6.3 与 23 的 samples 工作树快照联调（不提交其代码）

把 `fx-oblique-pixel-samples` 工作树当时的 `work/oblique/samples/**`（尚未提交的快照，3 个样板
`heal-aoe` / `fireball-throw` / `afterimage-recall`）临时拷入本 worktree，用本预览页加载并 dump state：

| 样板 | t | 结果 |
|---|---:|---|
| `heal-aoe` | 0.62s | 0 JS errors；`heal-plus-*` 等 world 项按 Y 排序；原版 hash 非空 |
| `fireball-throw` | 1.18s | 0 JS errors；排序 `target < pillar < fireball < caster`；浏览器自检 10/10 |
| `afterimage-recall` | 0.33s | 0 JS errors；`recall-ghost-*` 的 `(caster-1)` / `(caster+1)` 贴身层正确 |
| `fireball-throw` | 2.9s | 一次性结束：effectGround/effectWorld 均为 0，场景 3 项保留 |

截图：`work/tmp/oblique-scene/integration-{heal,fireball,afterimage}.png`。联调后已删除临时拷贝，本分支只包含自己的
`work/oblique/scene/**`；正式集成由 Codex 合并两条任务分支后复验。

### 6.4 验收点对照

| 要求 | 验证方式 / 结果 |
|---|---|
| z 改变绘制高度时脚点与排序锚点稳定 | Node 测试 2/…；浏览器自检「z 改变绘制高度但脚点/排序锚点稳定」；fireball 悬浮符可视 |
| 方向切换结果正确 | Node 八方向测试（facing→手部/朝向/投影方向）；浏览器 8 方向 8 画面 + ne/sw hash 不同 |
| 前后遮挡可复现 | Node `fixture-occlusion` 柱后/柱前排序断言；浏览器同 URL 两次 order/hash 一致；截图对照 |
| 暂停与任意时间跳转稳定 | Node 跳帧测试 + 浏览器 0.2/1.7/0.2 hash 可复现 |
| 一次性样板结束返回空数组 | 三个夹具 + 23 的 fireball-throw 均验证 |
| 像素边缘清晰 | 全部 fillRect 整数坐标测试；整数倍最近邻放大截图 |
| 接口入口 | `index.mjs` 导出 `createObliqueScene/createScenePlayer/createScene/...`；README §1–§2 |
| samples 数组接入 | `createObliqueScene({ samples })`、预览页动态加载 + §6.3 联调 |

## 7. 已知限制

1. 首轮固定镜头普通斜俯视；`project` 是仿射变换，未实现镜头旋转/缩放/透视（接口不变，后续可替换投影）。
2. 夹具原版播放器是侧视简化版（用于时间/相位对照），不是 pixelfx 原特效；23 的 samples 提供真实原版播放器。
3. 场景角色是程序化像素图元，提供清晰脚点/朝向与呼吸微动，不做骨骼动画/受击表演；命中表演由样板绘制。
4. 场景设计分辨率 320×180；23 的样板按参考场景 480×270 调过尺寸，联调时部分世界半径较大的特效（如治疗阵）
   在高分辨率下更大、边缘可能贴边，视觉比例需集成时再微调（接口/排序/时间轴不受影响）。
5. `verify-preview.mjs` 依赖本机 Chrome/Edge；CI 需提供浏览器路径（`CHROME` 环境变量）。截图/日志为
   `work/tmp/` 本地产物，不入库。
6. `runtime/serve.mjs` 默认 8123；本机并行会话多时可用其它端口（验证脚本默认 8137 避开冲突）。

## 8. 基线 / 提交

- 基线：`4f497a7477c94f4fc7ede890dcda1f58461c1a0a`（`origin/main`，2026-12-03 fetch 后）
- 任务分支：`codex/fx-oblique-scene`（本 worktree 独立、从基线新建）
- 提交前检查：`git diff --check`；推送后核对 `origin/codex/fx-oblique-scene` 与本地 HEAD 的 SHA 一致。