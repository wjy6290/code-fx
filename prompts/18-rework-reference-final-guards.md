# 18 · 03 上游取源最终返修

继续原 DeepSeek Harness 会话和已发布的 `codex/fx-reference-intake` 分支。Codex 已复验提交 `2be36c24c0ee9580c648b1fa60bbf43b9dcebfac`。三种忽略文件路径冲突、正常混合改动切换、完整目录 401 项和三项目子集 114 项均已通过。本轮只处理下面两项，复用已验收的共享检出。

## 1. 读不到本地文件时阻止 `--pinned` 切换

`tools/fetch-references.mjs:300–313` 的 `snapshotLocalState()` 在读取失败后填入 `"unreadable"`，仍返回 `ok: true`。同一文件前后都无法读取时，快照比较会错误地把它视作已验证。Windows 已复现 `EBUSY` 后脚本退出 `0`、HEAD 切到目标，而且打印 `changes preserved`。

- 无法验证任一已枚举的本地状态时，快照应返回失败，带上相对路径和实际错误码。`--pinned` 应在执行任何工作树切换前退出非零。保留现有切换及回滚中的 `--no-overwrite-ignore` 防护。报告实际已核对的原 HEAD 和读取障碍，只有字节与 Git 状态已核对时才报告验证成功。
- 依据 Git 状态区分预期的已暂存或未暂存删除与 I/O 失败。`EBUSY`、`EACCES`、`EPERM` 或已枚举为存在的文件意外消失时都停止。本地链接若存在但目标不可读，需能验证链接自身，否则同样停止。
- 用一次性 Git 检出复现。base 的 `.gitignore` 忽略 `ignored-locked.bin`，target 只变更无关的跟踪文件。回到 base 后写入该忽略文件，通过 PowerShell `[System.IO.File]::Open($path, 'Open', 'ReadWrite', 'None')` 持有独占锁。用单独 Node 进程确认 `readFileSync` 返回 `EBUSY`，锁保持期间运行 `node tools/fetch-references.mjs --pinned --catalog <临时目录JSON> --only jeff-fx-forge --out <临时检出根>`。验收要求退出 `1`、HEAD 仍在 base、明确指出文件及 `EBUSY`。解锁后对比字节哈希、`git status --porcelain=v1`、暂存和未暂存 diff、stash。另用正常无冲突切换验证已暂存及未暂存删除可保留。

## 2. 子集模式要校验整个目录的来源 URL

`tools/verify-reference-catalog.mjs:142–146` 将 `sourceUrl` 的固定版本校验放在 `needs && checkoutUsable` 分支。只准备 Pixelfx、Jeff 和 Codex 的三个固定检出时，把未选中的 `pixel-composer.effects[0].sourceUrl` 改成 `https://example.test/invalid`，当前子集命令仍返回 `0`。

- 将静态 `sourceUrl` 校验移到本地检出的条件之外。根据各项目的官方 `repo`、固定 `commit` 和条目的 `sourcePath` 核对原始链接，保留规范来源 `canonicalUrl` 的独立语义。`origin`、HEAD 与 `sourcePath` 的本地存在检查继续只针对选中的检出。
- 将修改写入临时目录 JSON，执行 `node tools/verify-reference-catalog.mjs --root <三项目检出根> --upstream-root <Pixelfx检出> --only pixelfx jeff-fx-forge pixel-vfx-codex --no-samples --catalog <变异JSON>`。验收要求退出 `1`，错误定位到具体 Pixel Composer 条目及来源 URL，跳过该项目的本地检出检查。原始目录 JSON 下三项目子集和完整校验都应通过。

## 复验与交付

- 复跑前轮三种忽略路径冲突、`AM` 混合改动、代表帧改错哈希、正常三项目子集和全量目录验证。用临时夹具存放测试数据，保护共享参考检出。给出可复制的回归命令、实测退出码和证据路径。
- 阅读 `AGENTS.md`，先执行 `git fetch origin`、`git status -sb` 并核对 `2be36c2` 仍在当前任务分支历史。保留已发布的提交历史。修改限于两处工具逻辑和必要的验证或文档。执行 `git diff --check`，按文件暂存，以 `type(scope): subject` 提交并快进推送到 `origin/codex/fx-reference-intake`，核对远端与本地的完整 SHA。
- 回报远端完整 SHA、变更文件、锁定文件和伪造来源 URL 的正反用例、既有回归的实测结果。Codex 复验后统一集成 `main`。
