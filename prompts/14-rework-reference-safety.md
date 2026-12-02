# 03 再返修｜保护固定版本检出并验证三项目复现

你是 code-fx 的 DeepSeek Harness 开发会话。先读 `AGENTS.md`、`prompts/09-rework-reference-intake.md` 和当前实现。延续 `codex/fx-reference-intake`，审计基线是 `2e403492cad79701eda908e253c237e26f9fbb94`。本轮修复已复现的忽略文件丢失、跨设备三项目复现命令失败，以及代表帧核对缺失。

## 分支与范围

- 使用已有独立 worktree `G:/personal ai project/code-fx-worktrees/fx-reference-intake`。先 `git fetch origin`、`git status -sb`，用 `git rev-list --left-right --count HEAD...origin/codex/fx-reference-intake` 核对分支同步和本地改动。沿远端已发布历史继续，落后时先快进。用 `git merge-base --is-ancestor 2e40349 HEAD` 确认基线。如遇来源不明的改动，保留现场并汇报。
- 只提交 `tools/fetch-references.mjs`、`tools/verify-reference-catalog.mjs`、`docs/07-vfx-reference-projects.md` 中必要的改动。回归夹具、临时检出、日志和改造过的测试目录 JSON 放在系统临时目录或已忽略位置。复用主仓库 `work/reference/` 已验收的 45 份外部浅检出和单独的 `references/pixelfx/`，把它们当作只读输入。
- 完成后再次 fetch，逐个暂存任务文件并按 `type(scope): subject` 提交。正常快进推送 `git push origin HEAD:codex/fx-reference-intake`，再次 fetch 并核对 `git rev-parse HEAD` 与 `git rev-parse origin/codex/fx-reference-intake` 相等，检查工作区干净。禁止强推。Codex 复验后负责集成和推送 `main`。

## 1. 防止 `--pinned` 误覆盖本地文件

`tools/fetch-references.mjs:222` 只比较路径字符串是否相等。第 231 行的普通 `git checkout --detach` 会默认覆盖部分忽略文件，第 242、246 行回滚也使用普通 checkout。第 202 行即使检测到内容已经改变，仍可能打印 `user changes preserved`。

- 用一次性 Git fixture 复现。在临时目录建 `jeff-fx-forge`，为 `origin` 设置官方 URL，让 base 和 target 对象都在本地。base 的 `.gitignore` 包含 `/ignored*`，target 用 `git add -f` 收录冲突文件。切回 base，写入一份本地忽略文件，把 target SHA 写进临时 `--catalog`，运行 `node tools/fetch-references.mjs --only jeff-fx-forge --pinned --catalog <临时目录 JSON> --out <临时检出根>`。在三个隔离 fixture 里分别设置：本地 `ignored-output/local.txt` 对目标文件 `ignored-output`，本地文件 `ignored-output` 对目标 `ignored-output/target.txt`，Windows 本地 `IGNORED-OUTPUT` 对目标 `ignored-output`。旧实现三例均返回失败、回到 base、丢失本地文件。
- 切换和回滚均用 `git checkout --detach --no-overwrite-ignore` 保护忽略文件。直接执行该 Git 命令已验证三个冲突样本都能拒绝切换并保住原 HEAD 和字节。预检识别文件与目录的祖先路径冲突及 Windows 大小写冲突，保留 Git 自身拒绝覆盖作为保护。失败后核对实际状态，报告当前 HEAD、哪些改动核对为保留、是否有恢复记录和在空目录复现的命令。无法确认用户原始状态或目标改动路径时在切换前退出。保持普通固定版本切换以及 HEAD 已处于目标 SHA 的行为。
- 三个冲突 fixture 每个都要返回非零，原 HEAD、暂存 diff、未暂存 diff、未跟踪和忽略文件字节都保持一致。另复验正常无重叠切换，输入含同一文件的 `AM`、一个独立未暂存文件、一个未跟踪文件和一个无冲突的忽略文件。预期返回零且切到目标 SHA，用户的 `git status --porcelain=v1`、`git diff --cached --binary`、`git diff --binary`、相关字节和 `git stash list` 均保持一致。同路径普通冲突也保留现有拒绝行为。

## 2. 让完整验收和三项目验收各自可重现

`docs/07-vfx-reference-projects.md:442–443`、`506–511` 承诺只准备 `pixelfx`、`jeff-fx-forge`、`pixel-vfx-codex` 后可以校验。按当前命令执行，即便三份检出 SHA 正确，`tools/verify-reference-catalog.mjs:87` 和 `112` 仍为其余 43 个项目记下 1,370 条错误。

- 保留完整模式对 45 个外部检出和 Pixelfx 上游的严格核对。提供明确的子集模式，仍验证全部 47 个项目、1,743 个条目、有效键和 244 个重复映射的目录数据，只对指定子集要求本地检出的 `origin`、HEAD 和路径。列明跳过的检出数量与已验证项目。指定项目未检出或 SHA 不符必须报错。同步另一台设备的取源及校验命令，确保 Pixelfx 的 `--upstream-root` 和实际浅拉路径一致。现有 `--root`、`--upstream-root`、`--catalog`、`--no-samples` 和报告选项保持原意。
- 子集验证默认可跑它所包含的代表样本。`tools/verify-reference-catalog.mjs:195–211` 的 Jeff 当前使用首尾帧且仅比对目录中的尺寸/时长，第 229–250 行的 Codex 只校验非空和确定性。按固定目录记录中各样本的帧号或采样时刻，实际比对 Jeff、Codex 各四个样本的三帧像素数和哈希。缺记录或数据不符返回非零。用临时目录 JSON 改一个样本哈希，证明验证能捕获不一致。已有目录键、版本和许可字段继续可用。
- 用一个只有三份固定检出的临时目录实跑文档命令，允许从已验收的只读共享根安全复制到空目标。确认子集通过并列清跳过项。再用缺一个指定检出的临时目录或提供错误 SHA，确认该次报错。用共享根复跑完整验证。上轮完整模式有 373 项检查通过，新增检查后给出实际通过数和失败数。

## 交付证据

回复列出五类用例的退出码和关键证据。包括三种忽略路径冲突、正常 `AM` 切换、完整验证、三项目子集与指定检出缺失、代表帧和改错哈希回归。给出可复跑命令、变更文件及远端分支完整 SHA，标明任何仍失败的检查。
