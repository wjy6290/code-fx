# DeepSeek Harness 开发任务 · Canvas2D 卡通特效

你负责给 `code-fx` 新增两个可实时播放的 Canvas2D 卡通特效。先完成雷击并交付可验证的检查点，再制作火球投掷。两项使用现有 Canvas2D 渲染器，并提供画廊可调用的适配入口。

## 分支与写入范围

- 先读仓库 `AGENTS.md`、`style/canvas2d/README.md` 和 `docs/09-canvas2d-style-line.md`。在本机现有仓库执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main`。如当前基线落后，先按 `AGENTS.md` 完成同步和冲突处理。发现来源不明的工作区改动时，按仓库规则协调后继续。
- 从最新 `origin/main` 创建分支 `codex/fx-cartoon-effects`，使用该分支专属的独立 Git worktree。进入后再检查状态与基线。写入范围仅为 `style/canvas2d/**`，包括特效、适配器、独立预览、验证脚本以及本目录的运行说明。协作期间以工作分支交付，主线合并与 `gallery/` 两份生成产物由 Codex 统一处理。
- 阅读参考源码可用当前仓库的 `work/pixelfx-sandbox/src/fx/`。若独立 worktree 缺少沙箱，从该 worktree 运行 `node tools/setup.mjs` 建立本地产物。记录实际使用的上游 `patch-gg/pixelfx` 提交 SHA。参考上游的阶段、空间锚点和节奏，使用项目自己的程序化画法。用目录内 README 记录上游出处和这次复刻的范围。

## 制作顺序与效果要求

| 新条目 ID | `referenceEffectId` | 关键阶段和锚点 |
| --- | --- | --- |
| `canvas2d:lightning-strike` | `pixelfx:lightning/lightning-strike` | 地面目标法印预兆 → 顶部引导闪电向目标落下 → 主要闪击和后续复闪 → 地纹或电弧与焦痕衰减。地面法印、落点、扩散中心对齐。 |
| `canvas2d:fireball-throw` | `pixelfx:moves/fireball-throw` | 施法起点蓄力 → 火球带尾迹沿可读弹道飞向另一处目标 → 命中爆发 → 火星、烟或残焰衰减。标明手部发射锚点和目标命中锚点，飞行末端与爆发中心连贯。 |

- 在源码中核对阶段时点。当前参考雷击总时长 3 秒、首击约 0.76 秒并有两次复闪。火球投掷约在 0.08 秒开始蓄力、0.95 秒发射、1.41 秒命中，上游的 `act` 另外处理角色动作和受击。此轮交付纯视觉特效，角色动画由宿主负责。若因去掉 `act` 中的角色收尾而压缩尾段，请记录与参考的时间映射、锚点和依据。两项均为一次性特效。
- 复用 `renderer.js` 的曲线、渐变、轮廓、混合、粒子或已有的确定性工具，延续 `Ember Slash` 模块和预览的使用方式。让主闪和火球主体有清楚的剪影，利用轮廓、分层色带与短暂强调表现卡通风。现有 `Ember Slash` 的入口和行为要能继续使用。
- 雷击先交独立预览、至少三个关键时点和验证结果，报告分支和证据位置以供跨风格对齐。之后继续制作火球投掷。完整交付时两项都应在独立预览中可选、可播放、暂停、重播和定位时间。

## 画廊适配入口

`style/canvas2d/catalog.js` 导出命名数组 `entries`，两条新记录使用以下字段。该模块供画廊构建时导入，浏览器对象与渲染资源在创建实例时初始化。使用相对模块路径。

```js
export const entries = [
  { id, name, category, duration, loop, size, origin, tags, referenceEffectId, create },
];

// Each entry's create function
create({ canvas, seed, palette }) // => { render(timeSeconds), dispose() }
```

- `id` 与 `referenceEffectId` 使用上表的稳定值。`category` 采用 `lightning`、`moves`。`duration` 为秒，`loop` 为 `false`，`size` 为设计画布 `[宽, 高]`，`origin` 为设计画布内像素坐标 `[x, y]`，`tags` 为可搜索的字符串数组。提供合适的默认 seed 和配色。
- `render(t)` 在宿主传入的 `canvas` 上渲染指定时点。相同 seed 与时间在同一环境中应得到一致画面，倒序与任意跳转也一样。每次渲染清理上一帧，超出有效时段为空。支持自定义 `palette` 时使用宿主传入值并验证换色。若固定配色，在使用说明中注明。
- 生命周期由调用方调度。适配器只响应 `render(t)`，`dispose()` 释放该实例持有的资源和监听器，并支持重复调用。画廊会按需创建和释放预览实例。

## 提交前验证与交付

- 给出可重复运行的浏览器验证入口，对两项检查起手或预兆、主闪或命中、收尾关键帧。用固定的 seed、时间点与图像指标或阈值对比检查跳转和重播。同 seed 同时间应一致，改变 seed 应在实际有随机元素的阶段产生差异，支持换色时应产生可见差异。检查时长到达后的透明空帧、窗口缩放、实例反复创建释放以及控制台错误。
- 实际打开预览并检查关键帧和整段节奏。记录测试浏览器、画布尺寸、帧采样口径和耗时，可沿用现有统计工具。以 `960×540` 的 `draw` 帧耗时作基线，注明设备和 `shadowBlur` 状态。若实测出现抖动或明显慢帧，说明在哪个阶段发生、原因和处理方式。
- 记录可执行命令、预览地址、关键帧时间与证据路径。可再生截图、性能日志、渲染产物放在忽略目录 `work/tmp/`。提交前再执行 `git fetch origin` 并检查与 `origin/main` 的偏离。分支尚未发布时可 rebase 到最新主线，已发出中途检查点时可把最新 `origin/main` 合入任务分支以保留远端历史。同步后重跑受影响的验证，并运行 `node tools/apply-patches.mjs --check`，按文件显式 `git add`，按 `type(scope): subject` 提交。推送 `git push -u origin codex/fx-cartoon-effects`，再用 `git fetch origin`、`git status -sb`、`git rev-parse HEAD` 和 `git ls-remote origin refs/heads/codex/fx-cartoon-effects` 确认本地与远端 SHA 一致。严禁强推或合并、推送 `main`。推送失败请报告具体原因。
- 最终回报两项的完成状态、分支名、基线和交付 SHA、远端验证状态、变更文件、执行的验证及结果、性能与关键帧证据、与参考时序的差异。逐项列出还无法验证的内容。
