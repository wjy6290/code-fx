# 05 · 像素原创特效

你是 code-fx 的 DeepSeek Harness 开发会话。用项目现有 PixelFX 契约制作 **4 个原创像素特效**。首轮需要扩充的是形式，评审会看阶段、轨迹、空间关系和反馈节奏。

## 开工与范围

- 阅读 `AGENTS.md`、`README.md`、`docs/03-authoring-log.md`、`docs/06-effect-asset-expansion.md` §2。先跑 `git fetch origin`、`git status -sb`、`git rev-list --left-right --count HEAD...origin/main`。确认工作区干净，落后时按 `AGENTS.md` 同步；在独立工作树从最新 `origin/main` 创建 `codex/fx-pixel-effects`。
- 跟踪文件的写入范围是 `fx/**`。画廊会话负责 `gallery/` 的实现和产物，Codex 验收后统一集成并推送 `main`。本分支可运行构建做验证，提交时只纳入自己的 `fx/` 源码。
- 先读现有 `fx/`、`gallery/manifest.json` 和对应 PixelFX 源码。可与外部盘点会话并行做候选设计，首批 `catalog/references.json` 可用后再定稿。若清单已在 `codex/fx-reference-intake` 推送，用只读方式查看该分支的清单即可。

## 先查重，再制作

1. 列至少 6 个候选。对每个写出 2–4 个动作阶段、主要轨迹或锚点、反馈落点，以及最接近的已有特效 ID。
2. 同时查 PixelFX、自研效果、Jeff FX 和当时已盘点的其他成套库。对比剪影、阶段顺序、空间行为和命中方式，标出已查项目及仍待查的项目。相似候选换掉后再进入制作。
3. 从中完成 4 个可清楚辨认的形式。可考虑「弹道越过目标后折返回击并收束」「路径残影从尾到头逆序回收」等候选，最终由查重结果决定。四个成品的关键行为也应彼此可区分。

## 实现

- 每个特效在 `fx/<分类>/<唯一名称>.js`，沿用现有 `meta`、`draw` 或 `create` 契约。使用能被现有 Pixelfx 沙箱加载的导入方式，不修改上游 checkout、沙箱内核、补丁或运行时。
- `meta` 提供名称、描述、可搜索标签、时长、画布尺寸、原点、循环属性和常用参数。沿用确定性 seed 与色板约定；画面能从同一输入稳定重现，至少用三套色板检查可读性。
- 为每个效果定下起手、主要动作、峰值或命中、回收的关键时间点。分别检查画面剪影、跟踪方向、画布边缘裁切和结束方式。循环效果检查首尾衔接，一次性效果检查最后阶段的消退。

## 验收与交接

每个 ID 执行下列检查。需要安装画廊依赖时，先运行 `npm --prefix gallery ci`。

```bash
node tools/setup.mjs
node tools/apply-patches.mjs --check
node work/pixelfx-sandbox/tools/check.mjs --strict <id>
node work/pixelfx-sandbox/tools/render.mjs <id> --zoom 3
node gallery/build.mjs
```

- 四个新 ID 全部通过 `--strict`，检查联系表、实际播放、关键时间点、换色和 seed，浏览器打开本地画廊能搜索到四项。记录实际 PixelFX 版本和新增 ID；如上游也增量，以新增 ID 核对自己的贡献。
- 报告列明每个 ID、阶段时间、查重对照及它们的差异、哪几套色板已实测、验证输出和可复现命令。联系表、截图和日志保存在项目约定的忽略目录，提交源文件即可。
- 结束前再 fetch 并检查与 `origin/main` 的偏离；落后则按仓库规则同步并重跑受影响的验证。按文件暂存，按 `type(scope): subject` 提交并 `git push -u origin codex/fx-pixel-effects`。核对远端 SHA，保持 `main` 由验收会话统一集成，禁止强推。最终回报分支、提交 SHA、完成项、验证证据和未决事项。若远端推送失败，重试后说明具体原因。
