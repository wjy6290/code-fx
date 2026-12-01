# Notices

本仓库（code-fx）的原创代码（`fx/`、`gallery/`、`tools/`、`docs/`）以 MIT 许可发布，见 `LICENSE`。

## 上游与第三方

本项目以 **pixelfx** 为研究样本与运行时内核：

- [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) —— MIT License, Copyright (c) 2026 Patch。
  本仓库**不复制**其源码入库：`tools/setup.mjs` 会在本地克隆上游到 `references/pixelfx/`，
  再复制到 `work/pixelfx-sandbox/` 用于渲染、质检与画廊构建。
- pixelfx 的 `src/core/sim.js` 及部分特效改编自 Hugo Duprez 的
  [Sprite Fusion pixel-art VFX](https://www.spritefusion.com/pixel-art-vfx)（MIT, Copyright (c) 2026 Hugo Duprez）；
  其 `src/core/act.js` 的动作演出方式（12fps 姿态步进、hit-stop、弹性靶）改编自
  [Hollow Crown](https://github.com/rehan-remade/hollow-crown)（MIT, Copyright (c) 2026 rehan-remade）。
  上述署名随上游 `NOTICE.md` 一并生效（本地 `references/pixelfx/NOTICE.md`）。
- `gallery/index.html` 内联了上游 core 与全部特效的编译产物，仅用于本地浏览/研究；再分发时请遵守上述 MIT 条款。
- 上游 `gallery/fonts/PatchPixel-Regular.woff2` 是 Patch 自有字体，**不在 MIT 范围内**；本项目的画廊未使用该字体。

## 本仓库对上游的补丁

`patches/painter.js` 与 `patches/check.mjs` 是上游同名文件的**整文件副本 + 少量改动**（改动处均有
`code-fx patch` 注释）：
- 上游 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) —— MIT License, Copyright (c) 2026 Patch。
- 两文件按 MIT 条款再分发；`tools/apply-patches.mjs` 在本地沙箱里覆盖它们，不改变上游 `references/pixelfx` 本体。

## 本仓库自创的特效

- `fx/impacts/splinter-burst.js` —— 原创设计，模拟型 one-shot。
- `fx/weather/cinder-drift.js` —— 原创设计，纯函数型无缝循环。

两者仅使用 pixelfx 的公开运行时 API（`src/core`），未复制任何具体游戏的美术资源（纯代码生成，无图片素材）。
