# Notices

本仓库（code-fx）的原创代码（`fx/`、`gallery/`、`tools/`、`docs/`）以 MIT 许可发布，见 `LICENSE`。

## 上游与第三方

本项目以 **pixelfx** 为研究样本与运行时内核：

- [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) —— MIT License, Copyright (c) 2026 Patch。
  本项目在开发时用 `tools/setup.mjs` 把上游克隆到 `references/pixelfx/` 并复制到 `work/pixelfx-sandbox/`
  用于渲染、质检与画廊构建（这两个目录不入库）。自 2026-12 起，**`runtime/core/` 以 MIT 条款把上游
  `src/core/` 的 15 个文件作为副本入库**，供 HTML 游戏运行时直接 import；唯一改动是 `painter.js` 的
  `Painter.line(NaN)` 守卫（即 `patches/painter.js`，改动处有 `code-fx patch` 注释）。其余上游代码仍不直接入库。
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

## HTML 运行时（`runtime/`，2026-12）

- `runtime/core/*.js` —— 上游 pixelfx `src/core/` 的副本（MIT, Copyright (c) 2026 Patch），
  `painter.js` 含本仓库补丁（见上）。上游 `NOTICE.md` 中的
  Hugo Duprez（`sim.js` 改编自 Sprite Fusion，MIT）与 Hollow Crown（`act.js` 的演出方式，MIT）
  署名继续适用于这些副本。
- `runtime/compat/weather-lib.js` —— `fx/weather/cinder-drift.js` 依赖的上游 `src/fx/weather/_lib.js`
  的 `clip()` 兼容实现（恒等函数 + 论证），**不复制**上游源码；上游该文件同样 MIT。
- `runtime/effects.js` —— 只以相对 ESM import 再导出本仓库 `fx/` 里的原创特效，**不复制**特效源码。
- `runtime/player.js`、`runtime/demo.html`、`runtime/serve.mjs`、`runtime/test.mjs` —— 本仓库原创，MIT。

## Canvas2D 风格线 spike（`style/canvas2d/`，2026-12）

- `style/canvas2d/pixel-core/*.js` —— 上游 pixelfx `src/core/` 的只读副本（MIT，同上；来源与版本说明见
  `style/canvas2d/pixel-core/README.md`），**仅供「像素 vs 卡通」同屏对照 demo**；`painter.js` 同样含本仓库补丁。
- `style/canvas2d/renderer.js`、`effects/ember-slash.js`、`demo.html`、`serve.mjs` —— 本仓库原创，MIT。
