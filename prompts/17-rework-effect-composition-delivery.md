# 17 · 发布特效构成研究的最终交付

继续同一个 DeepSeek Harness 会话，在原任务 worktree 内完成 `codex/fx-composition-research`。先读 `AGENTS.md`、`prompts/13-rework-effect-composition.md`、`docs/10-effect-composition.md` 和 `work/composition/README.md`。

## 接续现有草稿

先执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main` 和 `git rev-list --left-right --count HEAD...origin/codex/fx-composition-research`。上次核对时，远端仍在 `7f85bdc`，本地 `5d7fda8` 只是合入主线提示词，26 个研究路径的返工还在工作区。确认这些改动属于本任务后原地接续，保留已有分类、目录统计和演示修复。分支已发布，后续同步保留历史。跟踪文件限于 `docs/10-effect-composition.md`、`work/composition/**`。生成图片、日志、目录原始快照放在忽略的 `work/tmp/`。

## 补全证据和报告

1. **补齐 97 条目录映射。** 打开 `work/composition/data/catalog-mapping.json`、`work/composition/scan/build-catalog-mapping.mjs` 和 `work/composition/scan/apply-catalog-mapping.mjs`。上次实查有 57 条一对一、40 条多对一的映射仅以同项目、同 `sourcePath` 为依据，记录里的 `evidence` 为空。逐项核对固定上游 SHA 下的真实入口、preset、注册键、发射器配置或明确的文件内片段。证据记录上游 SHA、路径、行号或行范围与具体标识。单行 JSON 或节点图同时注明对象键或 JSON 路径。路径只用于找候选。已证实的一对一采用目录 ID，已证实的多对一保留研究粒度并明确目录父项及各子项入口。无法证实的关系标为待核实，分别列出 ID、已查证据和缺什么，从已匹配统计中移除。确属目录之外的研究条目单列。
2. **钉住 03 最终目录。** 与 14 盘点返工会话对接，使用其最新已发布、已确认用于交接的 `codex/fx-reference-intake` 完整 SHA。已复核的起点是 `2e403492cad79701eda908e253c237e26f9fbb94`。确定交接 SHA 后，从对应的 Git 对象导出 `catalog/references.json` 到 `work/tmp/composition/catalog-verified.json`，再显式传给提取、映射脚本。校验导出内容与提交一致。同步数据、生成说明和报告里的目录 SHA，清掉把旧 `69f551c` 写成当前交接点的表述。
3. **对齐清单和统计。** 保留以目录唯一键计数的修复，逐项目验证「有效键数＝已证实匹配唯一键数＋未逐项唯一键数」，重复再分发和研究额外项单列。草稿在旧核对口径下是 1,496 个有效键、590 个匹配键、906 个未逐项，另有 244 个重复和 17 个研究额外项。按最终证据重新计算。用一个普通一对一和一个共享文件多对一说明计数，报告每个余留问题可追溯。修正 `pixelfx:projectiles/muzzle-pistol`，其类别已为内部拆层，生成的 `reason` 仍称整体。同步生成器、分类与理由，更新 `docs/10-effect-composition.md`、`work/composition/README.md`、汇总表和受影响的说明。
4. **保留已验证的重组修复。** 带图和无图模式均重跑 28 项断言，比较两次的清单及 `telemetry.json`。实际查看 `compare-keyframes.png`，确认 0.30s、1.40s、2.00s 上下两排分别共用第 9、42、60 帧，时间标签来自实际帧。报告保留改起止时间、变飞行轨迹、替换命中子件和 `act` 对齐的证据。

## 复验并发布

在固定版本检出已准备好的工作树按顺序运行下列命令。将占位值替换为本次最终目录提交和 Jeff 检出路径。提取目录后更新证据、映射和分片，用 `node work/composition/scan/build-data.mjs` 重建汇总，再执行其余校验并核对报告。

```text
node tools/apply-patches.mjs --check
node work/composition/scan/extract-catalog-handoff.mjs --catalog work/tmp/composition/catalog-verified.json --commit <03 最终完整 SHA>
node work/composition/scan/scan-pixelfx.mjs --check
node work/composition/scan/scan-jeff.mjs --repo "<Jeff 固定检出路径>" --render --out work/tmp/composition/jeff
node work/composition/scan/scan-refs-pixel.mjs --check
node work/composition/scan/scan-refs-other.mjs --strict
node work/composition/scan/build-data.mjs --check
node work/composition/scan/report-tables.mjs
node work/composition/demo/verify.mjs
node work/composition/demo/verify.mjs --no-sheets
git diff --check
```

提交前再次 fetch，逐项暂存任务文件并执行 `git diff --cached --check`。按 `type(scope): subject` 提交。核对 `git diff --check origin/main...HEAD`，包含此前审计指出的扫描笔记末行、报告生成器行尾空格。执行 `git push origin codex/fx-composition-research`，用 `git ls-remote --heads origin refs/heads/codex/fx-composition-research` 核对远端完整 SHA 与本地 HEAD 一致，并确认工作区干净。Codex 负责验收与合入 `main`。禁止强推。

最终交接远端完整 SHA、03 目录完整 SHA、改动文件、97 条映射的处置统计和证据位置、唯一键对账、两种模式的实际输出与对比图路径。若仍有取源或核验受阻，逐项说明具体原因和已完成的检查。
