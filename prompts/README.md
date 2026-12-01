# prompts · 并行开发会话提示词

这两个提示词是给**另开的两个独立会话**用的，二者并行、互不重叠：

| # | 会话 | 分支 | 写入范围 | 产出 |
|---|---|---|---|---|
| 1 | HTML 运行时 | `feat/html-runtime` | `runtime/**`、`docs/08-html-runtime.md` | 游戏可直接 import 的零依赖播放器 + demo + Node 测试 |
| 2 | Canvas2D 卡通风格线 | `feat/canvas2d-style-line` | `style/canvas2d/**`、`docs/09-canvas2d-style-line.md` | 卡通风小渲染器 + 完整技能特效 + 像素/卡通对比 |

**并行规则**（每个会话都必须遵守）：

- 从最新 `origin/main` 拉分支；只改自己「写入范围」内的文件。
- 不要改 `README.md`、`docs/06-effect-asset-expansion.md`、`gallery/`、`fx/`、`work/pixelfx-sandbox/src/core`（另一个会话/主线在动）。
- 完成后 push 自己的分支；**不要合并 main**。由用户评审后再合。
- 收尾按仓库根目录 [AGENTS.md](../AGENTS.md)：提交前 `git fetch`；提交信息 `type(scope): subject`；push 失败先重试，再试本机代理 `git -c http.proxy=http://127.0.0.1:11047 push ...`。

使用方式：把 `prompts/01-html-runtime.md` 或 `prompts/02-canvas2d-style-line.md` 的**全文**复制给新会话作为任务描述。