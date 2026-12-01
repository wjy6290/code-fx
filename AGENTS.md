# AGENTS.md —— code-fx 核心协作规则

> 本文件会在每次会话自动加载。**规则优先级高于个人偏好**；与用户当次指令冲突时以用户指令为准，但必须提示风险。
> 项目背景、目录结构、构建与验证命令详见 [README.md](README.md)。

- 本地工作目录：`E:\AIProject\code-fx`（另一台设备上路径不同，仓库相同）
- 远端：`origin` = <https://github.com/wjy6290/code-fx>，主分支 `main`
- 在线画廊：<https://wjy6290.github.io/code-fx/>（push 到 `main` 后 GitHub Pages 自动部署）

## 1. 铁律：先拉后改，改完必推

本仓库由**两台设备**共同开发，GitHub `origin/main` 是唯一同步点。任何改动都必须遵守下面的循环。

### 1.1 动手改任何文件之前：先检查远端

```bash
git fetch origin
git status -sb                                          # 当前分支与偏离情况
git rev-list --left-right --count HEAD...origin/main    # 输出 "ahead  behind"
```

- **behind > 0（远端有新提交）→ 必须先拉取**：`git pull --rebase origin main`，拉完再改。
- 拉取有冲突：解决冲突并 `git rebase --continue` 完成后再开始改动；**禁止在冲突/半途状态下继续写代码**。
- ahead > 0 且 behind > 0（两台设备都提交过）：同样先 rebase 到 `origin/main`，再继续。
- **禁止跳过此检查直接改文件**——另一台设备随时可能已经推送。

### 1.2 改完之后：必须提交并推送，只提交本地不算完成

```bash
git add <本次改动的具体文件>        # 按文件逐个 add，不用 git add -A 盲加
git commit -m "type(scope): subject"
git push origin main
```

- **必须 `git push` 成功**，双端才算同步。
- 推送失败（网络 / 凭据 / 非快进）时：先自行修复；修不了要**明确告知用户失败与原因**，不得把"只提交了本地"当成已完成。
- 被远端拒绝（非快进）：`git pull --rebase origin main` 后重推。
- 推送后复核：`git fetch origin && git status -sb` 应显示 `## main...origin/main`（无 ahead/behind）。
- 提交信息一行 `type(scope): subject`，type ∈ `feat|fix|refactor|perf|test|docs|chore`，subject ≤ 72 字符。
  例：`feat(fx): 新增 impacts/ground-crack 特效`、`docs(gallery): 更新标签说明`。

## 2. 上游更新与画廊产物的提交规则

`tools/setup.mjs` 拉的是上游 `patch-gg/pixelfx` 的 **main 最新版**（不是锁定版本），上游会持续新增特效，因此：

| 情况 | 处理 |
|---|---|
| 改了 `fx/`（新增/修改特效）或改动画廊 | `node tools/setup.mjs` → `node gallery/build.mjs`，**把 `gallery/index.html` + `gallery/manifest.json` 与源码改动一起提交**（同一逻辑提交，或紧邻提交） |
| 上游更新带来新特效（构建日志 `[gallery] N effects` 变大） | 同上：**画廊产物必须一起提交**，保证在线画廊与实际特效一致 |
| 特效数量与内容都没变，构建只改了 `manifest.json` 的 `generated` 时间戳 | `git restore gallery/` 还原，**不提交**无意义的产物 diff |
| 只改文档 / 工具（不碰特效与画廊） | 不需要重建画廊 |
| 改了 `patches/` | 补丁是上游文件的整文件副本（MIT），同步更新 [NOTICE.md](NOTICE.md) 署名；改完跑 `node tools/apply-patches.mjs --check` |

判断上游是否带来新特效：对比构建日志的特效数与已提交 `gallery/manifest.json` 的 `effects.length`。

## 3. 提交前的最小验证（按改动面选择）

```bash
node tools/apply-patches.mjs --check                      # 补丁完好（任何改动都建议跑）
node work/pixelfx-sandbox/tools/check.mjs --strict <id>   # 改动涉及的特效逐个过质量门
node gallery/build.mjs                                    # 涉及 fx/ 或画廊时必须构建成功
node work/verify-core-node.mjs                            # 动了 core/ 或补丁时
```

验证不通过 → 修到通过再提交；确实无法通过时，在提交信息与给用户的回复中写明原因。

## 4. 可再生内容与禁止事项

**不入库**（已在 `.gitignore`）：`references/pixelfx/`、`work/pixelfx-sandbox/`、`node_modules/`、`gallery/.gen/`、截图 / 日志等产物。
若 `git status` 里出现这些路径，说明忽略规则被破坏，先修 `.gitignore`。

明确禁止：

- `git push --force` / 强推 `main`（会覆盖另一台设备的提交）。
- 把上游 checkout、沙箱、依赖、截图等本地产物提交入库。
- 在有未解决冲突、或工作区含来源不明的改动时继续改动或提交。
- 改完不推送就宣告"完成"。

## 5. 会话开始检查清单

1. `git fetch origin` → 落后就 `git pull --rebase origin main`。
2. 确认 `git status` 干净；若有不是自己造成的改动，先问用户再动。
3. 开始改动；改完按第 1.2 节提交并推送。