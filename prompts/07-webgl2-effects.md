# DeepSeek Harness 开发任务 · WebGL2 写实特效

你负责给 `code-fx` 新增两个可实时播放的 WebGL2 写实特效，以及两项共用的最小渲染底座。先完成雷击并交付可验证的检查点，再制作火球投掷。第一批以桌面浏览器为基线。

## 分支与写入范围

- 先读仓库 `AGENTS.md`、`docs/06-effect-asset-expansion.md` 的 WebGL2 路线、`docs/06-appendix-style-lab-experiments.md` 的实验 C。历史 WebGL2 实验是本地 PoC，仓库内有实验记录和图像，可依此了解噪声、软粒子和泛光思路。
- 在本机现有仓库执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main`。如当前基线落后，先按 `AGENTS.md` 完成同步和冲突处理。发现来源不明的工作区改动时，按仓库规则协调后继续。从最新 `origin/main` 创建分支 `codex/fx-realistic-effects`，使用该分支专属的独立 Git worktree。进入后再检查状态与基线。
- 写入范围仅为 `style/webgl2/**`，包括底座、特效、适配器、独立预览、验证脚本和本目录的运行说明。协作期间以工作分支交付，主线合并与 `gallery/` 两份生成产物由 Codex 统一处理。从 `work/pixelfx-sandbox/src/fx/` 读取参考源码，缺少沙箱时从独立 worktree 运行 `node tools/setup.mjs` 建立本地产物。记录实际使用的上游 `patch-gg/pixelfx` 提交 SHA，使用项目自己的着色器和程序化画法，在目录内 README 标记上游出处和复刻范围。

## 制作顺序与效果要求

| 新条目 ID | `referenceEffectId` | 关键阶段和锚点 |
| --- | --- | --- |
| `webgl2:lightning-strike` | `pixelfx:lightning/lightning-strike` | 地面目标预兆 → 顶部引导闪电向目标落下 → 主要闪击和后续复闪 → 电弧、地面裂纹或焦痕衰减。地面锁定中心、落点和后继扩散同位。 |
| `webgl2:fireball-throw` | `pixelfx:moves/fireball-throw` | 施法点聚火 → 火球沿明确弹道飞行 → 目标处爆发 → 烟、碎火或余焰衰减。标明施法手位和目标落点，飞行末端与爆发中心连贯。 |

- 从源码核对阶段时点。当前参考雷击为 3 秒、首击约 0.76 秒并有两次复闪。火球投掷约在 0.08 秒开始蓄力、0.95 秒发射、1.41 秒命中，上游的 `act` 另外处理角色动作和受击。此轮交付纯视觉特效，角色动画由宿主负责。若因去掉 `act` 中的角色收尾而压缩尾段，请记录与参考的时间映射、锚点和依据。两项均为一次性特效。
- 底座只实现这两项共用的能力，例如时间驱动、确定性参数、着色器和资源管理。画面表现重点为闪电通道与分岔、亮芯与泛光、火球与尾迹的层次、烟或余焰的软边衰减。视效果选择程序化噪声、软粒子及降采样泛光。渲染资源由运行时生成。
- 雷击完成时先交独立预览、至少三个关键时点和验证结果，报告分支和证据位置以供跨风格对齐。之后继续制作火球投掷。最终交付一页独立桌面浏览器预览，可选两项、播放、暂停、重播和定位时间，并显示不可用原因与性能读数。

## 画廊适配入口与生命周期

`style/webgl2/catalog.js` 导出命名数组 `entries`，两条新记录使用以下字段。入口可由画廊构建时导入。使用相对模块路径，导入时不访问 DOM 或创建上下文。

```js
export const entries = [
  { id, name, category, duration, loop, size, origin, tags, referenceEffectId, create },
];

// Each entry's create function
create({ canvas, seed, palette }) // => { render(timeSeconds), dispose() }
```

- `id` 与 `referenceEffectId` 使用上表的稳定值。`category` 采用 `lightning`、`moves`。`duration` 为秒，`loop` 为 `false`，`size` 为设计画布 `[宽, 高]`，`origin` 为设计画布内像素坐标 `[x, y]`，`tags` 为可搜索的字符串数组。提供默认 seed 和配色。支持 `palette` 时验证换色，固定配色则在说明中注明。
- `render(t)` 在宿主传入的 `canvas` 上渲染指定时点并清理旧帧。同一机器上，相同 seed 与时间应产生稳定画面，倒序和任意跳转也一样。`t` 超出有效时段时呈现透明空帧。播放循环由宿主调度。
- 上下文仅在宿主主动创建可见预览时获取。接口支持宿主使用单个或受限数量的 WebGL2 预览 canvas，提供实例切换和复用的接入说明，避免整页每张卡片各占一个上下文。`dispose()` 可重复调用，释放实例持有的 program、buffer、texture、framebuffer 等资源和监听器。验证可在同一 canvas 移除旧实例后再创建另一个实例。
- WebGL2 不可用时给出宿主可识别的错误和预览页提示。依赖可选扩展时检查能力，提供可运行的降低配置或说明具体缺失能力。针对上下文丢失停止绘制、清理状态，支持恢复或由宿主重建实例。把接入约定和验证方式写进本目录的使用说明，方便画廊实现局部报错。

## 提交前验证与交付

- 在实际开启 WebGL2 的桌面浏览器验证两项，检查关键阶段、空间落点和整段节奏，提供至少预兆或蓄力、主闪或命中、余波三个时点。用固定 seed 和时间点重复比较同机同浏览器的结果，检查随机参数的影响、任意跳转、重播、透明空帧、伸缩与多次创建释放。模拟 WebGL2 不可用并复核提示。能通过浏览器扩展模拟上下文丢失时，记录验证结果。跨 GPU 图像对比使用明确的差异容限。
- 记录浏览器、系统、GPU/驱动、实测画布尺寸、效果配置、热身与采样数，使用 `960×540` 作桌面基线。分别报告 CPU 提交与 GPU 帧时间，给出同一口径的中位数和高分位。若浏览器和设备支持有效的 GPU timer query，剔除 disjoint 样本。无法获取有效 GPU 时间时标记为不可测并写出原因，CPU 或 rAF 数据单独报告。旧 PoC 的 RTX 5090 数据仅用于背景参考。
- 记录可执行命令、预览地址、关键帧时间与证据路径。可再生截图、性能日志、渲染产物放在忽略目录 `work/tmp/`。提交前再执行 `git fetch origin` 并检查与 `origin/main` 的偏离。分支尚未发布时可 rebase 到最新主线，已发出中途检查点时可把最新 `origin/main` 合入任务分支以保留远端历史。同步后重跑受影响的验证，并运行 `node tools/apply-patches.mjs --check`，按文件显式 `git add`，按 `type(scope): subject` 提交。推送 `git push -u origin codex/fx-realistic-effects`，再用 `git fetch origin`、`git status -sb`、`git rev-parse HEAD` 和 `git ls-remote origin refs/heads/codex/fx-realistic-effects` 确认本地与远端 SHA 一致。严禁强推或合并、推送 `main`。推送失败请报告具体原因。
- 最终回报两项的完成状态、分支名、基线和交付 SHA、远端验证状态、变更文件、执行的验证及结果、性能与关键帧证据、所用降级与边界、与参考时序的差异。逐项列出还无法验证的内容。
