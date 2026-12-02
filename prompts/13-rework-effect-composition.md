# 13 · 特效构成研究与重组验证返工

继续 code-fx 的特效构成研究会话。上次验收基线是 `codex/fx-composition-research@7f85bdc`。先读 `AGENTS.md`、`prompts/08-effect-composition-research.md`、`docs/10-effect-composition.md` 和 `work/composition/README.md`。修正源码分类、目录对齐统计和火球重组样例的验证证据。

## 分支与范围

- 在原任务的独立 worktree 执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main` 和 `git rev-list --left-right --count HEAD...origin/codex/fx-composition-research`。确认发布分支及 `7f85bdc` 的历史已纳入本地。远端任务分支领先时先安全同步。需要吸收新 `origin/main` 时，在任务分支合入并解决冲突，保留已发布历史。
- 跟踪文件仍限于 `docs/10-effect-composition.md`、`work/composition/**`。优先检查 `scan/scan-pixelfx.mjs`、`scan/overrides-pixelfx.json`、`scan/scan-refs-other.mjs`、`scan/build-data.mjs`、`demo/verify.mjs` 和 `data/` 的相应输入及生成结果。临时目录快照、PNG、日志放入已忽略的 `work/tmp/`。上游检出和主项目运行时只读。

## 修正全量分类

1. `scan-pixelfx.mjs` 的默认规则以 `drawBack` 和粒子实例数判断，漏掉同一绘制入口里的阶段。固定 Pixelfx `5294518ce7c72e48b6100a744596e0acf57f2826`，从源码复核 `scifi/scanner`（锁定、扫描、轮廓冷却、读数）、`transitions/crt-off`（收缩、亮线、亮点余辉、恢复）、`projectiles/muzzle-smg`（烟、闪焰、火星、弹壳各有时间窗）。为这三个确定的内部拆层条目记录实际源码行号。复核基线中 54 个由同一规则判成 `overall` 的条目，以及规则影响到的其他条目，记录分类转移和理由。
2. 外部代表样例此前 84 条都标为 `overall`。至少复核全部 84 条的原有分类依据，已找到内部阶段、分层或独立发射器的条目进入相应分类。固定上游版本的 `shader-particle-engine:explosion` 是回归项。其 `examples/explosion.html` 中约 61–179 行定义多个独立发射器并加入不同组，即使共用渲染循环也属于内部拆层。以源码确认实际参与渲染的发射器，分别记录声明和挂载。
3. 继续区分 `overall`、`layered`、`choreographed`、`unverified`。保留独立入口、调度证据及角色 `act`、绘制前后层、发射器的独立字段。单一入口只是判断的一项证据，分支逻辑也需要证实属于独立阶段或层。线索不足的条目保留为 `unverified`，说明已核查范围和缺少的证据。继续保留 Pixelfx 244 项和已证实的 12 个 `chain()` 招式（多子件 8、单子件 4）、Jeff 31 项的独立复核。

## 对齐 03 的最终目录

1. 可先修分类和演示，同时与 03 上游盘点会话核对目录契约。最终从 03 最新已发布且对方确认的完整 SHA 提取 `catalog/references.json`。记录分支、完整 SHA、文件路径、快照文件和读到的项目及特效总数。用明确的输入路径和提交重建 `data/catalog-handoff.json`，避免按当前目录搜索到旧的忽略文件或把活动工作树文件误标成固定提交。各项目源码证据仍锁定各自上游 SHA。各校验脚本使用同一份明确传入或已跟踪的快照，防止使用早期临时目录影响复现。
2. 原报告有 104 条 ID 未命中。全表复验找到 102 条同项目、同 `sourcePath`、异 ID 的候选，其中 98 条路径唯一，4 条路径命中多个目录条目。以新目录重新报数。逐条核对项目、上游 commit、路径及该文件中的具体入口、预设或片段，已证实同一资产的条目沿用目录 ID，例如 Pixel Composer 的 `disappear-dissolve`。同一文件打包多份预设时，确证多对一或一对多关系后保留有证据的映射和粒度说明。确属额外发现的研究条目保留本地 ID，并说明目录未覆盖的依据。没有证据的关系保持待核实，禁止仅按路径批量替换。
3. `scan/build-data.mjs` 的 `unitemized` 按已验证的目录唯一 ID 集合计算。从各项目目录的有效唯一键集合扣除已核对入表的唯一键，并明确重复再分发的扣减口径。未分类、未匹配、研究额外条目与目录未逐项须能分别追溯。举出一个普通匹配和一个共享文件案例，证明同一目录键不会重复扣减，研究独有资产不会减少目录缺口。对每个余留问题记录具体项目、ID 和原因，对源码路径未解析也逐项列明处理结果。
4. 更新片段数据、汇总、分类证据、数据契约及报告中受影响的表。报告输出注明目录 SHA，给出按项目的目录总数、已匹配唯一条目、独立调查数量、未逐项、待核实和排除原因。重跑报告生成器核对文档与机器可读汇总。保留跨风格关联 `pixelfx:moves/fireball-throw`。

## 修正火球重组证据

- `demo/verify.mjs` 的 `compare-keyframes.png` 曾从两组不同时间的稀疏列表找帧，找不到时用 `round(t*15)` 取列表下标，导致标为 0.30s 的帧显示已经飞行或冲击。用同一时间网格和步长分别重放原作、改版，按真实帧号配对，标签来自实际采样时间。用断言验证两排每一列真实帧号及时间相等，并人工查看重新生成的对比图，至少记录 0.30s、1.40s、2.00s 三列的实际帧和观察。
- 原有 26 项断言必须在带图模式和 `--no-sheets` 都执行，把四个子件单播断言移出图片生成分支。全部检查结束后写 `telemetry.json`，确保模式间断言清单和数量一致。若增加采样回归断言，记录新增项，确保标准输出、遥测和文档总数都一致。结束时长检查按帧步长的真实容差显示，修正类似 `6.833 <= 6.81` 的错误提示。
- 保留原作与观察副本的逐帧等价、同 seed 回放、改版起止时间、飞行轨迹、命中子件替换、角色 `act` 时间对齐及循环子件截停检查。用记录的时间、位置和替换子件入口说明三项改动；原作从固定上游引用。

## 验收与交付

先用已提交的固定版本说明准备 Pixelfx、Jeff 和其他必要检出。以下命令中的提交 SHA、目录快照和 Jeff 路径替换为本次核对的值。03 的原始目录快照由固定提交导出到 `work/tmp/` 后，再传给提取脚本。

```text
node tools/apply-patches.mjs --check
node work/composition/scan/extract-catalog-handoff.mjs --catalog work/tmp/composition/catalog-verified.json --commit <03 完整 SHA>
node work/composition/scan/scan-pixelfx.mjs
node work/composition/scan/scan-pixelfx.mjs --check
node work/composition/scan/scan-jeff.mjs --repo "<Jeff 固定检出路径>" --render --out work/tmp/composition/jeff
node work/composition/scan/scan-refs-pixel.mjs --check
node work/composition/scan/scan-refs-other.mjs --strict
node work/composition/scan/build-data.mjs
node work/composition/scan/build-data.mjs --check
node work/composition/scan/report-tables.mjs
node work/composition/demo/verify.mjs
node work/composition/demo/verify.mjs --no-sheets
git diff --check
```

- 验收输出应能证明四个点名分类正确、目录关系逐项可追、汇总可按唯一 ID 复算、两种演示模式均覆盖全部断言。保留对齐前后数量、Node 版本、上游版本、运行命令及实际输出，给出可重做的对比图和遥测路径。若有取源或运行受阻，列清具体命令、原因和尚缺的证据。
- 处理审计发现的 `work/composition/scan/notes-refs-engines-scan.md` 末尾空行与 `work/composition/scan/report-tables.mjs` 行尾空格。提交前再 fetch，按本次文件逐项暂存，执行 `git diff --cached --check`，用一行 Conventional Commit 提交。提交后确认 `git diff --check origin/main...HEAD` 通过。按快进方式 `git push origin codex/fx-composition-research`，用 `git ls-remote --heads origin refs/heads/codex/fx-composition-research` 比对本地完整 SHA，确认工作区干净。Codex 负责验收和合入 `main`。禁止强推。
- 最终回报远端分支、完整 SHA、改动文件、03 目录完整 SHA、四个样本的分类和源码行号、目录对齐与余量的数量及样例、两种验证模式的断言总数、重组图和遥测证据、未决项。
