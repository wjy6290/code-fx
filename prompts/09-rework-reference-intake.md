# 03 返修｜集中参考检出并修复固定版本工具

你是 code-fx 的 DeepSeek Harness 开发会话。阅读 `AGENTS.md`、`prompts/03-reference-intake.md`、`docs/07-vfx-reference-projects.md` 和现有实现。延续已发布的 `codex/fx-reference-intake`。审计基线为 `69f551c5310d4eb83fdc6ca59c1fe11352afb8d1`，已核对目录中的 47 个项目、1,743 个条目、Jeff 31 个 preset、Codex 138 个特效以及 244 个 PixelForge 重复映射。保留现有项目与条目键，修正以下交接和工具问题。

## 分支与范围

- 在该任务的独立 worktree 执行 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/codex/fx-reference-intake` 和 `git rev-list --left-right --count HEAD...origin/main`。本地落后时先快进到已发布的任务分支。远端有新提交时沿其历史推进，如需吸收主线更新，在任务分支合入 `origin/main` 并解决冲突。用 `git merge-base --is-ancestor 69f551c HEAD` 确认基线。遇到来源不明的工作区改动先保留现场并交接。
- 写入范围是 `tools/fetch-references.mjs`、`docs/07-vfx-reference-projects.md`、`catalog/references.json`。如需承载跨机可复跑的验证，允许新增一个 `tools/verify-reference-catalog.mjs`。参考仓库、临时检出、样本图、日志和截图存入已忽略位置。
- 提交前再次 fetch 并复验。逐个暂存本次文件，使用 `type(scope): subject` 提交并快进推送 `git push origin HEAD:codex/fx-reference-intake`。再 fetch，用 `git rev-parse HEAD` 和 `git rev-parse origin/codex/fx-reference-intake` 核对 SHA，并检查工作区干净。禁止强推。`main` 的合入和发布由 Codex 验收后执行。

## 1. 在主仓库建立可共享的参考检出

- 最终交付位置为主仓库 `G:/personal ai project/code-fx/work/reference/`。`G:/personal ai project/code-fx-worktrees/fx-reference-intake/work/reference/` 已有 45 份参考检出，其中包括 Pixelfx 上游和 44 个外部项目。主仓库已有固定版本的 Jeff FX、Pixel VFX Codex 两份可用检出。先逐个核对 `origin`、HEAD、工作区状态、浅克隆状态以及条目引用文件。保留已验证的主仓库检出。通过安全地复制到空目标或按固定版本复现，补齐主仓库里的 45 个外部项目。复制已有检出时确保它能独立使用，保留原副本并核对目标目录。遇到同名但有本地改动或远端不符的目录时保留数据，给出安全复现位置与明确冲突说明。Pixelfx 上游单独按固定 SHA 核对。
- 恢复 `pixel-water-demo`。审计已用 `git -c http.version=HTTP/1.1 clone --depth 1 --filter=blob:none --sparse https://github.com/winkidney/pixel-art-water-vfx-demo.git <空目标>` 复现固定 SHA `d7f625017342c70516c807d7d2530e4ff7aa4b13`。上游若已前移，在该空目标检出中浅拉并切换到指定 SHA。用 `git -C <检出> sparse-checkout set demo docs media`，或用 `--no-cone --stdin` 从目录的八个唯一 `sourcePath` 生成稀疏路径。确认 HEAD 是指定 SHA，11 条特效实际引用的文件都存在。保留其已核实的官方链接展示方式。
- 将 `catalog/references.json` 和 `docs/07-vfx-reference-projects.md` 的检出位置、`pixel-water-demo` 可用状态、浅克隆和稀疏检出统计更新为本轮实测。以实际的共享目录汇报外部仓库 `45/45`、Pixelfx 上游单列、稀疏路径与任何文件缺失。其余使用模式和现有可追溯 ID 按固定源版本保留。

## 2. 固定版本切换保留用户改动

在 `tools/fetch-references.mjs` 修复 `--pinned`。审计在临时 Jeff FX 检出为同一文件写入暂存和未暂存内容，切换前 `git status --short` 为 `AM`，返回成功后变成 `A `，未暂存内容进入了暂存区。现有 `stash apply` 是触发路径。

- 固定版本一致时保持检出原样。切换不同 SHA 时维持用户改动的暂存与未暂存边界、各自字节和未跟踪文件。目标会覆盖内容或无法保证恢复时，安全退出并提供在另一空目录复现的命令。失败状态应清楚指出检出所在 commit、用户改动是否已恢复、是否存在本次创建的恢复记录。若使用 stash，明确追踪本次记录并保护已有记录，确认暂存区和工作区都恢复后才清理本次记录。
- 在临时检出自动复现 `AM`，并同时覆盖独立的未暂存修改和未跟踪文件。用 `git status --porcelain=v1`、`git diff --cached`、`git diff` 和文件内容核对切换前后，验证安全切换得到目标 SHA。另测会冲突的目标，核对失败后原来的 HEAD 与文件内容。验证现有 `--list`、`--only`、`--category`、`--out` 行为，并分别在带空格或中文的 Windows 绝对路径和相对路径做一次干净的固定版本检出。

## 3. 对齐许可、重复条目和验证入口

- Pixel VFX Codex 的目录正文已核实 `7636ee640563ecdb018e3afb6e8a92f260e4f4bc` 上的 `LICENSE` 为 MIT，同时载有 00GameDevs 与 Amir Mushich（pixel-plays）署名。同步 `--list` 和文档中的许可及用途，保留 `NOASSERTION` 作为 API 原始值的核查记录。OGL 的固定版本 `385ce65c352c70734a36dc98c787fdd1d30ddb3b` 在 `README.md` 的 Unlicense 段和 `package.json` 声明 Unlicense。让目录、文档和工具展示一致。
- 244 条 PixelForge 重复记录的原始来源是 PixelForge 固定版本的 `src/lib/pixelforge/vfx-catalog.ts`，规范条目来自固定版本 Pixelfx。用含义明确的两个字段分别保留原始来源 URL 与规范条目 URL，并同步目录契约。原始链接要与本项目的 `repo`、`commit`、`sourcePath` 一致。保留 `canonicalEffectId` 和现有连接键，核对全部 244 对指向及是否影响画廊消费。
- 清理把 `work/tmp/probe-*.mjs` 和 `work/tmp/validate-catalog.mjs` 作为验证入口的文档引用。这些忽略脚本在新设备不存在。在受控源文件或文档中提供可复制运行的目录校验与样本验证，支持指定共享参考根路径。包含 Jeff 的无舞台入口和至少四个三帧样本、Codex 注册表和四个三帧样本，以及与目录记录对照的输出。证据只写入忽略目录或输出到控制台。

## 验收证据

1. 提供新检出可复制运行的命令。至少运行 `node tools/fetch-references.mjs --list`、`node tools/fetch-references.mjs --only pixelfx jeff-fx-forge pixel-vfx-codex --pinned --out <临时目录>`、完整目录校验和 `node tools/apply-patches.mjs --check`。缺少 Pixelfx 沙箱时先用 `node tools/setup.mjs` 准备。
2. 从主仓库的共享目录独立核对 45 个外部项目的 Git 远端、实际 HEAD 和关联路径，确认 `pixel-water-demo` 可用。目录仍为 47 个项目与 1,743 个唯一条目，核对 244 个规范映射与 `pixelfx:lightning/lightning-strike`、`pixelfx:moves/fireball-throw` 两个连接键。附缺项列表及样本帧核验结果。
3. 给出 `--pinned` 混合改动与冲突用例的复验结果、最终远端分支和完整 SHA、改动文件、共享检出绝对路径、两处许可证据与可跨机执行的重跑命令。标明仍失败的项目或检查。
