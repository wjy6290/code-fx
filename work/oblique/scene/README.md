# work/oblique/scene —— 固定镜头 2D 斜俯视测试场景 + 独立夹具 + 并排预览

> 分支：`codex/fx-oblique-scene` ｜ 写入范围：`work/oblique/scene/**`
> 基线：`origin/main @ 4f497a7477c94f4fc7ede890dcda1f58461c1a0a`（2026-12-03 从最新 origin/main 新建独立 worktree）
> 样板侧（23 的 samples 分支）在 `work/oblique/samples/**`，本分支不包含、不修改它；预览页会自动加载并排对照。
> 任务 22 返修（Codex 验收 `faa92ae` / `2ce74ff` 后的复验问题）已包含在本文件对应章节：姿态共享、靴底稳定、
> 历史帧快照、路径隔离、异步原版播放器生命周期（含迟到 ready 只释放一次、失败状态三处一致、真实 Canvas 回归）；
> 返修验证见 §6.3。

## 0. 摘要

| 项 | 结果 |
|---|---|
| 场景入口（接收 samples 数组） | `createObliqueScene({ samples })` / `createScenePlayer({ canvas, samples })`，见 `index.mjs` |
| 独立夹具 | `fixtureSamples`：3 个样板（火球飞行 / 绕柱遮挡 / 八方向扇形），只检出本分支即可验证全部验收点 |
| 场景内容 | 设计分辨率 **320×180**；地面网格 + 两个像素角色（脚点/朝向/手部/胸口挂点共用姿态）+ 石柱；固定斜俯视投影 `project({x,y,z})` |
| 排序 | 角色、石柱、普通 world 项按地面接触点投影 Y 排序；`actor + relativeOrder(±1)` 贴身层钉在角色深度槽、紧邻角色 |
| 预览页 | 横版原版 + 斜俯版本并排、同一秒数；样板切换 / 八方向 / 播放暂停 / 重播 / 拖时间轴 / seed / 调试叠层 / 整数倍缩放；原版播放器有 loading 状态与单次创建生命周期 |
| Node 测试 | `node work/oblique/scene/test.mjs` → **47 checks, 0 failures**（含 NEW-1 水下体积 5 条） |
| 浏览器测试 | `node work/oblique/scene/verify-preview.mjs` → **77 checks, 0 failures** + 8 张截图 + `verify-report.json`；首批锚点面板/状态 JSON：`node work/oblique/scene/verify-batch1-anchors.mjs` → **12 checks** |
| 与 23 样板联调 | 载入其已提交分支快照（3 个样板，含异步 `ready` 原版播放器）：0 JS errors，排序/贴身层/原版/结束清空全部通过（见 §6.4） |

## 1. 文件与入口

```
work/oblique/scene/
├─ index.mjs          公共入口：场景/播放器/投影/挂点/八方向/夹具 samples 统一从这里导出
├─ layout.mjs         世界点、投影参数、场景布局、八方向、resolveAnchor、像素朝向（纯 JS，无 DOM）
├─ scene.mjs          场景/宿主：frameAt -> 校验 -> 与角色/石柱一起排序 -> plan -> Canvas 渲染；
│                     另含 assertSampleContract / validateDrawItem / createScenePlayer / createObliqueScene
├─ art.mjs            场景美术：地面网格、像素角色（characterPose 共享挂点）、石柱、调试叠层
├─ pixel.mjs          像素绘制小工具（整数 fillRect、扫描线多边形/椭圆、像素折线、确定性随机）
├─ fixture.mjs        独立夹具：3 个 sample（共同接口）+ 横版原版播放器（地面椭圆经宿主 project 投影）
├─ reference-view.mjs 横版原版播放器生命周期：单次创建 / 异步 ready / 快速切换 / 过期回调 / 清旧帧
├─ test.mjs           Node 无 DOM 测试（mock Canvas 2D 记录绘制操作与状态）
├─ preview.html       并排预览页（import map 兼容 23 的 samples 直接 import 仓库 fx/）
├─ preview.css
├─ preview.mjs        预览页逻辑：URL 参数、播放/暂停/seek、八方向、调试、缩放、浏览器自检、state JSON
├─ verify-preview.mjs 无头 Chrome 验证脚本：runtime/serve.mjs 起服务 + --dump-dom 断言 + 截图 + 报告
├─ verify-batch1-anchors.mjs 无头 Chrome：验证挂点面板/状态 JSON 读取当帧 plan.anchors（重落腾空 z / 链电三目标）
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
  **可选：可连续回绕的姿态时钟（`export const scene = { poseClock: true }`）**——启用后 `hand`/`hit` 的摆动取每循环整数个周期、抬眼在回绕处平滑归零，`t` 与 `t+duration` 的挂点/角色像素逐位一致；场景按 `poseTime = t mod duration` 绘制角色、解析锚点与 `characterPixels`，**自定义 `moveAt` 的位置查询、贴身项 groundPoint/深度排序也统一使用同一周期时刻**（`resolveAnchor(..., 绝对时间)` 与局部时间等价），一次性样板与未启用的循环样板保持原有绝对时间时序（2026-12-05 接缝返修，G3 spell-charge/frost-breath/water-jet 与 GP2 fish-school/jellyfish 启用，见 `samples/test/grow-seam-repair.test.mjs`）；
- **手部/武器握点/胸口与角色像素绘制共用同一套姿态数据**：`art.mjs` 的 `characterPose(actorId, facing, time)`
  直接对上述挂点做投影，`drawCharacter` 把 2×2 手部像素画在 `handPx`、胸口标记画在 `hitPx`、武器从 `handPx`
  起画；八方向 × 任意时刻手部挂点与绘制像素误差 ≤1 设计像素（§6.1 / §6.5 验证）；
- 呼吸只影响胸口及以上：腿/靴的底边固定为 `round(feet 投影 Y) - 1`，脚点/影子/排序锚点不动（逐帧验证）；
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
5. **Canvas 路径隔离**：`save()/restore()` 不隔离当前路径，所以宿主在每个绘制回调前 `beginPath()` 给一条干净路径、回调结束后再 `beginPath()` 清掉它留下的路径；真实 Canvas 回归见 §6.1/§6.5（第二项读不到第一项路径，后续 `fill()` 不会重复填充上一项区域）；
6. 宿主不替样板补画内容；一次性样板结束后只保留场景角色/石柱。

`plan` 结构（渲染/测试/预览共用）：

```js
{
  sampleId, t, seed, debug, facing, design, projection,
  ground: [{ label, groundPoint, sortY, draw }],          // 已按 §2.4 排序；groundPoint 公开，item.groundPoint 仍可访问
  entries: [{ kind: "actor"|"pillar"|"world", label, actorId?, item?, groundPoint?, sortY, tier, anchorX, draw }],
  anchors: [{ actor, hook, world }],                      // 该帧的挂点快照（角色绘制/调试叠层都用它）
  order: ["target", "heal-plus-18", "pillar", ...],       // 便于断言/调试
  counts: { effectGround, effectWorld, scene, ordered },
  debugMarkers: { worldProjections, anchors, sortAnchors }
}
```

调试叠层只读 `plan.anchors` 与 `plan.facing`，不再按「当前场景朝向」重新求解挂点；因此先生成朝东的 plan、
再把场景切到朝西重绘旧 plan，像素仍逐帧一致（§6.5 历史帧重绘回归）。

### 2.5 与 23 的 samples 分支集成

预览页会尝试 `fetch("../samples/index.mjs")` 并动态 import；检出/合入 `work/oblique/samples/**` 后，
下拉框自动出现 samples 分支的样板（夹具始终保留，可切换对照）。为无缝接入已做的兼容：

- `preview.html` 增加 import map（`/core/index.js -> /runtime/core/index.js` 等），让 samples 里直接 import 仓库
  `fx/` 原版的样板也能加载（与 `runtime/demo.html` 同一套约定）；
- 原版播放器如返回 `ready` Promise（23 的 `createSideViewPlayer` 会异步加载 `runtime/player.js`），由
  `reference-view.mjs` 统一管理（见 §2.6）；就绪后按共享时间轴当前秒数补渲染，并重新测量画布尺寸；
- ground 项带 `groundPoint` 时也按投影 Y 排序（§2.4-2，23 的宿主约定）；
- 绘制项 `id` 用作排序标签（便于集成对照/调试）；
- world 项的 `groundPoint` 必填；贴身项若省略 `groundPoint`，回退到所属角色脚点（比共同接口更宽容，不改变语义）。

### 2.6 横版原版播放器生命周期（`reference-view.mjs`）

```
createReferenceView({ canvas, onStatus }) -> {
  load(sample, { seed, time }) -> Promise<{ok, stale?, error?}>,
  render(t), dispose(),
  status / error / errorMessage / ready / lastTime / generation / creates / disposes / player
}
```

- **只创建一次**：预览页初始化只走一次 `selectSample -> loadReference`，同一样板不会重复创建（页面 state JSON 的
  `reference.initialCreates` 为 1）；
- **切换即清旧帧**：`load` 同步释放旧播放器、`clearRect` 画布、状态置 `loading`，预览页在横版画布上覆盖
  「横版原版加载中…」遮罩；加载期间 `render(t)` 只记录共享时间，不绘制旧帧；
- **每个播放器实例只释放一次**：`releaseOnce()` 用 WeakSet 去重；切换样板时已释放的实例，迟到 ready（成功或失败）
  不会再次调用 `dispose()`，因此不会清掉当前样板刚画好的画布；
- **过期 ready 不污染当前状态**：generation 不匹配时只做幂等释放并返回 `{stale:true}`，不调用 `render`、不
  `clearRect`、不改变当前 `status/error`，也不触发 `onStatus`；
- **失败状态一致**：当前样板的 ready 拒绝 / render 抛错进入 `error`，`errorMessage` 保留原因，`onStatus(status,{error})`
  通知预览页；预览页据此同时更新横版覆盖层、`state-json` 的 `reference.error`、底部错误面板，然后切换可用样板时
  清空当前错误并正常恢复；
- 用两个带延迟 ready 的模拟样板做 Node + 真实浏览器 Canvas 回归（首次创建、快速切换、旧播放器释放、过期 ready
  成功/拒绝、加载期间无旧帧、共享时间轴、慢 A/快 B 不手动重绘像素不变），见 §6.1/§6.3。

## 3. 场景内容

| 元素 | 世界位置 / 说明 |
|---|---|
| 施法者 `caster` | 世界 `(-70, 34)`（脚点），蓝袍 + 法杖，八方向像素朝向 |
| 受击者 `target` | 世界 `(82, -30)`（脚点），红袍 + 长枪，始终面向施法者 |
| 石柱 `pillar` | 世界 `(8, -6)`，柱高 78 世界单位；用同一投影算柱底/柱顶，按柱底地面 Y 参与排序 |
| 地面 | 世界 `x ∈ [-150,150]`、`y ∈ [-120,120]`，24 单位网格 + 棋盘淡纹 + 确定性草簇/碎石 |

- 所有角色脚点、挂点、石柱排序锚点都用同一个 `project`；
- 角色手部、武器握点、胸口与 `resolveAnchor` 共用同一套姿态（`characterPose`），呼吸只动上身；脚点/影子/排序锚点不动；
- 贴地椭圆等地面形状在**世界平面**采样后经宿主传入的 `project` 投影，不在样板里写死纵深系数（不同投影下屏幕高度随
  `depthY` 变化，§6.1 验证）；
- 像素边缘：全部绘制落在整数设计像素（`fillRect`/扫描线），页面用整数倍最近邻放大（CSS `image-rendering: pixelated`）。

## 4. 本地预览

```bash
# 在 worktree 根目录（work/oblique/scene 的三级父目录）执行：
node runtime/serve.mjs 8123
# 浏览器打开：
# http://127.0.0.1:8123/work/oblique/scene/preview.html
```

`runtime/serve.mjs` 服务仓库根，所以页面能 import 场景模块与（如存在）`../samples/index.mjs`。

页面功能：样板切换（含原版 `referenceEffectId` 展示）、八方向 3×3 按钮、播放/暂停、重播、拖时间轴、seed、调试叠层、缩放（自动/1×/2×/3×）；左右两侧共用同一个 `t`。切换样板/seed 时横版区域先清帧并显示「横版原版加载中…」，异步原版就绪后按当前秒数补渲染（§2.6）。
URL 参数用于复现/截图：

```
?sample=fixture-fireball&facing=se&t=0.9&paused=1&debug=1&seed=7&scale=2
?sample=fixture-occlusion&facing=s&t=0.1&paused=1&debug=1
?sample=fixture-direction&facing=nw&t=0.38&paused=1&debug=1&hash=1
?sample=fixture-fireball&facing=se&t=0.9&paused=1&hash=1&reftest=1   # 页面级原版失败/恢复回归
?sample=heal-aoe&t=0.62&paused=1&hash=1        # samples 分支合入后
```

- `paused=1` 暂停在 `t`；`hash=1` 强制计算 canvas 像素 hash；`selftest=1` 打开页面即跑浏览器内自检；
- 页面把当前状态写入隐藏的 `<pre id="state-json">`，同时挂到 `window.__OBLIQUE_PREVIEW__`，供无头浏览器断言。

调试图层（`debug=1`）用一组颜色显示：脚点、`resolveAnchor` 手部挂点、命中挂点、world 项的飞行地面投影（`groundPoint`）、world 层排序锚点（角色/石柱/普通项/贴身层分别着色）；页面下方同时列出远→近排序、当前时间挂点世界坐标、投影参数。图例见 `art.mjs` 的 `DEBUG_LEGEND`。

## 5. 测试与验证命令

```bash
# 1) Node 无 DOM 测试（47 checks，含 NEW-1 水体）
node work/oblique/scene/test.mjs

# 2) 无头 Chrome 页面验证（77 checks + 8 张截图 + verify-report.json；需要 Chrome/Edge）
node work/oblique/scene/verify-preview.mjs
#   可选：--port 8141 --out work/tmp/oblique-scene；CHROME=/path/to/chrome 指定浏览器

# 3) 原有运行时回归（本分支不动 fx/、core/、gallery/）
node runtime/test.mjs

# 4) 原有仓库最小验证（本分支不动 patches/；仍建议在已 setup 的工作树跑）
node tools/apply-patches.mjs --check
```

`verify-preview.mjs` 自己用 `node runtime/serve.mjs <port>` 起服务，然后对 12 个 URL 做 `--dump-dom`：断言 0 JS errors、
样板/时间正确、场景排序包含角色与石柱、石柱前后遮挡顺序、浏览器自检全过、首屏原版播放器只创建一次且就绪、
reference-ui 回归（失败原因在覆盖层/快照/错误面板一致，恢复后 ready 且错误清空）、canvas hash 非空、
同 URL 两次 hash 一致、不同时间 hash 不同、八方向画面不同；最后保存 8 张截图与
`work/tmp/oblique-scene/verify-report.json`（`.gitignore` 覆盖）。

## 6. 验证结果（本机实测）

环境：Windows / Node v25.8.1 / Chrome 160 headless（`--headless=new --no-sandbox --disable-gpu`）。

### 6.1 Node 测试（32 checks, 0 failures）

覆盖：投影方向与压缩/高度；z 改变绘制高度但脚点/排序锚点稳定；`resolveAnchor` 恒定脚点、任意时刻纯函数可查、
倒序/乱序拖时间轴可复现；八方向 facing → 手部前伸/角色像素朝向；8 方向产生 8 个不同帧；角色/普通项按投影 Y 排序；
贴身层 ±1 紧邻角色（同 Y 普通项不插队）；石柱前后遮挡可复现；一次性样板结束为空；同 t/seed/facing 稳定重现 +
任意时间跳转稳定；换 seed 改变随机细节；ground 层先于 world 层且按锚点排序；`plan.ground.groundPoint` 公开；
带 id 项标签；Canvas 状态隔离（save/restore 配平、脏 alpha/lineWidth/采样设置不泄漏）+ 路径隔离（beginPath
前后清理、后续 fill 不重复填充上一项路径）；调试开关不改变排序；**手部/武器握点/胸口像素与挂点投影对齐 ≤1px
（8 方向 × 5 时刻 × 2 角色）**；**呼吸只动上身、靴底逐帧与脚点对齐**；**历史帧在切换当前朝向前后重绘一致**；
**夹具地面椭圆随宿主投影的纵深压缩改变屏幕高度**；samples 数组入口/播放器 API/样板契约校验；横版原版播放器
可复现且 dispose 后为空操作；**异步原版播放器生命周期（单次创建/快速切换/过期 ready/旧播放器释放/加载期间
无旧帧/共享时间轴）**；**迟到 ready 只释放一次**；**当前 ready 拒绝/过期 ready 拒绝的状态、原因、画布隔离与切换恢复**；
所有 fillRect 坐标为整数。

### 6.2 浏览器测试（77 checks, 0 failures）

```
✓ 77/77 checks passed
截图：work/tmp/oblique-scene/{fireball-debug,fireball-flight,occlusion-behind,occlusion-front,
      direction-ne,direction-sw,pose-north,pose-nw}.png
报告：work/tmp/oblique-scene/verify-report.json（每个 URL 的 t/hash/reference/排序/自检/referenceUiChecks）
```

浏览器内自检 20 项（页面 `?selftest=1`，同一份代码在真实 Canvas 上跑）：同 t 稳定、0.2→1.7→0.2 跳帧稳定、
八方向 8 个不同画面、调试不改变排序、一次性结束为空（场景仍绘制）、石柱前后遮挡顺序切换、z 高度/脚点稳定、
**手部/胸口像素与挂点投影对齐、靴底与脚点逐帧对齐、历史帧重绘一致、真实 Canvas 路径隔离**、**异步原版播放器
生命周期（两个带延迟 ready 的模拟样板）**、**真实 Canvas：慢 A 切快 B / A 清屏 dispose 只一次 / 迟到 ready 不改像素**、
**真实 Canvas：当前 ready 拒绝显示原因并切换恢复**、**真实 Canvas：过期 ready 拒绝不改变当前画布/状态/错误**、
`plan.ground.groundPoint`、倒序拖时间轴、横版原版同 t 可复现、画布非空、夹具契约完整。

页面级 reference-ui 回归（`?reftest=1`）另外验证：当前样板 ready 拒绝时覆盖层、`state-json` 的
`reference.status/error`、底部错误面板三处文案一致且失败不计入 JS errors；切回可用样板后 overlay 隐藏、
`reference.status=ready`、`reference.error=null`，播放恢复。`verify-preview` 的 `reference-ui-recovery` 场景读取
`referenceUiChecks` 4/4 PASS。

### 6.3 任务 22 返修验收（两轮：Codex 验收 `faa92ae`、`2ce74ff` 后的复验问题）

| 复验问题 | 修复 | 回归验证 |
|---|---|---|
| 北向/西北向 t=0.38s 手部挂点比实际画出的手高约 15px，蓄力点悬空 | `art.mjs` 新增 `characterPose()`：手部/武器握点/胸口直接用 `resolveAnchor` 的投影；`drawCharacter` 把手 2×2 像素画在 `handPx`、武器从 `handPx` 起画、胸口标记画在 `hitPx` | Node「八方向 × 多时刻：手部/胸口像素与挂点投影对齐 ≤1px」；浏览器 selftest 同名项；截图 `pose-north.png` / `pose-nw.png` / `task22-pose-8dir.png`（debug 手部菱形落在手掌像素上） |
| 呼吸动画让靴底在 t=0→0.45s 抬高 1px，脚点/影子/排序锚点不动 | 腿/靴固定在 `feetPx`，只有胸口及以上的躯干/头随 `hit` 挂点呼吸；靴底恒为 `round(脚点投影Y)-1` | Node「呼吸只动上身：任意时刻靴底与脚点投影对齐」（8 方向 × 8 时刻 × 2 角色）；浏览器 selftest 同名项 |
| 先生成朝东 plan，场景切朝西后重绘旧 plan：角色仍朝东但调试手部标记用了朝西挂点 | `plan.anchors` 保存该帧朝向/挂点快照；`drawDebugOverlay` 只读快照，不再按当前场景朝向求解 | Node「历史帧重绘」断言 east plan 在 scene 切 west 后像素 hash 相同、anchors 不变、调试标记位置正确；浏览器 selftest 同名项 |
| `fixture.mjs` 地面椭圆写死 `PROJECTION.depthY` | 新增 `fillProjectedGroundEllipse`：世界平面采样椭圆点后经宿主 `project` 投影；夹具地面椭圆全部改用宿主投影 | Node「不同纵深压缩（0.55 vs 0.3）屏幕高度比例 ≈ 0.3/0.55、宽度不变」；浏览器自检贴地形状 |
| Canvas `save()/restore()` 不隔离当前路径 | 每个绘制回调前后 `beginPath()`（宿主 `withIsolatedState` + 渲染首尾），回调内拿到干净路径、结束后不留路径 | Node mock（第二项 `isPointInPath` 读不到第一项、`fill()` 只填充自己）；浏览器真实 Canvas（矩形 A 只建路径不填充 → 第二项 `fill()` 后像素 A 未被染色、B 正常填充） |
| 首屏同一样板的横版播放器创建两次；切换异步样板时横版短暂显示旧帧；过期 ready 未处理 | 新增 `reference-view.mjs`：预览页初始化只创建一次；`load` 同步释放旧播放器/清帧/进入 loading；generation 校验过期 ready 并释放；就绪后按共享时间轴当前秒数补渲染 | Node + 浏览器自检「异步原版播放器生命周期」；`verify-preview` 逐 URL 断言 `reference.initialCreates===1`、ready |
| **迟到 ready 导致重复释放**：切换时已 dispose 的旧播放器，过期 ready 成功后又 dispose 一次（可能清掉当前画布） | `reference-view.mjs` 新增 `releaseOnce()`（WeakSet）：每个播放器实例只释放一次；过期 ready 成功/失败都只做幂等释放 | Node「异步原版播放器生命周期」断言 `disposeCalls===1`、`disposes===3`；真实 Canvas「慢 A 切快 B / A 清屏 dispose 只一次 / 迟到 ready 不改像素」 |
| **过期 ready 成功/失败污染当前画布、状态或错误** | stale 分支不调用 `render`/`clearRect`/`setStatus`，不触发 `onStatus`；只 `releaseOnce(created)` 并返回 `{stale:true}` | Node「过期 ready 拒绝：不改变当前画布/状态/错误」断言 ops 长度、`status/error`、状态通知数不变；真实 Canvas「过期 ready 拒绝不改变当前画布/状态/错误」逐字节比较像素 |
| **当前样板 ready 拒绝时覆盖层/状态快照/错误面板不一致** | 当前 ready 拒绝进入 `error`，`errorMessage` 保留原因；`onStatus(status,{error})` 驱动预览页同时更新覆盖层、`state-json` 的 `reference.error`、底部错误面板；切换可用样板清空当前错误并恢复 | 真实 Canvas「当前 ready 拒绝显示原因，切换可用样板恢复」；页面级 `?reftest=1` 回归（`referenceUiChecks` 4/4） |
| **需要真实 Canvas 慢 A/快 B 回归且不得手动重绘掩盖清屏** | 测试中 A 的 `dispose()` 清画布；A 未就绪切 B，拖共享时间轴到 0.71s，B 画完后让 A ready；期间不调用 `render` | 浏览器 selftest 逐字节比较 A ready 前后 canvas 像素，断言 A 只释放一次、B 保持 ready |

验收证据：
- 挂点对齐：`work/tmp/oblique-scene/task22-pose-8dir.png`、`pose-north.png`、`pose-nw.png`；
- 浏览器自检面板：`work/tmp/oblique-scene/task22b-selftest.png`（20 项 PASS 全列表）；
- reference 回归明细：`work/tmp/oblique-scene/verify-report.json` 中 `fireball-debug` 的 `selftest`（真实 Canvas
  三项）与 `reference-ui-recovery` 的 `referenceUiChecks`；
- 命令行输出：`work/tmp/oblique-scene/task22b-node-test.log`、`task22b-browser-test.log`、`task22b-runtime-test.log`。

### 6.4 与 23 已提交 samples 分支联调（`1ed06ec`）

把 `origin/codex/fx-oblique-pixel-samples @ 1ed06ec` 的 `work/oblique/samples/**` 临时导出到本 worktree
（未提交），用本预览页加载并 dump state（异步 `ready` 原版播放器，本轮 reference-view 修复后复测）：

| 样板 | t | 结果 |
|---|---:|---|
| `heal-aoe` | 0.62s | 0 JS errors；`heal-plus-*` 等 world 项按 Y 排序；原版 ready、`initialCreates=1`、`error=null`、referenceHash 非空 |
| `fireball-throw` | 1.18s | 0 JS errors；排序 `target < pillar < fireball < caster`；原版 ready；浏览器自检 20/20 |
| `afterimage-recall` | 0.33s | 0 JS errors；`recall-ghost-*` 的 `(caster-1)` / `(caster+1)` 贴身层正确；原版 ready |
| `fireball-throw` | 2.9s | 一次性结束：effectGround/effectWorld 均为 0，场景 3 项保留 |

证据：`work/tmp/oblique-scene/task22b-integration.log`、`task22b-integration-fireball.png`。联调后已删除临时拷贝，
本分支只包含自己的 `work/oblique/scene/**`；正式集成由 Codex 合并两条任务分支后统一联调复验。

### 6.5 验收点对照

| 要求 | 验证方式 / 结果 |
|---|---|
| z 改变绘制高度时脚点与排序锚点稳定 | Node 测试；浏览器自检「z 改变绘制高度但脚点/排序锚点稳定」；fireball 悬浮符可视 |
| 方向切换结果正确 | Node 八方向测试（facing→手部/朝向/投影方向、8 方向 8 帧）；浏览器 8 方向 8 画面 + ne/sw hash 不同 |
| 前后遮挡可复现 | Node `fixture-occlusion` 柱后/柱前排序断言；浏览器同 URL 两次 order/hash 一致；截图对照 |
| 暂停与任意时间跳转稳定 | Node 正序/倒序/乱序跳帧 + 浏览器 0.2/1.7/0.2 hash 可复现 |
| 一次性样板结束返回空数组 | 三个夹具 + 23 的 fireball-throw 均验证 |
| 像素边缘清晰 | 全部 fillRect 整数坐标测试；整数倍最近邻放大截图 |
| 手部挂点/胸口与绘制对齐（任务 22） | Node + 浏览器 8 方向 × 多时刻像素断言 ≤1px；pose-north/nw 截图 |
| 靴底与脚点对齐（任务 22） | Node + 浏览器逐帧 8 方向 × 8 时刻断言 |
| 历史帧快照重绘（任务 22） | Node + 浏览器：east plan 在 scene 切 west 后像素一致 |
| 地面形状随投影（任务 22） | Node：两组纵深压缩下世界椭圆屏幕高度比例变化 |
| Canvas 路径隔离（任务 22） | Node mock + 浏览器真实 Canvas 像素回归 |
| 原版播放器生命周期（任务 22） | Node + 浏览器异步模拟样板回归；verify 断言首屏 `reference.initialCreates=1` |
| 迟到 ready 只释放一次（任务 22b） | Node disposeCalls/disposes 断言 + 真实 Canvas「慢 A 切快 B」A.disposeCalls=1 |
| 过期 ready 成功/失败不污染（任务 22b） | Node + 真实 Canvas：status/error/状态通知/Canvas 操作/像素逐字节不变 |
| 当前 ready 失败三处一致并恢复（任务 22b） | 真实 Canvas + 页面级 `?reftest=1`（覆盖层/state-json/错误面板，`referenceUiChecks` 4/4） |
| 真实 Canvas 慢 A/快 B 不手动重绘（任务 22b） | 浏览器 selftest：A dispose 清屏、B 画 0.71s、A 迟到 ready 后像素逐字节不变 |
| 接口入口 | `index.mjs` 导出 `createObliqueScene/createScenePlayer/createScene/createReferenceView/...`；README §1–§2 |
| samples 数组接入 | `createObliqueScene({ samples })`、预览页动态加载 + §6.4 联调 |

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
- 任务 22 返修：在同一分支上追加两轮修复提交（`faa92ae` 之后）；完成后推送并核对
  `origin/codex/fx-oblique-scene` 与本地 HEAD 的 SHA 一致。
- 提交前检查：`git diff --check`；推送后核对远端 SHA。

## 9. 首批（batch-1）扩展能力（由 21 个真实案例驱动）

首批斜俯视改编（20 张新卡 + `transitions/iris` 屏幕兼容）需要的能力都在本场景里落地，接口向后兼容：
旧样板/夹具不声明新字段时，逐帧像素与首轮一致（回归断言见 `test.mjs`）。样板侧约定见
[`../samples/BATCH1-CONTRACT.md`](../samples/BATCH1-CONTRACT.md)。

### 9.1 样板声明的场景描述符 `export const scene`（可选）

```js
export const scene = {
  caster: { moveAt: (t, { facing }) => ({ x, y, z }) },   // 内置角色运动覆盖：返回该时刻绝对脚点世界坐标，z = 离地高度
  target: { moveAt: (t, { facing }) => ({ x, y, z }) },   // 可选
  actors: [{ id: "target2", name, world: { x, y }, palette: "target2", facing?: {x,y}, moveAt? }],
  props: [{ id: "laser-post-a", name, world: { x, y }, halfWidth, height }],
};
```

- 注册表由 `createActorRegistry(sample.scene)` 每帧构建；默认含 `caster`、`target` 与石柱 `pillar`（`counts.scene=3`）。
- **`moveAt(t, { facing })` 第二参数是当前场景地面朝向单位向量**：需要「步进/击退/跳跃跟随所选朝向」的样板用它做
  朝向相对位移（`sword-combo` 的步进与击退即如此）；只声明 `(t)` 的旧样板保持原有行为。任意时刻可查询，跳帧/拖轴
  结果一致（`test.mjs` 有八方向位移/挂点断言）。
- **场景施法朝向与角色精灵朝向分离**：`resolveAnchor`/`moveAt` 使用场景施法朝向；`drawCharacter` 的 `facing` 只决定
  view/mirror 与头部朝向。`drawCharacter`/`recordCharacterPixels` 另有可选的 `sceneFacing` 参数，宿主始终把当前帧
  场景朝向传入，保证角色本体、影子、像素快照与命中挂点使用**同一帧位置**（受击者精灵面向施法者，但移动/击退仍
  按场景施法朝向计算）。`test.mjs` 有「真实目标胸口像素 == resolveAnchor(target,hit)」八方向断言。
- 额外角色默认面向施法者**当前位置**（移动会被考虑），`palette` 可用 `caster/target/target2/target3`（后两套由受击者
  色板派生，布料/甲片换色、肤色不变，用于多目标区分）。
- 角色挂点 `resolveAnchor(actorId, hook, time)`：`feet` 为当前地面接触点（含移动，z 为离地高度）、`hand`/`hit`
  沿用首轮公式并叠加角色位移；道具挂点 `resolveAnchor(propId, "base"|"top", time)` 返回柱底/柱顶世界点。
- 宿主为每个角色/道具建立排序条目：角色按当前地面脚点投影 Y、道具按柱底投影 Y 与普通 world 项一起排序。
- 驱动案例：`lightning/chain-lightning`（3 个可区分目标）、`moves/sword-combo`/`impacts/heavy-landing`（角色位移/跳跃）、
  `scifi/laser-grid`（双柱实际场景锚点）。

### 9.2 `screen` 层（屏幕坐标内容）

`frameAt` 可返回 `layer: "screen"` 项：在所有 world 项之后按数组顺序绘制，`draw(ctx, project)` 仍拿到宿主投影
（便于从世界点求屏幕位置），但不参与深度排序、不要求 `groundPoint`，也不接受 `actor/relativeOrder/replaceActor`。
- 驱动案例：`ui/damage-number`（正立数字）、`weather/rain`（近景雨幕覆盖角色/石柱）、`transitions/iris`（全屏转场兼容叠层）。

### 9.3 角色像素能力与 `replaceActor`

`buildPlan` 向 `sample.frameAt(t, ctx)` 注入 `ctx.characterPixels(actorId, time)`：
返回 `{ pixels: [{x, y, color}], bounds, actorId, time }`，即该时刻角色**可见身体像素**（设计画布坐标；
默认不含地面影子，`shadow:true` 可含）。实现为 `art.mjs` 的 `recordCharacterPixels()`，与 `drawCharacter()`
共用同一套像素绘制，所以记录像素与实画逐像素一致（`test.mjs` 有 8 方向断言）。

world 项可带 `replaceActor: "<actorId>"`：宿主不再画该角色精灵，改由这一项在世界层该角色的深度槽绘制；
每个角色每帧最多一项。样板据此逐像素瓦解角色、并让飞散粒子从被移除的原始像素位置出发。
- 驱动案例：`spawn/disintegrate`。

### 9.4 循环样板

`export const loop = true` + `duration` = 一个周期；约定 `frameAt(t)` 对周期取模、任何时刻都返回内容，
且 `hash(t)=hash(t+duration)=hash(t+2*duration)`。`gallery/build.mjs` 把 `sample.loop` 写入清单 loop 字段，
《画廊》卡片/详情对 loop 条目按周期回绕；斜俯视播放器 `render(t)` 也按周期取模（跨任意周期边界得到同一帧）。
- 驱动案例：10 条循环样板（campfire、arcane-beam、divine-shield、loot-beam、laser-grid、black-hole、stunned、
  waterfall、rain、bat），跨两次周期边界断言在样板组测试与 `work/gallery-test.mjs` 各有一道。
- **姿态时钟接缝（opt-in）**：样板声明 `export const scene = { poseClock: true }` 后，角色绘制/挂点/
  `characterPixels` 统一用 `poseTime = t mod duration`；`hand`/`hit` 取整数周期摆动并在回绕处平滑归零。
  一次性样板与未启用的循环样板保持原绝对时间时序（兼容既有 221 条样板的验收断言）。
  当前启用：G3 `spell-charge` / `frost-breath` / `water-jet` + GP2 `fish-school` / `jellyfish`。
  共享水体前景气泡（water-bubbles screen 层）与 jellyfish/fish-school 自身微粒改为整数行程 + 边缘淡出/淡入。
  专项回归 `node work/oblique/samples/test/grow-seam-repair.test.mjs`（52 checks：气泡/角色像素/挂点/效果体、spell-charge 电弧层端点与扰动、jellyfish 微粒亮度/颜色/发光与触手纵深、poseClock+自定义 moveAt 组合分区取证）。

### 9.5 新增测试

`node work/oblique/scene/test.mjs` 由 32 checks 扩展到 **42 checks**：新增多目标/道具锚点、角色位移与跳跃影子、
facing-relative `moveAt`（八方向位移/挂点随朝向旋转）、
screen 层排序与校验、replaceActor 抑制原角色、`characterPixels` 逐像素一致（e 向/北向/西南向）、动态上下文注入、
样板 `loop/scene` 契约等断言；既有 32 条回归全部保持通过。

### 9.6 首批对应验收

21 个案例的验收表、原版对照与逐条断言见
[`../samples/BATCH1-ACCEPTANCE.md`](../samples/BATCH1-ACCEPTANCE.md)；244 条上游适配清单见
[`../samples/BATCH1-ADAPTATION-MATRIX.md`](../samples/BATCH1-ADAPTATION-MATRIX.md)。

### 9.7 水下体积能力（NEW-1，GP2）

NEW-1 是矩阵里最后一个未落地的共享能力：让固定斜俯视场景拥有**真实水下体积**，驱动两条 critters
（`pixelfx:critters/fish-school`、`pixelfx:critters/jellyfish` → `code-fx:oblique/fish-school`、
`code-fx:oblique/jellyfish`）。它没有新的渲染器：水体被拆成普通绘制项，仍走既有
`project` / 排序 / ground-world-screen 管线。

**样板声明（可选）**

```js
export const scene = {
  water: {
    volume: { x0, y0, x1, y1, z0, z1 }, // 世界空间体积：地面占地 x/y + 高度 z（z 向上）
    surfaceZ,                          // 水面高度，必须落在 [z0, z1] 内
    tint: "#2f7f9f",                   // 可选，默认 #2f7f9f
    caustics: true,                    // 可选，默认 true：水底焦散光斑
    bubbles: true,                     // 可选，默认 true：近景气泡
  },
};
```

**校验（`layout.mjs` 的 `normalizeWater`）**：缺字段 / 非有限数字 / 空或反向体积
（`x0>=x1`、`y0>=y1`、`z0>=z1`）/ 水面不在 `[z0,z1]` / `tint` 不是非空颜色 / `caustics`、`bubbles`
不是布尔值，都会抛带字段路径的 `TypeError`。注册（`assertSampleContract`）与逐帧 `buildPlan` 都会校验，
构建期 `gallery/build.mjs` 导入样板/场景时同样会失败。

**`ctx.waterAt(worldPoint) -> { inside, depth, surfaceDistance }`**（仅声明 `scene.water` 时注入
`frameAt` 上下文；旧宿主没有该函数时样板回退到自己的本地描述符）：

- `inside`：x/y 在体积占地内、z 在 `[z0, surfaceZ]` 内（水面以上不算水里）；
- `depth`：水面以下的垂直深度 `max(0, surfaceZ - z)`；`surfaceDistance`：到水面的绝对垂直距离；
- 体积外（含“陆地”）返回 `inside:false` 且两个距离仍有限；非有限世界点抛 `TypeError`；
- `clampToWater(water, point)`（`layout.mjs` 导出）给样板提供「出界降级」：任何点夹回水体内部。

**渲染（`scene.mjs`，`buildPlan` 的 `plan.water`）**：

| 层 | 绘制项 | 说明 |
|---|---|---|
| ground | `water-basin`、`water-caustics` | 水底按纵深分带染色 + 边缘；世界平面采样 + Bayer 抖动的焦散光斑；在背景之后、普通 ground 特效之前 |
| world | `water-volume`、`water-surface` | 后壁 + 水面平面、水面亮边/波纹高光；按体积**远边缘**的地面投影 Y 作为普通 world 原子参与统一排序（永远在角色/石柱/特效之后，即最远层） |
| screen | `water-tint`、`water-bubbles` | 近景水色 + 确定性上升气泡；在普通 screen 项之后、调试图层之前绘制（压在最上层） |

- `plan.water` 暴露 `descriptor / phase / palette / footprint / surfaceRect / ground / world / screen /
  counts / at(point)`；`plan.counts.water` 同步三层数量；关闭 caustics/bubbles 时对应项消失。
- **循环闭合**：水体动画相位按样板 `duration` 量化到 240 帧网格，循环样板
  `hash(t) === hash(t + duration) === hash(t + 2*duration)`（水体与样板内容一起）。
- 个体约束/深度排序由样板负责：个体世界点通过 `ctx.waterAt` 检查（出界则 `clampToWater` 降级，绝不悬空
  在陆地机位）；world 项排序锚点始终是地面接触 `{x,y}`，`z` 只改变投影绘制高度。

**验收证据**

- `node work/oblique/scene/test.mjs` → **47 checks, 0 failures**（42 既有 + 5 条 NEW-1：字段校验、
  `waterAt` 边界/体积外、ctx 注入、三层归属与渲染顺序、world 排序）；
- `node work/oblique/samples/test/grow-gp2.test.mjs` → **179 checks, 0 failures**（AC-UW-1..6：API/边界、
  三层渲染、个体约束、深度排序、`hash(t)=hash(t+D)` + 水面/中层/深水三相位、画廊 UID/registry/横版原版）；
- 驱动样板：`work/oblique/samples/fx/fish-school.mjs`（4.8s，7 鱼两排 + 冲刺 + 气泡/光柱）、
  `work/oblique/samples/fx/jellyfish.mjs`（3.2s，两次收伞 + 9 触手/4 口腕世界空间拖尾）；
- 横版原版对照：vendored `critters/fish-school.js` / `critters/jellyfish.js`（与固定上游提交逐字节一致，
  见 `../samples/vendor/pixelfx/PROVENANCE.md`）经 `createSideViewPlayer` 播放，meta/duration/loop/bg 与
  上游一致。

### 9.8 屏幕兼容复用与按 UID 合成预览（G10 + GP1）

G10 的 18 条屏幕空间效果（transitions 全屏转场 + HUD ui/* + impacts/impact-frame）与 GP1 的 5 条天空/背景美术
都**保留上游 UID、不新增斜俯视卡片**：原版 vendored 模块经 `runtime/player.js`（`background:"none"`）播放，
原生尺寸、保留 `meta.origin` 屏幕锚点，再 source-over 合成到**同一张真实斜俯视场景帧**（`sword-combo`
t=0.56 seed=6 facing=e）上。共享 harness 与逐 UID 案例：

- `screen-compat.mjs`：透明 overlay 播放、原生居中放置、场景 draw-list 光栅化、source-over 合成、
  alpha/覆盖率/探针统计、keep-UID 兼容记录；`screen-compat/{define,cases/*}.mjs` 给出逐 UID 相位表
  （由 vendored 源码常量派生）与期望值。
- 验收：`node work/oblique/scene/test/screen-compat.test.mjs`（19 cases / 1554 checks，含 iris 回归）、
  `node work/oblique/scene/test/sky-index.test.mjs`（GP1 5 条 / 129 checks）、
  `node work/oblique/samples/tools/verify-delivery-browser.mjs --uids-file <uids> --keep-uid --no-preview`
  （18+5 条横版卡片在画廊可搜索/可播/无 perspective）。
- **按 UID 的屏幕合成预览**：`node work/oblique/scene/tools/screen-compat-preview.mjs` 为每条 keep-UID 输出
  多相位合成 PNG 与自包含 HTML 接触表（默认 `work/tmp/screen-compat-preview/`，gitignored）；
  `screen-compat-probe.mjs` 可按任意时刻/像素/行列取样测量。
- 逐条证据与相位表：`../samples/SCREEN-COMPAT-ACCEPTANCE.md`。
