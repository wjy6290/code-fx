# DeepSeek Harness 返工任务 · Canvas2D 宿主画布与验证证据

继续 `code-fx` 的 Canvas2D 卡通特效分支。雷击和火球投掷已通过主验证，本轮修复宿主画布布局被覆盖、报告引用错图和上游说明错误。交付范围限 `style/canvas2d/**`。

## 在现有分支上续做

- 阅读仓库 `AGENTS.md` 和 `prompts/06-canvas2d-effects.md`。进入已经存在的 `codex/fx-cartoon-effects` 独立 worktree，先执行 `git fetch origin`、`git status -sb` 和 `git rev-list --left-right --count HEAD...origin/codex/fx-cartoon-effects`。检查已审核的 `73c9b39` 仍是当前分支历史的一部分。远端有新提交时，在清洁工作区将现有分支同步到其远端跟踪分支，再开始更改。出现来源不明的工作区改动或无法解决的分叉时，说明阻碍并保留现状。
- 在已发布的工作分支上新增提交。主线和 `gallery/` 集成由 Codex 负责。

## 修复宿主 canvas 的尺寸和样式

从 `style/canvas2d/catalog.js` 的 `attach()` 查起。当前适配器通过数值判断 300×150 是默认未配置的 canvas，并在 `create()` 及后续 `render()` 触发 backing store 尺寸同步时将 `canvas.style.width` 和 `.height` 清空。真实 Chrome 已复现，宿主设置 `width: 50%; height: 120px` 后，创建时两项均被删除，下一次宿主缩放后又被删除。

- 画廊适配器把 CSS 布局交给宿主。保留既有内联 `width` 和 `height` 的值及 CSS 优先级，包括 `!important`。创建、渲染、宿主改变 backing store 尺寸、重复 `dispose()` 后均应保持宿主当前设置。用 `style.setProperty()` 写带优先级的测试值，并读回值及 `getPropertyPriority()`。同时覆盖宿主完全由样式表控制尺寸的情况，确保适配器不会为它留下内联尺寸。
- 区分宿主显式给定的 300×150 backing store 和 DOM 新建后尚未设置 `width`、`height` 属性的默认 300×150。显式 300×150 应保持，CSS 像素尺寸独立处理。两个 backing store 尺寸属性均未配置时，沿用按条目设计尺寸初始化的行为。宿主后续调整 backing store 时，继续按实际像素尺寸渲染并保持等比构图。
- 复用现有渲染器及 `entries[].create({ canvas, seed, palette })` 的外部接口。保证现有 Ember Slash 页面和直接使用渲染器的旧用法继续工作。缩放后的雷击及火球分别确认画出有效画面，再次渲染与结束空帧都正常。保持 `dispose()` 幂等，释放实例后调用 `render()` 不应重新绘制。

## 修复两处证据问题

- `style/canvas2d/verify.mjs` 当前把 `preview-page` 和 `ember-slash-regression` 两张截图的 JSON 路径写死为默认 `work/tmp/canvas2d-fx-verify/`。将这两项与其他关键帧统一按本次实际保存路径写入报告。分别运行默认输出和自定义 `--out`，核对报告内文件均能定位并对应本次生成的图。用独立的新输出目录验证，现有默认目录可能残留旧图。
- 修正 `style/canvas2d/README.md` 的上游出处和宿主尺寸说明。上游 `patch-gg/pixelfx` 在已记录版本 `5294518ce7c72e48b6100a744596e0acf57f2826` 中，`lightning/lightning-strike.js` 不导出 `act`，`moves/fireball-throw.js` 才含独立的角色动作层。保留两项参考 ID、阶段与时点，准确说明本实现的纯视觉范围。

## 验证与回报

把新增的画布尺寸、CSS 和生命周期回归加入现有浏览器验证入口。用实际 Chrome 先复现旧行为，再验收两个特效。保留原来 79 项检查及 Ember Slash 4 项回归，新增项目另报数量。运行以下命令，并报告关键帧、画面按尺寸渲染、错误计数、实测耗时与截图实际路径。

```text
node style/canvas2d/verify.mjs
node style/canvas2d/verify.mjs --cdp-port 9476 --out work/tmp/codex-reverify-canvas2d-rework
node tools/apply-patches.mjs --check
git diff --check
```

产物放在仓库忽略的 `work/tmp/`。逐个暂存本轮修改的文件，按 `type(scope): subject` 提交，推送 `git push origin codex/fx-cartoon-effects`。随后执行 `git fetch origin`、`git status -sb`、`git rev-parse HEAD` 和 `git ls-remote --exit-code origin refs/heads/codex/fx-cartoon-effects`，核实本地和远端的新 SHA 一致。禁止强推、合并或推送 `main`。最终提交分支名、修改后的远端 SHA、改动文件、渲染与宿主样式测试结果、默认与自定义报告路径。未通过的项附失败细节。
