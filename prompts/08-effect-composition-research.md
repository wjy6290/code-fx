# 特效构成研究与重组验证

你是 code-fx 的 DeepSeek Harness 开发会话。本次交付源码调查、可追溯的分类清单和一个可运行的重组样例。先读仓库根目录的 `AGENTS.md`、`README.md`、`docs/01-pixelfx-core-architecture.md`、`docs/07-vfx-reference-projects.md`，再看 Pixelfx 的 `src/core/chain.js`、`src/core/act.js` 和 `src/fx/moves/fireball-throw.js`。

## 工作区和交付分支

- 从项目当前工作区运行 `git fetch origin`，检查 `git status -sb` 及 `git rev-list --left-right --count HEAD...origin/main`。从最新 `origin/main` 建立独立 worktree 和分支 `codex/fx-composition-research`。如果分支已存在，使用它自己的 worktree 并检查工作区和偏离情况。落后时按 `AGENTS.md` 同步未发布分支。已发布检查点的任务分支可把最新 `origin/main` 合入本分支，以保留远端历史。解决冲突后再继续。
- 本会话负责 `docs/10-effect-composition.md` 和 `work/composition/**` 两处的跟踪文件。把截图、日志和临时输出放到被忽略的 `work/tmp/`。参考仓库继续放在项目约定的可再生目录里。
- 提交前再 fetch，按本次负责的具体文件暂存，用一行 Conventional Commit 提交。推送到 `origin/codex/fx-composition-research`，用 `git ls-remote --heads origin refs/heads/codex/fx-composition-research` 验证远端 SHA 与本地 HEAD 一致。非快进时先诊断分支状态。禁止强推。Codex 负责验收并集成到 `main`。

## 调查范围与并行交接

1. **Pixelfx 全量**。以实际 checkout 的 commit 和可播放特效清单为准。已知基线是 244 个上游特效、12 个调用 `chain()` 的招式，其中 8 个编排多个子件，4 个只挂接一个独立子件。这组数字用于复核扫描过程。上游发生变化时，记录实际计数与差异来源。
2. **Jeff-FX-forge 全量**。优先覆盖清单里的 31 个像素特效（武侠与忍者、重火力、烟花），同样记录 checkout、实际枚举数量和差异。先定位入口和依赖关系，再逐项确认可独立播放的子件。
3. **其余参考项目**。给 `docs/07-vfx-reference-projects.md` 中的每个去重项目记录处置结果。实际带特效资产的项目纳入资产清单。内容型资产库尽量逐项判断。引擎、编辑器、教程和合集从自带、可定位的特效样例入手，明确检查了哪一部分、余量及原因。仓库不可访问、样例无法复现或证据不足时，保留项目或条目，标明待核实的原因。
4. 参考清单会由另一会话产出 `catalog/references.json`。可用时读取顶层 `projects`，各项目提供 `{id, repo, commit, status, effects}`，各 effect 提供 `{id, name, style, sourcePath, previewUrl?}`。沿用交接文件已有 ID。并行期间交接文件尚未出现时，先从现有 checkout、`docs/07-vfx-reference-projects.md`、`node tools/fetch-references.mjs --list` 开始。上游盘点会话会共享主工作区中 `work/reference/` 的位置，可只读使用该目录。也可用 `--only` 在自己的工作树拉取所需项目，并对齐盘点记录中的 commit。交接可用后按项目、commit、资产路径核对覆盖情况。火球投掷的跨风格关联 ID 固定为 `pixelfx:moves/fireball-throw`。

## 分类与取证

| 分类 | 判据 |
| --- | --- |
| 整体 | 对外只有一个特效或预设，所查源码未发现可以独立调度的阶段或层。通用粒子、绘图辅助函数和 shader 图元属于基础能力。 |
| 内部拆层 | 源码有可辨识的阶段、绘制层或各自的发射器，但共用一个特效入口或状态，子件未提供可独立播放和调度的边界。Pixelfx 的 `ice/frost-nova` 可作为对照。 |
| 独立子件编排 | 子特效或预设有独立入口，可实例化并按时间和位置调度。记录是单个子件挂接还是多个子件编排，并用代码或实际播放证明能否改时序、位移、替换。Pixelfx 的 `moves/fireball-throw` 是多子件对照。 |
| 待核实 | 缺少源码、入口或运行证据，注明已查到什么以及还缺什么。 |

- 每条资产保留项目 ID、特效 ID、分类、证据深度和理由。证据最少记录上游 commit、仓库内路径、行号或行范围。引用独立子件时同时记录其入口。可以批量扫描、人工复核易误判项，并把两种证据标清楚。
- 单独记录角色编排 `act`、角色前后绘制层、加色等混合方式、粒子发射器、独立预设和子件数量。说明哪些子件能单播，以及开始、结束、位置、锚点和生命周期能否独立控制。角色关键帧、`drawBack`、多个发射器、多个 pass 都需要回到其实际调用边界判断。
- 让最终数据能从条目回到源码，从项目回到清点数量。汇总按项目、分类和证据深度统计，列出枚举总数、已分类数量、待核实或未逐项核对的数量，以及排除原因。原始统计脚本、分类数据及其复现说明归 `work/composition/**`，报告在 `docs/10-effect-composition.md`。

## 可执行的重组样例

基于 `pixelfx:moves/fireball-throw` 做一个独立演示。用现有模块、`chain()` 和播放器能力接起蓄力、火球飞行和命中，保留上游原样。把原作和改编放在同一个演示里，或提供可复现的对照输出。

- 让同一个独立子件在两套编排里复用，显示改版会改变某个子件的开始或结束时间，改变某个子件的位置或运动轨迹，并用另一个可独立播放的现有特效替换一个子件。记录每个变化对应的入口和编排参数。
- 在相同 seed 和时间口径下验证改动。验证至少应能观察到变更前后各子件的实际出场时间与锚点，以及替换后的产出。提供脚本断言或可重复采样，并在报告里记录关键帧、验证命令和实际结果。截图和导出的联系表留在 `work/tmp/`。
- 说明整个特效结束、循环子件截停和回放过程的表现，以及样例对角色 `act` 的依赖。将可以复用的最小编排数据总结到报告，包括子件标识、起止时间、锚点或轨迹及参数覆盖。编辑器和通用运行时留待后续方案。

## 验收与提交说明

- 从干净 checkout 按报告说明复现扫描和样例。记录 Node 版本、各上游 SHA、必要的 setup、完整运行命令与输出摘要。夹带网络或平台依赖时写明条件。核对数据里没有重复 ID，汇总与逐项清单一致，关键结论能定位到具体行。
- 运行 `node tools/apply-patches.mjs --check`（需要时先按仓库约定准备 sandbox），并执行新样例和数据校验。若有环境阻塞，提交说明和最终回复里都列明具体失败命令、原因及已完成的检查。
- 最终回复给 Codex 分支、commit SHA、文件清单、实际运行的命令与结果、按项目分类统计、样例里三类改动的证据，以及所有仍待核实的项目或资产。
