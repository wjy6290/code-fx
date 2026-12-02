# 并行开发会话提示词

把对应文件全文复制到独立的 DeepSeek Harness 会话。当前批次有 6 个会话，可同时启动。每个会话在独立工作树从最新 `origin/main` 出发，完成后推送表中的分支。Codex 核对交付证据、运行验收并统一集成到 `main`。集成完成后，两台设备通过 `origin/main` 同步。

## 当前批次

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
