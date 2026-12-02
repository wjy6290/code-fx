# `gallery/app/players/style.js` —— 卡通/写实风格播放层

浏览器 ESM，无第三方依赖，import 期不访问 DOM。实现 `gallery/sources/CONTRACT.md` §1（统一播放器契约）
与 §3（WebGL2 共享渲染池），供画廊主 app（`gallery/app/main.js`）import：

```js
import { detectWebgl2, createCanvas2dPlayer, createWebglPool, PRIORITY } from "./players/style.js";
```

## 1. `detectWebgl2(): { ok, reason? }`

一次性探测当前环境能否创建 WebGL2 context（临时 canvas，探测完主动 `loseContext` 释放），结果缓存。
失败不抛异常，`reason` 是可直接展示的中文原因（无 DOM / 浏览器未实现 / getContext 返回 null / 被禁用 / 创建后立即丢失）。
画廊在 boot 时调用，`ok === false` 时写实条目显示信息与出处，其他来源不受影响。

## 2. `createCanvas2dPlayer(entry, { canvas, seed, palette }): { render(t), dispose(), ... }`

最小包装 `entry.create({ canvas, seed, palette })`，额外保证：

- 用条目的 `size` 初始化宿主 canvas 的 backing store（画廊主 app 的卡片 canvas 不会预置尺寸；
  Canvas2D 条目按原生像素尺寸渲染，避免被 CSS 拉伸）。

- `capabilities` 归一化后透传（未声明视为 seed/palette 均支持）；`capabilities.seed/palette === false` 时不传对应参数。
- `dispose()` 幂等；重复调用不会重复释放底层实例。
- `create()/render()/dispose()` 的异常都会打上条目 id 后**原样重抛**（不吞错），并记录在 `player.error`；
  `dispose` 之后 `render()` 是安全 no-op（返回 `false`）。
- 便捷字段：`id/name/category/duration/loop/size/origin/capabilities/canvas/disposed`。

## 3. `createWebglPool({ maxContexts = 4, onChange, onStats } = {})`

池内长期存活 **≤ maxContexts 个 offscreen WebGL2 canvas/context**；宿主把 `lease.canvas` 的内容
`drawImage` 到卡片可见 canvas 上。

```js
const pool = createWebglPool({ maxContexts: 4, onChange: (stats, event) => { updateStatus(stats); } });
const lease = pool.acquire({ entry, canvasSize: entry.size, seed: 1, palette, priority: PRIORITY.thumbnail });
if (!lease) { /* 池满/不可用：等下一次 onChange 再试 */ }
else { /* 每帧 lease.render(t); ctx2d.drawImage(lease.canvas, 0, 0, w, h) */ }
pool.release(lease); // 或 lease.dispose()，等价且幂等；必须 dispose 条目实例并归还 context
```

### acquire

`acquire({ entry, canvasSize, seed, palette, priority, onGranted?, onError?, onEvicted?, onLost? })`

- 立刻可用时返回 `lease`；`lease = { canvas, render(t), dispose(), priority, entryId, size, seed, palette, state, lost, evicted, released, error }`。
- 池满且本请求优先级更高时**抢占**优先级数字更大的租约（更小数字 = 更高优先级；0 = 详情/对照，5 = 缩略图）。
  被抢占租约 `state = "evicted"`、`render()` 变 no-op；其 `canvas` 会被换成该租约自己的冻结帧副本，宿主继续
  `drawImage` 不会画到别人的画面上。需要恢复请重试 `acquire`。
- 池满且无法抢占时返回 `null`。**只有传了 `onGranted` 的请求才进池内队列**：空闲槽出现时池把 lease 交给回调。
  不传 `onGranted` 的宿主（画廊主 app）应把 `null` 当「稍后重试」，在 `onChange` 触发后重新 acquire 即可，
  池不会积累无人认领的租约。
- WebGL2 不可用 / 池已 dispose / entry.create 失败时返回 `null`，原因见 `pool.unavailableReason` / `pool.lastError`；
  创建失败只记录错误状态（并 emit `error` 事件），池继续可用。
- 尺寸变化：复用的 context canvas 会先 resize 再重新 `entry.create`。

### release / dispose

- `release(lease)` 释放条目的 program/buffer/vertexArray 等实例资源并归还 context；重复调用是 no-op。
- `pool.dispose()` 释放所有租约/排队请求/上下文（主动 `WEBGL_lose_context`），幂等；之后 `acquire` 返回 `null`。

### stats / 通知

`stats(): { contexts, active, queued, lost, available }`

- `contexts`：当前存活的池内 WebGL2 context 数（≤ maxContexts）。
- `active`：生效租约数；`queued`：带 `onGranted` 的排队请求数；`lost`：累计上下文丢失次数；
  `available`：还能新建的 context 数（不可用时为 0）。
- `onChange(stats, event)`：`event.type ∈ queued/grant/release/preempted/contextlost/error/...`。
  通知**异步批量派发**（微任务），避免宿主在 onChange 里同步重试 acquire 造成重入；`onStats(stats)` 为契约同义回调。
- `webglcontextlost`：`preventDefault()` 后标记该 context/租约失效、清理实例并腾出容量；宿主卡片停在最后一帧
  （canvas 已换成冻结副本），重新 acquire 会重建上下文/实例，池不会无限增长。
- 调试钩子（仅测试/诊断）：`debugContexts()` 返回池内 gl 数组，`debugSlots()` 返回槽位摘要。

## 4. 测试

```bash
node gallery/test/style.test.mjs              # Node 契约校验 + headless Chrome 实测（需本机 Chrome）
node gallery/test/style.test.mjs --no-browser # CI 无 Chrome：只跑 Node 部分
```

证据（JSON/截图/生成的测试页）写到 `work/tmp/style/`。契约夹具位于
`gallery/fixtures/style/canvas2d.catalog.mjs`、`gallery/fixtures/style/webgl2.catalog.mjs`；真实风格会话交付
`style/canvas2d/catalog.js`、`style/webgl2/catalog.js` 后，`gallery/build.mjs` 会自动优先使用真实注册表。