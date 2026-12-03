# Notices

本仓库（code-fx）的原创代码（`fx/`、`gallery/`、`tools/`、`docs/`、`style/` 自研部分）以 MIT 许可发布，见 `LICENSE`。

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
  构建产物在「许可与署名」区完整内嵌 pixelfx `LICENSE`/`NOTICE.md` 正文。
- 上游 `gallery/fonts/PatchPixel-Regular.woff2` 是 Patch 自有字体，**不在 MIT 范围内**；本项目的画廊未使用该字体，
  多来源画廊同样只使用系统字体。

## 本仓库对上游的补丁

`patches/painter.js` 与 `patches/check.mjs` 是上游同名文件的**整文件副本 + 少量改动**（改动处均有
`code-fx patch` 注释）：
- 上游 [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) —— MIT License, Copyright (c) 2026 Patch。
- 两文件按 MIT 条款再分发；`tools/apply-patches.mjs` 在本地沙箱里覆盖它们，不改变上游 `references/pixelfx` 本体。

## 本仓库自创的特效

- `fx/impacts/splinter-burst.js` —— 原创设计，模拟型 one-shot。
- `fx/weather/cinder-drift.js` —— 原创设计，纯函数型无缝循环。
- `fx/moves/thousand-swords.js` —— 原创设计，终极技。

以上仅使用 pixelfx 的公开运行时 API（`src/core`），未复制任何具体游戏的美术资源（纯代码生成，无图片素材）。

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

## 多来源画廊（`gallery/`，2026-12）

单文件画廊把多个来源的特效/预览打包进 `gallery/index.html`。构建时按来源保留**完整版权与许可文字**，并在
页面底部「许可与署名」区逐段展示；`gallery/manifest.json` 记录每个来源的仓库、固定 commit 与许可。

### Jeff FX（`jeff-fx-forge`）

- [jeffstudio-dev/Jeff-FX-forge](https://github.com/jeffstudio-dev/Jeff-FX-forge) —— **MIT License,
  Copyright (c) 2026 Jeff Studio**；固定版本 `692db658bed853ffb4258f47852253ffcd51c8a9`。
- 画廊内联其 `src/` 中的 preset/module/core 代码（MIT），仅使用独立入口 `makeJob()` 生成原生 RGBA 帧；
  **不打包** `src/stage/` 的演示人物（hero atlas）与草人靶等舞台素材，演示角色/环境/字体/网页资源均未随画廊分发。
- 上游 `NOTICE.md` 的相关署名随画廊一并保留：演示人物 hero atlas 为程序绘制的原创角色，按 CC0 1.0 发布；
  草人靶由代码绘制、MIT；其弹簧摆动/闪白/着色与飞行草料参考了 pixelfx `src/core/act.js`（MIT）与 Hollow Crown
  （MIT, Copyright (c) 2026 rehan-remade）；部分招式/粒子/烟花配方参考了 pixelfx 与 Sprite Fusion（均 MIT）。
- 完整 `LICENSE` 与 `NOTICE.md` 正文内嵌在 `gallery/index.html` 的许可区。

### Pixel VFX Codex（`pixel-vfx-codex`）

- [888wing/pixel-vfx-codex](https://github.com/888wing/pixel-vfx-codex) —— **MIT License,
  Copyright (c) 2026 Pixel VFX Codex contributors**；固定版本
  `7636ee640563ecdb018e3afb6e8a92f260e4f4bc`。
- 画廊为**原 8 条代表预览**内嵌 data URL 帧条（单文件 HTML 可独立播放），其余 **130 条**以相对路径发布
  `gallery/media/pixel-vfx-codex/*.png`（130 条约 4.3 MiB / 5,181 帧，由该版本源码的软件渲染器在 Node 中生成）；
  不内联其引擎/特效源码；媒体索引记录每帧哈希、源文件 SHA256 与采样参数。
- 上游 `LICENSE` 的第三方声明随画廊保留：`fx/` 中 64 个效果是
  [00GameDevs](https://00gamedevs.com/) VFX 库的像素重制，原始导出特效代码为 **MIT License,
  Copyright (c) 2026 00GameDevs (@00vchannel)**（00GameDevs 网站 UI、品牌与宣传图不在许可范围，未使用）；
  渲染规则改编自 [pixel-plays](https://github.com/amirmushichge/pixel-plays)（MIT）。
- 完整 `LICENSE`（含第三方声明段）与出处说明内嵌在 `gallery/index.html` 的许可区。

### Pixelbolt（`pixelbolt`）

- [skulitom/Pixelbolt](https://github.com/skulitom/Pixelbolt) —— **MIT License, Copyright (c) 2026 PixelForge
  contributors**；固定版本 `d0c6c810c60f096e781593a2367b703e79162a01`。
- 画廊发布 **76/76** 条离线帧条：49 条来自固定版本 `showcase/**` 仓库自带演示 GIF，27 条由固定版本原生
  Node CLI（`bin/pixelbolt.js compile/render`）从 `examples/*.fx.json` 离线编译渲染；只发布帧条，不复制
  GIF/recipe/编译器源码；媒体索引保留源文件 SHA256、帧哈希、生成命令与完整 MIT 正文。
- [SpriteFX](https://github.com/LongNguyenDev/spritefx) —— **MIT License, Copyright (c) 2026 Long Nguyen**；
  固定版本 `e5867cc05f6e1dc6207b8e1c3c65cef75e6ba51a`。28 条来自 `docs/gallery/*.gif`，6 条由仓库自带
  Python pipeline 从 `examples/*.json` 渲染；发布帧条于 `gallery/media/spritefx/`。
- [BeanFX](https://github.com/baenv/beanfx) —— **MIT License, Copyright (c) 2026 bien**；固定版本
  `b5b98c6255dcc04c361815e1b6b5070bd44500e5`。5 条离线帧条：3 条 README 演示 GIF，2 条由固定版本
  `docs/beanfx.js` + `docs/demo/*.json` + color/light 图集在 headless Chrome 中按固定 dt 采样；3 条 prompt brief
  保留源码索引。
- [Canvas Confetti](https://github.com/catdad/canvas-confetti) —— **ISC License, Copyright (c) 2020 Kiril
  Vatev**；固定版本 `20eebad51dde793070c373d594099a7ed8d96e22`。10 个官方 demo 模式由 headless Chrome
  在固定随机种子/虚拟时钟下确定性烘焙为离线帧条（`gallery/media/canvas-confetti/`），每个模式的固定参数与
  `index.html` 行号记录在媒体索引；paths 形状来自上游注释标注的 thenounproject 图标，emoji 使用系统字体光栅化，
  均未打包上游源码或字体。
- Canvas Confetti `paths` 模式的三个形状来自 [The Noun Project](https://thenounproject.com/)：pumpkin 由
  [Saepul Nahwan](https://thenounproject.com/creator/saepulnahwan23/) 创作，pine tree 由
  [Melisa Kurnia](https://thenounproject.com/creator/melisa78/) 创作，Heart 由
  [kenzie_kun](https://thenounproject.com/creator/kenziehendra5/) 创作；三者分别来自
  <https://thenounproject.com/icon/pumpkin-5253388/>、<https://thenounproject.com/icon/pine-tree-1471679/>、
  <https://thenounproject.com/icon/heart-1545381/>。经图标页与 Noun Project 图标许可条款核实为
  **Creative Commons Attribution 3.0（CC BY 3.0）**，允许在署名条件下免费使用/改编；本仓库只发布包含这些形状的
  确定性烘焙帧条，并在媒体索引、本 NOTICE 和 `gallery/index.html` 的「许可与署名」区保留上述署名与许可链接。
- 上述媒体许可全文、固定 SHA 与署名随 `gallery/sources/media-*.json` 索引，并在 `gallery/index.html` 的
  「许可与署名」区完整展示。

### 131 条候选新增来源（2026-12 返修）

以下来源的离线帧条均由固定版本本地 examples 在 headless Chrome 中离线采样，不联网；媒体索引保存完整 LICENSE
正文、固定 commit、源文件 SHA256、逐帧哈希、入口页与采样参数。

- [OGL](https://github.com/oframe/ogl) —— **Unlicense**（README「## Unlicense」全文写入
  `gallery/sources/media-ogl.json`；仓库无独立 LICENSE 文件，package.json 亦声明 Unlicense）；固定版本
  `385ce65c352c70734a36dc98c787fdd1d30ddb3b`。8/8 离线；鼠标交互示例以合成事件采样。`mouse-flowmap` 的
  DeviantArt 水纹与 `wireframe-shader` 的 Google Poly 山羊模型没有作者/许可依据，未分发原素材；改用
  `gallery/tools/generated-assets.mjs` 生成的 **CC0-1.0** 水纹与 UV 球体网格在内存中替换后烘焙，替换记录见
  媒体索引 `assetCredits` 与 HTML 许可区。
- [Proton](https://github.com/drawcall/Proton) —— **MIT License**；固定版本
  `b4fdef5e5416d70a788978bec0fb4a1be26514b4`。36/36 离线；15 条鼠标交互示例以 CDP 合成事件采样。
  `testDestroy` 的 Firefox/Safari/Chrome 图标没有素材许可/商标授权，未分发原图；改用
  `gallery/tools/generated-assets.mjs` 生成的 **CC0-1.0** 中性图标替换后烘焙。`fireflies` 的
  `image/bg.jpg` 林地照片没有作者/来源/许可记录，改用同脚本生成的 **CC0-1.0** 林地夜景背景替换；
  其余粒子贴图与示例逻辑不变。
- [Three.js](https://github.com/mrdoob/three.js) —— **MIT License, Copyright © 2010-2026 three.js authors**；
  固定版本 `8c808ac855be78ef06f37f28f4ef5465254e03c9`。43 条离线；3 条 blocked 的具体证据（静态无时间维、
  CC BY-NC 的 DamagedHelmet、CC BY-NC-SA 的 ROME lensflare 素材）写入
  `gallery/coverage/candidates-three.json`。示例涉及的第三方作者/来源/许可（如 Lee Perry-Smith、Humus、
  `webgpu_tsl_vfx_linkedparticles` 原作者 **Christophe Choffel**、原实验
  <https://github.com/ULuIQ12/webgpu-tsl-linkedparticles>、MIT）记录在媒体索引 `assetLicenses`/`credits`，
  并由构建输出到 HTML「许可与署名」区。`webgl_postprocessing_backgrounds` 的硬盘/cube-map 纹理、
  `webgl_postprocessing_godrays` 的 `godrays_demo.glb`、`webgl_points_dynamic` 的 Reallusion/iClone
  模型在固定检出中没有可核实再分发许可，未发布原素材；改用 `gallery/tools/three-generated-assets.mjs`
  生成的 **CC0-1.0** 纹理/GLTF/OBJ 在内存替换后烘焙，替换记录见各资产 `generation.assetOverrides`。
  Godrays 的 `postprocessing@6.39.1` 与 `three-good-godrays@0.12.0` 固化为本地 vendor（Zlib，LICENSE
  全文与 SHA256 见 `gallery/vendor/`），仅作为烘焙阶段输入，不改变上游示例逻辑。
- [Shader Particle Engine](https://github.com/squarefeet/ShaderParticleEngine) —— **MIT License**；固定版本
  `05c3cbfdb44dff33b7b597452f81c0216da96e59`。14/14 离线（13 个固定版本示例页 + `presets/wheres-the-floor`
  的本地自生成宿主页；preset 的 SPE.Emitter 选项对象原样应用，宿主/参数/实测值写入媒体索引）。
- [Lottie](https://github.com/airbnb/lottie-web) —— **MIT License**；固定版本
  `bede03d25d232826e0c9dca1733d542d8a7754fb`。8/8 离线，使用固定版本 `build/player/lottie.js` 与
  `goToAndStop` 精确取样；动画数据来自该仓库 demo。
- [Particle Editor](https://github.com/pixijs-userland/particle-emitter-editor) —— **MIT License,
  Copyright © 2015 CloudKid**；固定版本 `b61b1e7b66e79ea2002cda514f2fd0609121f40e`。20/20 离线，使用
  `deploy/index.html#<preset>` 深链，只截取粒子画布；页面自身 analytics 请求在烘焙时被拦截，未联网。
- 以上来源的完整许可正文与署名均随 `gallery/sources/media-*.json` 发布，并在 `gallery/index.html` 的
  「许可与署名」区展示。

### 参考目录夹具

参考目录会话（`codex/fx-reference-intake`）合入前，构建使用
`gallery/fixtures/references.fixture.json` 契约夹具，其中的项目元数据来自
`docs/07-vfx-reference-projects.md` 的实测清单；夹具状态会在 `manifest.inputs.catalog.kind` 标为 `fixture`。
真实 `catalog/references.json` 合入后构建自动改用真实目录，夹具不再参与产物。

### 合同夹具（风格线）

风格会话（`codex/fx-cartoon-effects` / `codex/fx-realistic-effects`）合入前，画廊使用
`gallery/fixtures/style/*.catalog.mjs` 作为 Canvas2D/WebGL2 注册表契约夹具，渲染代码为本仓库原创（MIT）；
真实 `style/*/catalog.js` 合入后构建自动优先真实注册表，夹具自动让位（manifest 标注 `fixture: true`）。