# pixel-core（vendored pixelfx core，MIT）

这个目录是 **pixelfx 内核的只读副本**，只为 `../demo.html` 的「像素线 vs 卡通线」并排对比而存在：

- 浏览器里的 demo 不能依赖 `work/pixelfx-sandbox/`（那是 `tools/setup.mjs` 生成、已被 gitignore 的本地沙箱）；
- 所以把 demo 需要的内核复制到仓库里，随 demo 一起可复现。

## 来源

- 上游：[patch-gg/pixelfx](https://github.com/patch-gg/pixelfx)（MIT，Copyright (c) 2026 Patch；`src/core/sim.js` 等改编自 Hugo Duprez 的 Sprite Fusion pixel-art VFX，MIT）。
- 版本：`references/pixelfx` 当时的 HEAD = `5294518ce7c72e48b6100a744596e0acf57f2826`（2026-11-12，"Link pixelfx's page on Patch (#13)"）。
- 本目录 15 个文件（`act actor chain color font fx index math particles poses rig scene shapes sim`）与上游 `src/core/` **逐字节一致**。
- `painter.js` **不是**上游原样：它来自本仓库的 [`patches/painter.js`](../../../patches/painter.js)（上游整文件 + `Painter.line` 的
  有限数守卫，修掉上游 `NaN` 坐标死循环；MIT，改动处有 `code-fx patch` 注释）。

## 用法

`demo.html` 直接 `import { createFrame, clearFrame, createFx, composite, backdrop } from "./pixel-core/index.js"`，
同时直接 `import * as pixelMod from "../../fx/moves/thousand-swords.js"`。后者内部写的是 `../../core/index.js`，
由 demo 页里的 import map 指到本目录：

```html
<script type="importmap">{ "imports": { "/core/index.js": "./pixel-core/index.js" } }</script>
```

这样特效文件本身**零改动**（`fx/` 保持原样），也不需要在仓库根新增 `core/`。

## 更新

上游更新时：重新 `node tools/setup.mjs` → 从 `references/pixelfx/src/core/` 重拷 15 个文件，再用 `patches/painter.js` 覆盖
`painter.js`，并同步更新上面的版本 hash。本目录只用于 demo，不参与画廊构建、不影响 `gallery/`。

## 许可

MIT。再分发时保留上游版权声明（见 [NOTICE.md](../../../NOTICE.md) 与上游 `references/pixelfx/NOTICE.md`）。