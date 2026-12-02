# refs-engines 调查记录（其余 36 个参考项目）

> 会话：refs-engines（并行调查）；工作树 `G:\personal ai project\code-fx-worktrees\fx-composition-research`（下称 WT）。
> 对齐：上游盘点检查点 commit `3bdc81c`（`catalog/references.json`，已导出 `WT/work/tmp/composition/catalog-checkpoint.json`）。catalog 中 available 项目的 ID/commit/枚举数与其一致；catalog 标记 blocked 的 14 个项目（babylon、playcanvas、shader-particle-engine、the-forge、lottie、spine、rive、rive-react、effekseer、thebookofshaders、3d-shaders、awesome-creative、awesome-unity-shader、shaders）由本会话独立核查 commit 并记录，项目 notes 已注明。
> 交付：`work/composition/data/reference-projects-other.json`（36 条）、`work/composition/data/reference-assets-other.json`（84 条代表性资产）、`work/composition/scan/scan-refs-other.mjs`。不提交、不改其它跟踪文件。

## 0. 全局统计

| 指标 | 数值 |
|---|---|
| 项目记录 | 36（2d 8 / 3d 11 / anim 4 / tools 3 / learn 10） |
| 代表性资产 | 84 条（全部 category=overall；depth=batch 70 / source 12 / sample 2） |
| 项目枚举总数（enumeration.total） | 949（catalog available 的 22 个项目取 catalog effects 数；14 个 blocked 项目为本会话独立枚举） |
| status | available 30 / reference-only 6 / blocked 0 |
| disposition | engine 17 / asset-library 1 / demo 4 / shader-lib 7 / editor 3 / tutorial 3 / collection 1 |
| 有代表性资产的项目 | 26 / 36（无资产的 10 个：anim 4 + the-forge/phaser-particle-editor/awesome-creative/babylon/playcanvas） |
| 运行时证据 | 4 条（canvas-confetti 1 + shader-particle-engine 3，均 headless Chrome 实跑出帧；其余项目为静态/目录证据） |
| 许可需注意 | reference-only 6 个：spine（Spine Runtimes License）、thebookofshaders（All rights reserved）、3d-shaders（仅 .cxx/.vert/.frag）、awesome-creative / awesome-unity-shader（无 LICENSE）；其余 MIT/Apache-2.0/ISC/Zlib/Unlicense |

## 1. 逐项目记录

格式：`id · section · commit(前 12 位) · 枚举数/资产数 · 检查路径摘要 → 结论；余量`。完整字段见 JSON。

### pixi
- section `2d` · available · disposition `engine` · license MIT（LICENSE:1-5（The MIT License / Copyright (c) 2013-2023 Mathew Groves, Chad Engler））
- commit `5e6694b9b23ba16d0449d3a7a2ff053d8ed9aaa5` · enumeration.total **15**（catalog/references.json@3bdc81c effects[]（15 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 3930 文件；examples/ 215 文件（87 单文件 .ts + 16 示例目录）与 src/scene/particle-container、src/filters 扫描；catalog 15 条 effect 的 sourcePath 逐条 ls-tree 复核；抽查 3 条示例路径
- 样例：`examples/particle-container_basic.ts`、`examples/animated-sprite_particles.ts`、`examples/misc_star-warp.ts`、`src/scene/particle-container/shared/ParticleContainer.ts`
- 结论：引擎；自带 examples/ 官方示例（catalog 筛出 15 条 VFX：粒子容器/爆炸 sprite/星空 warp/滤镜/自定义 shader），均需 Vite+bundler，非独立特效资产
- 余量：catalog 15 条未逐条读源码分类（本会话仅核查路径存在 + 3 条人工复核）；未实跑示例（需 Vite 构建 + 远程素材，预算内未做）。

### phaser
- section `2d` · available · disposition `engine` · license MIT（LICENSE.md:1-5（The MIT License））
- commit `0b1f27c2e65607534674d99ee4e46406e450e9e1` · enumeration.total **20**（catalog/references.json@3bdc81c effects[]（20 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 3626 文件；无 examples/ 目录（官方示例在 phaser.io/examples 独立仓库）；扫描 src/filters/（22 个滤镜实现）与 src/gameobjects/particles/（61 文件）；catalog 20 条 effect 路径复核
- 样例：`src/filters/Glow.js`、`src/filters/Pixelate.js`、`src/gameobjects/particles/ParticleEmitter.js`、`src/gameobjects/particles/EmitterOp.js`
- 结论：引擎；checkout 无 examples/（官方示例在独立仓库）；可枚举 19 个 Phaser4 filter + v4 ParticleEmitter，属引擎内建能力
- 余量：catalog 20 条未逐条读源码；示例运行需 phaser 构建产物与独立示例仓库，未实跑。

### tsparticles
- section `2d` · available · disposition `asset-library` · license MIT（LICENSE:1-5（MIT License））
- commit `814efd3b661df2e0594168430926331ff753a0e6` · enumeration.total **22**（catalog/references.json@3bdc81c effects[]（22 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 13343 文件；枚举 presets/ 22 个官方 preset 包（每个含 src/index.ts + src/options.ts）与 effects/ 5 个 plugin；demo/vanilla 303 个页面抽样；人工读 fireworks/confetti/fire/snow/stars/fountain options.ts
- 样例：`presets/fireworks/src/options.ts`、`presets/confetti/src/options.ts`、`presets/fire/src/index.ts`、`presets/snow/src/options.ts`
- 结论：粒子库/asset-library：presets/ 22 个官方 preset 包（每包 src/options.ts 配置），可单播（官方 recipe 页），是本批最完整的「配置化粒子 preset 库」
- 余量：22 个 preset 中人工复核 6 个 options.ts；未在浏览器实跑（需打包 tsParticles engine）；matrix/meteors 的官方 demo 链接受 catalog 标注限制。

### canvas-confetti
- section `2d` · available · disposition `demo` · license ISC（LICENSE:1-5（ISC License））
- commit `20eebad51dde793070c373d594099a7ed8d96e22` · enumeration.total **10**（catalog/references.json@3bdc81c effects[]（10 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 26 文件；枚举 index.html 内 10 个 demo 模式（modes 对象 key）；人工读 src/confetti.js（878 行 UMD）；headless Chrome 实跑 1 次出帧
- 样例：`index.html`、`src/confetti.js`、`test/index.test.js`、`fixtures/page.html`
- 结论：单文件 Canvas 粒子库：index.html 的 modes 定义 10 个 demo 效果；src/confetti.js 878 行；headless Chrome 实跑出帧（见运行证据）
- 余量：10 个 demo 模式未逐个在浏览器跑（仅运行默认 burst 代表）；Custom Shapes 的 SVG path 引用 thenounproject，素材权利需单独处理。

### proton
- section `2d` · available · disposition `demo` · license MIT（LICENSE:1-5（MIT License））
- commit `b4fdef5e5416d70a788978bec0fb4a1be26514b4` · enumeration.total **36**（catalog/references.json@3bdc81c effects[]（36 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 257 文件；枚举 example/ 167 文件（catalog 筛出 36 个粒子/VFX 演示页）；人工读 sparks/firework、bigfire、sun、initialize/imagetarget/fire2 四个 html 的 emitter 配置
- 样例：`example/sparks/bigfire/bigfire.html`、`example/sparks/firework/fireworks.html`、`example/sparks/bomb/bomb.html`、`example/initialize/imagetarget/fire2.html`
- 结论：粒子动画库：example/ 下 36 个粒子演示页（sparks/bigfire/fireworks/bomb/fireball/zone 等）；页面硬编码 localhost:3001 预构建脚本，需改路径+素材才能跑
- 余量：36 个示例页未逐页读源码；未实跑（需先构建 build/proton.web.js 并起 3001 端口）。

### phenomenon
- section `2d` · available · disposition `engine` · license MIT（LICENSE:1-5（MIT License））
- commit `3cc0ce8908394768f2e9aa07a3afdffcf71d2326` · enumeration.total **1**（catalog/references.json@3bdc81c effects[]（1 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **1** 条
- 检查范围：git ls-tree 全树 13 文件；全部源码/示例文件读取（src/index.ts、demo/index.html、demo/src/index.js）；确认无 preset 注册表
- 样例：`demo/src/index.js`、`demo/index.html`、`src/index.ts`
- 结论：低层 WebGL 粒子 API：无 preset 注册表；唯一自带 demo 为 10×4000 粒子的 GPU 迁移动画
- 余量：未构建/运行 demo（需 npm start + microbundle）；外部 CodePen 演示源码不可核实，余量见 enumeration.notes。

### pixi-filters
- section `2d` · available · disposition `shader-lib` · license MIT（LICENSE:1-5（MIT License））
- commit `e9d1ca987864f121680bb0d7e9612c05b37748de` · enumeration.total **37**（catalog/references.json@3bdc81c effects[]（37 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 245 文件；枚举 src/ 37 个 filter 子目录（TS + .frag/.wgsl）；examples/src/filters 42 个 demo 模块；人工读 Bloom/Glitch/Glow 三个 Filter 源码
- 样例：`src/bloom/BloomFilter.ts`、`src/glitch/GlitchFilter.ts`、`src/glow/GlowFilter.ts`、`src/shockwave/ShockwaveFilter.ts`
- 结论：shader-lib：37 个 PixiJS 滤镜（TS+.frag/.wgsl），每滤镜有官方交互 demo；卡通风 glow/bloom/outline/CRT 参考
- 余量：37 个滤镜中人工读 3 个；未实跑（需 PixiJS 构建产物 + WebGL 环境）。

### pixi-particles
- section `2d` · available · disposition `demo` · license MIT（LICENSE:1-5（MIT License））
- commit `0fffdd9d18cabd99e5ee1d5dc94136613d5fcb04` · enumeration.total **27**（catalog/references.json@3bdc81c effects[]（27 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 124 文件；枚举 docs/examples 29 个 html 页面（catalog 取 27 个特效页）；人工读 explosion/flame/cartoonSmoke/snow 四个页面的内联 emitter config
- 样例：`docs/examples/explosion.html`、`docs/examples/flame.html`、`docs/examples/cartoonSmoke.html`、`docs/examples/snow.html`
- 结论：粒子库 demo：docs/examples 27 个可运行效果页（explosion/flame/cartoonSmoke/snow/sparks/fountain 等），emitter 配置内联在页面
- 余量：27 个示例中人工读 4 个配置；未实跑（缺构建产物 libs/pixi.js 与 dist/）。

### three
- section `3d` · available · disposition `engine` · license MIT（LICENSE:1-5（The MIT License））
- commit `8c808ac855be78ef06f37f28f4ef5465254e03c9` · enumeration.total **46**（catalog/references.json@3bdc81c effects[]（46 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 6102 文件；examples/ 2514 文件、620 个顶层示例 html；按 examples/files.json/tags.json 筛出 46 条 VFX/后处理示例；人工核对 points/postprocessing/shader 示例路径
- 样例：`examples/webgl_points_sprites.html`、`examples/webgl_postprocessing_glitch.html`、`examples/webgl_postprocessing_unreal_bloom.html`、`examples/webgpu_volume_fire.html`
- 结论：引擎：examples/files.json 注册表筛出 46 条 VFX/后处理示例（points 粒子、26 条 postprocessing、volume/shader/lensflare、4 条 WebGPU TSL VFX）
- 余量：catalog 46 条未逐条读源码；未在浏览器实跑官方示例（依赖 three.js 构建/官方站点）。

### babylon
- section `3d` · available · disposition `engine` · license Apache-2.0（license.md:1-5（Apache License 2.0）+ NOTICE.md:1-3）
- commit `edbb1cbe3a7035aa888b9b827abc714c1d3a0a08` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 9821 文件；扫描 packages/dev/core/src/Particles/（30 个粒子系统源文件）、EmitterTypes、postProcesses、addons Shaders；无 in-repo examples/（官方示例/Playground 在独立仓库）
- 样例：`packages/dev/core/src/Particles/particleSystem.ts`、`packages/dev/core/src/Particles/gpuParticleSystem.ts`、`packages/dev/addons/src/atmosphere/Shaders/skyView.fragment.fx`、`packages/dev/postProcesses/src/index.ts`
- 结论：引擎（catalog blocked，独立核查）：无 in-repo 示例；粒子系统 30 个源文件 + 10 种 emitter shape + Node 粒子块 + 后处理/大气 shader；Playground 示例在独立仓库
- 余量：未逐项读粒子系统源码（只做目录/文件名级核查）；未实跑（需 Babylon 构建产物 + 浏览器/Playground）。

### playcanvas
- section `3d` · available · disposition `engine` · license MIT（LICENSE:1-4（MIT 许可正文，Copyright (c) 2011-2026 PlayCanvas Ltd.））
- commit `3077c94ae933630739f514d009efd64c1743c885` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 3769 文件；examples/ 1796 文件；枚举 examples/src/examples/particles/（7 个粒子示例目录）与 compute/particles；scripts/posteffects 14 个后处理脚本；人工抽样 impact-effects/spark 示例
- 样例：`examples/src/examples/particles/impact-effects/example.mjs`、`examples/src/examples/particles/spark/example.mjs`、`examples/src/examples/compute/particles/example.mjs`、`scripts/posteffects/posteffect-bloom.js`
- 结论：引擎（catalog blocked，独立核查）：examples/ 内 7 个粒子示例目录（impact-effects/snow/spark/mesh/anim-index/random-sprites + compute/particles）与 14 个 posteffect 脚本
- 余量：未逐项读示例源码；未实跑（引擎示例需构建 + 本地 server）；例：gaussian-splatting particle-blast 等新示例未细看。

### postprocessing
- section `3d` · available · disposition `shader-lib` · license Zlib（LICENSE.md:1-6（zlib 风格 as-is 许可））
- commit `a1f103559d15cf56cbcbb15d4373711b09418f3f` · enumeration.total **34**（catalog/references.json@3bdc81c effects[]（34 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 730 文件；枚举 src/effects/ 33 个 Effect 类 + blending/ 30 个 blend function；demo/ 140 文件（115 个静态 demo 页）；人工读 Bloom/Glitch/ShockWave 源码
- 样例：`src/effects/BloomEffect.js`、`src/effects/GlitchEffect.js`、`src/effects/ShockWaveEffect.js`、`src/effects/GodRaysEffect.js`
- 结论：shader-lib：33 个 three.js 后处理 Effect + 30 个 blend function（Bloom/DOF/GodRays/SSAO/Glitch/ShockWave/ToneMapping），README/manual 有逐效果 demo
- 余量：catalog 34 条未逐条读源码；未实跑 demo（需 three.js + Vite 构建）。

### regl
- section `3d` · available · disposition `engine` · license MIT（LICENSE:1-5（MIT License））
- commit `581f8071182a8127d37a0cd1d3b035d7e5fef074` · enumeration.total **8**（catalog/references.json@3bdc81c effects[]（8 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 295 文件；枚举 example/ 144 文件（每 example/<name>.js 一个浏览器 demo）；按 gallery 元数据筛出 8 条 VFX/后处理示例；人工读 example 目录结构（CommonJS demo，需 bundler）
- 样例：`example/particles.js`、`example/sprites.js`、`example/blur.js`、`example/feedback.js`
- 结论：引擎：example/ 144 个 .js 浏览器 demo，筛出 8 条 VFX/后处理（particles/sprites/blur/feedback/raymarch/stencil/matrix）；需 browserify
- 余量：8 条示例未逐条读源码；未实跑（CommonJS + bundler 缺失）。

### ogl
- section `3d` · available · disposition `engine` · license Unlicense（README.md:238-263（Unlicense 全文）+ package.json:license=Unlicense；checkout 无 LICENSE 文件）
- commit `385ce65c352c70734a36dc98c787fdd1d30ddb3b` · enumeration.total **8**（catalog/references.json@3bdc81c effects[]（8 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 270 文件；无顶层 LICENSE 文件（Unlicense 全文在 README.md:238-263，package.json license=Unlicense）；枚举 examples/ 49 个示例 html，按官方分组筛出 8 条 VFX/后处理示例
- 样例：`examples/particles.html`、`examples/gpgpu-particles.html`、`examples/post-bloom.html`、`examples/mouse-flowmap.html`
- 结论：极简 WebGL 库（Unlicense）：examples 49 个页面，筛出 8 条（particles/gpgpu-particles/post-bloom/post-fluid/post-fxaa/flowmap/fresnel/wireframe-shader）
- 余量：8 条未逐条读源码；未实跑（import ESM + 本地 server）。

### three-nebula
- section `3d` · available · disposition `engine` · license MIT（LICENSE.md:1-5（MIT-style，Copyright (c) 2018 a-jie & rohan-deshpande））
- commit `1264b628eaace16365f6ccd07df174f5544b2a86` · enumeration.total **19**（catalog/references.json@3bdc81c effects[]（19 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 369 文件；枚举 sandbox/experiments 34 个实验目录（catalog 取 19 条 curated VFX/zone 演示）、sandbox/examples 14 个基础示例；人工读 arcane-vortex/cauldron-smoke/meteor-strike/fireworks 的 emitter 构建代码
- 样例：`sandbox/experiments/arcane-vortex/index.js`、`sandbox/experiments/cauldron-smoke/index.js`、`sandbox/experiments/meteor-strike/index.js`、`sandbox/experiments/fireworks/index.js`
- 结论：three.js 粒子引擎：sandbox/experiments 34 个实验，catalog 取 19 条 curated VFX（arcane-vortex/cauldron-smoke/meteor-strike/fireworks 等），部分为 parent/child emitter 层级；dev-only vite
- 余量：19 条中人工读 4 条；未实跑（需 npm install + vite sandbox，依赖较多）；未做逐条 layered/choreographed 拆分。

### three-quarks
- section `3d` · available · disposition `engine` · license MIT（LICENSE:1-5（MIT License））
- commit `9d0445c5949c7da570f412ad7007efecd0357886` · enumeration.total **17**（catalog/references.json@3bdc81c effects[]（17 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 302 文件；枚举 packages/quarks.examples 15 个 *Demo.js 与 3 个 effect JSON prefab；人工读 explosion/muzzleFlash/trail 三个 demo 与 AcidBoiling.json 头部
- 样例：`packages/quarks.examples/explosionDemo.js`、`packages/quarks.examples/muzzleFlashDemo.js`、`packages/quarks.examples/trailDemo.js`、`packages/quarks.examples/public/AcidBoiling.json`
- 结论：three.js VFX 引擎：17 条（14 个官方 demo + 3 个 Unity 导出 JSON prefab：ps/AcidBoiling/subEmitter2），demo.quarks.art 可按 #Class 深链播放
- 余量：17 条中人工读 4 条；未实跑（需 pnpm 构建 examples + three.js）；nodeBasedVFXDemo 未纳入。

### vfx-js
- section `3d` · available · disposition `shader-lib` · license MIT（LICENSE:1-5（MIT License））
- commit `b0a966a4c4659e7d812b9e3993e124eff145fabd` · enumeration.total **37**（catalog/references.json@3bdc81c effects[]（37 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **4** 条
- 检查范围：git ls-tree 全树 821 文件；枚举 packages/effects/src 38 个 effect 实现（catalog 取 37 个 effect 类）+ docs 效果注册表 effects-list.ts（888 行）；人工读 glitch/effects-list/ripple-shader/trail-effect
- 样例：`packages/effects/src/glitch.ts`、`packages/effects/src/particle-explode.ts`、`packages/effects/src/holo.ts`、`packages/docs/src/effects-list.ts`
- 结论：shader-lib：@vfx-js/effects 37 个 Effect 类（glitch/bloom/holo/particle-explode/matrix/fluid/pixel-sort 等），官方 gallery 逐效果页；另 core 22 个 named shader preset
- 余量：37 个 Effect 未逐项读源码；未实跑（需 VFX core + DOM 环境，官方 gallery 为外部站点）。

### shader-particle-engine
- section `3d` · available · disposition `engine` · license MIT（LICENSE:1-8（MIT License，Copyright (C) 2015 Luke Moody））
- commit `05c3cbfdb44dff33b7b597452f81c0216da96e59` · enumeration.total **13**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 116 文件；枚举 examples/ 13 个 html 示例（explosion/clouds/multipleEmitters/basic/...）+ presets/WheresTheFloor.js + src/ 8 个引擎文件；人工读 explosion/clouds/multipleEmitters 三个示例的 emitter 配置
- 样例：`examples/explosion.html`、`examples/clouds.html`、`examples/multipleEmitters.html`、`presets/WheresTheFloor.js`
- 结论：GLSL 粒子引擎（catalog blocked，独立核查）：examples/ 13 个可运行页（explosion 组合 5 emitter + clouds + 120 emitter）+ presets/WheresTheFloor.js；本地带 three.js r84 与纹理，**已实跑 3 个示例并截图出帧**（explosion 31.26%/clouds 100%/multipleEmitters 2.93% 非黑像素）
- 余量：13 个示例中已实跑 3 个（explosion/clouds/multipleEmitters）；其余 10 个未逐个运行；未做逐条 layered/choreographed 拆分（explosion 页 5 emitter 共用单渲染循环，按 overall 处理）。

### the-forge
- section `3d` · available · disposition `engine` · license Apache-2.0（LICENSE:1-5（Apache License Version 2.0））
- commit `cd5046893faba2dc7869243873bf01f02a6f0df9` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 1825 文件；Examples_3/ 751 文件；定位 39_ParticleSystem 示例（cpp + FSL compute/fragment shaders）与 03_MultiThread 粒子 FSL；无独立可调度特效资产
- 样例：`Examples_3/Unit_Tests/src/39_ParticleSystem/39_ParticleSystem.cpp`、`Examples_3/Unit_Tests/src/39_ParticleSystem/Shaders/FSL/ParticleSimulate.comp.fsl`、`Examples_3/Unit_Tests/src/39_ParticleSystem/Shaders/FSL/particle.frag.fsl`
- 结论：渲染框架（catalog blocked，独立核查）：Examples_3 的 39_ParticleSystem 是 native C++/FSL GPU 粒子示例，需 Windows/macOS 编译，无法作为 Web 资产复用
- 余量：未读 39_ParticleSystem 的 cpp/FSL（只做路径与文件级核查）；本机未编译（需 VS/CMake + 平台图形栈）。

### lottie
- section `anim` · available · disposition `engine` · license MIT（LICENSE.md:1-5（MIT License））
- commit `bede03d25d232826e0c9dca1733d542d8a7754fb` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 337 文件；枚举 test/animations 11 个顶层动画 JSON（含 footage/data.json 共 12）+ demo/ 8 个示例页；确认非 VFX 资产
- 样例：`test/animations/ripple.json`、`test/animations/lights.json`、`test/animations/monster.json`、`demo/adrock/data.json`
- 结论：动画管线（非特效资产）：test/animations 12 个动画 JSON + demo/ 8 个示例页（UI/图标/角色），不在 VFX 枚举口径
- 余量：未运行 lottie-web player（需构建 player + 浏览器）；动画样本未逐个看构成（仅文件级核查）。

### spine
- section `anim` · reference-only · disposition `engine` · license LicenseRef-Spine-Runtimes-License（LICENSE:1-8（Spine Runtimes License Agreement，专有许可，非开源；只参考思路））
- commit `2086ed6d2cb710e37fb30d9f5fb0539eb2065888` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 7041 文件；examples/ 1585 文件、32 个示例工程目录；统计 examples/ 下 175 个 .json/.atlas/.skel 资产；检查 LICENSE（Spine Runtimes License Agreement）
- 样例：`examples/spineboy/export/spineboy-pro.json`、`examples/spineboy/export/spineboy-pma.atlas`、`examples/raptor/export/raptor-pro.json`
- 结论：骨骼动画管线（非特效资产）：examples/ 32 个示例工程、175 个 .json/.atlas/.skel；Spine Runtimes License（专有），只参考思路/流程
- 余量：示例工程未运行（各语言 runtime 需对应 SDK/构建）；未评估骨骼特效绑定（Spine 动画本身非 VFX）。

### rive
- section `anim` · available · disposition `engine` · license MIT（LICENSE:1-5（MIT License））
- commit `5551515e5839ab7081a90dde539862c6e6ed591c` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 293 文件；枚举 example/assets 下 53 个 .riv 资产与 example/lib 44 个 Flutter 示例；确认非 VFX 资产
- 样例：`example/assets/rocket.riv`、`example/assets/blinko.riv`、`example/assets/centaur_v2.riv`、`example/lib/main.dart`
- 结论：Rive Flutter 运行时（catalog id=rive，repo=rive-flutter）：53 个 .riv 交互动画资产（角色/UI/数据绑定），非粒子 VFX
- 余量：未运行 Flutter 示例（需 Flutter SDK + 设备/桌面环境）；.riv 内部构成未解析。

### rive-react
- section `anim` · available · disposition `engine` · license MIT（LICENSE:1-5（MIT License））
- commit `e41fe0c960165c353ae24eaadc63f25fddfccfa6` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 130 文件；枚举 examples/public 21 个 .riv 资产与 examples/src 32 个示例；确认非 VFX 资产
- 样例：`examples/public/tiger.riv`、`examples/public/rating.riv`、`examples/public/ore.riv`
- 结论：Rive React/Web 运行时：21 个 .riv 示例动画（tiger/rating/ore/avatars），非粒子 VFX
- 余量：未运行 React 示例（需 npm install + 构建）；.riv 内部构成未解析。

### effekseer
- section `tools` · available · disposition `editor` · license MIT（LICENSE:1-5（The MIT License）+ LICENSE_TOOL/LICENSE_RUNTIME_DIRECTX/LICENSE_RUNTIME_VULKAN 均为 MIT）
- commit `b5700082b49bc5f919610880dafddc90211a9a4e` · enumeration.total **97**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 2558 文件；统计 .efkproj 63 / .efkefc 18 / .efk 16（合计 97 个特效工程/资源）；Examples/Resources 18 个 .efkefc 与纹理；Examples/ 为 C++ 运行时示例（DX/GL/Vulkan/Metal）；README 与 4 个 LICENSE 文件核查
- 样例：`Examples/Resources/Laser01.efkefc`、`Examples/Resources/GpuParticles_sprite_simple.efkefc`、`Release/Sample/01_AndrewFM01/fire.efkproj`、`Dev/Cpp/Test/Resource/Laser01.efk`
- 结论：编辑器+运行时（catalog blocked，独立核查）：97 个特效工程/二进制资源（.efkproj 63 / .efkefc 18 / .efk 16），需 Effekseer 编辑器或运行时；Examples/ 为 DX/GL/Vulkan/Metal C++ 加载示例
- 余量：未安装/运行 Effekseer 编辑器与 C++ 示例（本机无 Windows GUI 编辑器依赖链/时间）；97 个文件未逐个打开（二进制格式），仅目录与存在性核查。

### particle-editor
- section `tools` · available · disposition `editor` · license MIT（LICENSE:1-5（MIT License））
- commit `b61b1e7b66e79ea2002cda514f2fd0609121f40e` · enumeration.total **20**（catalog/references.json@3bdc81c effects[]（20 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **5** 条
- 检查范围：git ls-tree 全树 130 文件；枚举 deploy/assets/config 20 个 emitter preset JSON + config.json；人工读 explosion/flame/cartoonSmoke/pixelTrail 四个配置
- 样例：`deploy/assets/config/explosion.json`、`deploy/assets/config/flame.json`、`deploy/assets/config/cartoonSmoke.json`、`deploy/assets/config/pixelTrail.json`
- 结论：PIXI 粒子编辑器：deploy/assets/config 20 个 emitter preset JSON（legacy 格式需 upgradeConfig），支持 #<id> 深链，属「编辑器+preset 库」
- 余量：20 个 preset 中人工读 4 个配置；未在浏览器打开编辑器实跑（需构建 deploy 产物 + PixiJS CDN/本地依赖）。

### phaser-particle-editor
- section `tools` · reference-only · disposition `editor` · license MIT（LICENSE:1-5（MIT License））
- commit `a80eb7d043d93792ed0d5fe44a3b1e72124b9943` · enumeration.total **0**（catalog/references.json@3bdc81c effects[]（0 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 169 文件；检查 src/（57 文件，React+MobX+Phaser3 编辑器）、raw/ 88 张粒子贴图、public/；确认无 preset/示例特效文件
- 样例：`src/constants/emitterConfig.ts`、`src/canvas/assets/shapes.json`、`public/index.html`、`src/components/EmitterConfig/index.tsx`
- 结论：仅编辑器工程（catalog reference-only）：无导出 preset/示例特效，只有默认 emitter 模板与 76 帧粒子贴图集
- 余量：未运行编辑器（需 npm 构建 + 浏览器）；成品特效需用户自行导出，仓库内无可枚举资产。

### thebookofshaders
- section `learn` · reference-only · disposition `tutorial` · license unknown（LICENSE:1-10（All rights reserved；禁止 host/display/distribute：仅参考思路））
- commit `5a537e76d7367dbbcda537723394b5dc03114449` · enumeration.total **155**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 1223 文件；统计 155 个 .frag 文件（00-18 章 + appendix + glossary）；人工读 11/lava-lamp.frag、12/metaballs.frag、13/clouds.frag 头部
- 样例：`11/lava-lamp.frag`、`12/metaballs.frag`、`13/clouds.frag`、`12/tmp/particle-texture.frag`
- 结论：着色器教程：155 个 GLSL fragment（18 章），噪声/图形/图案/分形/云/熔岩灯等 shader 图元最佳教学参照；All rights reserved，只参考思路
- 余量：155 个 shader 未逐个分类（本批只要求证明「有/没有」，抽样 3 个）；未运行（需 glslViewer/WebGL 宿主），且许可禁止再分发。

### 3d-shaders
- section `learn` · reference-only · disposition `tutorial` · license unknown（README.md#License（无 LICENSE 文件；声明仅 .cxx/.vert/.frag 源码适用所附许可，其余内容未授权；整体 reference-only））
- commit `29700852da7b730ed7c539efc6b31e08cb3ab684` · enumeration.total **35**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 166 文件；sections/ 33 篇文档 + demonstration/shaders 35 个 .frag/3 个 .vert；人工读 bloom/ssao/depth-of-field 三个 shader 头部与 README License 段
- 样例：`demonstration/shaders/fragment/bloom.frag`、`demonstration/shaders/fragment/ssao.frag`、`demonstration/shaders/fragment/depth-of-field.frag`、`sections/bloom.md`
- 结论：shader 教程：35 个后处理 fragment（bloom/SSAO/DOF/outline/motion-blur 等）+ 33 篇文档；README 限 .cxx/.vert/.frag 许可，整体 reference-only
- 余量：35 个 shader 未逐个分类；demo 需 CMake/OpenGL 构建，本机未编译运行（无图形构建链/时间）。

### awesome-creative
- section `learn` · reference-only · disposition `collection` · license unknown（无 LICENSE 文件（README 未声明许可；索引型合集仅参考链接））
- commit `9643124b4a883e20dfb1b79df69505418728dbeb` · enumeration.total **0**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **0** 条
- 检查范围：git ls-tree 全树 8 文件；确认仅 readme.md + website/ + 图片，无代码/资产；无 LICENSE 文件
- 样例：`readme.md`、`website/index.html`、`contributing.md`
- 结论：索引型合集：仅 readme 链接 + 静态网站，无自带代码/资产（无 LICENSE）
- 余量：无代码可核查；链接目标未逐条访问（索引型合集，不在本研究范围）。

### keijiro-skinner
- section `learn` · available · disposition `demo` · license MIT（LICENSE.md:1-5（MIT License，Copyright (c) 2016 Keijiro Takahashi））
- commit `4f1b8656985d89c92f31d20e93ca1b1446c4640e` · enumeration.total **4**（catalog/references.json@3bdc81c effects[]（4 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 669 文件；Assets/Skinner 126 文件（4 个 renderer 组件 + kernel/replacement shaders）+ Assets/Test 演示场景；人工读 Particle/Trail/GlitchKernels.shader
- 样例：`Assets/Skinner/SkinnerParticle.cs`、`Assets/Skinner/Shader/ParticleKernels.shader`、`Assets/Skinner/Shader/TrailKernels.shader`、`Assets/Test/Test.unity`
- 结论：Unity 骨骼特效：4 个 Skinner 组件（Particle/Trail/Glitch 特效 + Debug），从 skinned mesh 顶点烘焙位置/速度到 RenderTexture，用 fragment kernel 推进 GPU 粒子/拖尾/故障三角形
- 余量：4 个组件中人工读 3 个 shader；未在 Unity 中运行（本机无 Unity 编辑器）；demo 还依赖 CMU mocap/sIBL HDRI 等第三方资产。

### keijiro-kino
- section `learn` · available · disposition `shader-lib` · license Unlicense（README.md License 段（Unlicense）+ package.json:license=Unlicense；checkout 无 LICENSE 文件）
- commit `2e0dff770d98ff1c4df9290d865ef27395d2061c` · enumeration.total **8**（catalog/references.json@3bdc81c effects[]（8 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 101 文件；Packages/jp.keijiro.kino.post-processing（8 个 Runtime volume 组件 + 11 个 shader/hlsl）；Assets/Test.unity 演示场景；人工读 Glitch/Streak/Overlay shader
- 样例：`Packages/jp.keijiro.kino.post-processing/Resources/Glitch.shader`、`Packages/jp.keijiro.kino.post-processing/Resources/Streak.shader`、`Packages/jp.keijiro.kino.post-processing/Runtime/Glitch.cs`、`Assets/Test.unity`
- 结论：Unity HDRP 后处理集（Unlicense）：8 个全屏后处理（Streak 拉伸 bloom/Recolor 假色/Glitch 5 子模式/Slice/Sharpen/Overlay/Utility/TestCard）
- 余量：8 条中人工读 3 条；未在 Unity 运行（无 Unity 编辑器）；Glitch 的 5 个子模式未拆分为独立资产。

### keijiro-kino-glitch
- section `learn` · available · disposition `shader-lib` · license MIT（README.md License 段（MIT 正文，Copyright (C) 2015 Keijiro Takahashi）；checkout 无 LICENSE 文件）
- commit `e102950361c260aba8967d55f14212b5a70f4cce` · enumeration.total **2**（catalog/references.json@3bdc81c effects[]（2 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **2** 条
- 检查范围：git ls-tree 全树 88 文件；Assets/Kino/Glitch 两个组件 + AnalogGlitch/DigitalGlitch shader；KinoGlitch.unitypackage 预制包；人工读两个 shader 核心行
- 样例：`Assets/Kino/Glitch/Shader/AnalogGlitch.shader`、`Assets/Kino/Glitch/Shader/DigitalGlitch.shader`、`Assets/Kino/Glitch/DigitalGlitch.cs`、`Assets/Test/Test.unity`
- 结论：Unity 故障风相机特效（MIT）：AnalogGlitch（扫描线抖动/跳/抖/色漂）+ DigitalGlitch（noise 纹理 + trash frame 块损坏）
- 余量：2 个 shader 已人工读核心行；未在 Unity 运行（legacy Unity 5.1 内置管线 + 预编译 .unitypackage）。

### keijiro-noise
- section `learn` · available · disposition `shader-lib` · license MIT（LICENSE:1-6（MIT License；Copyright (C) 2011 Ashima Arts / 2011-2016 Stefan Gustavson））
- commit `550100d4a74de1ba90eb1b8e90f25f9dbeec28d2` · enumeration.total **5**（catalog/references.json@3bdc81c effects[]（5 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **2** 条
- 检查范围：git ls-tree 全树 112 文件；Packages/jp.keijiro.noiseshader（6 个 HLSL）与 3 个 VFX Graph 场景；人工读 SimplexNoise2D/ClassicNoise3D/Noise1D
- 样例：`Packages/jp.keijiro.noiseshader/Shader/SimplexNoise2D.hlsl`、`Packages/jp.keijiro.noiseshader/Shader/ClassicNoise3D.hlsl`、`Packages/jp.keijiro.noiseshader/Shader/Noise1D.hlsl`、`Assets/Catalog.unity`
- 结论：Unity 噪声库（MIT，Ashima/stegu webgl-noise）：5 个 noise 生成函数（1D gradient、classic 2D/3D、simplex 2D/3D，含周期变体），可移植 GLSL/JS
- 余量：5 个 HLSL 中人工读 3 个；Unity 6 demo 场景未运行（需 Unity 编辑器）；VFX Graph 展示场景未评估。

### keijiro-klak
- section `learn` · available · disposition `engine` · license MIT（LICENSE.md:1-5（MIT License））
- commit `b38ec4dbc0c614fd6fba08c44ddef80783855c02` · enumeration.total **5**（catalog/references.json@3bdc81c effects[]（5 条；本会话 git ls-tree 复核全部 sourcePath））· 代表性资产 **2** 条
- 检查范围：git ls-tree 全树 324 文件；Assets/Klak 250 文件（Math/Motion/Extension/Wiring 四模块）+ Assets/Samples 5 个示例场景；确认无 .shader/.compute/.vfx 资产
- 样例：`Assets/Klak/Motion/Runtime/BrownianMotion.cs`、`Assets/Klak/Motion/Runtime/ConstantMotion.cs`、`Assets/Klak/Wiring/Runtime/Output/ParticleSystemOut.cs`、`Assets/Samples/Wiring.unity`
- 结论：Unity 创意编程库（MIT）：本版本为纯 C#（Math/Motion/Extension/Wiring），无可移植 shader；2 个程序化运动驱动（FBM Brownian/常速）+ 3 个框架示例
- 余量：5 条中人工读 2 条 motion 驱动；Unity 示例场景未运行（无 Unity 编辑器）；未做 Wiring 节点图的 VFX 用途评估。

### awesome-unity-shader
- section `learn` · reference-only · disposition `tutorial` · license unknown（无 LICENSE 文件（README 无许可声明；仅参考思路））
- commit `2e37041035cc4708aff39a5b4387cc8f47c728a8` · enumeration.total **67**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 110 文件；16 个 Volume 教程目录、67 个 .shader 文件；人工读 Volume 08/11/15 三个屏幕特效 shader 头部（文件为 GBK 编码中文注释）
- 样例：`Volume 15 屏幕高斯模糊(Gaussian Blur)特效的实现/RapidBlurEffect.shader`、`Volume 11 屏幕像素化特效Shader/PixelEffect/PixelEffect.shader`、`Volume 08 径向模糊屏幕特效Shader&自定义Shader template/MotionBlurEffects/MotionBlurEffects.shader`
- 结论：Unity shader 教程合集（无 LICENSE）：16 卷 67 个 .shader（屏幕后处理：径向模糊/水幕/油画/像素化/高斯模糊最接近 VFX），需 Unity
- 余量：67 个 shader 未逐个分类；未在 Unity 运行（无 Unity 编辑器）；文件为 GBK 注释，未做许可逐文件确认。

### shaders
- section `learn` · available · disposition `shader-lib` · license MIT（LICENSE:1-5（MIT License））
- commit `a5a5a33ea70d42497e746e48f640ca5fd34d845b` · enumeration.total **201**（本会话独立核查（catalog 检查点为 blocked）：git ls-tree -r HEAD --name-only 后按后缀/目录枚举）· 代表性资产 **3** 条
- 检查范围：git ls-tree 全树 1323 文件；packages/core/src/shaders 下 201 个 shader 目录（index.ts + cover.jpg）与 200+ shader-*.test.ts；packages/core/examples/agent 15 个示例；人工读 Glow/Aurora/BokehBlur 三个 index.ts
- 样例：`packages/core/src/shaders/Glow/index.ts`、`packages/core/src/shaders/Aurora/index.ts`、`packages/core/src/shaders/BokehBlur/index.ts`、`packages/core/examples/agent/Fireflies.ts`
- 结论：WebGPU shader 集合（MIT）：packages/core/src/shaders 201 个 defineShader 组件（Glow/Aurora/BokehBlur/Glitch/Plasma/Water/Voronoi 等）+ 15 个 agent 组合示例
- 余量：201 个 shader 未逐个分类；未运行（pnpm workspace + WebGPU 环境，本机未安装依赖）；只做目录/文件级核查 + 3 个源码抽样。

## 2. 实际命令（可复跑）

```text
# A. 取源：36/36 部分克隆（--filter=blob:none 只取目录树，不下载 blob；失败自动回退浅克隆）
node work/tmp/refs-engines/fetch-refs.mjs   # 内部：git clone --depth 1 --filter=blob:none --no-checkout https://github.com/<owner>/<repo>.git work/reference/<key>
git -C work/reference/<key> rev-parse HEAD                                   # 记录完整 40 位 SHA
git -C work/reference/<key> -c core.quotePath=false ls-tree -r HEAD --name-only > trees-nq/<key>.txt

# B. 许可：逐个 git show HEAD:LICENSE* / README / package.json，记录首行与 SPDX 判定
node work/tmp/refs-engines/fetch-licenses.mjs

# C. 证据/目录抽样：按项目 git show 关键文件核对行号（脚本 work/tmp/refs-engines/probe.mjs + cases.json）
git -C work/reference/<key> show HEAD:<sourcePath>

# D. 运行时证据：headless Chrome（CDP + SwiftShader WebGL）实跑官方示例并截图量化
# D1 canvas-confetti：加载 src/confetti.js 连发 3 次 burst
node work/tmp/refs-engines/runtime/gen-confetti-html.mjs
node work/tmp/refs-engines/runtime/cdp-shot.mjs "file:///.../confetti-inline.html" <out.png> 2500 800 600
# 输出：{"ok":true,"...","bytes":32058}；截图 1258x702；采样非黑像素 1795/98280 = 1.83%；title=frames-drawn
# D2 shader-particle-engine：本地静态服务 + 三个自带示例
node work/tmp/refs-engines/runtime/serve.mjs work/reference/shader-particle-engine 8123
node work/tmp/refs-engines/runtime/cdp-shot.mjs http://127.0.0.1:8123/examples/explosion.html <out.png> 3000 800 600
# 输出：explosion 1258x702/112,365 B/非黑 31.26%/title="SPE: Explosion"；clouds 10,788 B/100%（全屏云背景）；multipleEmitters 94,360 B/2.93%

# E. 交付自检
node work/composition/scan/scan-refs-other.mjs           # 36 条记录/84 资产/138 samplePaths/139 evidence 全通过
node work/composition/scan/scan-refs-other.mjs --no-files # 仅结构校验（无本地检出时）
```

目录树/许可/证据行号辅助脚本：`work/tmp/refs-engines/{fetch-refs,regen-trees,fetch-licenses,probe,catalog-summary,build-data}.mjs`（均在 gitignore 的 work/tmp/，不随交付提交）。

## 3. 失败与绕行记录

- **GitHub REST API 限流**：`Invoke-RestMethod https://api.github.com/rate_limit` 返回 `core remaining 0 / 60` → 放弃 API 树清单路线，改用 git 协议 partial clone + `ls-tree`（不受 REST 限流）。36/36 仓库 30 秒内全部取到目录树（每仓库 2-5s）。
- **PowerShell 写树清单导致中文路径乱码**：`git ls-tree` 输出经 PowerShell 管道 `Set-Content` 后非 ASCII 路径变成 U+FFFD（awesome-unity-shader 的中文 Volume 目录受影响）→ 用 Node `execFileSync(encoding:'utf8')` 重生成 `trees-nq/*.txt` 修复；build-data 校验全部路径存在时才发现。
- **Chrome --screenshot 截图为空**：`chrome --headless=new --disable-gpu --screenshot --virtual-time-budget=2500` 对 canvas/rAF 页面输出 2724 B 全黑图（canvas 未出帧）→ 改用 CDP（`--remote-debugging-port` + `Page.captureScreenshot`，真实等待 2500ms）成功出帧（32,058 B，1.83% 非黑像素）。
- **PowerShell 内联 node -e 引号/中文转义失败**（生成 HTML 时）→ 改为 Node .mjs 脚本文件执行。
- **首次自检失败 13 条**：own 资产（shader-particle-engine/thebookofshaders/3d-shaders/awesome-unity-shader/shaders）默认 notes 为空 → 建库默认 notes 后自检通过。
- **catalog blocked 项目无 commit**：14 个项目 catalog 检查点尚未完成，使用本会话 partial clone 的 HEAD SHA（已在项目 notes 注明「catalog 检查点为 blocked，本研究独立核查」）。

## 4. 目录证据要点（逐项目，可复核）

| 项目 | 目录/文件级证据（git ls-tree 计数或抽查） |
|---|---|
| pixi | 全树 3930 文件；examples/ 215（87 单文件 .ts + 16 目录）；src/scene/particle-container 26 文件；catalog 15 条 VFX 示例 |
| phaser | 全树 3626；src/filters 22 实现 / src/gameobjects/particles 61 文件；无 examples/ |
| tsparticles | 全树 13343；presets/ 22 包 / effects/ 5 plugin / demo/vanilla 303 页 / palettes 3834 JSON |
| canvas-confetti | 全树 26 文件；index.html demo modes 10 个；src/confetti.js 878 行 |
| proton | 全树 257；example/ 167 文件（示例页 57 个 html）；example/lib 预构建库 13 文件 |
| phenomenon | 全树 13 文件（src/index.ts、demo/ 4、test 1） |
| pixi-filters | 全树 245；src/ 37 filter 目录；examples/src/filters 42 个 demo 模块 |
| pixi-particles | 全树 124；docs/examples 29 html（27 特效页） |
| three | 全树 6102；examples/ 2514 / 620 顶层示例 html；catalog 46 条 |
| babylon | 全树 9821；packages/dev/core/src/Particles 30 ts；EmitterTypes 10；postProcesses 19；无 examples/ |
| playcanvas | 全树 3769；examples/ 1796；particles 示例 7 目录；posteffects 脚本 14 |
| postprocessing | 全树 730；src/effects 33 Effect + blending/glsl 39；demo/static 115 页 |
| regl | 全树 295；example/ 144 文件；按 gallery 元数据筛 8 条 |
| ogl | 全树 270；examples/ 49 html；筛 8 条；README 内嵌 Unlicense 全文 |
| three-nebula | 全树 369；sandbox/experiments 34（index.html）；sandbox/examples 14；src 125 文件 |
| three-quarks | 全树 302；quarks.examples 15 个 *Demo.js；public 3 个 effect JSON |
| vfx-js | 全树 821；packages/effects/src 38 effect 源文件；docs/effects-list.ts 888 行（37 类） |
| shader-particle-engine | 全树 116；examples/ 13 html + three.js r84 本地库；presets/WheresTheFloor.js；src 8 文件 |
| the-forge | 全树 1825；Examples_3 751；39_ParticleSystem cpp + 40+ FSL shader |
| lottie | 全树 337；test/animations 12 JSON；demo/ 8 示例页；player/ 178 文件 |
| spine | 全树 7041；examples/ 1585；32 示例工程；175 个 .json/.atlas/.skel；70 个 shader（spine-unity） |
| rive | 全树 293；example/assets 63 文件（53 .riv）；example/lib 44 Flutter 示例 |
| rive-react | 全树 130；examples/public 22 文件（21 .riv）；examples/src 32 示例 |
| effekseer | 全树 2558；.efkproj 63 / .efkefc 18 / .efk 16；Examples/ 101 文件（C++ 运行时）；4 个 MIT LICENSE |
| particle-editor | 全树 130；deploy/assets/config 20 preset JSON + config.json；deploy/assets/images 粒子贴图 |
| phaser-particle-editor | 全树 169；src 57（React 编辑器）；raw 88 粒子贴图；无 preset/示例 |
| thebookofshaders | 全树 1223；.frag 155（00-18 章 + appendix/glossary）；examples/ 11 个 README/链接页 |
| 3d-shaders | 全树 166；sections/ 33 md；demonstration/shaders 35 frag + 3 vert |
| awesome-creative | 全树 8 文件（readme、website、图片） |
| keijiro-skinner | 全树 669；Assets/Skinner 126（4 组件 + 13 shader）；Assets/Test 36 |
| keijiro-kino | 全树 101；Packages 58（8 Runtime 组件 + 11 shader/hlsl）；Assets/Test.unity |
| keijiro-kino-glitch | 全树 88；Assets/Kino/Glitch 2 组件 + 2 shader；KinoGlitch.unitypackage |
| keijiro-noise | 全树 112；Packages/jp.keijiro.noiseshader 6 HLSL；3 个 VFX Graph 场景 |
| keijiro-klak | 全树 324；Assets/Klak 250（Math/Motion/Extension/Wiring）；Assets/Samples 5 场景；无 shader/compute |
| awesome-unity-shader | 全树 110；16 个 Volume 目录；67 个 .shader |
| shaders | 全树 1323；packages/core/src/shaders 201 个 index.ts；200+ shader-*.test.ts；examples/agent 15 |

## 5. 对齐与未核实项

- 项目 ID：按 lead 指示使用 catalog 的 `rive`（repo 仍为 rive-app/rive-flutter），其余与 CONTRACT §6 一致；36 条无漏无重。
- commit：catalog available 的 22 个项目 commit 与本会话 partial clone 的 HEAD SHA 逐条相同（已由 scan 校验）；catalog blocked 的 14 个项目用本会话 SHA。
- 资产 ID：优先使用 catalog effect id（`<projectId>:<catalogEffectId>`），共 69 条；不在 catalog 的 15 条（shader-particle-engine 3、thebookofshaders 3、3d-shaders 3、awesome-unity-shader 3、shaders 3）为本会话独立核查 ID，evidence 已注明。
- 未核实：各引擎示例未逐个运行（除 canvas-confetti 外均无浏览器出帧证据）；Unity/原生引擎项目（keijiro-*、the-forge、effekseer）本机无对应编辑器/构建链，未实跑；动画类（lottie/spine/rive）只做资产级核查，未运行播放器；逐项 layered/choreographed 拆分不在本批范围（全部按 overall 处理并在 reason 说明）。

