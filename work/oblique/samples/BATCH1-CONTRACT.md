# 斜俯视首批（batch-1）样板开发契约

> 分支：`codex/fx-oblique-first-batch` ｜ 基线：`origin/main @ 4bb2ab7` ｜ 上游：`pixelfx @ 5294518c`（244 条，MIT）
> 本文件是并行样板会话之间的唯一接口约定。**共享平台文件由 lead 维护，样板会话不要修改**（见 §11）。

## 0. 目标

为 21 个 pixelfx 原版特效做固定镜头斜俯视首批改编：其中 20 个交付为新的画廊实时条目
`code-fx:oblique/<sampleId>`，`transitions/iris` 作为屏幕兼容项保留原 UID（不在本目录写样板，由 lead 的兼容
harness 覆盖）。每个样板必须：保留原版主要阶段/辨识特征；用世界坐标 + 场景投影绘制；支持任意时间跳帧；
提供完整验收断言（每个案例至少一条能检出该案例特有错误的断言）。

## 1. 样板模块（`work/oblique/samples/fx/<sampleId>.mjs`）

```js
// Sample — pixelfx <category>/<name>, rebuilt for the fixed-camera oblique pixel prototype.
import { PALETTES, TAU, clamp, ease, fitPalette, rand, randRange, sanitizeSeed, seg, smooth } from "../lib/math.mjs";
import { groundDisc, groundRing, pixelText, drawPixelList, worldLine, worldPx, projectWorld } from "../lib/pixel.mjs";
import { anchorOf } from "../lib/scene.mjs";
import { createSideViewPlayer } from "../lib/refplayer.mjs";
import * as original from "../vendor/pixelfx/src/fx/<category>/<name>.js";

export const id = "<sampleId>";
export const name = "<中文名>";
export const referenceEffectId = "pixelfx:<category>/<name>";
export const duration = 1.23;            // 秒：一次性=总时长；循环=一个周期
export const loop = false;                // 循环样板必须 true，且 frameAt 必须严格周期
export const defaultSeed = 6;
export const description = "一句话：保留的阶段与斜俯视重建要点";
export const keyframes = Object.freeze([{ t: 0.2, label: "蓄力" }, /* 4–7 个可复验关键时点 */]);

// 可选：多目标 / 角色位移 / 场景道具锚点（见 §3）。不需要就不导出。
export const scene = { actors: [...], caster: { moveAt }, props: [...] };

export function frameAt(t, options = {}) {
  // 纯函数：只依赖 t/seed/facing/resolveAnchor/characterPixels，禁止跨帧状态。
  ...
  return items;
}

/** 横版原版对照播放器（vendor 源码 + runtime/player.js）。 */
export function createReferencePlayer({ canvas, seed = defaultSeed, scale = 1 } = {}) {
  return createSideViewPlayer({ canvas, module: original, id: referenceEffectId, seed, scale, background: "ground" });
}

/** 测试/遥测钩子（非接口）：关键几何量导出给验收断言用。 */
export const debug = Object.freeze({ /* ... */ });
```

- `name` 用中文名；分类与标签由 lead 在 `gallery/sources/oblique.mjs` 登记，样板会话只需在报告里给出建议。
- `duration` 与 `keyframes` 必须和实现一致；`keyframes` 至少 4 个、含起手/命中/收尾。
- 循环样板：`frameAt(t)` 内部对 `duration` 取模（`const tt = ((t % duration) + duration) % duration`），
  保证 `frameAt(t).hash === frameAt(t + duration).hash`，且任何时刻都不返回空数组。
- 一次性样板：`t >= duration` 必须返回 `[]`；`t < 0` 按 0 处理。
- **禁止**在模块级缓存"上一帧"状态、随机数表按调用顺序变化；`rand(seed, i, salt)` 是哈希随机，安全。

## 2. `frameAt(t, ctx)` 的上下文（宿主注入）

| 字段 | 说明 |
|---|---|
| `seed` | 整数；同一 `(t, seed, facing)` 必得同一帧 |
| `facing` | 归一化地面朝向 `{x,y}`；八方向由预览/画廊切换 |
| `resolveAnchor(actorId, hook, time)` | 世界点 `{x,y,z}`；**任意时刻可查询**（包括当前渲染 t 之前/之后），跳帧不影响结果 |
| `characterPixels(actorId, time)` | 可选能力（宿主提供）：返回 `{pixels:[{x,y,color}], bounds, actorId, time}`，是该时刻角色可见像素（设计画布坐标，默认不含影子）。**仅在角色瓦解类样板使用**；旧宿主不提供时要有降级（示例见下） |

`characterPixels` 降级示例：

```js
const snapshot = typeof ctx.characterPixels === "function" ? ctx.characterPixels("caster", t) : null;
const pixels = snapshot ? snapshot.pixels : []; // 无该能力时退化为纯粒子瓦解
```

## 3. `export const scene`（可选，多目标 / 位移 / 道具）

```js
export const scene = {
  // 覆盖内置角色的运动：返回该时刻绝对脚点世界坐标（z = 离地高度，跳跃/砸地必须用）。
  caster: { moveAt: (t, { facing }) => ({ x: casterStart.x + facing.x * 33 * progress(t), y: casterStart.y + facing.y * 33 * progress(t), z: 0 }) },
  target: { moveAt: (t) => ({ x: 82, y: -30 }) },
  // 额外目标：id 不能是 caster/target；palette 可用 "target"/"target2"/"target3"（场景内置三套可区分色板）。
  actors: [
    { id: "target2", name: "二号目标", world: { x: 30, y: -70 }, palette: "target2" },
    { id: "target3", name: "三号目标", world: { x: 90, y: 40 }, palette: "target3", facing: { x: -1, y: 0 } },
  ],
  // 场景道具锚点柱：resolveAnchor("<id>", "base"|"top", t) 返回柱底/柱顶世界点，宿主负责画同款石柱。
  props: [{ id: "laser-post-a", world: { x: -62, y: -52 }, halfWidth: 6, height: 58 }],
};
```

- 额外角色默认面向施法者当前所在位置；`facing` 固定朝向时传单位向量。
- **`moveAt(t, { facing })` 的第二参数是当前场景地面朝向**（单位向量，来自 `frameAt` 的 `facing`）：
  需要「步进/击退/跳跃跟随所选朝向」的样板必须用它做朝向相对位移（旧样板只用 `(t)` 仍兼容）。
  例如连击：`caster.moveAt = (t, { facing }) => start + facing * stride(t)`；受击者击退同理。
- **场景施法朝向 ≠ 角色精灵朝向**：宿主用场景朝向计算 `moveAt` 位移与 `resolveAnchor` 挂点；精灵朝向只决定角色
  的 view/mirror 与头部朝向（受击者精灵面向施法者，但它的 `moveAt`/挂点仍按场景施法朝向计算）。样板只通过
  `resolveAnchor` 取位置，不要自己用精灵朝向重算位置，否则移动目标会镜像错位（`test/batch1-melee.test.mjs`、
  `batch1-chain.test.mjs` 有「真实目标胸口像素 == 命中挂点」的八方向断言）。
- 角色数目会改变 `frameAt` 可用的 actor id；`resolveAnchor` 对未知 id 抛错，所以**所有对额外目标的查询都必须
  建立在自己导出的 `scene` 上**。
- 道具绘制由宿主完成（同一石柱美术），样板只画光束/火花等特效内容。

### 3.1 可选：循环姿态时钟（`scene.poseClock`，接缝返修 2026-12-05）

循环样板需要「角色绘制、手部挂点与效果共用可连续回绕的姿态时钟」时，声明：

```js
export const scene = Object.freeze({ poseClock: true });   // 可与 water/actors/props 共存
```

启用后宿主用 `poseTime = t mod duration` 绘制角色/解析锚点/`characterPixels`，`hand`/`hit` 的摆动取每循环
整数周期、抬眼在回绕处平滑归零：`resolveAnchor(..., t)` 与 `t + duration` 逐位一致，边界相邻帧与普通相邻帧
变化量同量级。**自定义 `moveAt` 的位置也按同一 `poseTime` 求值**：`resolveAnchor(actor, hook, 绝对 t)`、样板
局部时间查询、实际绘制、`characterPixels` 与贴身项 groundPoint/深度排序必须得到同一脚点/挂点，不允许一半用
绝对时间、一半用周期时间。一次性样板与未声明该字段的循环样板保持原有时序（既有 221 条样板不受影响）。

## 4. 绘制项契约（`frameAt` 返回数组）

```js
{ id: "unique-per-frame", layer: "ground" | "world" | "screen", groundPoint: {x,y}, // world 必需（贴身/替换项可省）
  actor: "caster"|"target"|"target2", relativeOrder: -1 | 1, // 可选：贴身层
  replaceActor: "caster",                                   // 可选：顶替该角色精灵（角色瓦解）
  draw(ctx, project) { /* 只画自己的内容 */ } }
```

- `layer:"ground"`：地面内容（扫描线多边形/世界平面采样），按 `groundPoint` 投影 Y 远→近排序；
- `layer:"world"`：有高度的内容（任何 `z>0` 的图元也放这里），与角色/石柱按地面接触点投影 Y 一起排序；
- `layer:"screen"`：屏幕坐标内容（全屏转场/正立数字/近景雨幕），在 world 层之后按数组顺序绘制；
  不接受 `groundPoint`/`actor`/`relativeOrder`/`replaceActor`；
- `actor + relativeOrder`：贴身层，`-1` 画在角色**之前**（被角色遮挡的后层），`+1` 画在角色**之后**（覆盖角色前层）；
- `replaceActor`：宿主不再画该角色精灵，改由这一项在世界层该角色的深度槽绘制（逐像素瓦解/残影替身）；
  每个角色每帧最多一项。取样到的角色像素用 `characterPixels` 获得，保证原始像素与飞散粒子对齐。

坐标铁律：**地面/空中内容一律用世界坐标**（`{x,y,z}`，z 向上）经 `project(...)` 投影后绘制；
屏幕内容（`layer:"screen"` 或贴脸 UI）才用设计画布坐标。所有 `fillRect` 坐标必须是整数设计像素
（`lib/pixel.mjs` 的助手已取整；测试会断言无小数填充）。

## 5. 场景几何（宿主固定镜头，设计与画廊一致）

- 设计分辨率 **320×180**；投影：`screenX = 160 + x`，`screenY = 112 + y*0.55 - z*0.85`（`project` 已由宿主提供）。
- 地面网格世界范围约 `x∈[-150,150]、y∈[-120,120]`；**画面内可见区域约 x∈[-160,160]、y∈[-120,120]**（越界会被裁掉）。
- 内置角色脚点：`caster (-70,34)`、`target (82,-30)`；石柱 `pillar (8,-6)`，高 78。
- 八方向：`facing` 决定施法者朝向与地面弧线/扇形方向；`target` 默认面向施法者。
- 角色手部挂点约在脚点上 16 世界单位、命中点约 13；`resolveAnchor` 是唯一来源，不要自己算角色坐标。

## 6. 绝对时间与关键节拍

- 原版的主要阶段、辨识特征必须保留；改关键节拍/时长时在报告与 `keyframes` 里写原因（如为斜俯视可读性压缩尾段）。
- 命中/发射/落地等关键帧必须来自固定时刻的 `resolveAnchor` 查询（发射点用出手时刻的手部、命中点用命中时刻的
  目标挂点），这样任意跳帧都得到同一轨迹——这是验收的核心断言之一。
- 时间轴是"施法开始后的秒数"，样板内不得读取真实时钟。

## 7. 循环与接缝

循环样板必须验证：`hash(t) === hash(t + duration) === hash(t + 2*duration)`（至少跨两次周期边界），
并且 `t = duration - 1e-6` 与 `t = 0` 附近无空洞（不能出现一帧空数组）。一次性样板验证完整尾段
（`duration - ε` 有内容、`duration` 为空）与结束清理。

## 8. 共享能力与助手

- `../lib/math.mjs`：`TAU clamp lerp seg smooth ease rand randRange randSign pick sanitizeSeed FACING_8 rightOf dot2 add3/sub3/scale3/lerp3 normalizeFacing PALETTES(mix) fitPalette mixHex shade luma`
- `../lib/pixel.mjs`：`pixel/px/rect/linePx/disc/ringPx/glowPx/sparkle/plusSign/projectWorld/worldPx/worldLine/groundRing/groundDisc/ellipseFill/ellipseRing/orientedSprite/beamPx/whiten/pixelText/textPixelSize/drawPixelList/bayer/style`
- `../lib/scene.mjs`：`anchorOf(resolveAnchor, actor, hook, time, fallback)` 容错取挂点（宿主缺 hook 时给 fallback）
- **不要** import `work/oblique/scene/**`（宿主代码）；样板只通过 `frameAt` 上下文使用宿主能力。

## 9. 横版原版对照

首轮 3 个样板使用 `../vendor/pixelfx/src/fx/<cat>/<file>.js` 的逐字节 vendor 副本 + `createSideViewPlayer`。
本批 21 个原版已由 vendor 会话补进同一目录，直接按原路径 import（如
`../vendor/pixelfx/src/fx/fire/campfire.js`）。`createReferencePlayer` 的 `background` 取原版 `meta.bg`
（`ground`/`sky`/`dark`/`none`），`id` 用 `referenceEffectId`。

## 10. 验收与测试（每个样板会话必须交付）

1. 样板模块 + 一个测试套件 `work/oblique/samples/test/batch1-<group>.test.mjs`（可独立运行：`node work/oblique/samples/test/batch1-<group>.test.mjs`）。
   用 `./harness.mjs` 的 `createHarness()` 与 `./scene-support.mjs` 的 `createSceneHost()`（驱动真实画廊场景宿主）：

   ```js
   import { createHarness, nowMs } from "./harness.mjs";
   import { createSceneHost, EIGHT_DIRECTIONS, hashAt, pixelAt, entryOf, nonIntegerFills } from "./scene-support.mjs";
   import * as sample from "../fx/<sampleId>.mjs";
   const h = createHarness();
   const host = createSceneHost();
   // 通用：接口字段/确定性/跳帧/八方向/整数像素/一次性尾段或循环跨两次周期/原版播放器（dom stub 可选）
   // 专项：至少一条能检出该案例特有错误的断言（见任务书逐条要求）
   console.log(h.lines.join("\n"));
   if (h.failures.length) process.exitCode = 1;
   ```

2. 通用断言（每个样板都要）：
   - 接口字段齐全（`id/name/referenceEffectId/duration/frameAt/createReferencePlayer`，`loop` 为布尔）；
   - 同 `(t, seed, facing)` 两次渲染 hash 相同；`0.2→1.7→0.2` 乱序跳帧 hash 与顺序一致；
   - 8 个 `facing` 都能渲染且非空（方向敏感效果需 8 帧 hash 至少 6 个不同）；
   - 无小数像素（`nonIntegerFills(frame).length === 0`）；
   - 一次性：`duration-ε` 非空、`duration` 与 `duration+1` 为空；循环：跨两次周期边界 hash 相同、任何时间非空；
   - `createReferencePlayer`（用 `../test/dom-stub.mjs` + `runtime/player.js`，参考 `test/refplayer.test.mjs`）能出非空帧、
     同 seed 可复现；如该原版依赖 options，可只做 smoke（至少 `ready`/`render` 不抛错）。
3. 专项断言：任务书里每个 case 的"验收断言"必须逐条落地为 `h.check(...)`，并在报告里列出断言名。
4. 性能：`frameAt` 单帧 + 宿主渲染 < ~40ms（Node，320×180）；避免每帧 O(万) 像素以上（可加大 step/预计算）。
5. 浏览器证据由 lead 统一在画廊做（file:// + HTTP 子路径）；样板会话只需保证 Node 测试与 `scene` 渲染全过。

## 11. 文件所有权（避免并行冲突）

| 会话 | 只能写 |
|---|---|
| 样板会话 | `work/oblique/samples/fx/<自己的 sampleId>.mjs`、`work/oblique/samples/test/batch1-<自己 group>.test.mjs` |
| vendor 会话 | `work/oblique/samples/vendor/**` |
| matrix 会话 | `work/oblique/samples/BATCH1-ADAPTATION-MATRIX.md` |
| lead | `work/oblique/scene/**`、`work/oblique/samples/lib/**`、`index.mjs`、`test.mjs`、`test/scene-support.mjs`、`gallery/**`、`docs/**`、README |

**不要**修改上表之外的任何文件；**不要** git commit/push；临时脚本放 `work/tmp/`（gitignored）。
发现缺少某项共用能力时，不要自己改共享文件——在报告里写清"需要的能力 + 具体上游 UID + 建议接口"。

## 12. 报告格式

最终回复必须包含：
1. 完成的 sampleId 列表、文件路径、行数；
2. 每个样板：原版 UID / 保留的关键节拍 / 与原件不同的时间或结构（及原因）/ 特异验收断言名与实测结果；
3. 测试命令与输出摘要（`ok N suites, M checks, 0 failures` 或失败详情）；
4. 建议的 registry 元数据（category、tags（英文小写）、aliases（含中文「斜俯视」））；
5. 未决/需要 lead 处理的事项（如需新增共用能力、需要在 gallery 侧接线的东西）。