# 并行开发会话提示词

把对应文件全文复制到独立的 DeepSeek Harness 会话。各会话在独立工作树开发，完成后推送表中的分支。Codex 核对交付证据、运行验收并统一集成到 `main`。集成完成后，两台设备通过 `origin/main` 同步。

## 画廊预览扩充

这些提示词都发给原 **04 多来源画廊**会话。19 已修复预览误标，当前先发 21 恢复详情链接。Codex 复验并合入后，再发 20 扩充可站内播放的动画。

| 顺序 | 提示词 | 新任务分支 |
|---|---|---|
| 19 | [修复外链误标](19-fix-gallery-preview-labels.md) | `codex/fx-gallery-preview-labels` |
| 19 返修 | [恢复详情里的官方预览链接](21-rework-preview-detail-links.md) | `codex/fx-gallery-preview-labels` |
| 20 | [补齐可展示的特效动画](20-add-gallery-animations.md) | `codex/fx-gallery-animation-coverage` |

## 03 最终返修

[18 上游取源的锁定文件与子集 URL 校验](18-rework-reference-final-guards.md) · 继续 `codex/fx-reference-intake`。画廊、WebGL2 和拆层研究已通过本轮复验。

## 上一轮四项返修

以下保留上一轮的四份提示词。Canvas2D 已通过复验，集成使用 `48c0c39`。

| # | 提示词 | 任务分支 |
|---|---|---|
| 14 | [上游取源安全与验证](14-rework-reference-safety.md) | `codex/fx-reference-intake` |
| 15 | [画廊 Jeff 共享检出路径](15-rework-gallery-shared-path.md) | `codex/fx-gallery` |
| 16 | [WebGL2 Program 释放](16-rework-webgl2-program-disposal.md) | `codex/fx-realistic-effects` |
| 17 | [拆层研究证据与交付](17-rework-effect-composition-delivery.md) | `codex/fx-composition-research` |

四条可并行着手。最终验收时，画廊和拆层研究使用盘点会话交接的同一版目录。

## 上一轮返修

把各文件的全文分别交给对应的 DeepSeek Harness 会话。五个会话继续首轮的任务分支，可以同时开工。像素原创已验收，后续集成使用 `9847718`。

| # | 返修提示词 | 继续的分支 |
|---|---|---|
| 09 | [上游拉取与盘点](09-rework-reference-intake.md) | `codex/fx-reference-intake` |
| 10 | [多来源画廊](10-rework-multi-source-gallery.md) | `codex/fx-gallery` |
| 11 | [Canvas2D 卡通](11-rework-canvas2d-effects.md) | `codex/fx-cartoon-effects` |
| 12 | [WebGL2 写实](12-rework-webgl2-effects.md) | `codex/fx-realistic-effects` |
| 13 | [特效拆层与重组研究](13-rework-effect-composition.md) | `codex/fx-composition-research` |

上游目录返修后，将 `catalog/references.json` 所在提交 SHA 交给画廊和拆层研究。各会话推送原任务分支并回报新 SHA、实测命令、验收证据及待核实事项。

## 首轮提示词

| # | 会话 | 分支 | 负责范围与产出 |
|---|---|---|---|
| 03 | [上游拉取与盘点](03-reference-intake.md) | `codex/fx-reference-intake` | 拉取外部项目，维护拉取工具、参考文档和 `catalog/references.json` |
| 04 | [多来源画廊](04-multi-source-gallery.md) | `codex/fx-gallery` | 项目与风格筛选、预览适配、Jeff FX 31 项接入及后续来源，统一重建画廊 |
| 05 | [像素原创](05-pixel-original-effects.md) | `codex/fx-pixel-effects` | `fx/**`，4 个通过查重及质量门的原创形式 |
| 06 | [Canvas2D 卡通](06-canvas2d-effects.md) | `codex/fx-cartoon-effects` | `style/canvas2d/**`，雷击与火球投掷 |
| 07 | [WebGL2 写实](07-webgl2-effects.md) | `codex/fx-realistic-effects` | `style/webgl2/**`，雷击与火球投掷及最小运行时 |
| 08 | [特效可重组性研究](08-effect-composition-research.md) | `codex/fx-composition-research` | `docs/10-effect-composition.md`、`work/composition/**`，结构分类与重组实验 |

## 交接顺序

1. 上游盘点优先发布 Jeff FX、Pixel VFX Codex 等成套库的清单。画廊和研究先基于现有 PixelFX 开工，通过 `catalog/references.json` 接收后续盘点；像素线用首批清单复核候选。
2. 卡通、写实两线先交雷击样板，再做火球投掷。跨风格关联使用 `pixelfx:lightning/lightning-strike` 和 `pixelfx:moves/fireball-throw`。两个非像素会话分别交付自己的 `catalog.js`，画廊会话统一接入。
3. 提交时回报分支、提交 SHA、交付清单、复验命令和未决事项。画廊会话负责构建代码与产物，Codex 最终集成时在合并后的源码上重新运行 `node tools/setup.mjs` 和 `node gallery/build.mjs`，连同 `gallery/index.html`、`gallery/manifest.json` 一起验收和推送。

## 历史提示词

| # | 会话 | 分支 | 写入范围 | 产出 |
|---|---|---|---|---|
| 01 | [HTML 运行时](01-html-runtime.md) | `feat/html-runtime` | `runtime/**`、`docs/08-html-runtime.md` | 游戏可直接 import 的零依赖播放器、demo、Node 测试 |
| 02 | [Canvas2D 卡通风格原型](02-canvas2d-style-line.md) | `feat/canvas2d-style-line` | `style/canvas2d/**`、`docs/09-canvas2d-style-line.md` | 卡通渲染器、Ember Slash、像素与卡通对照 |
