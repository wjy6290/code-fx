# 画廊多来源接入契约（内部开发用，随画廊源码提交）

本文件是并行开发会话之间的接口约定。画廊主构建 `gallery/build.mjs`、前端 `gallery/app/**` 由画廊会话负责；
本目录下的来源适配器、`gallery/previews/**`、`gallery/fixtures/**` 的子目录各自独立。

## 0. 工作区

- 本任务 worktree：分支 `codex/fx-gallery` 的独立检出（路径随设备不同）；示例命令都在仓库根目录执行。
- 共享参考检出（只读，`--reference-dir` 或默认 `work/reference/`，不入库）：
  - `jeff-fx-forge` @ `692db658bed853ffb4258f47852253ffcd51c8a9`
  - `pixel-vfx-codex` @ `7636ee640563ecdb018e3afb6e8a92f260e4f4bc`
- Node 25 / npm 11；`gallery/node_modules/esbuild` 由 `cd gallery && npm install` 安装。
- 浏览器验证使用本机 Chrome/Chromium（`CHROME_PATH` 可覆盖）；headless CDP 已验证可用。
- 不要写入 worktree 之外的会话目录；临时截图/日志放 `work/tmp/`（已忽略）。
- 不要提交 git；根会话统一提交。不要改 `gallery/build.mjs`、`gallery/app/**`（`players/style.js` 除外）、
  `gallery/template.html`、`gallery/README.md`、根 `NOTICE.md`、`work/gallery-test.mjs`。

## 1. 统一播放器契约（浏览器侧，所有实时来源共用）

每个可实时播放的条目对象都必须满足：

```js
{
  id,            // 稳定显示 ID，外部来源带命名空间，如 "jeff-fx-forge:flying_dragon"
  name,          // 中文名优先
  category,      // 画廊分类键（见 §4）
  duration,      // 秒，单次播放总时长
  loop,          // boolean
  size: [w, h],  // 原生像素画布尺寸（整数）
  origin: [x, y],// 设计画布内像素坐标
  tags: [string],
  referenceEffectId, // 可选，连接键 "pixelfx:分类/名称"，用于同技能多风格关联
  create({ canvas, seed, palette }) // => { render(tSeconds), dispose() }
}
```

- `create` 返回的 `render(t)` 在宿主传入的 `canvas` 上绘制 `t` 秒时刻的一帧；`t` 单调递增、可跳转、可回退，
  相同 seed + t 画面稳定；`t >= duration` 时一次性条目不做绘制（保留上一帧由宿主决定）。每次绘制自行清帧。
- 调用方在可见区域出现时才 `create`，离开视口/关闭详情时 `dispose()`；`dispose()` 必须可重复调用。
- `palette` 为 8 阶色板数组（dark → bright，`#rrggbb`），仅在条目声明支持换色时传入；`seed` 为整数。
- 条目可在 `capabilities = { seed: bool, palette: bool }` 里声明能力；未声明时视为均支持。
- Canvas2D 条目直接画到 `canvas`；WebGL2 条目由画廊的共享渲染池提供 `canvas`（见 §3），写实条目的
  `create` 只应使用传入的 canvas，不得自行 `document.createElement("canvas")` 获取 WebGL2 上下文。

## 2. 构建期来源适配器契约（Node，被 `gallery/build.mjs` 导入）

每个来源模块位于 `gallery/sources/<project-id>.mjs`，导出：

```js
export const PROJECT_ID = "jeff-fx-forge";           // 与 catalog 项目 id 一致
export const REPO = "https://github.com/...";
export const PINNED_COMMIT = "<40 位 SHA>";          // 目录/锁定的完整 SHA
export const LICENSE = { id: "MIT", holder: "..." };

// checkoutDir 缺省为 <root>/work/reference/<PROJECT_ID>；必须核对实际 HEAD == expectCommit/PINNED_COMMIT，
// 不符或缺失时 throw 一个 Error，message 里包含可复制的准备/修复命令。
export async function prepare({ root, checkoutDir, expectCommit }) {
  return {
    commit,          // 实际核对到的 SHA
    entries: [ /* 构建期元数据；id/sourceId 与浏览器 entries 一致 */ ],
    runtimeModule,   // 可选：生成的浏览器 ESM 入口的绝对路径，导出 { entries }（满足 §1）；纯离线来源可为 null
    notices: [{ title, text }], // 需要进 HTML 许可区的完整版权/许可正文（可分段）
    warnings: [],    // 不影响构建的提示
    stats: {},       // 便于 manifest：如 { total, live, offline }
  };
}
```

构建期元数据建议字段：`sourceId`（项目内原始 ID，连接键后半段）、`id`（显示 ID，外部为
`<project>:<sourceId>`）、`name`、`nameEn`、`desc`、`category`、`tags`、`style`（pixel/cartoon/realistic/other/unknown）、
`size`、`origin`、`duration`、`loop`、`fps`、`sourcePath`（固定版本源码路径）、`license`、`capabilities`、
`referenceEffectId`、`offline`（纯离线条目：`{ atlasPath, width, height, frames, fps, duration, loop }`，见 §2.1，
atlas 为所有帧横向拼接的 RGBA PNG）。

生成的浏览器入口必须能被 esbuild 打包（相对/绝对路径 import 均可），且**不得在导入期访问 DOM**。

### 2.1 离线预览资产

离线预渲染帧放在 `gallery/previews/<project-id>/<sourceId>.png`，同一 PNG 内**横向**排列 `frames` 帧、
每帧 `width × height`；旁边用构建期元数据描述帧数/fps/时长/循环。只打包许可明确允许再分发的预渲染帧，
并在 `notices` 中给出处和署名。

## 3. WebGL2 共享渲染池契约（`gallery/app/players/style.js`）

```js
export function detectWebgl2(): { ok: boolean, reason?: string }

export function createWebglPool({ maxContexts = 4, onStats } = {}) => {
  acquire({ entry, canvasSize: [w, h], seed, palette, priority }): lease | null,
  release(lease),
  stats(): { contexts, active, queued, lost },
  dispose(),
};
// lease = { canvas, render(t), dispose(), priority }
```

- 池内最多 `maxContexts` 个长期存活的 WebGL2 context（offscreen canvas，不需要挂 DOM）；
  `acquire` 复用/扩容 context，超出上限时按优先级排队或抢占低优先级租约。
- 宿主把 `lease.canvas` 绘制结果 `drawImage` 到可见卡片 canvas。卡片/详情离开可见区域时必须 `release`。
- 上下文丢失（`webglcontextlost`）：标记、清理、按能力重建或返回错误状态，宿主据此显示降级提示。
- WebGL2 不可用：`detectWebgl2().ok === false`，宿主展示写实条目的信息与可执行操作（外链/说明），
  其他来源播放不受影响。
- 同文件还要导出 Canvas2D 播放器工厂：

```js
export function createCanvas2dPlayer(entry, { canvas, seed, palette }): { render(t), dispose() }
```

（内部就是 `entry.create(...)` 的最小包装，但必须处理 `dispose()` 幂等与异常上报。）

## 4. 画廊分类映射（外部来源）

画廊分类键（`category`）沿用 pixelfx 的 21 类；外部来源映射：

| 来源分类 | 画廊分类 |
| --- | --- |
| Jeff FX `wuxia` | `moves`（另以标签 `jeff:wuxia` 保留） |
| Jeff FX `heavy` | `explosions`（标签 `jeff:heavy`） |
| Jeff FX `fireworks` | `fireworks`（新增分类，中文「烟花」） |
| Codex `projectile` | `projectiles`；`beam` → `lightning`？不：新增 `codex:beam` 标签，分类 `scifi` 仅用于明显科幻 |
| Codex 其余 | 见 `gallery/sources/pixel-vfx-codex.mjs` 内的显式映射表 |

规则：**分类根据明确字段/映射表生成**，映射表写在适配器源码里；不要按名称猜测。

## 5. 验证要求（各自子任务内完成并汇报）

- Node 侧：条目数量、必填字段、ID 唯一、固定 SHA 核对、帧内容非空、前/中/后帧差异、seed/换色差异、
  `duration/loop/size/origin` 与实际输出一致；测试失败非 0 退出。
- 浏览器侧：能离线（`file://`）经 esbuild 打包运行；真实像素帧差、暂停/重播、结束空帧、无 JS 异常。
- 证据放 `work/tmp/<name>/`（截图、json、日志），在最终回复中给出路径与可重跑命令。